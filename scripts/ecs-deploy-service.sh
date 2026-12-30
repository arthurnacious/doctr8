#!/usr/bin/env bash
# Deploy a new image to one ECS Fargate service: register a new task
# definition revision (same family, only the named container's image
# changes), point the service at it, and wait for it to stabilize.
#
# Usage: ecs-deploy-service.sh <backend|frontend>
# Required env: AWS_REGION, ECS_CLUSTER (doctr8-<environment>), IMAGE_URI
set -euo pipefail

SERVICE="${1:?usage: ecs-deploy-service.sh <backend|frontend>}"
: "${AWS_REGION:?}"
: "${ECS_CLUSTER:?}"
: "${IMAGE_URI:?}"

FAMILY="${ECS_CLUSTER}-${SERVICE}"

current=$(aws ecs describe-task-definition --region "$AWS_REGION" --task-definition "$FAMILY" --query 'taskDefinition')

new_def=$(echo "$current" | jq --arg image "$IMAGE_URI" --arg name "$SERVICE" '
  .containerDefinitions = [.containerDefinitions[] | if .name == $name then .image = $image else . end]
  | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities, .registeredAt, .registeredBy)
')

new_arn=$(aws ecs register-task-definition --region "$AWS_REGION" --cli-input-json "$new_def" \
  --query 'taskDefinition.taskDefinitionArn' --output text)
echo "Registered $new_arn"

aws ecs update-service --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --service "$SERVICE" \
  --task-definition "$new_arn" --force-new-deployment >/dev/null

echo "Waiting for $SERVICE to stabilize..."
aws ecs wait services-stable --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --services "$SERVICE"
echo "$SERVICE is stable on $new_arn"
