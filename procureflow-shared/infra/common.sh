#!/usr/bin/env bash
# Helpers used by every deploy script (shared and per service). Source it, do not run it.
# Works in Git Bash on Windows with the "floci" AWS profile from the Quick Installation Guide:
#   export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
set -euo pipefail

export AWS_PAGER=""
export MSYS_NO_PATHCONV=1
REGION="${AWS_REGION:-us-east-1}"
ACCOUNT="${ACCOUNT:-000000000000}"            # Floci's account id
RUNTIME="${RUNTIME:-nodejs24.x}"              # same runtime as Lab 6/7
API_NAME="procureflow-api"
BUS_NAME="procureflow-events"
WEB_BUCKET="procureflow-web"
FLOCI_URL="${FLOCI_URL:-http://localhost:4566}"
WEB_ORIGIN="${WEB_ORIGIN:-http://localhost:4566}"   # the S3 website is served from this origin
SHARED_INFRA="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Git Bash on Windows: aws.exe cannot open /e/... style paths in file:// arguments, so use E:/... paths
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }
SHARED_INFRA="$(winpath "$SHARED_INFRA")"

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()  { printf '    \033[32mok\033[0m %s\n' "$*"; }

# ---------- IAM: one role per Lambda with an inline least-privilege policy
ensure_lambda_role() {   # ensure_lambda_role <role-name> <policy-file>
  local role="$1" policy_file="$2"
  if ! aws iam get-role --role-name "$role" >/dev/null 2>&1; then
    aws iam create-role --role-name "$role" \
      --assume-role-policy-document "file://$SHARED_INFRA/iam/trust-lambda.json" >/dev/null
  fi
  # replace ${ACCOUNT} / ${REGION} placeholders, then attach as an inline policy
  local rendered; rendered="$(mktemp)"
  sed -e "s/\${ACCOUNT}/$ACCOUNT/g" -e "s/\${REGION}/$REGION/g" "$policy_file" > "$rendered"
  aws iam put-role-policy --role-name "$role" --policy-name "${role}-policy" \
    --policy-document "file://$(winpath "$rendered")" >/dev/null
  rm -f "$rendered"
  ok "IAM role $role"
}

# ---------- Lambda: create the first time, update afterwards
deploy_lambda() {   # deploy_lambda <function> <zip> <role> <env-vars "A=1,B=2">
  local fn="$1" zip="$2" role="$3" env="$4"
  local role_arn="arn:aws:iam::$ACCOUNT:role/$role"
  if aws lambda get-function --function-name "$fn" >/dev/null 2>&1; then
    aws lambda update-function-code --function-name "$fn" --zip-file "fileb://$zip" >/dev/null
    aws lambda wait function-updated-v2 --function-name "$fn" 2>/dev/null || sleep 3
    aws lambda update-function-configuration --function-name "$fn" --timeout 10 --memory-size 256 \
      --environment "Variables={$env}" >/dev/null
  else
    aws lambda create-function --function-name "$fn" --runtime "$RUNTIME" --handler lambda.handler \
      --role "$role_arn" --zip-file "fileb://$zip" --timeout 10 --memory-size 256 \
      --environment "Variables={$env}" >/dev/null
    aws lambda wait function-active-v2 --function-name "$fn" 2>/dev/null || sleep 3
  fi
  # reserved concurrency protects the Neon connection limit (ignored by emulators that lack it)
  aws lambda put-function-concurrency --function-name "$fn" --reserved-concurrent-executions 10 >/dev/null 2>&1 || true
  ok "Lambda $fn"
}

# ---------- API Gateway (HTTP API) shared by all services
api_id() {
  aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text
}
api_url() { echo "http://$(api_id).execute-api.localhost.floci.io:4566"; }

