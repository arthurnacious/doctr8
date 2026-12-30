# Deploying doctr8

Everything in `infra/`, `.github/workflows/`, `scripts/` and the two
Dockerfiles is written and tested locally (see `docs/DECISIONS.md` for what
was actually run and verified, and what wasn't). Nothing in this repository
creates real AWS resources on its own — `terraform apply`/`tofu apply` has
never been run against a real account, and never will be from CI either
without you reviewing a plan first. This document is what you need to do
yourself, and in what order.

## What you need to create

1. **An AWS account**, with billing set up. All infrastructure in this repo
   targets `af-south-1` (Cape Town), so patient data stays in South Africa.
2. **A domain** you control (e.g. `doctr8.example`), or two subdomains if
   you'd rather point DNS at an existing domain:
   - `staging.doctr8.example`
   - `app.doctr8.example` (or whatever you want production's name to be)
3. **DNS**: either delegate the domain to Route 53 (simplest — Terraform
   can then create records and validate the ACM certificate for you), or
   keep DNS elsewhere and point CNAME/A records at the ALB yourself
   (`terraform output alb_dns_name` after applying each environment).
4. **A Sentry account** (sentry.io, or a self-hosted instance) — optional.
   Everything works with it unset; you just get no error tracking.
5. **A GitHub repository** this code is pushed to (it already is), with
   permission to configure repository secrets, variables and environments.

## Order of operations

### 1. Bootstrap Terraform state (once, manually, not via Terraform itself)

Every environment's `backend.tf` has a commented-out S3 backend block. Before
using it, create the bucket and lock table it points at:

```bash
aws s3api create-bucket --bucket doctr8-terraform-state --region af-south-1 \
  --create-bucket-configuration LocationConstraint=af-south-1
aws s3api put-bucket-versioning --bucket doctr8-terraform-state \
  --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket doctr8-terraform-state \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'

aws dynamodb create-table --table-name doctr8-terraform-locks \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST --region af-south-1
```

Then uncomment the `backend "s3" { ... }` block in each of
`infra/environments/{ci,staging,production}/backend.tf` and run
`terraform init -migrate-state` in each directory (or skip this and keep
state local — fine for one person working on it, riskier once more than one
person touches it).

### 2. Account-wide CI resources (`infra/environments/ci`)

```bash
cd infra/environments/ci
cp terraform.tfvars.example terraform.tfvars   # fill in your AWS account id
terraform init
terraform plan      # review it
terraform apply
```

This creates: the two ECR repositories (`doctr8-backend`, `doctr8-frontend`),
the GitHub OIDC identity provider, and the `doctr8-github-actions-deploy`
IAM role CI assumes (no long-lived AWS keys in GitHub at all). Note its
output, `github_actions_role_arn` — you'll need it in step 5.

### 3. Staging infrastructure

```bash
cd infra/environments/staging
cp terraform.tfvars.example terraform.tfvars   # domain_name, aws_account_id, etc.
terraform init
terraform plan
terraform apply
```

If you left `route53_zone_id` unset, `terraform output
acm_domain_validation_options` tells you which CNAME to create at your DNS
provider to validate the certificate — do that before the ALB's HTTPS
listener will work. Note `alb_dns_name` and point `staging.doctr8.example`
at it (CNAME/ALIAS), unless Terraform already did this for you via Route 53.

### 4. Production infrastructure

Same as staging, in `infra/environments/production` — review the plan
carefully here; `multi_az`, `deletion_protection` and the larger instance
class are all on by default for this environment.

### 5. GitHub repository configuration

**Environments** (Settings → Environments): create `staging` and
`production`. On **production**, add a required-reviewers protection rule
— this is what actually gates production deploys on manual approval; it
can't be expressed in the workflow YAML itself.

**Secrets**, per environment:

| Secret | Value |
|---|---|
| `AWS_DEPLOY_ROLE_ARN` | `github_actions_role_arn` from step 2 |
| `SMOKE_TEST_EMAIL` / `SMOKE_TEST_PASSWORD` | credentials of a dedicated, non-patient demo account in that environment (register one via `POST /users` once the stack is up) |

**Variables**, per environment:

| Variable | Value |
|---|---|
| `AWS_REGION` | `af-south-1` |
| `ECS_CLUSTER` | `doctr8-staging` or `doctr8-production` |
| `PRIVATE_SUBNET_IDS` | comma-separated, from `terraform output` in the `network` module (no spaces) |
| `ECS_TASKS_SECURITY_GROUP_ID` | from the `network` module's output |
| `STAGING_BASE_URL` (staging only) / `PRODUCTION_BASE_URL` (production only) | `https://staging.doctr8.example` / `https://app.doctr8.example` |
| `ECR_REGISTRY` (production only) | `<account-id>.dkr.ecr.af-south-1.amazonaws.com` — `deploy-production.yml` builds the image URI from this plus the resolved commit SHA |

### 6. Real secrets into Secrets Manager

The `secrets` module creates `doctr8/<environment>/app` with placeholder
values Terraform will never overwrite (`lifecycle { ignore_changes =
[secret_string] }`). Set the real ones:

```bash
aws secretsmanager put-secret-value --secret-id doctr8/staging/app \
  --secret-string '{"JWT_SECRET":"'"$(openssl rand -base64 48)"'","JWT_SECRET_PREVIOUS":""}'
```

Repeat for `doctr8/production/app`. See `docs/CONFIG.md` for what each
variable is for, and `docs/DECISIONS.md` for the JWT rotation procedure.

### 7. First deploy

Merge a commit to `main` — `deploy-staging.yml` runs automatically once CI
passes: builds and pushes both images, runs migrations, updates the ECS
services, and smoke tests. Check it actually came up:
`https://staging.doctr8.example/health`.

For production: `gh release create v0.1.0 --generate-notes` (or create one
in the GitHub UI) against the commit you want. `deploy-production.yml`
resolves that tag to its commit, confirms the matching image was really
built by the staging pipeline, waits for your manual approval on the
`production` environment, then migrates and deploys.

### 8. Sentry (optional)

Create a project (one for the backend, one for the frontend, or share one —
your call), then set `SENTRY_DSN` and `VITE_SENTRY_DSN` in each
environment's Secrets Manager secret (`doctr8/<environment>/app`) the same
way as step 6. No code change needed; both are read at startup/build time.

### 9. Alerts

`terraform output alerts_topic_arn` gives you the SNS topic uptime/health
alarms publish to. If you set `alert_email` in `terraform.tfvars`, confirm
the subscription email AWS sends you — alarms are silent until you do.

## Expected monthly costs

See `docs/DECISIONS.md`'s Stage 3 entry for the full breakdown. Rough
totals, af-south-1, on-demand pricing:

- **Staging:** ~$130/month (single NAT gateway, `db.t4g.micro` single-AZ,
  one Fargate task per service).
- **Production:** ~$300/month (one NAT gateway per AZ, `db.t4g.small`
  Multi-AZ, two Fargate tasks per service).

Not included: Route 53 hosted zone (~$0.50/month plus query volume, only if
you delegate DNS to AWS), Sentry (free tier covers modest volume; paid
tiers start around $26/month), and anything you decide to add for the
outside-in WebSocket/uptime probe noted below.

## Deliberately deferred

- **MinIO/S3 wiring was never verified against a real network** — this
  sandbox blocks `quay.io` and `docker.io/minio`, so the documents feature
  of the local compose stack couldn't be pulled and tested end to end here.
  Confirm it once this runs somewhere with normal internet access; nothing
  about the configuration itself is untested (the S3 client code and its
  tests are unaffected either way).
- **A true outside-in WebSocket/uptime probe** (confirming the API is
  reachable from the public internet, not just that ECS considers the
  containers healthy) would need a Route 53 health check or a CloudWatch
  Synthetics canary — both publish metrics to `us-east-1` regardless of
  this stack's own region, which means a second provider alias and a
  second region's worth of resources just for this. Reasonable to add
  later if you want a stronger guarantee than the ALB target-group health
  alarms already in place.
- **Server-side-rendered frontend error capture.** TanStack Start's server
  entry is generated by its own Vite plugin rather than owned application
  code, so only browser-side Sentry capture (`@sentry/react`) was wired up.
