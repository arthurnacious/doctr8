# ECS Fargate (cluster, two services, one load balancer), TLS via ACM, and
# everything each task needs to run: IAM roles, log groups, secrets wiring.
#
# Routing: the ALB splits by path — /api/* (and /api/ws, the WebSocket) goes
# straight to the backend target group; everything else goes to the
# frontend, whose own built-in proxy (vite.config.ts's server.proxy, see
# frontend/Dockerfile) is what's used locally in docker-compose.prod.yml
# instead, since there's no ALB there. Routing at the ALB in AWS means one
# fewer hop per API request than going through the frontend container's own
# proxy would.

resource "aws_ecs_cluster" "this" {
  name = "doctr8-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = var.tags
}

# --- TLS -------------------------------------------------------------------

resource "aws_acm_certificate" "this" {
  domain_name       = var.domain_name
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }

  tags = var.tags
}

resource "aws_route53_record" "cert_validation" {
  for_each = var.route53_zone_id == null ? {} : {
    for dvo in aws_acm_certificate.this.domain_validation_options : dvo.domain_name => {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
    }
  }

  zone_id         = var.route53_zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.value]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "this" {
  count                   = var.route53_zone_id == null ? 0 : 1
  certificate_arn         = aws_acm_certificate.this.arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# --- Load balancer -----------------------------------------------------------

resource "aws_lb" "this" {
  name               = "doctr8-${var.environment}"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [var.alb_security_group_id]
  subnets            = var.public_subnet_ids

  # ALBs support WebSocket over the same listener with no special config
  # beyond a long enough idle timeout: a quiet-but-open WS connection must
  # not be reaped as if it were a stalled HTTP request.
  idle_timeout = 3600

  tags = var.tags
}

resource "aws_lb_target_group" "backend" {
  name        = "doctr8-${var.environment}-backend"
  port        = 3000
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"

  health_check {
    path                = "/ready"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 15
    timeout             = 5
    matcher             = "200"
  }

  # WebSocket connections are long-lived; let an in-flight one finish
  # instead of being cut on every deploy.
  deregistration_delay = 30

  tags = var.tags
}

resource "aws_lb_target_group" "frontend" {
  name        = "doctr8-${var.environment}-frontend"
  port        = 4173
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"

  health_check {
    path                = "/sign-in"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 15
    timeout             = 5
    matcher             = "200"
  }

  tags = var.tags
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.this.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  # Waits for DNS validation to actually complete when Route 53 manages it;
  # otherwise this is applied in a second pass after you've validated the
  # certificate yourself (see docs/DEPLOY.md) — an unvalidated certificate
  # can't be attached to a listener.
  certificate_arn = var.route53_zone_id == null ? aws_acm_certificate.this.arn : aws_acm_certificate_validation.this[0].certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.frontend.arn
  }
}

resource "aws_lb_listener_rule" "api" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 100

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.backend.arn
  }

  condition {
    path_pattern {
      values = ["/api/*"]
    }
  }
}

resource "aws_lb_listener" "http_redirect" {
  load_balancer_arn = aws_lb.this.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_route53_record" "app" {
  count   = var.route53_zone_id == null ? 0 : 1
  zone_id = var.route53_zone_id
  name    = var.domain_name
  type    = "A"

  alias {
    name                   = aws_lb.this.dns_name
    zone_id                = aws_lb.this.zone_id
    evaluate_target_health = true
  }
}

# --- Logs --------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "backend" {
  name              = "/doctr8/${var.environment}/backend"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

resource "aws_cloudwatch_log_group" "frontend" {
  name              = "/doctr8/${var.environment}/frontend"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

# --- IAM -----------------------------------------------------------------

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Pulls images and resolves the secrets below into real env vars at
# container start — never the app's own runtime permissions.
resource "aws_iam_role" "execution" {
  name               = "doctr8-${var.environment}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy_attachment" "execution_base" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [var.app_secret_arn, var.database_master_user_secret_arn]
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  name   = "secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# The app's own runtime permissions: only its own documents bucket, nothing
# else. No S3_ACCESS_KEY/S3_SECRET_KEY in staging/production (see
# docs/CONFIG.md) — the AWS SDK's default credential chain picks this role
# up automatically.
resource "aws_iam_role" "task" {
  name               = "doctr8-${var.environment}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
  tags               = var.tags
}

data "aws_iam_policy_document" "task_s3" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
    resources = [var.documents_bucket_arn, "${var.documents_bucket_arn}/*"]
  }
}

