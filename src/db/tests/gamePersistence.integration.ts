import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { QueryTypes } from "sequelize";
import type { Server } from "socket.io";

test("una partida guarda ganador, participantes y estadísticas en PostgreSQL", { timeout: 45_000 }, async (t) => {
  const { default: sequelize } = await import("../sequelize.ts");
  const { default: User } = await import("../models/User.ts");
  const { default: GameHistory } = await import("../models/GameHistory.ts");
  const { default: GamePlayer } = await import("../models/GamePlayer.ts");
  const { createRoom, joinRoom, deleteRoom } = await import("../../sockets/services/room.service.ts");
  const { castVote, startVotingPhase } = await import("../../sockets/services/game.service.ts");
  t.after(() => sequelize.close());

  await sequelize.transaction({ logging: false }, async (transaction) => {
    const options = { transaction, logging: false } as const;
    const tables = ["users", "game_history", "game_players"];
    for (const table of tables) {
      await sequelize.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`, options);
    }
    await sequelize.query("SET LOCAL search_path TO pg_temp, pg_catalog", options);
    const [{ count }] = await sequelize.query<{ count: number }>(
      `SELECT count(*)::integer AS count FROM pg_class
       WHERE relnamespace = pg_my_temp_schema() AND relname IN ('users', 'game_history', 'game_players')`,
      { ...options, type: QueryTypes.SELECT },
    );
    assert.equal(count, tables.length);

    const account = await User.create({
      username: "qa_host", email: "qa_host@example.invalid", password_hash: await bcrypt.hash("QA fixture", 4),
      email_verified_at: new Date(), games_played: 7,
    }, options);
    const userId = account.dataValues.id;
    const room = createRoom("qa-host", "AnfitrionQA", {
      category: crypto.randomUUID(), impostorCount: 1, totalRounds: 3, maxPlayers: 3,
      privacy: "private", password: "fixture-password", mode: "classic", playMode: "online",
      impostorsKnowEachOther: false, visibleVotes: true,
    }, "", userId, false, "QA persistencia");
    t.after(() => deleteRoom(room.id));
    assert.equal(joinRoom("qa-guest-a", room.code, "AnaQA", "", null, true, room.settings.password).error, undefined);
    assert.equal(joinRoom("qa-guest-b", room.code, "LeoQA", "", null, true, room.settings.password).error, undefined);
    const [host, impostor, guest] = [...room.players.values()];
    assert.equal(room.players.size, 3);
    room.status = "playing";
    room.currentRound = 1;
    impostor.isImpostor = true;
    const io = { to: () => ({ emit() {} }), sockets: { sockets: new Map() } } as unknown as Server;

    // Keep the application's writes on the connection that owns the temporary tables.
    const transactionSpy = t.mock.method(sequelize, "transaction", async (run: (tx: typeof transaction) => Promise<void>) => run(transaction));
    startVotingPhase(io, room);
    assert.equal(castVote(io, room, host.socketId, impostor.socketId).success, true);
    assert.equal(castVote(io, room, impostor.socketId, host.socketId).success, true);
    assert.equal(castVote(io, room, guest.socketId, impostor.socketId).success, true);
    assert.equal(transactionSpy.mock.callCount(), 1);
    await transactionSpy.mock.calls[0].result;

    const history = await GameHistory.findAll({ ...options, where: { room_id: room.id } });
    assert.equal(history.length, 1);
    assert.equal(history[0].get("winner"), "innocent");
    assert.equal(history[0].get("total_rounds"), 1);
    assert.equal(history[0].get("player_count"), 3);
    assert.ok(!("password" in history[0].dataValues.settings));

    const participants = await GamePlayer.findAll({ ...options, where: { game_id: history[0].dataValues.id } });
    assert.equal(participants.length, 3);
    assert.equal(participants.find((player) => player.get("player_name") === host.username)?.get("user_id"), userId);
    assert.equal(participants.filter((player) => player.get("user_id") === null).length, 2);
    assert.equal(participants.find((player) => player.get("was_impostor"))?.get("eliminated_round"), 1);

    await account.reload(options);
    assert.equal(account.get("games_played"), 8);
    assert.equal(account.get("games_won"), 1);
    assert.equal(account.get("innocent_wins"), 1);
    t.diagnostic("1 historial, 3 participantes, 2 invitados y games_played de 7 a 8 en tablas temporales.");
  });
});
