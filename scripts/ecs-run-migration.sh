#!/usr/bin/env bash
# Run database migrations as a one-off ECS task, using the same image about
# to be deployed to the backend service, and fail loudly if they don't apply
# cleanly. Always run this before deploying the new backend/frontend image
# (see docs/DEPLOY.md and .github/workflows/deploy.yml).
#
# Usage: ecs-run-migration.sh
# Required env: AWS_REGION, ECS_CLUSTER, IMAGE_URI, PRIVATE_SUBNET_IDS
#               (comma-separated, no spaces), ECS_TASKS_SECURITY_GROUP_ID
set -euo pipefail

: "${AWS_REGION:?}"
: "${ECS_CLUSTER:?}"
: "${IMAGE_URI:?}"
: "${PRIVATE_SUBNET_IDS:?comma-separated private subnet ids, e.g. subnet-aaa,subnet-bbb}"
: "${ECS_TASKS_SECURITY_GROUP_ID:?}"

FAMILY="${ECS_CLUSTER}-migrate"

current=$(aws ecs describe-task-definition --region "$AWS_REGION" --task-definition "$FAMILY" --query 'taskDefinition')

new_def=$(echo "$current" | jq --arg image "$IMAGE_URI" '
  .containerDefinitions = [.containerDefinitions[] | if .name == "migrate" then .image = $image else . end]
  | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities, .registeredAt, .registeredBy)
')

new_arn=$(aws ecs register-task-definition --region "$AWS_REGION" --cli-input-json "$new_def" \
  --query 'taskDefinition.taskDefinitionArn' --output text)
echo "Running migration task on $new_arn"

task_arn=$(aws ecs run-task --region "$AWS_REGION" --cluster "$ECS_CLUSTER" \
  --launch-type FARGATE --task-definition "$new_arn" \
  --network-configuration "awsvpcConfiguration={subnets=[${PRIVATE_SUBNET_IDS}],securityGroups=[${ECS_TASKS_SECURITY_GROUP_ID}],assignPublicIp=DISABLED}" \
  --query 'tasks[0].taskArn' --output text)

echo "Waiting for migration task to finish: $task_arn"
aws ecs wait tasks-stopped --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --tasks "$task_arn"

exit_code=$(aws ecs describe-tasks --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --tasks "$task_arn" \
  --query 'tasks[0].containers[0].exitCode' --output text)

if [[ "$exit_code" != "0" ]]; then
  echo "Migration task failed (exit code $exit_code)." >&2
  echo "Check CloudWatch Logs group /doctr8/<environment>/backend, stream prefix 'migrate'." >&2
  exit 1
fi
echo "Migration applied successfully."