resource "aws_iam_role_policy" "task_s3" {
  name   = "documents"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task_s3.json
}

# --- Task definitions ---------------------------------------------------

locals {
  # ECS `secrets` can only inject a secret's JSON key as the *whole* value of
  # one env var — it can't interpolate a secret into a larger string. Since
  # the app reads one DATABASE_URL/MIGRATION_DATABASE_URL var (unchanged:
  # this is a deploy-only concern, not an application change), both
  # containers override Dockerfile's ENTRYPOINT with a tiny shell wrapper
  # that assembles the real URL from plain env vars plus the RDS-managed
  # password secret, then exec's the real binary. DB_PASSWORD never appears
  # in the task definition itself, only in the running container's
  # environment, same as it would with any other secrets-injection setup.
  assemble_database_url = "DATABASE_URL=postgres://$DB_USER:$DB_PASSWORD@$DB_HOST:$DB_PORT/$DB_NAME"
}

resource "aws_ecs_task_definition" "backend" {
  family                   = "doctr8-${var.environment}-backend"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.backend_cpu
  memory                   = var.backend_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([
    {
      name         = "backend"
      image        = var.backend_image
      essential    = true
      entryPoint   = ["sh", "-c"]
      command      = ["export ${local.assemble_database_url}; exec /usr/local/bin/doctr8-api"]
      portMappings = [{ name = "backend", containerPort = 3000, protocol = "tcp" }]
      environment = [
        { name = "BIND_ADDR", value = "0.0.0.0:3000" },
        { name = "DB_USER", value = var.database_master_username },
        { name = "DB_HOST", value = var.database_address },
        { name = "DB_PORT", value = tostring(var.database_port) },
        { name = "DB_NAME", value = var.database_name },
        { name = "DATABASE_ROLE", value = "doctr8_app" },
        { name = "COOKIE_SECURE", value = "true" },
        { name = "S3_BUCKET", value = var.documents_bucket_name },
        { name = "S3_REGION", value = var.aws_region },
        { name = "S3_FORCE_PATH_STYLE", value = "false" },
        { name = "RUST_LOG", value = "info,doctr8_api=debug" },
      ]
      secrets = [
        { name = "DB_PASSWORD", valueFrom = "${var.database_master_user_secret_arn}:password::" },
        { name = "JWT_SECRET", valueFrom = "${var.app_secret_arn}:JWT_SECRET::" },
        { name = "JWT_SECRET_PREVIOUS", valueFrom = "${var.app_secret_arn}:JWT_SECRET_PREVIOUS::" },
        { name = "FIELD_ENCRYPTION_KEY", valueFrom = "${var.app_secret_arn}:FIELD_ENCRYPTION_KEY::" },
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.backend.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "backend"
        }
      }
    }
  ])

  tags = var.tags
}

# Same image and role as the backend service: a one-off `migrate` command,
# run by CI (`aws ecs run-task`, Stage 4) before the backend service is
# updated to the new image, never as a long-running service. Connects with
# the RDS master user directly (BYPASSRLS), as migrations require — see
# backend/.env.example's MIGRATION_DATABASE_URL note.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "doctr8-${var.environment}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.backend_cpu
  memory                   = var.backend_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([
    {
      name       = "migrate"
      image      = var.backend_image
      essential  = true
      entryPoint = ["sh", "-c"]
      command    = ["export MIGRATION_${local.assemble_database_url}; exec /usr/local/bin/doctr8-api migrate"]
      environment = [
        { name = "DB_USER", value = var.database_master_username },
        { name = "DB_HOST", value = var.database_address },
        { name = "DB_PORT", value = tostring(var.database_port) },
        { name = "DB_NAME", value = var.database_name },
      ]
      secrets = [
        { name = "DB_PASSWORD", valueFrom = "${var.database_master_user_secret_arn}:password::" },
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.backend.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "migrate"
        }
      }
    }
  ])

  tags = var.tags
}

resource "aws_ecs_task_definition" "frontend" {
  family                   = "doctr8-${var.environment}-frontend"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.frontend_cpu
  memory                   = var.frontend_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([
    {
      name         = "frontend"
      image        = var.frontend_image
      essential    = true
      portMappings = [{ containerPort = 4173, protocol = "tcp" }]
      environment = [
        { name = "PORT", value = "4173" },
        # The backend service's own Cloud Map-free internal address: ECS
        # Service Connect (enabled below) gives it a stable DNS name.
        { name = "DOCTR8_API_URL", value = "http://backend.doctr8-${var.environment}.internal:3000" },
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.frontend.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "frontend"
        }
      }
    }
  ])

  tags = var.tags
}

