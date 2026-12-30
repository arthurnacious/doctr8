output "alb_dns_name" {
  value = aws_lb.this.dns_name
}

output "cluster_name" {
  value = aws_ecs_cluster.this.name
}

output "backend_service_name" {
  value = aws_ecs_service.backend.name
}

output "frontend_service_name" {
  value = aws_ecs_service.frontend.name
}

output "migrate_task_definition_arn" {
  description = "Run with `aws ecs run-task` before updating the backend service — see docs/DEPLOY.md and scripts/ecs-run-migration.sh."
  value       = aws_ecs_task_definition.migrate.arn
}

output "alerts_topic_arn" {
  description = "SNS topic uptime/health alarms publish to. Subscribe more endpoints (Slack via chatbot, PagerDuty, etc.) here beyond alert_email."
  value       = aws_sns_topic.alerts.arn
}

output "acm_certificate_arn" {
  value = aws_acm_certificate.this.arn
}

output "acm_domain_validation_options" {
  description = "Use these if route53_zone_id was left null: create one CNAME per entry at your own DNS provider to validate the certificate."
  value       = aws_acm_certificate.this.domain_validation_options
}
