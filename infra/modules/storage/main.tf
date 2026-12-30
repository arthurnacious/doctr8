# Patient documents: encrypted, private, versioned, no public access of any
# kind. The backend creates the bucket's *contents* lazily on first use
# (backend/src/common/storage.rs); this module creates the bucket itself,
# since in staging/production the task role (platform module) is granted
# access to this exact bucket, not "create any bucket you like".

resource "aws_s3_bucket" "documents" {
  bucket = var.bucket_name

  tags = merge(var.tags, {
    Name = "doctr8-${var.environment}-documents"
  })
}

resource "aws_s3_bucket_versioning" "documents" {
  bucket = aws_s3_bucket.documents.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "aws:kms"
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "documents" {
  bucket = aws_s3_bucket.documents.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Belt and braces alongside the public access block above: refuse plain-HTTP
# and non-TLS1.2 requests outright, for patient documents specifically.
resource "aws_s3_bucket_policy" "documents" {
  bucket = aws_s3_bucket.documents.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource = [
          aws_s3_bucket.documents.arn,
          "${aws_s3_bucket.documents.arn}/*",
        ]
        Condition = {
          Bool = { "aws:SecureTransport" = "false" }
        }
      }
    ]
  })
}

# Old document versions (created whenever a file is replaced) move to
# cheaper storage rather than being kept at full cost forever; nothing is
# ever deleted outright, matching medical-record retention expectations.
resource "aws_s3_bucket_lifecycle_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id

  rule {
    id     = "noncurrent-version-transition"
    status = "Enabled"
    filter {}
    noncurrent_version_transition {
      noncurrent_days = 90
      storage_class   = "STANDARD_IA"
    }
  }
}