# --- Services ----------------------------------------------------------

resource "aws_service_discovery_http_namespace" "this" {
  name = "doctr8-${var.environment}.internal"
  tags = var.tags
}

resource "aws_ecs_service" "backend" {
  name            = "backend"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.backend.arn
  desired_count   = var.backend_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.ecs_tasks_security_group_id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.backend.arn
    container_name   = "backend"
    container_port   = 3000
  }

  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.this.arn
    service {
      port_name      = "backend"
      discovery_name = "backend"
      client_alias {
        port = 3000
      }
    }
  }

  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "frontend" {
  name            = "frontend"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.frontend.arn
  desired_count   = var.frontend_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.ecs_tasks_security_group_id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.frontend.arn
    container_name   = "frontend"
    container_port   = 4173
  }

  depends_on = [aws_lb_listener.https]
}

# --- Uptime checks and alerts -------------------------------------------
#
# "The API" and "the WebSocket endpoint" are both served by the backend
# ECS service behind the same ALB target group (the WebSocket upgrade for
# /api/ws goes through the same listener rule as every other /api/*
# request — see the ALB routing comment at the top of this file), so one
# target-group health alarm genuinely covers both: if the backend's `/ready`
# health check starts failing, neither plain HTTP nor the WebSocket upgrade
# can succeed either, since both are handled by the same process.
#
# What this does NOT cover: whether the API is reachable from the public
# internet (DNS, the ALB itself, a networking outage between here and the
# user) — only whether ECS considers the backend tasks healthy. A real
# outside-in check (Route 53 health checks, or a CloudWatch Synthetics
# canary that opens a real WebSocket connection) would need resources in
# us-east-1 regardless of this stack's own region (a CloudWatch/Route 53
# quirk) and was judged out of scope for "keep staging small and cheap" —
# see docs/DECISIONS.md and the follow-up note in docs/DEPLOY.md.

resource "aws_sns_topic" "alerts" {
  name = "doctr8-${var.environment}-alerts"
  tags = var.tags
}

resource "aws_sns_topic_subscription" "alerts_email" {
  count     = var.alert_email == null ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "backend_unhealthy" {
  alarm_name        = "doctr8-${var.environment}-backend-unhealthy"
  alarm_description = "Backend (API + WebSocket) has an unhealthy target behind the ALB."
  namespace         = "AWS/ApplicationELB"
  metric_name       = "UnHealthyHostCount"
  dimensions = {
    TargetGroup  = aws_lb_target_group.backend.arn_suffix
    LoadBalancer = aws_lb.this.arn_suffix
  }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "frontend_unhealthy" {
  alarm_name        = "doctr8-${var.environment}-frontend-unhealthy"
  alarm_description = "Frontend has an unhealthy target behind the ALB."
  namespace         = "AWS/ApplicationELB"
  metric_name       = "UnHealthyHostCount"
  dimensions = {
    TargetGroup  = aws_lb_target_group.frontend.arn_suffix
    LoadBalancer = aws_lb.this.arn_suffix
  }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "database_cpu_high" {
  alarm_name          = "doctr8-${var.environment}-database-cpu-high"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = var.database_identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 85
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "database_storage_low" {
  alarm_name          = "doctr8-${var.environment}-database-storage-low"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = var.database_identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 2
  threshold           = 2 * 1024 * 1024 * 1024 # 2 GiB free
  comparison_operator = "LessThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "database_connections_high" {
  alarm_name         = "doctr8-${var.environment}-database-connections-high"
  namespace          = "AWS/RDS"
  metric_name        = "DatabaseConnections"
  dimensions         = { DBInstanceIdentifier = var.database_identifier }
  statistic          = "Average"
  period             = 300
  evaluation_periods = 3
  # Fargate tasks cap at db_max_connections each (DB_MAX_CONNECTIONS, default
  # 10); this is a generous ceiling meant to catch a real leak, not normal load.
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
  tags                = var.tags
}

# Native RDS notifications: failover (Multi-AZ), failure, and recovery —
# catches problems the metric alarms above wouldn't (e.g. a failover that
# completes within a polling period but still briefly interrupted writes).
resource "aws_db_event_subscription" "database" {
  name        = "doctr8-${var.environment}-database-events"
  sns_topic   = aws_sns_topic.alerts.arn
  source_type = "db-instance"
  source_ids  = [var.database_identifier]
  event_categories = [
    "failure",
    "failover",
    "recovery",
    "availability",
  ]
  tags = var.tags
}
