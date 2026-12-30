# State is local (terraform.tfstate, gitignored) until you create the S3
# bucket (and, recommended, a DynamoDB table for state locking) described in
# docs/DEPLOY.md, then uncomment this and run `terraform init -migrate-state`.
#
# terraform {
#   backend "s3" {
#     bucket         = "doctr8-terraform-state"
#     key            = "staging/terraform.tfstate"
#     region         = "af-south-1"
#     dynamodb_table = "doctr8-terraform-locks"
#     encrypt        = true
#   }
# }
