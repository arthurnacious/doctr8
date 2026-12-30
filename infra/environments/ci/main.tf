# Account-wide resources CI/CD needs, created once — not per-environment,
# because an AWS account can only have one GitHub OIDC identity provider,
# and the backend/frontend images are built once and promoted (the same
# image that passed staging is the one deployed to production), so one
# shared ECR repository per app serves both environments.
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
      Project   = "doctr8"
      Component = "ci"
      ManagedBy = "terraform"
    }
  }
}

variable "aws_account_id" {
  description = "AWS account id, used to scope the deploy role's iam:PassRole to this account's own ECS roles."
  type        = string
}

# --- ECR ------------------------------------------------------------------

resource "aws_ecr_repository" "backend" {
  name                 = "doctr8-backend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_repository" "frontend" {
  name                 = "doctr8-frontend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

# Keep the last 20 tagged images (git-SHA tags accumulate forever
# otherwise); untagged images (superseded manifests) expire in 7 days.
resource "aws_ecr_lifecycle_policy" "backend" {
  repository = aws_ecr_repository.backend.name
  policy     = local.lifecycle_policy
}

resource "aws_ecr_lifecycle_policy" "frontend" {
  repository = aws_ecr_repository.frontend.name
  policy     = local.lifecycle_policy
}

locals {
  lifecycle_policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Expire untagged images after 7 days"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 7
        }
        action = { type = "expire" }
      },
      {
        rulePriority = 2
        description  = "Keep only the last 20 tagged images"
        selection = {
          tagStatus     = "tagged"
          tagPrefixList = ["staging-", "sha-"]
          countType     = "imageCountMoreThan"
          countNumber   = 20
        }
        action = { type = "expire" }
      }
    ]
  })
}

# --- GitHub Actions OIDC: lets CI assume an AWS role with no long-lived ---
# --- access keys stored as GitHub secrets. -------------------------------

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
  # AWS validates GitHub's OIDC tokens by audience, not by this thumbprint
  # (GitHub's signing certificate has rotated since this value was the only
  # check); it's still a required argument. See AWS's own guidance:
  # https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc_verify-thumbprint.html
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

data "aws_iam_policy_document" "github_actions_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    # Any ref (branch or tag) of this one repository — deploy-to-staging
    # and deploy-to-production are both gated by which *workflow* runs
    # (push to main vs. a published release), not by this trust policy.
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:*"]
    }
  }
}

resource "aws_iam_role" "github_actions_deploy" {
  name               = "doctr8-github-actions-deploy"
  assume_role_policy = data.aws_iam_policy_document.github_actions_assume.json
}

data "aws_iam_policy_document" "github_actions_deploy" {
  statement {
    sid       = "EcrAuth"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "EcrPush"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:PutImage",
      "ecr:InitiateLayerUpload",
      "ecr:UploadLayerPart",
      "ecr:CompleteLayerUpload",
      "ecr:BatchGetImage",
      "ecr:DescribeImages",
    ]
    resources = [aws_ecr_repository.backend.arn, aws_ecr_repository.frontend.arn]
  }

  statement {
    sid    = "EcsDeploy"
    effect = "Allow"
    actions = [
      "ecs:DescribeTaskDefinition",
      "ecs:RegisterTaskDefinition",
      "ecs:DescribeServices",
      "ecs:UpdateService",
      "ecs:RunTask",
      "ecs:DescribeTasks",
      "ecs:StopTask",
    ]
    # RegisterTaskDefinition/RunTask/UpdateService don't take a resource-level
    # ARN condition finely enough to scope below "all of this account's ECS",
    # so this is scoped by naming convention instead (every doctr8 cluster/
    # family is named "doctr8-<environment>*") via the deploy scripts always
    # passing an explicit --cluster/--task-definition, not by this policy.
    resources = ["*"]
  }

  # ECS needs to hand the task its execution/task roles when RunTask or
  # RegisterTaskDefinition is called from outside the console; scoped to
  # just this project's own ECS roles, not every role in the account.
  statement {
    sid     = "PassEcsRoles"
    effect  = "Allow"
    actions = ["iam:PassRole"]
    resources = [
      "arn:aws:iam::${var.aws_account_id}:role/doctr8-*-execution",
      "arn:aws:iam::${var.aws_account_id}:role/doctr8-*-task",
    ]
  }
}

resource "aws_iam_role_policy" "github_actions_deploy" {
  name   = "deploy"
  role   = aws_iam_role.github_actions_deploy.id
  policy = data.aws_iam_policy_document.github_actions_deploy.json
}
