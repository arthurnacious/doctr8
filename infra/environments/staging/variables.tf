variable "aws_region" {
  type    = string
  default = "af-south-1"
}

variable "domain_name" {
  description = "FQDN staging is served on, e.g. staging.doctr8.example."
  type        = string
}

variable "route53_zone_id" {
  type    = string
  default = null
}

variable "aws_account_id" {
  description = "Used only to build a globally-unique S3 bucket name."
  type        = string
}

variable "backend_image" {
  type    = string
  default = "REPLACE_ME/doctr8-backend:latest"
}

variable "frontend_image" {
  type    = string
  default = "REPLACE_ME/doctr8-frontend:latest"
}

variable "alert_email" {
  description = "Where uptime/health alarms are sent. Leave null and add a subscriber later if you'd rather not put an address in tfvars."
  type        = string
  default     = null
}
