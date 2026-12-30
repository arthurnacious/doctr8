#!/usr/bin/env bash
# Roll one ECS service back to an earlier task definition revision — by
# default, the one immediately before whatever it's currently running.
# This is the "one command to roll back to the previous release": no image
# rebuild, no migration re-run (a rollback only ever moves to a revision
# that was itself deployed and working before; see docs/DEPLOY.md's note on
# why migrations must stay backwards compatible).
#
# Usage: ecs-rollback-service.sh <backend|frontend> [revision]
#   With no revision given, rolls back one step from whatever the service
#   is running now. Pass a revision number to jump to a specific one.
# Required env: AWS_REGION, ECS_CLUSTER
set -euo pipefail

SERVICE="${1:?usage: ecs-rollback-service.sh <backend|frontend> [revision]}"
REVISION="${2:-}"
: "${AWS_REGION:?}"
: "${ECS_CLUSTER:?}"

FAMILY="${ECS_CLUSTER}-${SERVICE}"

if [[ -z "$REVISION" ]]; then
  current_arn=$(aws ecs describe-services --region "$AWS_REGION" --cluster "$ECS_CLUSTER" \
    --services "$SERVICE" --query 'services[0].taskDefinition' --output text)
  current_rev="${current_arn##*:}"
  REVISION=$((current_rev - 1))
  if (( REVISION < 1 )); then
    echo "No earlier revision exists for $FAMILY (currently at revision $current_rev)." >&2
    exit 1
  fi
  echo "No revision given: rolling $SERVICE back one step, from revision $current_rev to $REVISION."
fi

target="${FAMILY}:${REVISION}"
aws ecs describe-task-definition --region "$AWS_REGION" --task-definition "$target" >/dev/null \
  || { echo "Task definition $target does not exist (or is not ACTIVE)." >&2; exit 1; }

aws ecs update-service --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --service "$SERVICE" \
  --task-definition "$target" --force-new-deployment >/dev/null

echo "Waiting for $SERVICE to stabilize on $target..."
aws ecs wait services-stable --region "$AWS_REGION" --cluster "$ECS_CLUSTER" --services "$SERVICE"
echo "$SERVICE rolled back to $target"
