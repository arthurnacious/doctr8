# See environments/staging/backend.tf — same instructions, a different
# state key so the two environments never share one state file.
#
# terraform {
#   backend "s3" {
#     bucket         = "doctr8-terraform-state"
#     key            = "production/terraform.tfstate"
#     region         = "af-south-1"
#     dynamodb_table = "doctr8-terraform-locks"
#     encrypt        = true
#   }
# }
