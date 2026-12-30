variable "aws_region" {
  description = "AWS region. af-south-1 (Cape Town), so ECR stays in the same region as everything else."
  type        = string
  default     = "af-south-1"
}

variable "github_repository" {
  description = "GitHub repository GitHub Actions deploys from, as \"owner/repo\"."
  type        = string
  default     = "arthurnacious/doctr8"
}
