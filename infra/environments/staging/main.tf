# Staging: kept deliberately small and cheap (see the cost estimate in
# docs/DECISIONS.md) — single NAT gateway, smallest RDS instance class,
# single-AZ, one task per service. Not load-tested, not for patient data
# that matters: it exists to prove a deploy works before production sees it.

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "doctr8"
      Environment = "staging"
      ManagedBy   = "terraform"
    }
  }
}

locals {
  environment = "staging"
  azs         = ["${var.aws_region}a", "${var.aws_region}b"]
}

module "network" {
  source = "../../modules/network"

  environment        = local.environment
  availability_zones = local.azs
  single_nat_gateway = true
}

module "storage" {
  source = "../../modules/storage"

  environment = local.environment
  bucket_name = "doctr8-staging-documents-${var.aws_account_id}"
}

module "secrets" {
  source = "../../modules/secrets"

  environment = local.environment
}

module "database" {
  source = "../../modules/database"

  environment                = local.environment
  vpc_id                     = module.network.vpc_id
  private_subnet_ids         = module.network.private_subnet_ids
  allowed_security_group_ids = [module.network.ecs_tasks_security_group_id]

  instance_class       = "db.t4g.micro"
  allocated_storage_gb = 20
  multi_az             = false
  deletion_protection  = false
}

module "platform" {
  source = "../../modules/platform"

  environment                 = local.environment
  aws_region                  = var.aws_region
  vpc_id                      = module.network.vpc_id
  public_subnet_ids           = module.network.public_subnet_ids
  private_subnet_ids          = module.network.private_subnet_ids
  alb_security_group_id       = module.network.alb_security_group_id
  ecs_tasks_security_group_id = module.network.ecs_tasks_security_group_id

  domain_name     = var.domain_name
  route53_zone_id = var.route53_zone_id

  backend_image  = var.backend_image
  frontend_image = var.frontend_image

  backend_cpu            = 256
  backend_memory         = 512
  backend_desired_count  = 1
  frontend_cpu           = 256
  frontend_memory        = 512
  frontend_desired_count = 1

  database_address                = module.database.address
  database_port                   = module.database.port
  database_name                   = module.database.db_name
  database_master_username        = module.database.master_username
  database_master_user_secret_arn = module.database.master_user_secret_arn
  database_identifier             = module.database.identifier

  app_secret_arn = module.secrets.app_secret_arn

  documents_bucket_name = module.storage.bucket_name
  documents_bucket_arn  = module.storage.bucket_arn

  alert_email = var.alert_email
}
