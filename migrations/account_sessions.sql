BEGIN;

CREATE SCHEMA IF NOT EXISTS characterus_internal;

CREATE TABLE IF NOT EXISTS characterus_internal.account_sessions (
  token_hash varchar(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS account_sessions_user_expiry
  ON characterus_internal.account_sessions (user_id, expires_at);

ALTER TABLE characterus_internal.account_sessions ENABLE ROW LEVEL SECURITY;

COMMIT;
