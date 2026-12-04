import type { RoomState, GameWinner, PlayerState } from "../types/Game.ts";
import { getAlivePlayers } from "./stateMachine.ts";

export interface WinCheckResult {
  gameOver: boolean;
  winner?: GameWinner;
  remainingImpostors: number;
}

export function checkWinConditions(room: RoomState): WinCheckResult {
  const alive = getAlivePlayers(room);
  const remainingImpostors = alive.filter((player) => player.isImpostor).length;
  const remainingInnocents = alive.length - remainingImpostors;

  if (remainingImpostors === 0) {
    return { gameOver: true, winner: "innocent", remainingImpostors };
  }

  // En un 1 a 1, cada jugador solo puede votar al otro.
  const hasDecisiveParity = remainingImpostors === remainingInnocents &&
    (remainingImpostors === 1 || room.settings.impostorsKnowEachOther);

  if (remainingImpostors > remainingInnocents || hasDecisiveParity) {
    return { gameOver: true, winner: "impostor", remainingImpostors };
  }

  return { gameOver: false, remainingImpostors };
}

export function calculateVoteResult(
  votes: Map<string, string>,
  players: Map<string, PlayerState>
): { eliminated: PlayerState | null; wasImpostor: boolean; isTie: boolean } {
  const voteCounts = new Map<string, number>();

  for (const targetId of votes.values()) {
    voteCounts.set(targetId, (voteCounts.get(targetId) || 0) + 1);
  }

  let maxVotes = 0;
  let topCandidates: string[] = [];

  for (const [targetId, count] of voteCounts) {
    if (count > maxVotes) {
      maxVotes = count;
      topCandidates = [targetId];
    } else if (count === maxVotes) {
      topCandidates.push(targetId);
    }
  }

  if (topCandidates.length !== 1 || maxVotes === 0) {
    return { eliminated: null, wasImpostor: false, isTie: true };
  }

  const eliminatedId = topCandidates[0];
  const eliminated = players.get(eliminatedId) ?? null;

  if (!eliminated) {
    return { eliminated: null, wasImpostor: false, isTie: true };
  }

  return {
    eliminated,
    wasImpostor: eliminated.isImpostor,
    isTie: false,
  };
}
