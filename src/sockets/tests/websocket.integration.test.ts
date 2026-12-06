import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import express from "express";
import { Server } from "socket.io";
import { registerSocketHandlers } from "../index.ts";
import { createRoom, joinRoom, deleteRoom, getRoom } from "../services/room.service.ts";
import { issueRoomSession } from "../services/session.service.ts";
import { startWordPhase } from "../services/game.service.ts";
import roomRoutes from "../../api/routes/room.routes.ts";
import { createAccessToken } from "../../auth/accessToken.ts";
import User from "../../db/models/User.ts";
import Character from "../../db/models/Character.ts";

// Cliente mínimo del protocolo Engine.IO/Socket.IO, sin dependencias adicionales.
async function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
  const packets: string[] = [];
  const waiters = new Set<() => void>();
  ws.addEventListener("message", (message) => {
    const packet = String(message.data);
    if (packet.startsWith("0")) ws.send("40");
    if (packet === "2") ws.send("3");
    packets.push(packet);
    for (const notify of waiters) notify();
  });
  function waitFor(predicate: (packet: string) => boolean): Promise<string> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        waiters.delete(check);
        reject(new Error("No llegó el paquete esperado"));
      }, 3_000);
      function check() {
        const index = packets.findIndex(predicate);
        if (index < 0) return;
        clearTimeout(timeout);
        waiters.delete(check);
        resolve(packets.splice(index, 1)[0]);
      }
      waiters.add(check);
      check();
    });
  }
  const connected = await waitFor((packet) => packet.startsWith("40"));
  let sequence = 0;
  return {
    id: JSON.parse(connected.slice(2)).sid as string,
    ws,
    emit: (event: string, payload: unknown) => ws.send(`42${JSON.stringify([event, payload])}`),
    hasEvent: (name: string) => packets.some((packet) => packet.startsWith("42[") && JSON.parse(packet.slice(2))[0] === name),
    event: async (name: string) => JSON.parse((await waitFor((packet) =>
      packet.startsWith("42[") && JSON.parse(packet.slice(2))[0] === name)).slice(2))[1],
    request: async (event: string, payload: unknown) => {
      const id = ++sequence;
      const response = waitFor((packet) => packet.startsWith(`43${id}[`));
      ws.send(`42${id}${JSON.stringify([event, payload])}`);
      return JSON.parse((await response).slice(`43${id}`.length))[0];
    },
  };
}

