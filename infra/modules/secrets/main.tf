# Creates the secret *container* only. Terraform never writes a real secret
# value into its own state or plan output — that would defeat the point of
# using Secrets Manager at all. A placeholder JSON value is written once so
# the secret exists (an aws_secretsmanager_secret with no version can't be
# referenced by an ECS task definition), and `ignore_changes` on
# `secret_string` means Terraform never fights you, or overwrites your real
# values, on a later apply. See docs/DEPLOY.md for the one-time
# `aws secretsmanager put-secret-value` commands that put real values in.
resource "aws_secretsmanager_secret" "app" {
  name                    = "doctr8/${var.environment}/app"
  description             = "doctr8 ${var.environment}: JWT_SECRET, JWT_SECRET_PREVIOUS, FIELD_ENCRYPTION_KEY and anything else backend/.env.example marks as a secret. Keys match the env var names exactly; the ECS task definition (platform module) maps each one in."
  recovery_window_in_days = 7

  tags = var.tags
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({
    JWT_SECRET           = "REPLACE_ME"
    FIELD_ENCRYPTION_KEY = "REPLACE_ME"
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}
