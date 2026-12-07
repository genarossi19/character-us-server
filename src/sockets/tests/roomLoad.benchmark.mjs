import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { availableParallelism, cpus, release } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { mock } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import express from "express";
import { Server } from "socket.io";

// Only the HTTP server created below can be targeted. No environment files are loaded.
process.env.NODE_ENV = "test";
process.env.DB_CONNECTION_STRING = "postgres://test:test@127.0.0.1:1/test";
process.env.JWT_SECRET = "loopback-benchmark-fixture";
process.env.ADMIN_EMAIL = "benchmark@example.invalid";
process.env.ADMIN_HASH = "unused";

const requireFrontend = createRequire(new URL("../../../../character-us-front/package.json", import.meta.url));
const { io: connectSocket } = requireFrontend("socket.io-client");
const { registerSocketHandlers } = await import("../index.ts");
const { deleteRoom, getRoom } = await import("../services/room.service.ts");
const { createAccessToken } = await import("../../auth/accessToken.ts");
const { default: roomRoutes } = await import("../../api/routes/room.routes.ts");
const { default: User } = await import("../../db/models/User.ts");
const { default: Character } = await import("../../db/models/Character.ts");
const { default: GameHistory } = await import("../../db/models/GameHistory.ts");
const { default: GamePlayer } = await import("../../db/models/GamePlayer.ts");

const round = (value) => Number(value.toFixed(2));
const timeout = 2_000;
const p95BudgetMs = 250;
const setupBatchSize = 10;
const stages = [
  { name: "base", rooms: 10, seconds: 12 },
  { name: "carga", rooms: 30, seconds: 30 },
  { name: "estres-1", rooms: 60, seconds: 20 },
  { name: "estres-2", rooms: 100, seconds: 25 },
  { name: "recuperacion", rooms: 10, seconds: 12 },
];
const settings = {
  category: "11111111-1111-4111-8111-111111111111", maxPlayers: 4,
  impostorCount: 1, totalRounds: 3, maxRounds: 3, mode: "classic", playMode: "online",
  privacy: "public", visibleVotes: true, impostorsKnowEachOther: true,
};

const app = express();
app.use("/api/rooms", roomRoutes);
const http = createServer(app);
const io = new Server(http, { transports: ["websocket"], pingInterval: 25_000, pingTimeout: 60_000 });
registerSocketHandlers(io);
await new Promise((resolve, reject) => {
  http.once("error", reject);
  http.listen(0, "127.0.0.1", resolve);
});
const origin = `http://127.0.0.1:${http.address().port}`;

mock.method(console, "log", () => {});
mock.method(User, "findByPk", async (id) => User.build({
  id, username: id, email: `${id}@example.invalid`, email_verified_at: new Date(),
}));
mock.method(Character, "findAll", async () => [{ id: "qa", name: "Personaje QA", imageUrl: null }]);
mock.method(GameHistory.sequelize, "transaction", async (work) => work({}));
mock.method(GameHistory, "create", async () => ({ get: () => "qa-history" }));
mock.method(GamePlayer, "create", async () => ({}));
mock.method(User, "increment", async () => []);

const sockets = new Set();
const roomIds = new Set();

function tokenFor(username) {
  return createAccessToken({
    id: username, username, email: `${username}@example.invalid`,
    gamesPlayed: 0, gamesWon: 0, timesImpostor: 0, timesEliminated: 0,
  });
}

async function connect() {
  const socket = connectSocket(origin, { transports: ["websocket"], reconnection: false, timeout, autoConnect: false });
  sockets.add(socket);
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", (error) => {
      const cause = error.description?.message ?? error.description?.error?.message;
      reject(new Error(cause ? `${error.message}: ${cause}` : error.message));
    });
    socket.connect();
  });
  return socket;
}

async function request(socket, name, payload) {
  const ack = await socket.timeout(timeout).emitWithAck(name, payload);
  assert.equal(ack.success, true, `${name}: ${ack.code ?? "solicitud rechazada"}`);
  return ack.data;
}

