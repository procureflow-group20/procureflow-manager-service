-- Least privilege inside the database: one role per service, only the tables and columns it needs.
-- The roles themselves are created (with random passwords) by setup-db.js.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM auth_svc, requests_svc, manager_svc, finance_svc;
GRANT USAGE ON SCHEMA public TO auth_svc, requests_svc, manager_svc, finance_svc;

-- ---------- auth-service (shared): accounts and login lockout
GRANT SELECT, INSERT ON users TO auth_svc;
GRANT UPDATE (failed_logins, locked_until) ON users TO auth_svc;
GRANT SELECT (id, name) ON departments TO auth_svc;

-- every service may read user names, never password hashes
GRANT SELECT (id, name, email, role, department_id) ON users TO requests_svc, manager_svc, finance_svc;
GRANT SELECT ON departments TO requests_svc, manager_svc;

-- ---------- requests-service (Youssef Ghazy): owns requests and quotes
GRANT SELECT, INSERT ON purchase_requests TO requests_svc;
GRANT UPDATE (title, description, quantity, suggested_priority, total_amount_egp,
              status, info_pending_employee, updated_at) ON purchase_requests TO requests_svc;
GRANT SELECT, INSERT, UPDATE, DELETE ON request_quotes TO requests_svc;
GRANT SELECT (id, name, status) ON vendors TO requests_svc;
GRANT SELECT ON decisions TO requests_svc;

-- ---------- manager-service (Ziad Harfoush): review columns only
GRANT SELECT ON purchase_requests, request_quotes, decisions TO manager_svc;
GRANT UPDATE (status, final_priority, manager_note, forwarded_at, overdue, info_asked_by, info_target,
              info_pending_employee, info_pending_manager, updated_at) ON purchase_requests TO manager_svc;
GRANT SELECT (id, name, status) ON vendors TO manager_svc;

-- ---------- finance-service (Ziyad Abdalla): budgets, vendors, queue, decisions
GRANT SELECT, INSERT, UPDATE ON departments, budgets, vendors TO finance_svc;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance_queue TO finance_svc;
GRANT SELECT, INSERT ON decisions TO finance_svc;              -- no UPDATE / DELETE: decisions are final
GRANT SELECT ON purchase_requests, request_quotes TO finance_svc;
GRANT UPDATE (status, approved_amount_egp, info_asked_by, info_target, info_pending_employee,
              info_pending_manager, decided_at, updated_at) ON purchase_requests TO finance_svc;

-- ---------- shared append-only tables
GRANT SELECT, INSERT ON request_messages, status_history TO requests_svc, manager_svc, finance_svc;
