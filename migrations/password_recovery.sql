BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE SCHEMA IF NOT EXISTS characterus_internal;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_case_insensitive_unique
  ON public.users (lower(email));

CREATE TABLE IF NOT EXISTS characterus_internal.password_recovery (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  otp_hash text,
  otp_expires_at timestamptz NOT NULL,
  attempts_left smallint NOT NULL CHECK (attempts_left BETWEEN 0 AND 5),
  sent_at timestamptz NOT NULL,
  send_window_started_at timestamptz NOT NULL,
  send_count smallint NOT NULL CHECK (send_count BETWEEN 1 AND 5),
  reset_token_hash text UNIQUE,
  reset_expires_at timestamptz,
  CHECK ((reset_token_hash IS NULL) = (reset_expires_at IS NULL))
);

ALTER TABLE characterus_internal.password_recovery ENABLE ROW LEVEL SECURITY;

COMMIT;