test("HTTP y WebSocket: publicar, listar y unirse a una sala real del registro", { timeout: 10_000 }, async (t) => {
  const app = express();
  app.use("/api/rooms", roomRoutes);
  const http = createServer(app);
  const io = new Server(http, { transports: ["websocket"] });
  registerSocketHandlers(io);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  assert(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/rooms/public`;
  const clients: Awaited<ReturnType<typeof connect>>[] = [];
  const roomIds: string[] = [];
  const tokenFor = (username: string) => createAccessToken({
    id: username, username, email: `${username}@example.com`, gamesPlayed: 0,
    gamesWon: 0, timesImpostor: 0, timesEliminated: 0,
  });
  const viewerToken = tokenFor("Viewer");
  const authorized = { headers: { Authorization: `Bearer ${viewerToken}` } };
  const list = async () => {
    const response = await fetch(url, authorized);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return (await response.json()).rooms;
  };
  t.mock.method(User, "findByPk", async (id: string) => User.build({
    id, username: id, email: `${id}@example.com`, password_hash: null,
    google_sub: id === "Unverified" ? null : `google-${id}`,
  }));
  t.mock.method(Character, "findAll", async () => [{ id: "character", name: "Test", imageUrl: null }]);

  try {
    for (let index = 0; index < 6; index++) clients.push(await connect(address.port));
    const [host, viewer, guest, privateHost, inPersonHost, invited] = clients;
    const category = "11111111-1111-4111-8111-111111111111";
    const settings = { category, maxPlayers: 4, impostorCount: 1, totalRounds: 1, maxRounds: 5,
      mode: "classic", playMode: "online", privacy: "public", visibleVotes: true, impostorsKnowEachOther: true };
    assert.deepEqual(await list(), []);
    const unverifiedToken = tokenFor("Unverified");
    const deniedList = await fetch(url, { headers: { Authorization: `Bearer ${unverifiedToken}` } });
    assert.equal(deniedList.status, 403);
    assert.equal((await deniedList.json()).code, "EMAIL_VERIFICATION_REQUIRED");
    const deniedCreate = await host.request("createRoom", { token: unverifiedToken, username: "Unverified", settings });
    assert.equal(deniedCreate.code, "AUTH_INVALID");
    const unbalanced = await host.request("createRoom", { token: tokenFor("Host"), username: "Host", settings: { ...settings, impostorCount: 2 } });
    assert.equal(unbalanced.code, "INVALID_SETTINGS");
    const removedMode = await host.request("createRoom", { token: tokenFor("Host"), username: "Host", settings: { ...settings, mode: "special" } });
    assert.equal(removedMode.code, "INVALID_SETTINGS");
    for (const invalid of [0, 4, 3.5, "5"]) {
      const rejected = await host.request("createRoom", { token: tokenFor("Host"), username: "Host", settings: { ...settings, maxRounds: invalid } });
      assert.equal(rejected.code, "INVALID_SETTINGS");
    }
    const created = await host.request("createRoom", { token: tokenFor("Host"), username: "Host", settings });
    assert.equal(created.success, true);
    assert.equal(created.data.room.settings.maxRounds, 5);
    const { id: roomId, code } = created.data.room;
    roomIds.push(roomId);
    const deniedJoin = await viewer.request("joinRoom", { code, username: "Unverified", token: unverifiedToken });
    assert.equal(deniedJoin.code, "AUTH_INVALID");
    const hostAvatarUrl = "/avatars/pirata.webp";
    const privateAck = await privateHost.request("createRoom", {
      avatarUrl: hostAvatarUrl,
      token: tokenFor("Private"), username: "Private", settings: { ...settings, privacy: "private", password: "sala-privada" },
    });
    assert.equal(privateAck.success, true);
    const privateRoom = privateAck.data.room;
    assert.equal(privateRoom.players[0].avatarUrl, hostAvatarUrl);
    roomIds.push(privateRoom.id);
    const inPersonPayload = {
      token: tokenFor("Presencial"), username: "Presencial", settings: { ...settings, playMode: "in_person" },
    };
    const publicInPerson = await inPersonHost.request("createRoom", inPersonPayload);
    assert.equal(publicInPerson.success, false);
    assert.equal(publicInPerson.code, "INVALID_SETTINGS");
    const inPersonAck = await inPersonHost.request("createRoom", {
      ...inPersonPayload, settings: { ...inPersonPayload.settings, privacy: "private" },
    });
    assert.equal(inPersonAck.success, true);
    const inPersonRoom = inPersonAck.data.room;
    roomIds.push(inPersonRoom.id);
    assert.equal(inPersonRoom.settings.privacy, "private");
    assert.equal("lobbyMessages" in inPersonRoom, false);
    assert.equal((await inPersonHost.request("sendLobbyMessage", { roomId: inPersonRoom.id, message: "Hola" })).code, "INVALID_MODE");


    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: "Bearer invalid" } })).status, 403);
    const expected = { id: roomId, code, name: "Sala de Host", categoryId: category, mode: "classic", playMode: "online",
      impostorCount: 1, playerCount: 1, maxPlayers: 4, maxRounds: 5 };
    assert.deepEqual(await list(), [expected]);
    const listedInPersonJoin = await viewer.request("joinRoom", {
      code: inPersonRoom.code, listedRoomId: inPersonRoom.id, username: "Viewer", token: viewerToken,
    });
    assert.equal(listedInPersonJoin.code, "ROOM_UNAVAILABLE");
    const invitation = { inviteRoomId: privateRoom.id, username: "Invitado" };
    assert.equal((await invited.request("joinRoom", { ...invitation, inviteRoomId: String(privateRoom.code) })).code, "INVALID_ROOM_ID");
    assert.equal((await invited.request("joinRoom", { ...invitation, code: privateRoom.code })).code, "INVALID_ROOM_ID");
    assert.equal((await invited.request("joinRoom", { ...invitation, listedRoomId: privateRoom.id })).code, "INVALID_ROOM_ID");
    assert.equal((await invited.request("joinRoom", { ...invitation, inviteRoomId: "00000000-0000-4000-8000-000000000001" })).code, "ROOM_NOT_FOUND");
    assert.equal((await invited.request("joinRoom", invitation)).code, "WRONG_PASSWORD");
    const inviteJoin = await invited.request("joinRoom", { ...invitation, password: "sala-privada" });
    assert.equal(inviteJoin.success, true);
    assert.equal(inviteJoin.data.session.roomId, privateRoom.id);
    const invitedPlayer = inviteJoin.data.room.players.find((player: { socketId: string }) =>
      player.socketId === inviteJoin.data.session.playerId);
    assert.ok(invitedPlayer);
    assert.notEqual(invitedPlayer.avatarUrl, hostAvatarUrl);
    assert.equal("password" in inviteJoin.data.room.settings, false);



    assert.equal((await viewer.request("joinRoom", { code: privateRoom.code, listedRoomId: privateRoom.id, username: "Viewer", token: viewerToken })).code, "ROOM_UNAVAILABLE");
    assert.equal((await viewer.request("joinRoom", { code, listedRoomId: privateRoom.id, username: "Viewer", token: viewerToken })).code, "ROOM_UNAVAILABLE");
    assert.equal((await guest.request("joinRoom", { code, listedRoomId: roomId, username: "Guest" })).code, "AUTH_REQUIRED");
    const joined = await viewer.request("joinRoom", { code, listedRoomId: roomId, username: "Viewer", token: viewerToken });
    assert.equal(joined.data.session.roomId, roomId);
    assert.equal(joined.data.room.settings.maxRounds, 5);
    assert.equal(joined.data.room.players.find((p: { username: string }) => p.username === "Viewer").isGuest, false);
    const guestJoin = await guest.request("joinRoom", { code, username: "Guest" });
    assert.equal(guestJoin.data.room.players.find((p: { username: string }) => p.username === "Guest").isGuest, true);
    assert.deepEqual(await list(), [{ ...expected, playerCount: 3 }]);

    const room = getRoom(roomId)!;
    room.settings.maxPlayers = 3;
    assert.deepEqual(await list(), []);
    room.settings.maxPlayers = 4;
    const expiresAt = room.inactivityExpiresAt;
    room.inactivityExpiresAt = Date.now() - 1;
    assert.deepEqual(await list(), []);
    room.inactivityExpiresAt = expiresAt;
    for (const client of [host, viewer, guest]) assert.equal((await client.request("lobbyReady", { roomId })).success, true);
    assert.equal((await host.request("startGame", { roomId })).success, true);
    assert.equal((await guest.event("gameStarted")).room.settings.maxRounds, 5);
    await guest.event("characterAssigned");
    assert.equal((await viewer.request("getGameState", { roomId })).data.room.settings.maxRounds, 5);
    assert.deepEqual(await list(), []);
  } finally {
    for (const roomId of roomIds) deleteRoom(roomId);
    for (const client of clients) client.ws.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test("WebSocket real: chat sin ack, rechazo seguro y recuperación tras desconectar", { timeout: 10_000 }, async () => {
  const http = createServer();
  const io = new Server(http, { transports: ["websocket"] });
  registerSocketHandlers(io);
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(0, "127.0.0.1", resolve);
  });
  const address = http.address();
  assert(address && typeof address !== "string");
  let roomId: string | undefined;
  const clients: Awaited<ReturnType<typeof connect>>[] = [];
  try {
    const host = await connect(address.port);
    const guest = await connect(address.port);
    clients.push(host, guest);
    const room = createRoom(host.id, "Host", { category: "test", impostorCount: 1,
      totalRounds: 2, maxPlayers: 3, privacy: "public", mode: "classic",
      impostorsKnowEachOther: false, visibleVotes: false }, "", null, true, "Test");
    roomId = room.id;
    joinRoom(guest.id, room.code, "Guest", "", null, true);
    const hostSocket = io.sockets.sockets.get(host.id)!;
    const guestSocket = io.sockets.sockets.get(guest.id)!;
    const session = issueRoomSession(room, hostSocket);
    issueRoomSession(room, guestSocket);
    await hostSocket.join(room.id);
    await guestSocket.join(room.id);
    room.status = "playing";
    room.gamePhase = "debate";
    host.emit("sendChatMessage", { roomId, message: "hola" });
    assert.equal((await guest.event("chatMessage")).message, "hola");
    assert.equal((await host.event("chatMessage")).message, "hola");
    assert.equal((await host.request("getGameState", { roomId })).success, true);
    host.emit("sendChatMessage", { roomId, message: {} });
    assert.equal((await host.event("actionError")).code, "INVALID_MESSAGE");
    assert.equal((await guest.request("getGameState", { roomId })).success, true);

    host.ws.close();
    await guest.event("reconnectTimeout");
    const restored = await connect(address.port);
    clients.push(restored);
    const ack = await restored.request("resumeRoom", session);
    assert.equal(ack.success, true);
    assert.equal(ack.data.playerId, host.id);
    assert.equal(ack.data.chatMessages[0].message, "hola");
    assert.equal(room.players.size, 2);
    assert.equal(room.players.get(host.id)!.isOnline, true);
    assert.equal((await restored.request("getGameState", { roomId })).success, true);
  } finally {
    if (roomId) deleteRoom(roomId);
    for (const client of clients) client.ws.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test("WebSocket: actividad de escritura valida turno, fase, pertenencia y visibilidad de fantasmas", { timeout: 10_000 }, async () => {
  const http = createServer();
  const io = new Server(http, { transports: ["websocket"] });
  registerSocketHandlers(io);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  assert(address && typeof address !== "string");
  const clients: Awaited<ReturnType<typeof connect>>[] = [];
  let roomId: string | undefined;
  try {
    for (let index = 0; index < 4; index++) clients.push(await connect(address.port));
    const [host, ghost, otherGhost, outsider] = clients;
    const room = createRoom(host.id, "Host", { category: "test", impostorCount: 1,
      totalRounds: 2, maxPlayers: 3, privacy: "public", mode: "classic",
      impostorsKnowEachOther: false, visibleVotes: false }, "", null, true, "Test");
    roomId = room.id;
    joinRoom(ghost.id, room.code, "Ghost", "", null, true);
    joinRoom(otherGhost.id, room.code, "Other Ghost", "", null, true);
    for (const client of [host, ghost, otherGhost]) {
      const socket = io.sockets.sockets.get(client.id)!;
      issueRoomSession(room, socket);
      await socket.join(room.id);
    }

    room.status = "playing";
    room.currentRound = 1;
    room.gamePhase = "debate";
    room.players.get(ghost.id)!.isAlive = false;
    room.players.get(otherGhost.id)!.isAlive = false;
    const chat = { roomId, round: 1, phase: "debate", active: true };
    assert.equal((await outsider.request("typingActivity", chat)).code, "NOT_IN_ROOM");
    assert.equal((await ghost.request("typingActivity", { ...chat, active: "yes" })).code, "INVALID_PAYLOAD");
    assert.equal((await ghost.request("typingActivity", { ...chat, phase: "voting" })).code, "INVALID_PHASE");

    assert.equal((await ghost.request("typingActivity", { ...chat, playerId: host.id, text: "privado" })).success, true);
    assert.deepEqual(await otherGhost.event("playerTyping"), { ...chat, playerId: ghost.id, ttlMs: 2500 });
    await host.request("getGameState", { roomId });
    assert.equal(host.hasEvent("playerTyping"), false);
    assert.equal(ghost.hasEvent("playerTyping"), false);

    assert.equal((await host.request("typingActivity", chat)).success, true);
    assert.equal((await ghost.event("playerTyping")).playerId, host.id);
    assert.equal((await host.request("typingActivity", chat)).success, true);
    await ghost.request("getGameState", { roomId });
    assert.equal(ghost.hasEvent("playerTyping"), false);
    await host.request("typingActivity", { ...chat, active: false });
    assert.deepEqual(await ghost.event("playerTyping"), { ...chat, active: false, ttlMs: 0, playerId: host.id });

    room.gamePhase = "word";
    room.currentTurnIndex = 0;
    room.turnOrder = [host.id];
    const word = { ...chat, phase: "word", turnIndex: 0 };
    assert.equal((await host.request("typingActivity", { ...word, turnIndex: 1 })).code, "INVALID_TURN");
    assert.equal((await host.request("typingActivity", { ...word, round: 2 })).code, "INVALID_PHASE");
    assert.equal((await ghost.request("typingActivity", word)).code, "INVALID_TURN");
    assert.equal((await host.request("typingActivity", word)).success, true);
    assert.deepEqual(await ghost.event("playerTyping"), { ...word, playerId: host.id, ttlMs: 2500 });
    room.settings.playMode = "in_person";
    assert.equal((await host.request("typingActivity", word)).code, "INVALID_MODE");
  } finally {
    if (roomId) deleteRoom(roomId);
    for (const client of clients) client.ws.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test("WebSocket presencial: todos ven un único avance y recuperan el mismo turno tras recargar", { timeout: 10_000 }, async () => {
  const http = createServer();
  const io = new Server(http, { transports: ["websocket"] });
  registerSocketHandlers(io);
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(0, "127.0.0.1", resolve);
  });
  const address = http.address();
  assert(address && typeof address !== "string");
  let roomId: string | undefined;
  const clients: Awaited<ReturnType<typeof connect>>[] = [];
  try {
    const host = await connect(address.port);
    const guest = await connect(address.port);
    const third = await connect(address.port);
    clients.push(host, guest, third);
    const byId = new Map(clients.map((client) => [client.id, client]));
    const room = createRoom(host.id, "Host", { category: "test", impostorCount: 1,
      totalRounds: 2, maxPlayers: 3, privacy: "public", mode: "anonymous", playMode: "in_person",
      impostorsKnowEachOther: false, visibleVotes: false }, "", null, true, "Test");
    roomId = room.id;
    joinRoom(guest.id, room.code, "Guest", "", null, true);
    joinRoom(third.id, room.code, "Third", "", null, true);
    const sessions = new Map();
    for (const client of clients) {
      const socket = io.sockets.sockets.get(client.id)!;
      sessions.set(client.id, issueRoomSession(room, socket));
      await socket.join(room.id);
    }
    room.status = "playing";
    room.currentRound = 1;
    room.players.get(host.id)!.isImpostor = true;
    startWordPhase(io, room);
    const firstPlayerId = room.turnOrder[0];
    const active = byId.get(firstPlayerId)!;
    const initialTurns = await Promise.all(clients.map((client) => client.event("turnChanged")));
    assert(initialTurns.every((turn) => turn.playerId === firstPlayerId && turn.turnIndex === 0));
    const payload = { roomId, round: 1, turnIndex: 0 };
    // Ack perdido: el cliente emite sin callback, después reintenta.
    active.emit("completeTurn", payload);
    const completions = await Promise.all(clients.map((client) => client.event("turnCompleted")));
    assert(completions.every((turn) => turn.playerId === firstPlayerId && !turn.skipped));
    const nextTurns = await Promise.all(clients.map((client) => client.event("turnChanged")));
    assert(nextTurns.every((turn) => turn.playerId === room.turnOrder[1] && turn.turnIndex === 1));
    assert.equal((await active.request("completeTurn", payload)).success, true);
    const observer = clients.find((client) => client !== active)!;
    active.ws.close();
    await observer.event("reconnectTimeout");
    const restored = await connect(address.port);
    clients.push(restored);
    const resumed = await restored.request("resumeRoom", sessions.get(firstPlayerId));
    assert.equal(resumed.success, true);
    assert.equal(resumed.data.playerId, firstPlayerId);
    assert.equal(resumed.data.room.settings.playMode, "in_person");
    assert.equal(resumed.data.room.settings.mode, "anonymous");
    assert.equal(resumed.data.completedTurns.length, 1);
    assert.equal(resumed.data.hasSubmittedWord, true);
    assert.equal(resumed.data.currentTurnPlayerId, nextTurns[0].playerId);
    assert.equal(resumed.data.turnExpiresAt, nextTurns[0].turnExpiresAt);
    const peerState = await observer.request("getGameState", { roomId });
    assert.equal(peerState.data.turnIndex, resumed.data.turnIndex);
    assert.deepEqual(peerState.data.completedTurns, resumed.data.completedTurns);
    assert.equal((await restored.request("completeTurn", payload)).success, true);
    assert.equal(room.currentTurnIndex, 1);
    byId.set(firstPlayerId, restored);
    while (room.gamePhase === "word") {
      const current: Awaited<ReturnType<typeof connect>> = byId.get(room.turnOrder[room.currentTurnIndex])!;
      assert.equal((await current.request("completeTurn", { roomId, round: 1, turnIndex: room.currentTurnIndex })).success, true);
    }
    assert.equal(room.gamePhase, "debate");
    assert.equal((await restored.request("submitWord", { roomId, word: "oral" })).code, "INVALID_MODE");
    assert.equal((await restored.request("sendChatMessage", { roomId, message: "hola" })).code, "INVALID_MODE");
    for (const client of byId.values()) assert.equal((await client.request("debateReady", { roomId })).success, true);
    assert.equal(room.gamePhase, "voting");
    const ids = [...byId.keys()];
    for (let i = 0; i < ids.length; i++) {
      assert.equal((await byId.get(ids[i])!.request("votePlayer", { roomId, targetId: ids[(i + 1) % ids.length] })).success, true);
    }
    assert.equal(room.gamePhase, "results");
    const result = await restored.request("getGameState", { roomId });
    assert.deepEqual(result.data.wordHints, []);
    assert.deepEqual(result.data.chatMessages, []);
    assert.deepEqual(result.data.votes, {});
    assert.deepEqual(result.data.roundResults[0].votes, {});
    assert.equal(result.data.completedTurns.length, 3);
  } finally {
    if (roomId) deleteRoom(roomId);
    for (const client of clients) client.ws.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});
