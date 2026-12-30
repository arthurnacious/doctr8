output "alb_dns_name" {
  value = module.platform.alb_dns_name
}

output "database_address" {
  value = module.database.address
}

output "documents_bucket_name" {
  value = module.storage.bucket_name
}

output "app_secret_name" {
  value = module.secrets.app_secret_name
}

output "migrate_task_definition_arn" {
  value = module.platform.migrate_task_definition_arn
}

output "acm_domain_validation_options" {
  value = module.platform.acm_domain_validation_options
}

output "alerts_topic_arn" {
  value = module.platform.alerts_topic_arn
}