async function openRoom(index) {
  const username = `Host${index}`;
  const [host, firstGuest, secondGuest] = await Promise.all([connect(), connect(), connect()]);
  const { room } = await request(host, "createRoom", { username, token: tokenFor(username), settings });
  const roomId = room.id;
  roomIds.add(roomId);
  const guests = await Promise.all([firstGuest, secondGuest].map((socket, guestIndex) =>
    request(socket, "joinRoom", { inviteRoomId: roomId, username: `Guest${guestIndex}` })));
  const clients = [host, firstGuest, secondGuest];
  const playing = index % 2 === 0;
  if (playing) {
    await Promise.all(clients.map((socket) => request(socket, "lobbyReady", { roomId })));
    await request(host, "startGame", { roomId });
  }
  return { roomId, playing, clients, guestSession: guests[0].session };
}

const sample = () => ({ attempts: 0, values: [], errors: {} });

async function record(metric, action) {
  metric.attempts++;
  const start = performance.now();
  try {
    await action();
    metric.values.push(performance.now() - start);
  } catch (error) {
    metric.errors[error.message] = (metric.errors[error.message] ?? 0) + 1;
  }
}

function stats(metric) {
  const sorted = metric.values.toSorted((a, b) => a - b);
  const percentile = (p) => sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null;
  return {
    attempts: metric.attempts, ok: sorted.length, failed: metric.attempts - sorted.length,
    p50Ms: percentile(.5), p95Ms: percentile(.95), maxMs: percentile(1), errors: metric.errors,
  };
}

function seeChat(socket, roomId, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("roomUpdated", onRoomUpdated);
      reject(new Error("roomUpdated: mensaje no recibido"));
    }, timeout);
    function onRoomUpdated(room) {
      if (!room.lobbyMessages?.some((entry) => entry.text === message)) return;
      clearTimeout(timer);
      socket.off("roomUpdated", onRoomUpdated);
      if (room.id !== roomId) return reject(new Error("roomUpdated: sala incorrecta"));
      resolve();
    }
    socket.on("roomUpdated", onRoomUpdated);
  });
}

const viewer = tokenFor("Viewer");
async function listRooms() {
  const response = await fetch(`${origin}/api/rooms/public`, {
    headers: { Authorization: `Bearer ${viewer}` }, signal: AbortSignal.timeout(timeout),
  });
  assert.equal(response.status, 200);
  return (await response.json()).rooms;
}