# connect a Lambda to the API and register its routes (one "METHOD /path" per line in the file)
register_routes() {   # register_routes <function> <routes-file>
  local fn="$1" routes_file="$2" api integ existing
  api="$(api_id)"
  [ "$api" != "None" ] && [ -n "$api" ] || { echo "API $API_NAME not found: run procureflow-shared/infra/setup-shared.sh first"; exit 1; }
  integ="$(aws apigatewayv2 get-integrations --api-id "$api" \
    --query "Items[?IntegrationUri=='arn:aws:lambda:$REGION:$ACCOUNT:function:$fn'].IntegrationId | [0]" --output text)"
  if [ "$integ" = "None" ] || [ -z "$integ" ]; then
    integ="$(aws apigatewayv2 create-integration --api-id "$api" --integration-type AWS_PROXY \
      --payload-format-version 2.0 --integration-uri "arn:aws:lambda:$REGION:$ACCOUNT:function:$fn" \
      --query IntegrationId --output text)"
  fi
  existing="$(aws apigatewayv2 get-routes --api-id "$api" --query 'Items[].RouteKey' --output text | tr '\t' '\n')"
  while IFS= read -r route || [ -n "$route" ]; do
    route="${route%$'\r'}"
    [ -z "$route" ] || [[ "$route" == \#* ]] && continue
    if ! grep -qxF "$route" <<<"$existing"; then
      aws apigatewayv2 create-route --api-id "$api" --route-key "$route" --target "integrations/$integ" >/dev/null
    fi
  done < "$routes_file"
  aws lambda add-permission --function-name "$fn" --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$api/*" >/dev/null 2>&1 || true
  ok "routes of $fn registered on $API_NAME ($(grep -cv '^\s*\(#\|$\)' "$routes_file") routes)"
}

# ---------- CloudWatch: log group, metric filter on a JSON field, alarm
ensure_log_group() { aws logs create-log-group --log-group-name "$1" >/dev/null 2>&1 || true; }

metric_filter() {   # metric_filter <log-group> <metric-name> <action-value>
  ensure_log_group "$1"
  aws logs put-metric-filter --log-group-name "$1" --filter-name "$2" \
    --filter-pattern "{ \$.action = \"$3\" }" \
    --metric-transformations "metricName=$2,metricNamespace=ProcureFlow,metricValue=1,defaultValue=0" >/dev/null
  ok "metric filter $2 on $1"
}

alarm() {   # alarm <name> <metric> <threshold-in-5-min>
  aws cloudwatch put-metric-alarm --alarm-name "$1" --namespace ProcureFlow --metric-name "$2" \
    --statistic Sum --period 300 --evaluation-periods 1 --threshold "$3" \
    --comparison-operator GreaterThanThreshold --treat-missing-data notBreaching >/dev/null
  ok "alarm $1 ($2 > $3 in 5 min)"
}

# ---------- EventBridge rule -> Lambda target
rule_to_lambda() {   # rule_to_lambda <rule> <bus|default> <pattern-json|""> <schedule|""> <function>
  local rule="$1" bus="$2" pattern="$3" schedule="$4" fn="$5"
  if [ -n "$schedule" ]; then
    aws events put-rule --name "$rule" --event-bus-name "$bus" --schedule-expression "$schedule" >/dev/null
  else
    aws events put-rule --name "$rule" --event-bus-name "$bus" --event-pattern "$pattern" >/dev/null
  fi
  aws events put-targets --rule "$rule" --event-bus-name "$bus" \
    --targets "Id=${fn},Arn=arn:aws:lambda:$REGION:$ACCOUNT:function:$fn" >/dev/null
  local src="arn:aws:events:$REGION:$ACCOUNT:rule/$rule"
  [ "$bus" != "default" ] && src="arn:aws:events:$REGION:$ACCOUNT:rule/$bus/$rule"
  aws lambda add-permission --function-name "$fn" --statement-id "events-$rule" \
    --action lambda:InvokeFunction --principal events.amazonaws.com --source-arn "$src" >/dev/null 2>&1 || true
  ok "EventBridge rule $rule -> $fn"
}

# common Lambda environment (no secret values: only secret NAMES)
common_env() {   # common_env <service-name> <db-secret-id>
  echo "SERVICE_NAME=$1,NODE_ENV=production,DB_SECRET_ID=$2,JWT_SECRET_ID=procureflow/jwt,EVENT_BUS=$BUS_NAME,ALLOWED_ORIGINS=$WEB_ORIGIN,DB_POOL_MAX=2"
}
