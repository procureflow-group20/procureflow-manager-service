#!/usr/bin/env bash
# Quick health check of everything that was deployed.
source "$(dirname "$0")/common.sh"
URL="$(api_url)"
echo "API: $URL"
for svc in auth requests manager finance; do
  printf '  %-9s ' "$svc"; curl -s -m 15 "$URL/api/$svc/health" || echo "no answer"; echo
done
echo "Lambdas:";  aws lambda list-functions --query 'Functions[].FunctionName' --output text
echo "Routes:";   aws apigatewayv2 get-routes --api-id "$(api_id)" --query 'length(Items)' --output text
echo "Rules:";    aws events list-rules --event-bus-name "$BUS_NAME" --query 'Rules[].Name' --output text; aws events list-rules --query 'Rules[].Name' --output text
echo "Tables:";   aws dynamodb list-tables --query TableNames --output text
echo "Buckets:";  aws s3 ls
echo "Alarms:";   aws cloudwatch describe-alarms --query 'MetricAlarms[].[AlarmName,StateValue]' --output text
echo "Website: $FLOCI_URL/$WEB_BUCKET/index.html"
