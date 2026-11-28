-- ProcureFlow database schema (Neon Postgres). Run once with the Neon OWNER role:
--   node infra/db/setup-db.js      (runs this file, grants.sql, creates service roles and seed data)
-- Safe to run again: it drops and recreates everything (development data only).

DROP TABLE IF EXISTS decisions, finance_queue, status_history, request_messages, request_quotes,
  purchase_requests, budgets, vendors, users, departments CASCADE;
DROP FUNCTION IF EXISTS enforce_status_transition() CASCADE;

CREATE TABLE departments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL UNIQUE CHECK (length(name) BETWEEN 2 AND 80),
  cost_center        text NOT NULL CHECK (length(cost_center) BETWEEN 2 AND 20),
  manager_id         uuid,
  monthly_allocation numeric(14,2) NOT NULL CHECK (monthly_allocation >= 0),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('EMPLOYEE', 'MANAGER', 'FINANCE')),
  department_id uuid NOT NULL REFERENCES departments(id),
  failed_logins int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE departments ADD CONSTRAINT departments_manager_fk FOREIGN KEY (manager_id) REFERENCES users(id);

-- One row per department per month. spent can never go above allocated (checked by the database too).
CREATE TABLE budgets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES departments(id),
  period        char(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  allocated     numeric(14,2) NOT NULL CHECK (allocated >= 0),
  spent         numeric(14,2) NOT NULL DEFAULT 0 CHECK (spent >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id, period),
  CONSTRAINT budget_not_overspent CHECK (spent <= allocated)
);

CREATE TABLE vendors (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  contact_email text,
  phone         text,
  status        text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX vendors_name_unique ON vendors (lower(name));

CREATE TABLE purchase_requests (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id          uuid NOT NULL REFERENCES users(id),
  department_id         uuid NOT NULL REFERENCES departments(id),
  title                 text NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  description           text NOT NULL CHECK (length(description) <= 2000),
  quantity              int NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  suggested_priority    text NOT NULL CHECK (suggested_priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  final_priority        text CHECK (final_priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  total_amount_egp      numeric(14,2) NOT NULL CHECK (total_amount_egp > 0),
  approved_amount_egp   numeric(14,2) CHECK (approved_amount_egp > 0 AND approved_amount_egp <= total_amount_egp),
  status                text NOT NULL DEFAULT 'PENDING_MANAGER'
                        CHECK (status IN ('PENDING_MANAGER', 'PENDING_FINANCE', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'CANCELLED')),
  info_asked_by         text CHECK (info_asked_by IN ('MANAGER', 'FINANCE')),
  info_target           text CHECK (info_target IN ('EMPLOYEE', 'MANAGER', 'BOTH')),
  info_pending_employee boolean NOT NULL DEFAULT false,
  info_pending_manager  boolean NOT NULL DEFAULT false,
  manager_note          text CHECK (length(manager_note) <= 500),
  overdue               boolean NOT NULL DEFAULT false,
  forwarded_at          timestamptz,
  decided_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pr_requester_idx ON purchase_requests (requester_id, created_at DESC);
CREATE INDEX pr_department_status_idx ON purchase_requests (department_id, status);
CREATE INDEX pr_status_idx ON purchase_requests (status);

CREATE TABLE request_quotes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id   uuid NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  vendor_id    uuid NOT NULL REFERENCES vendors(id),
  quote_number text NOT NULL CHECK (length(quote_number) BETWEEN 1 AND 60),
  amount       numeric(14,2) NOT NULL CHECK (amount > 0),
  currency     char(3) NOT NULL,
  fx_rate      numeric(18,8) NOT NULL CHECK (fx_rate > 0),
  fx_date      timestamptz NOT NULL,
  amount_egp   numeric(14,2) NOT NULL CHECK (amount_egp > 0),
  valid_until  date NOT NULL,
  is_selected  boolean NOT NULL DEFAULT false,
  file_key     text,
  file_type    text CHECK (file_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_selected_quote ON request_quotes (request_id) WHERE is_selected;

CREATE TABLE request_messages (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id     uuid NOT NULL REFERENCES purchase_requests(id),
  author_id      uuid NOT NULL REFERENCES users(id),
  author_role    text NOT NULL CHECK (author_role IN ('EMPLOYEE', 'MANAGER', 'FINANCE')),
  recipient_role text NOT NULL CHECK (recipient_role IN ('EMPLOYEE', 'MANAGER', 'FINANCE', 'BOTH')),
  body           text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX msg_request_idx ON request_messages (request_id, created_at);

CREATE TABLE status_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES purchase_requests(id),
  from_status text,
  to_status   text NOT NULL,
  actor_id    uuid NOT NULL REFERENCES users(id),
  actor_role  text NOT NULL,
  note        text CHECK (length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hist_request_idx ON status_history (request_id, created_at);

-- Finance's own queue, filled by the RequestForwarded event (and reconciled on read).
CREATE TABLE finance_queue (
  request_id     uuid PRIMARY KEY REFERENCES purchase_requests(id),
  department_id  uuid NOT NULL REFERENCES departments(id),
  final_priority text NOT NULL,
  amount_egp     numeric(14,2) NOT NULL,
  budget_fit     text NOT NULL CHECK (budget_fit IN ('WITHIN', 'OVER')),
  forwarded_at   timestamptz NOT NULL
);

-- Append-only: the finance role gets INSERT and SELECT only (see grants.sql).
CREATE TABLE decisions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      uuid NOT NULL UNIQUE REFERENCES purchase_requests(id),
  finance_user_id uuid NOT NULL REFERENCES users(id),
  decision        text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  amount_egp      numeric(14,2),
  reason          text CHECK (length(reason) <= 500),
  budget_period   char(7),
  decided_at      timestamptz NOT NULL DEFAULT now()
);

-- Defence in depth: the database itself only allows each service role the status changes
-- that belong to it, even if the application code had a bug.
CREATE FUNCTION enforce_status_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ok boolean := false;
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF current_user = 'requests_svc' THEN
    ok := (OLD.status IN ('PENDING_MANAGER', 'NEEDS_INFO') AND NEW.status = 'CANCELLED')
       OR (OLD.status = 'NEEDS_INFO' AND NEW.status IN ('PENDING_MANAGER', 'PENDING_FINANCE'));
  ELSIF current_user = 'manager_svc' THEN
    ok := (OLD.status = 'PENDING_MANAGER' AND NEW.status IN ('PENDING_FINANCE', 'REJECTED', 'NEEDS_INFO'))
       OR (OLD.status = 'NEEDS_INFO' AND NEW.status = 'PENDING_FINANCE');
  ELSIF current_user = 'finance_svc' THEN
    ok := OLD.status = 'PENDING_FINANCE' AND NEW.status IN ('APPROVED', 'REJECTED', 'NEEDS_INFO');
  ELSE
    ok := true; -- owner role: migrations and maintenance only, never used by a service
  END IF;
  IF NOT ok THEN
    RAISE EXCEPTION 'ILLEGAL_TRANSITION % -> % by %', OLD.status, NEW.status, current_user USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER purchase_requests_transition
  BEFORE UPDATE OF status ON purchase_requests
  FOR EACH ROW EXECUTE FUNCTION enforce_status_transition();
