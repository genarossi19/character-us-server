import type { UserType } from "../db/models/User.ts";

const firstWin = 1;
const veteranGames = 25;
const expertWins = 10;
const legendWins = 50;

type CredentialRank = "rookie" | "winner" | "veteran" | "impostor" | "innocent" | "legend";
type CredentialMetric = "games_played" | "games_won" | "impostor_wins" | "innocent_wins";
type CredentialStats = Pick<UserType, CredentialMetric>;

interface PlayerCredential {
  rank: CredentialRank;
  next: { rank: CredentialRank; metric: CredentialMetric; current: number; goal: number } | null;
}

export function getPlayerCredential(stats: CredentialStats): PlayerCredential {
  const expert = stats.impostor_wins >= stats.innocent_wins ? "impostor" : "innocent";
  const expertMetric = `${expert}_wins` as const;
  const winsAsExpert = stats[expertMetric];

  if (stats.games_won >= legendWins) return { rank: "legend", next: null };
  if (winsAsExpert >= expertWins) {
    return { rank: expert, next: { rank: "legend", metric: "games_won", current: stats.games_won, goal: legendWins } };
  }
  if (stats.games_played >= veteranGames) {
    return { rank: "veteran", next: { rank: expert, metric: expertMetric, current: winsAsExpert, goal: expertWins } };
  }
  if (stats.games_won >= firstWin) {
    return { rank: "winner", next: { rank: "veteran", metric: "games_played", current: stats.games_played, goal: veteranGames } };
  }
  return { rank: "rookie", next: { rank: "winner", metric: "games_won", current: stats.games_won, goal: firstWin } };
}
