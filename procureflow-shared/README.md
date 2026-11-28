# ProcureFlow — Simple Procurement Requests (Group 20)

Cloud Computing and Cloud Security (26CSCN29H) group project.
Employees submit purchase requests with vendor quotes, the department manager reviews and forwards them,
and finance approves (full or reduced amount), rejects or asks for more information — never above the
department's remaining monthly budget.

| Repository | Owner | What it contains |
|---|---|---|
| **procureflow-shared** (this repo) | whole team | frontend, auth-service Lambda, shared library `lib/`, shared infrastructure, database scripts, integrated tests |
| procureflow-requests-service | Youssef Ghazy (236220) | Purchase Request Service |
| procureflow-manager-service | Ziad Harfoush (228389) | Manager Review Service |
| procureflow-finance-service | Ziyad Abdalla (225244) | Finance Approval & Budget Service |

Clone the four repositories **next to each other** (the services use `../procureflow-shared/lib` and
`../procureflow-shared/infra/common.sh`):

```
projects/
  procureflow-shared/
  procureflow-requests-service/
  procureflow-manager-service/
  procureflow-finance-service/
```

## Architecture

Browser → **S3 website** (`procureflow-web`) → **API Gateway HTTP API** (`procureflow-api`) → four **Lambda** functions
(`auth-service`, `requests-service`, `manager-service`, `finance-service`, Node.js + Express via `serverless-http`).
Data lives in **Neon Postgres** (one database role per service with table/column grants and a status-transition
trigger), plus **DynamoDB** (`fx-rate-cache`, `finance-audit-log`) and a private **S3** bucket for quote files.
Services talk to each other through **EventBridge** (`procureflow-events`); secrets are in **Secrets Manager**;
logs, metric filters and alarms are in **CloudWatch**. External API: **ExchangeRate-API** (open.er-api.com) converts
quote currencies to EGP.

## Deploy everything on Floci (Git Bash)

Prerequisites (from the Quick Installation Guide): Docker Desktop, Git Bash, Node.js 20+, AWS CLI with the `floci`
profile, and a free Neon project.

```bash
# 0. every new Git Bash window
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1

# 1. start Floci (or use the docker-compose.yml from the labs)
docker compose -f infra/floci/docker-compose.yml up -d

# 2. database + secrets (run ONCE; the Neon OWNER connection string stays in your terminal only)
cd procureflow-shared && npm install
export DATABASE_URL='postgresql://<owner>:<password>@<host>/<db>?sslmode=require'
export SEED_PASSWORD='<demo password, 10+ chars with a digit>'
npm run db:setup          # schema, 4 service roles with random passwords, grants, seed data, secrets in Floci
unset DATABASE_URL

# 3. shared infrastructure: website bucket, API Gateway, EventBridge bus, auth-service, login alarms
bash infra/setup-shared.sh

# 4. each owner deploys his own service (from his repo folder)
cd ../procureflow-requests-service && npm install && npm run deploy   # Youssef
cd ../procureflow-manager-service  && npm install && npm run deploy   # Ziad
cd ../procureflow-finance-service  && npm install && npm run deploy   # Ziyad

# 5. frontend (writes js/config.js with the API URL and uploads to S3)
cd ../procureflow-shared && bash infra/deploy-frontend.sh
bash infra/check.sh
```

Open `http://localhost:4566/procureflow-web/index.html` and log in with a demo account
(password = `SEED_PASSWORD`):

| Role | E-mail |
|---|---|
| Employee (IT) | ahmed@procureflow.test, sara@procureflow.test |
| Employee (Marketing / Operations) | omar@procureflow.test / laila@procureflow.test |
| Manager | it.manager@, marketing.manager@, ops.manager@procureflow.test |
| Finance officer | finance@procureflow.test |

Re-deploying after a code change: run `npm run deploy` again in that service (it updates the Lambda).

## Run on your PC without Lambda (fast development)

Floci still provides S3, DynamoDB, Secrets Manager and EventBridge; the four Express apps run locally.
Copy each `.env.example` to `.env`, then in four terminals run `npm run dev` (auth in `procureflow-shared/auth`,
and each service), and in a fifth: `node dev/gateway.js` → open `http://localhost:8080`.
`dev/gateway.js` plays the role of API Gateway + the S3 website. `dev/mock-fx.js` is an offline stand-in for the
exchange-rate API (tests only).

## Tests

```bash
BASE_URL=<API URL or http://localhost:8080> SEED_PASSWORD=... node tests/e2e.mjs   # 26 integration + 25 security tests
npm run postman            # regenerates tests/postman/ProcureFlow.postman_collection.json (34 requests)
k6 run -e BASE_URL=<API URL> -e PASSWORD=... tests/load-k6.js                      # load test (Lab 8)
```

`tests/e2e.mjs` writes `tests/results/integration-tests.md` and `tests/results/security-tests.md` — tables for the
final report (unauthenticated access, wrong role, invalid input, ownership/IDOR, budget race condition, brute-force
lockout, fake file upload, secret-exposure scan, database least privilege).

## Monitoring

Each Lambda logs one JSON line per event (`action`, `status`, `userId`, never passwords/tokens). Metric filters in
namespace `ProcureFlow`: `LoginFailed`, `LoginLocked`, `InvalidToken`, `Forbidden403*`, `DepartmentDenied`,
`BudgetExceeded409`, `AuditWriteFailed`, `FxApiUnavailable`, `QuoteFileRejected`; custom metric `OverdueRequests`.
Alarms: `procureflow-login-failed` (> 5 in 5 min), `procureflow-*-403` (> 10 in 5 min), `procureflow-budget-exceeded`,
`procureflow-audit-write-failed`, `procureflow-overdue-requests`.

```bash
aws logs tail /aws/lambda/auth-service --since 15m --format short
aws logs filter-log-events --log-group-name /aws/lambda/auth-service --filter-pattern '{ $.action = "LOGIN_FAILED" }'
aws logs tail /procureflow/events --since 1h          # every business event (EventBridge audit-all rule)
aws cloudwatch describe-alarms --query 'MetricAlarms[].[AlarmName,StateValue]' --output text
```

## Recovery

Everything is code, so a broken environment is rebuilt, not repaired by hand:
- **AWS resources** (Floci): `setup-shared.sh` + each service's `npm run deploy` recreate buckets, tables, Lambdas,
  routes, rules, IAM roles, metric filters and alarms. The scripts are idempotent (safe to run twice).
- **Data**: Neon keeps point-in-time history — restore a branch to a time before the mistake and point the secrets at it.
  `npm run db:setup` rebuilds an EMPTY database (schema, roles, grants, demo data). ⚠ It drops existing tables.
- **Leaked secret**: rotate it, never just delete it from Git (it stays in the history):
  `ALTER ROLE finance_svc PASSWORD '<new>'` in Neon, then
  `aws secretsmanager put-secret-value --secret-id procureflow/finance/db --secret-string '<new url>'`.
  For the JWT secret, put a new random value in `procureflow/jwt` (all sessions are logged out).
