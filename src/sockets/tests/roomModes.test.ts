import assert from "node:assert/strict";
import { test } from "node:test";
import type { Server } from "socket.io";
import type { RoomSettingsInput } from "../../types/Game.ts";
import Character from "../../db/models/Character.ts";
import { createRoom, joinRoom, deleteRoom, getPublicRoom } from "../services/room.service.ts";
import { startCharacterPhase, startVotingPhase, castVote } from "../services/game.service.ts";
import { getGameSnapshot } from "../services/session.service.ts";

const settings: RoomSettingsInput = {
  category: "test", impostorCount: 2, totalRounds: 3, maxPlayers: 8,
  privacy: "public", mode: "classic", impostorsKnowEachOther: false, visibleVotes: false,
};

for (const playMode of ["online", "in_person"] as const) {
  for (const mode of ["classic", "anonymous"] as const) {
    test(`${mode}/${playMode}: compañeros privados, votos, resultados y recuperación`, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      t.mock.method(Character, "findAll", async () => [{ id: "secret", name: "Personaje", imageUrl: null }] as any);
      const room = createRoom("host", "Host", { ...settings, mode, playMode,
        impostorsKnowEachOther: mode !== "classic", visibleVotes: mode !== "classic" }, "", null, true, "Test");
      t.after(() => { deleteRoom(room.id); t.mock.timers.reset(); });
      for (const id of ["a", "b", "c", "d", "e", "f"]) joinRoom(id, room.code, id, "", null, true);
      const events: Array<{ target: string; name: string; data: any }> = [];
      const io = { to: (target: string) => ({ emit: (name: string, data: unknown) =>
        events.push({ target, name, data: structuredClone(data) }) }) } as unknown as Server;
      room.status = "playing";
      room.currentRound = 1;
      await startCharacterPhase(io, room);
      const players = [...room.players.values()];
      const impostors = players.filter((p) => p.isImpostor);
      assert.equal(impostors.length, 2);
      for (const player of players) {
        const assignment = events.find((e) => e.name === "characterAssigned" && e.target === player.socketId)!.data;
        const snapshot = getGameSnapshot(room, player.socketId);
        assert.deepEqual(snapshot.characterAssignment, assignment);
        assert.equal(assignment.character === null, player.isImpostor);
        const expected = mode === "classic" && player.isImpostor
          ? impostors.filter((p) => p !== player).map((p) => p.socketId) : [];
        assert.deepEqual(assignment.impostorIds ?? [], expected);
      }
      assert.equal(events.filter((e) => e.name === "characterAssigned").length, players.length);
      assert.equal(getPublicRoom(room).players.some((p) => "isImpostor" in p || "characterId" in p), false);

      startVotingPhase(io, room);
      const [victim] = impostors;
      const other = players.find((p) => p !== victim)!;
      for (const voter of players) {
        const target = voter === victim ? other : victim;
        assert.equal(castVote(io, room, voter.socketId, target.socketId).success, true);
        const snapshot = getGameSnapshot(room, voter.socketId);
        assert.equal(snapshot.hasVoted, true);
        assert.equal(snapshot.votedFor, target.socketId);
        assert.ok(snapshot.voterIds.includes(voter.socketId));
        assert.equal(Object.keys(snapshot.votes).length > 0, mode === "classic");
        assert.equal(castVote(io, room, voter.socketId, target.socketId).success, false);
      }
      assert.equal(room.gamePhase, "results");
      for (const event of events.filter((e) => e.name === "voteUpdate")) {
        assert.equal(event.data.voterId !== undefined, true);
        assert.equal(event.data.targetId !== undefined, mode === "classic");
        assert.equal(Object.keys(event.data.votes).length > 0, mode === "classic");
      }
      const result = events.find((e) => e.name === "roundResults")!.data;
      assert.equal(result.wasImpostor, true);
      assert.equal(result.remainingImpostors, 1);
      assert.equal("impostorIds" in result, false);
      assert.equal(Object.keys(result.votes).length, mode === "classic" ? 7 : 0);
      assert.deepEqual(getGameSnapshot(room, other.socketId).roundResults, [result]);
      if (mode === "anonymous") {
        assert.equal(room.chatMessages.some((message) => message.message.includes(" ha votado a ")), false);
      }
      if (playMode === "in_person") assert.equal(events.some((e) => e.name === "chatMessage"), false);
    });
  }
}

test("rechaza modalidades no admitidas", () => {
  for (const mode of ["special", undefined, null, "invalid", 1]) {
    assert.throws(() => createRoom("host", "Host", { ...settings, mode } as any, "", null, true, "Test"), /Modo de juego inválido/);
  }
});
