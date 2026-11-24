import type { Server, Socket } from "socket.io";
import type { PlayerTyping, TypingActivityPayload } from "../../types/socket.ts";
import { getRoom } from "../services/room.service.ts";
import { getPlayerId } from "../services/session.service.ts";
import { onAction } from "./action.ts";

const TYPING_TTL_MS = 2_500;
const TYPING_INTERVAL_MS = 600;

export function registerTypingHandler(io: Server, socket: Socket): void {
  let last: { scope: string; startedAt: number; active: boolean } | undefined;

  onAction(socket, "typingActivity", (payload: TypingActivityPayload, ack) => {
    const { roomId, round, phase, active } = payload;
    if (typeof active !== "boolean" || !Number.isSafeInteger(round) || round < 1 ||
        (phase !== "word" && phase !== "debate" && phase !== "voting") ||
        (phase === "word" && (!Number.isSafeInteger(payload.turnIndex) || payload.turnIndex < 0))) {
      return ack({ success: false, code: "INVALID_PAYLOAD", message: "Actividad de escritura inválida" });
    }

    const room = getRoom(roomId);
    const playerId = getPlayerId(socket);
    const player = room?.players.get(playerId);
    if (!socket.connected || !room || !player?.isOnline || player.connectionSocketId !== socket.id) {
      return ack({ success: false, code: "NOT_IN_ROOM", message: "No estás conectado a esta sala" });
    }
    if (room.settings.playMode === "in_person") {
      return ack({ success: false, code: "INVALID_MODE", message: "La escritura no está disponible en presencial" });
    }
    if (room.status !== "playing" || room.gamePhase !== phase || room.currentRound !== round) {
      return ack({ success: false, code: "INVALID_PHASE", message: "La actividad no corresponde a la fase actual" });
    }
    const turnIndex = phase === "word" ? payload.turnIndex : null;
    if (phase === "word" && (!player.isAlive || player.hasSubmittedWord ||
        turnIndex !== room.currentTurnIndex || room.turnOrder[room.currentTurnIndex] !== playerId)) {
      return ack({ success: false, code: "INVALID_TURN", message: "No puedes escribir en este turno" });
    }

    const scope = `${roomId}:${round}:${phase}:${turnIndex}`;
    const previous = last?.scope === scope ? last : undefined;
    const now = Date.now();
    if ((active && previous && now - previous.startedAt < TYPING_INTERVAL_MS) ||
        (!active && (!previous?.active || now - previous.startedAt >= TYPING_TTL_MS))) {
      return ack({ success: true });
    }
    last = { scope, startedAt: active ? now : previous!.startedAt, active };

    const data: PlayerTyping = {
      roomId, round, active, playerId, ttlMs: active ? TYPING_TTL_MS : 0,
      ...(phase === "word" ? { phase, turnIndex: payload.turnIndex } : { phase }),
    };
    if (player.isAlive) {
      socket.to(roomId).emit("playerTyping", data);
    } else {
      const recipients = Array.from(room.players.values())
        .filter((peer) => peer.socketId !== playerId && peer.isOnline && !peer.isAlive)
        .map((peer) => peer.socketId);
      if (recipients.length) io.to(recipients).emit("playerTyping", data);
    }
    ack({ success: true });
  });
}
