# Integrated tests (2026-11-23T20:49:31.352Z)

| ID | Area | Scenario | Expected | Actual | Result |
|---|---|---|---|---|---|
| INT-01 | Auth | Seeded users log in and receive a JWT | 200 for every role | 200 x8 | PASS |
| INT-02 | Auth | GET /api/auth/me returns the profile from the token | 200 | 200 | PASS |
| INT-03 | Request | Employee reads the active vendor list (from Finance service) | 200, active vendors only | 200 | PASS |
| INT-04 | Request | Live exchange rate USD->EGP (external API, cached) | 200 with rateToEgp | 200 | PASS |
| INT-05 | Request | Employee submits a request with 2 quotes (USD selected) | 201, PENDING_MANAGER, total converted to EGP | 201 PENDING_MANAGER total=50000 | PASS |
| INT-06 | Request | Quote PDF uploaded to the private S3 bucket with a presigned POST | 200 form, S3 accepts file | 200 / S3 204 | PASS |
| INT-07 | Request | Owner gets a 5-minute download link for the quote | 200 with signed URL | 200 / download 200 | PASS |
| INT-08 | Request | Employee lists and searches own requests | 200 containing the new request | 200 | PASS |
| INT-09 | Manager | Manager sees the request in the department queue | 200 containing the request | 200 | PASS |
| INT-10 | Manager | Manager reads own department budget from the Finance service | 200 with remaining | 200 | PASS |
| INT-11 | Manager | Manager asks the employee a question | 200, NEEDS_INFO | 200 | PASS |
| INT-12 | Request | Resubmit without answering is refused | 400 ANSWER_REQUIRED | 400 ANSWER_REQUIRED | PASS |
| INT-13 | Request | Employee answers and resubmits -> back to the manager | 201 then 200 PENDING_MANAGER | 201 / 200 PENDING_MANAGER | PASS |
| INT-14 | Manager | Manager forwards with final priority -> RequestForwarded event -> finance queue | 200 PENDING_FINANCE, request in finance queue | 200 PENDING_FINANCE / queue URGENT | PASS |
| INT-15 | Request | Employee cannot edit after forwarding | 409 NOT_EDITABLE | 409 NOT_EDITABLE | PASS |
| INT-16 | Finance | Finance asks BOTH employee and manager for information | 200 NEEDS_INFO target BOTH | 200 | PASS |
| INT-17 | Integration | Employee answers first: request waits for the manager too | 200, still NEEDS_INFO | 200 | PASS |
| INT-18 | Integration | Manager answers: request returns to finance | 201, PENDING_FINANCE | 201 | PASS |
| INT-19 | Finance | Approve a reduced amount: budget checked and deducted in one transaction | 200 APPROVED, remaining budget reduced | 200 APPROVED, budget -49000 | PASS |
| INT-20 | Request | Employee sees APPROVED, approved amount, decision and history | 200 | 200 APPROVED, 8 history rows | PASS |
| INT-21 | Finance | Decision is in the append-only DynamoDB audit log | 200 with APPROVED entry | 200 | PASS |
| INT-22 | Finance | Dashboard counters and department budgets | 200 | 200 | PASS |
| INT-23 | Finance | Finance adds a vendor (201) and a duplicate is refused (409) | 201 then 409 | 201 / 409 | PASS |
| INT-24 | Finance | Deactivated vendor cannot be used in a new request | 200 then 422 VENDOR_INACTIVE | 200 / 422 VENDOR_INACTIVE | PASS |
| INT-25 | Request | Employee cancels a pending request | 204, CANCELLED | 204 CANCELLED | PASS |
| INT-26 | Manager | Manager rejects with a reason; missing reason is refused | 400 then 200 REJECTED | 400 / 200 REJECTED | PASS |
