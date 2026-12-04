export type GamePhase =
  | "waiting"
  | "character"
  | "word"
  | "debate"
  | "voting"
  | "results"
  | "finished";

export type GameMode = "classic" | "anonymous";
export type PlayMode = "online" | "in_person";

export type GameWinner = "innocent" | "impostor";

export interface RoomSettings {
  category: string;
  impostorCount: number;
  totalRounds: number;
  maxRounds?: 3 | 5 | 10 | null;
  maxPlayers: number;
  privacy: "public" | "private";
  mode: GameMode;
  playMode: PlayMode;
  impostorsKnowEachOther: boolean;
  visibleVotes: boolean;
  password?: string;
}

/** Los clientes anteriores pueden omitir playMode al crear la sala. */
export type RoomSettingsInput = Omit<RoomSettings, "playMode"> & { playMode?: PlayMode };

export interface PlayerState {
  resumeTokenHash?: string;
  connectionSocketId?: string;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  socketId: string;
  userId: string | null;
  username: string;
  avatarUrl: string;
  isHost: boolean;
  isGuest: boolean;
  isAlive: boolean;
  isOnline: boolean;
  characterId: string | null;
  isImpostor: boolean;
  isDebateReady: boolean;
  isLobbyReady: boolean;
  hasSubmittedWord: boolean;
  word: string | null;
  hasVoted: boolean;
  votedFor: string | null;
  disconnectedAt: number | null;
}

export interface LobbyEntry {
  id: number;
  kind: "chat" | "system";
  username: string;
  text: string;
}

export interface RoomState {
  lobbyMessages: LobbyEntry[];
  selectedCharacter?: CharacterAssignment["character"];
  phaseExpiresAt?: number | null;
  turnExpiresAt?: number | null;
  id: string;
  code: number;
  hostId: string;
  name: string;
  settings: RoomSettings;
  players: Map<string, PlayerState>;
  status: "waiting" | "playing" | "finished";
  gamePhase: GamePhase;
  currentRound: number;
  turnOrder: string[];
  // Conserva el nombre público de quienes salen sin alterar los índices del turno.
  turnUsernames: Map<string, string>;
  currentTurnIndex: number;
  completedTurns: TurnCompleted[];
  phaseTimer: ReturnType<typeof setTimeout> | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  debateTimer: ReturnType<typeof setTimeout> | null;
  inactivityTimer: ReturnType<typeof setTimeout> | null;
  inactivityWarningTimer: ReturnType<typeof setTimeout> | null;
  inactivityExpiresAt: number | null;
  votes: Map<string, string>;
  roundResults: RoundResult[];
  chatMessages: ChatMessage[];
}

export interface TurnCompleted {
  playerId: string;
  username: string;
  round: number;
  turnIndex: number;
  skipped: boolean;
}

export interface WordHint {
  playerId: string;
  username: string;
  word: string;
  revealed: boolean;
  skipped: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  message: string;
  type: "player" | "ghost" | "system";
  timestamp: number;
}

export interface RoundResult {
  round: number;
  eliminatedPlayer: PlayerPublic | null;
  wasImpostor: boolean;
  remainingImpostors?: number;
  votes: Record<string, string>;
  wordHints: WordHint[];
}

export interface GameResult {
  reason?: "round_limit";
  winner: GameWinner;
  rounds: RoundResult[];
  players: PlayerPublic[];
  // Revealed to the room only after the game is finished.
  impostorIds: string[];
}

export interface PlayerPublic {
  socketId: string;
  userId: string | null;
  username: string;
  avatarUrl: string;
  isHost: boolean;
  isGuest: boolean;
  isAlive: boolean;
  isOnline: boolean;
  hasVoted: boolean;
  isDebateReady: boolean;
  isLobbyReady: boolean;
}

export interface CharacterAssignment {
  character: {
    id: string;
    name: string | null;
    imageUrl: string | null;
    category: string;
  } | null;
  isImpostor: boolean;
  impostorIds?: string[];
}
