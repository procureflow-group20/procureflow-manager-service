# auth-service (shared — whole team)

Registration (Youssef Ghazy), login with failed-login lockout (Ziad Harfoush), JWT middleware in `../lib/auth.js`
(Ziyad Abdalla). Routes: `GET /api/auth/departments`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`.
Passwords: bcrypt (cost 10), ≥ 10 characters with a letter and a digit. Lockout: 5 failures → 15 minutes, stored in the
database (works across Lambda instances and cold starts). JWT: HS256, issuer `procureflow`, 30 minutes, secret from
Secrets Manager `procureflow/jwt`. Deployed by `../infra/setup-shared.sh`.
