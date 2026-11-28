# Running ProcureFlow on your Windows PC (step by step)

Keep the four project folders next to each other, as they are in this ZIP:

```
ProcureFlow\
  start-local.bat   stop-local.bat   check-local.bat   setup-local.bat
  procureflow-shared\   procureflow-requests-service\   procureflow-manager-service\   procureflow-finance-service\
```

## One-time preparation
1. Install **Node.js 18 or newer** (LTS) from https://nodejs.org. Check: open Command Prompt, run `node -v`.
2. Your database connection (`DATABASE_URL=postgresql://...`) must already be in at least one service `.env`
   (for example `procureflow-shared\auth\.env`). The setup step copies it to the other services.
   Never share or paste that line anywhere.

## Start (easy way)
Double-click **`start-local.bat`**. It will, in order:
1. create/repair all four `.env` files (one shared `JWT_SECRET` is generated automatically; nothing secret is printed),
2. run `npm install` in any folder that has no `node_modules` yet (needs internet, first run only),
3. start auth (3000), requests (3001), manager (3002), finance (3003) and the website/gateway (8080),
4. print a health check. When you see "All services are running", open **http://localhost:8080**.

Leave that window open. Press **Ctrl+C** in it to stop everything.

## Start (manual way, same result)
```
cd "C:\Users\DELL\Downloads\New folder\procureflow-shared"
npm install
npm run local:setup
npm run local:start
```

## Check / stop
- `check-local.bat` (or `npm run local:check`): website + 4 service health checks.
  Optional login test: in Command Prompt run `set PF_PASSWORD=<your demo password>` and then `check-local.bat`.
- `stop-local.bat` (or `npm run local:stop`): stops any node process on ports 3000-3003 and 8080.

## Log in
Open http://localhost:8080 and use e.g. `it.manager@procureflow.test` with the demo password chosen as `SEED_PASSWORD`
when the database was created. Five wrong passwords lock an account for 15 minutes.

## What needs Floci (optional)
Login, requests, manager and finance dashboards need only the database. These extras need the local AWS emulator
**Floci** (Docker, port 4566): quote-file upload/download, the finance **audit trail**, and the exchange-rate cache
(rates still work without it: they are fetched live, so you need internet). See `procureflow-shared\README.md`.

## Troubleshooting
| Message | Meaning / fix |
|---|---|
| `Port 3000 is already in use` | an old window is still running: double-click `stop-local.bat` |
| `JWT secret missing...` | run `setup-local.bat`; all four services must share the same `JWT_SECRET` |
| 502 / `BAD_GATEWAY` | gateway is up but that service is not: read its `[name]` lines in the start window |
| `permission denied for table ...` | that service's `DATABASE_URL` uses the wrong database user. Use one URL per service (`npm run db:setup -- --local-env` writes `infra\db\.service-urls.env`; setup-local then picks them up) |
| `Cannot find module 'procureflow-lib'` | run `npm install` inside that service folder |
