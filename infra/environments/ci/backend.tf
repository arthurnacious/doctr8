# State is local until the user creates the shared S3 bucket + DynamoDB
# lock table described in docs/DEPLOY.md, same as the staging/production
# environments' backend.tf.
#
# terraform {
#   backend "s3" {
#     bucket         = "doctr8-terraform-state"
#     key            = "ci/terraform.tfstate"
#     region         = "af-south-1"
#     dynamodb_table = "doctr8-terraform-locks"
#     encrypt        = true
#   }
# }
