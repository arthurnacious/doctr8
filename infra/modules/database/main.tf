# Managed PostgreSQL. Encrypted at rest, automated daily backups kept 35
# days, point-in-time recovery (an RDS default whenever backups are on —
# backup_retention_period > 0 is all PITR needs), Multi-AZ only where the
# caller asks for it (production).
#
# The master password is never generated or stored by this Terraform: RDS's
# own "manage master user password" feature creates and rotates it directly
# in Secrets Manager, so no plaintext password ever appears in state, a plan
# diff, or a CI log. The application never reads that secret, though — it
# connects as doctr8_app (see backend/.env.example and docs/CONFIG.md), a
# role the migration step creates; only the one-off migrate task's
# MIGRATION_DATABASE_URL needs the master credentials, pulled from this same
# RDS-managed secret via its ARN.

resource "aws_db_subnet_group" "this" {
  name       = "doctr8-${var.environment}"
  subnet_ids = var.private_subnet_ids

  tags = var.tags
}

resource "aws_security_group" "db" {
  name_prefix = "doctr8-${var.environment}-db-"
  description = "doctr8 ${var.environment} RDS: Postgres from the app's tasks only"
  vpc_id      = var.vpc_id
  # No egress rule, deliberately: a Terraform-managed security group starts
  # with none (unlike the console's auto "allow all" default), and RDS has
  # no need to initiate its own outbound connections — its AWS-managed
  # maintenance, backups and Secrets Manager rotation all run on AWS's
  # control plane, not through this instance's own ENI.

  tags = merge(var.tags, {
    Name = "doctr8-${var.environment}-db"
  })

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_security_group_rule" "db_ingress" {
  for_each                 = toset(var.allowed_security_group_ids)
  type                     = "ingress"
  from_port                = 5432
  to_port                  = 5432
  protocol                 = "tcp"
  security_group_id        = aws_security_group.db.id
  source_security_group_id = each.value
}

resource "aws_db_instance" "this" {
  identifier     = "doctr8-${var.environment}"
  engine         = "postgres"
  engine_version = var.engine_version

  instance_class        = var.instance_class
  allocated_storage     = var.allocated_storage_gb
  max_allocated_storage = var.max_allocated_storage_gb
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name                     = var.db_name
  username                    = var.master_username
  manage_master_user_password = true

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false

  multi_az                = var.multi_az
  backup_retention_period = var.backup_retention_days
  backup_window           = "02:00-03:00" # 00:00-01:00 SAST; practices are shut
  maintenance_window      = "sun:03:00-sun:04:00"

  deletion_protection       = var.deletion_protection
  skip_final_snapshot       = !var.deletion_protection
  final_snapshot_identifier = var.deletion_protection ? "doctr8-${var.environment}-final" : null
  copy_tags_to_snapshot     = true

  tags = var.tags
}
