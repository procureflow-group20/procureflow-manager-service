# Security tests (2026-11-23T20:49:31.352Z)

| ID | Area | Scenario | Expected | Actual | Result |
|---|---|---|---|---|---|
| SEC-01 | Unauthenticated | No token on a protected route | 401 | 401 UNAUTHENTICATED | PASS |
| SEC-02 | Unauthenticated | Tampered JWT (role changed to FINANCE, old signature) | 401 | 401 INVALID_TOKEN | PASS |
| SEC-03 | Unauthenticated | Unsigned JWT with alg "none" | 401 | 401 INVALID_TOKEN | PASS |
| SEC-04 | Unauthorized role | Employee calls the finance approve endpoint | 403 | 403 FORBIDDEN | PASS |
| SEC-05 | Unauthorized role | Employee calls the manager queue | 403 | 403 FORBIDDEN | PASS |
| SEC-06 | Unauthorized role | Manager calls the finance pending queue | 403 | 403 FORBIDDEN | PASS |
| SEC-07 | Unauthorized role | Employee tries to add a vendor | 403 | 403 FORBIDDEN | PASS |
| SEC-08 | Ownership | Employee opens another employee's request by changing the id (IDOR) | 403 | 403 FORBIDDEN | PASS |
| SEC-09 | Ownership | Manager of Marketing opens an IT request | 403 | 403 FORBIDDEN | PASS |
| SEC-10 | Ownership | Manager of Marketing reads the IT department budget | 403 | 403 FORBIDDEN | PASS |
| SEC-11 | Ownership | Employee of another department downloads someone else's quote file | 403 | 403 FORBIDDEN | PASS |
| SEC-12 | Invalid input | Negative amount, missing title, two selected quotes | 400 with details | 400 VALIDATION_ERROR | PASS |
| SEC-13 | Invalid input | Malformed JSON, invalid id and a 200 KB body | 400 / 400 / 413 | 400 / 400 / 413 | PASS |
| SEC-14 | Invalid input | SQL injection text in the search box | 200, no rows, no error | 200 | PASS |
| SEC-15 | Invalid input | Expired quote and unsupported currency | 422 / 400 | 422 / 400 | PASS |
| SEC-16 | Business rule | Approve more than requested | 400 AMOUNT_ABOVE_REQUESTED | 400 AMOUNT_ABOVE_REQUESTED | PASS |
| SEC-17 | Business rule | Two approvals at the same moment exceed the budget (120,000 EGP, 2 x 70,000) | one 200, one 409 BUDGET_EXCEEDED | 200 + 409 BUDGET_EXCEEDED | PASS |
| SEC-18 | Business rule | Deciding an already decided request | 409 WRONG_STATUS | 409 WRONG_STATUS | PASS |
| SEC-19 | Invalid input | Fake PDF (text file renamed) is blocked before download | 422 FILE_REJECTED | 422 FILE_REJECTED | PASS |
| SEC-20 | Auth | Registration ignores an injected role (privilege escalation attempt) | 201, role EMPLOYEE | 201 | PASS |
| SEC-21 | Auth | Wrong e-mail and wrong password give the same answer (no user enumeration) | identical 401 | 401 "Invalid e-mail or password" / 401 | PASS |
| SEC-22 | Auth | Brute force: 5 wrong passwords lock the account, even the right password is refused | 401 x5 then 423 | 401,401,401,401,401 then 423 | PASS |
| SEC-23 | Hardening | Security headers on API responses; unknown route gives 404 without stack trace | nosniff, DENY, 404 JSON | headers ok / 404 | PASS |
| SEC-24 | Secret exposure | Repository scan: no passwords, keys, tokens or connection strings committed | 0 findings | 0 findings | PASS |
| SEC-25 | Least privilege | Database roles: requests_svc cannot set amounts or cancel an approved request, finance_svc cannot delete decisions, manager_svc cannot read password hashes | permission denied / trigger blocks | permission denied / trigger blocked / permission denied / permission denied | PASS |
