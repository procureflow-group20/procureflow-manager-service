#!/usr/bin/env bash
# Shared infrastructure on Floci (run ONCE, from the procureflow-shared folder, after setup-db.js):
#   S3 website bucket, API Gateway, EventBridge bus + audit rule, auth-service Lambda, auth alarms.
#   bash infra/setup-shared.sh
source "$(dirname "$0")/common.sh"
cd "$SHARED_INFRA/.."

say "1/5 S3 website bucket $WEB_BUCKET"
aws s3 mb "s3://$WEB_BUCKET" >/dev/null 2>&1 || true
# aws s3api put-bucket-policy --bucket "$WEB_BUCKET" --policy "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"PublicReadWebsiteFiles\",\"Effect\":\"Allow\",\"Principal\":\"*\",\"Action\":\"s3:GetObject\",\"Resource\":\"arn:aws:s3:::$WEB_BUCKET/*\"}]}" >/dev/null
ok "bucket $WEB_BUCKET (public read of website files only)"

say "2/5 API Gateway $API_NAME"
if [ "$(api_id)" = "None" ] || [ -z "$(api_id)" ]; then
  aws apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP >/dev/null
fi
API_ID="$(api_id)"
aws apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy \
  --default-route-settings ThrottlingBurstLimit=40,ThrottlingRateLimit=20 >/dev/null 2>&1 || \
aws apigatewayv2 update-stage --api-id "$API_ID" --stage-name '$default' \
  --default-route-settings ThrottlingBurstLimit=40,ThrottlingRateLimit=20 >/dev/null 2>&1 || true
ok "API $API_ID  ->  $(api_url)"

say "3/5 EventBridge bus $BUS_NAME + audit-all rule"
aws events create-event-bus --name "$BUS_NAME" >/dev/null 2>&1 || true
ensure_log_group /procureflow/events
aws events put-rule --name audit-all --event-bus-name "$BUS_NAME" \
  --event-pattern '{"source":["procureflow.requests","procureflow.manager","procureflow.finance"]}' >/dev/null
aws events put-targets --rule audit-all --event-bus-name "$BUS_NAME" \
  --targets "Id=events-log,Arn=arn:aws:logs:$REGION:$ACCOUNT:log-group:/procureflow/events" >/dev/null
ok "every business event is copied to CloudWatch Logs /procureflow/events"

say "4/5 auth-service Lambda (shared)"
(cd auth && npm run zip --silent >/dev/null)
ensure_lambda_role auth-service-role infra/iam/auth-service-policy.json
deploy_lambda auth-service auth/lambda.zip auth-service-role "$(common_env auth-service procureflow/auth/db)"
register_routes auth-service auth/routes.txt

say "5/5 monitoring for login security"
metric_filter /aws/lambda/auth-service LoginFailed LOGIN_FAILED
metric_filter /aws/lambda/auth-service LoginLocked LOGIN_LOCKED
metric_filter /aws/lambda/auth-service InvalidToken AUTH_INVALID_TOKEN
alarm procureflow-login-failed LoginFailed 5

echo
echo "Shared infrastructure ready. API URL: $(api_url)"
echo "Next: each owner runs 'npm run deploy' in his service repo, then: bash infra/deploy-frontend.sh"