async function runStage(stage) {
  const setupStart = performance.now();
  const rooms = [];
  for (let offset = 0; offset < stage.rooms; offset += setupBatchSize) {
    const size = Math.min(setupBatchSize, stage.rooms - offset);
    const batch = await Promise.allSettled(Array.from({ length: size }, (_, index) => openRoom(offset + index)));
    const failures = batch.filter(({ status }) => status === "rejected");
    if (failures.length) {
      throw new Error(`${stage.name} tras ${rooms.length} salas: fallaron ${failures.length}/${size} aperturas (${failures[0].reason.message})`);
    }
    rooms.push(...batch.map(({ value }) => value));
    if (rooms.length < stage.rooms) await sleep(50);
  }
  const setupMs = round(performance.now() - setupStart);
  const waiting = rooms.filter(({ playing }) => !playing);
  const waitingIds = waiting.map(({ roomId }) => roomId).sort();
  const metrics = { snapshot: sample(), chatAck: sample(), chatDelivery: sample(), http: sample() };
  const loop = monitorEventLoopDelay({ resolution: 10 });
  const cpuStart = process.cpuUsage();
  const rssStart = process.memoryUsage.rss();
  let rssMax = rssStart;
  const start = performance.now();
  loop.enable();

  for (let step = 0; step < stage.seconds; step++) {
    await sleep(Math.max(0, start + step * 1_000 - performance.now()));
    const snapshots = rooms.flatMap(({ roomId, clients, playing }) => clients.map((socket) =>
      record(metrics.snapshot, async () => {
        const state = await request(socket, "getGameState", { roomId });
        assert.equal(state.room.id, roomId);
        assert.equal(state.room.players.length, 3);
        assert.equal(state.room.status, playing ? "playing" : "waiting");
      })));
    const chat = waiting.flatMap(({ roomId, clients }, index) => {
      const message = `QA-${stage.name}-${step}-${index}`;
      const deliveries = clients.map((socket) => record(metrics.chatDelivery, () => seeChat(socket, roomId, message)));
      return [...deliveries, record(metrics.chatAck, () => request(clients[step % clients.length], "sendLobbyMessage", { roomId, message }))];
    });
    const httpCall = record(metrics.http, async () => {
      const listed = await listRooms();
      assert.deepEqual(listed.map(({ id }) => id).sort(), waitingIds);
      assert.ok(listed.every((room) => room.playerCount === 3));
    });
    await Promise.all([...snapshots, ...chat, httpCall]);
    rssMax = Math.max(rssMax, process.memoryUsage.rss());
  }

  await sleep(Math.max(0, start + stage.seconds * 1_000 - performance.now()));
  const durationMs = round(performance.now() - start);
  loop.disable();
  const cpu = process.cpuUsage(cpuStart);
  const result = {
    ...stage, setupMs, durationMs, players: stage.rooms * 3, waiting: waiting.length,
    inGame: rooms.length - waiting.length, ...Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, stats(value)])),
    process: {
      rssStartMiB: round(rssStart / 2 ** 20), rssSampledMaxMiB: round(rssMax / 2 ** 20),
      cpuOneCorePercent: round((cpu.user + cpu.system) / (durationMs * 10)),
      eventLoopP95Ms: round(loop.percentile(95) / 1e6), eventLoopMaxMs: round(loop.max / 1e6),
    },
  };

  if (stage.name === "estres-2") {
    const resumes = sample();
    await Promise.all(rooms.map(({ roomId, clients, guestSession }) => record(resumes, async () => {
      clients[1].disconnect();
      sockets.delete(clients[1]);
      const socket = await connect();
      clients[1] = socket;
      const state = await request(socket, "resumeRoom", { roomId, resumeToken: guestSession.resumeToken });
      assert.equal(state.room.id, roomId);
      assert.ok(state.room.players.some((player) => player.socketId === guestSession.playerId && player.isOnline));
    })));
    result.reconnect = stats(resumes);
  }

  const cleanup = sample();
  await Promise.all(rooms.map(({ roomId, clients }) => record(cleanup, async () => {
    await request(clients[0], "leaveRoom", { roomId });
    assert.equal(getRoom(roomId), undefined);
    roomIds.delete(roomId);
  })));
  result.close = stats(cleanup);
  for (const { clients } of rooms) {
    for (const socket of clients) {
      socket.disconnect();
      sockets.delete(socket);
    }
  }
  result.roomsRemaining = (await listRooms()).length;
  result.passes = [result.snapshot, result.chatAck, result.chatDelivery, result.http, result.close, result.reconnect]
    .filter(Boolean).every(({ failed, p95Ms }, index) => failed === 0 && (index >= 4 || p95Ms <= p95BudgetMs))
    && result.roomsRemaining === 0;
  return result;
}

const results = [];
let fatalError;
try {
  for (const stage of stages) results.push(await runStage(stage));
} catch (error) {
  fatalError = error.message;
} finally {
  for (const roomId of roomIds) deleteRoom(roomId);
  for (const socket of sockets) socket.disconnect();
  await new Promise((resolve) => {
    io.close(resolve);
    http.closeAllConnections();
  });
  mock.restoreAll();
}

console.log(JSON.stringify({
  timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform,
  osRelease: release(), cpu: cpus()[0]?.model.trim(), logicalCpus: availableParallelism(),
  scope: "loopback, single process, simulated database, 3 players per room",
  setupBatchSize, acceptance: { p95BudgetMs, timeoutMs: timeout, maxErrors: 0 }, results, fatalError,
}, null, 2));
if (fatalError || results.some(({ passes }) => !passes)) process.exitCode = 1;
