# ProcureFlow review / local fixes

Changes applied in this review:
- Manager service now loads its local `.env` on startup.
- Manager local port corrected to 3002 (gateway expects 3002).
- Manager DB secret ID corrected to `procureflow/manager/db`.
- Auth allowed origin corrected to `http://localhost:8080`.
- Manager summary response now includes manager-dashboard counters expected by the frontend.
- Manager requests endpoint accepts `ALL`, supports overdue filtering, and supplies manager list fields.
- Manager dashboard filter defaults to `PENDING_MANAGER` rather than unsupported `OPEN`.

Security:
- Local `.env` files were excluded from this ZIP because they contained private connection credentials/secrets.
- Copy each `.env.example` to `.env` and supply your own valid values/secrets before running.
- `node_modules`, `.git`, and bundled `lambda.zip` artifacts were excluded.

Verification:
- Node syntax check passed for all 49 JavaScript source files in the submitted source tree.
- This was a static/source review; end-to-end login and database workflows could not be verified in this environment because the user's database and local secrets are not available here.

## Local-run fixes (JWT / env loading / startup)
- Root cause of "JWT secret missing or shorter than 32 characters": no `JWT_SECRET` (and no `JWT_SECRET_ID`) in the auth service environment.
- `procureflow-shared/lib/config.js`: error now says which variable is missing (never prints values). Cloud (Secrets Manager) behavior unchanged.
- All four `server.js`: load `.env` from the service folder by absolute path (no dependence on the current directory).
- New `procureflow-shared/dev/{setup-local-env,start-all,stop-all,check-local}.js`, npm scripts `local:*`, and root `*.bat` launchers. See `LOCAL-SETUP.md`.
- Manager `.env.example`: added `LOCAL_EVENT_FORWARD` (finance never received forwarded requests locally without it). Added `.gitignore` for the manager service.
