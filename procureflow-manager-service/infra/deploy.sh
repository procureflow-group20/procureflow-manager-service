#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "$0")/../../procureflow-shared/infra/common.sh"
cd "$(dirname "$0")/.."

FN=manager-service

say "Packaging $FN"
npm run zip --silent

say "Creating IAM role"
ensure_lambda_role "$FN-role" infra/policy.json

say "Deploying Lambda"
deploy_lambda "$FN" lambda.zip "$FN-role" \
  "$(common_env "$FN" procureflow/manager/db)"

say "Registering API routes"
register_routes "$FN" infra/routes.txt

say "Setting up monitoring"
metric_filter "/aws/lambda/$FN" Manager403 HTTP_403
alarm procureflow-manager-403 Manager403 10

echo
echo "Manager Service deployed successfully"
echo "API: $(api_url)/api/manager/summary"
