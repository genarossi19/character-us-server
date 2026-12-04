BEGIN;

SET LOCAL lock_timeout = '5s';

REVOKE ALL PRIVILEGES ON TABLE public.users, public.game_history, public.game_players
  FROM PUBLIC, anon, authenticated;

COMMIT;
