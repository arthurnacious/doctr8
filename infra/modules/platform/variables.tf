variable "environment" {
  type = string
}

variable "aws_region" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "public_subnet_ids" {
  type = list(string)
}

variable "private_subnet_ids" {
  type = list(string)
}

variable "alb_security_group_id" {
  type = string
}

variable "ecs_tasks_security_group_id" {
  type = string
}

variable "domain_name" {
  description = "FQDN the ALB serves, e.g. app.doctr8.example or staging.doctr8.example. The ACM cert is issued for exactly this name."
  type        = string
}

variable "route53_zone_id" {
  description = "Hosted zone to create the ACM DNS-validation record and the app's A/AAAA alias in. Leave null to validate and point DNS yourself (see docs/DEPLOY.md)."
  type        = string
  default     = null
}

variable "backend_image" {
  description = "Full ECR image URI:tag for the backend. CI (Stage 4) updates this on every deploy."
  type        = string
}

variable "frontend_image" {
  description = "Full ECR image URI:tag for the frontend."
  type        = string
}

variable "backend_cpu" {
  type    = number
  default = 256
}

variable "backend_memory" {
  type    = number
  default = 512
}

variable "backend_desired_count" {
  type    = number
  default = 1
}

variable "frontend_cpu" {
  type    = number
  default = 256
}

variable "frontend_memory" {
  type    = number
  default = 512
}

variable "frontend_desired_count" {
  type    = number
  default = 1
}

variable "database_address" {
  type = string
}

variable "database_port" {
  type = number
}

variable "database_name" {
  type = string
}

variable "database_master_username" {
  type = string
}

variable "database_master_user_secret_arn" {
  description = "RDS-managed secret holding the master password; only the migrate task reads it, as MIGRATION_DATABASE_URL."
  type        = string
}

variable "app_secret_arn" {
  description = "Secrets Manager secret (JSON) holding JWT_SECRET etc. (secrets module)."
  type        = string
}

variable "documents_bucket_name" {
  type = string
}

variable "documents_bucket_arn" {
  type = string
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "database_identifier" {
  description = "RDS instance identifier (database module's `identifier` output), for alarm dimensions and the event subscription."
  type        = string
}

variable "alert_email" {
  description = "Where uptime/health alarms are sent. Leave null to create the SNS topic without a subscriber (add one later in the console, or pass this and re-apply) — Terraform can't auto-confirm an email subscription for you."
  type        = string
  default     = null
}

variable "tags" {
  type    = map(string)
  default = {}
}
