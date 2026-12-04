BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE SCHEMA IF NOT EXISTS characterus_internal;

CREATE TABLE IF NOT EXISTS characterus_internal.email_verifications (
  email text PRIMARY KEY,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  username varchar(30),
  password_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  otp_hash text NOT NULL,
  otp_expires_at timestamptz NOT NULL,
  attempts_left smallint NOT NULL CHECK (attempts_left BETWEEN 0 AND 5),
  sent_at timestamptz NOT NULL,
  send_window_started_at timestamptz NOT NULL,
  send_count smallint NOT NULL CHECK (send_count BETWEEN 1 AND 5),
  CHECK ((user_id IS NULL) <> (username IS NULL))
);

CREATE INDEX IF NOT EXISTS email_verifications_expiry
  ON characterus_internal.email_verifications (expires_at);

ALTER TABLE characterus_internal.email_verifications ENABLE ROW LEVEL SECURITY;

COMMIT;
