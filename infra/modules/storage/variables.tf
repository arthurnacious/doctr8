variable "environment" {
  type = string
}

variable "bucket_name" {
  description = "Must be globally unique; include an account-specific suffix."
  type        = string
}

variable "tags" {
  type    = map(string)
  default = {}
}
