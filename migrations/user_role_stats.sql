ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS impostor_wins integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS impostor_losses integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS innocent_wins integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS innocent_losses integer NOT NULL DEFAULT 0;

WITH results AS (
  SELECT p.user_id,
    count(*) FILTER (WHERE p.was_impostor AND h.winner = 'impostor') AS iw,
    count(*) FILTER (WHERE p.was_impostor AND h.winner = 'innocent') AS il,
    count(*) FILTER (WHERE NOT p.was_impostor AND h.winner = 'innocent') AS cw,
    count(*) FILTER (WHERE NOT p.was_impostor AND h.winner = 'impostor') AS cl,
    count(*) FILTER (WHERE p.was_eliminated) AS eliminated
  FROM public.game_players p JOIN public.game_history h ON h.id = p.game_id
  WHERE p.user_id IS NOT NULL GROUP BY p.user_id
)
UPDATE public.users u SET impostor_wins = iw, impostor_losses = il,
  innocent_wins = cw, innocent_losses = cl, games_played = iw + il + cw + cl,
  games_won = iw + cw, times_impostor = iw + il, times_eliminated = eliminated
FROM results WHERE u.id = results.user_id;
