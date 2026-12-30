variable "environment" {
  description = "Short environment name (staging, production), used in tags and names."
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC."
  type        = string
  default     = "10.0.0.0/16"
}

variable "availability_zones" {
  description = "AZs to spread subnets across. af-south-1 has af-south-1a/b/c."
  type        = list(string)
}

variable "single_nat_gateway" {
  description = "true: one NAT gateway shared by every private subnet (cheap, a single point of failure). false: one per AZ (resilient, costs more). Staging uses true; production uses false."
  type        = bool
  default     = true
}

variable "tags" {
  type    = map(string)
  default = {}
}
