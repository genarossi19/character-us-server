import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import express from "express";
import { OAuth2Client } from "google-auth-library";

Object.assign(process.env, {
  DB_CONNECTION_STRING: "postgresql://test:test@localhost:5432/test",
  JWT_SECRET: "isolated-local-auth-test-secret-at-least-32-characters",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_HASH: "unused-in-tests",
  OTP_EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: "test-key",
  PASSWORD_RESET_FROM: "CharacterUs <cuentas@example.com>",
});

const { default: authRoutes } = await import("../../api/routes/auth.routes.ts");
const { default: statsRoutes } = await import("../../api/routes/stats.routes.ts");
const { default: User } = await import("../../db/models/User.ts");
const { default: sequelize } = await import("../../db/sequelize.ts");
const { createAccessToken, toAuthUser, verifyAccessToken } = await import("../accessToken.ts");
const { env } = await import("../../config/env.ts");
const { isOtpEmailConfigured, sendOtpEmail } = await import("../../api/services/auth/otpEmail.service.ts");
const { getPlayerCredential } = await import("../../game/playerCredential.ts");

test("la credencial respeta los umbrales y la prioridad de los logros", () => {
  const stats = { games_played: 0, games_won: 0, impostor_wins: 0, innocent_wins: 0 };
  assert.deepEqual(getPlayerCredential(stats), {
    rank: "rookie", next: { rank: "winner", metric: "games_won", current: 0, goal: 1 },
  });
  assert.equal(getPlayerCredential({ ...stats, games_played: 24, games_won: 1 }).rank, "winner");
  assert.deepEqual(getPlayerCredential({ ...stats, games_played: 25, games_won: 9, innocent_wins: 9 }), {
    rank: "veteran", next: { rank: "innocent", metric: "innocent_wins", current: 9, goal: 10 },
  });
  assert.equal(getPlayerCredential({ ...stats, games_played: 12, games_won: 10, innocent_wins: 10 }).rank, "innocent");
  assert.equal(getPlayerCredential({ ...stats, games_played: 25, games_won: 20, impostor_wins: 10, innocent_wins: 10 }).rank, "impostor");
  assert.deepEqual(getPlayerCredential({ ...stats, games_played: 80, games_won: 50, impostor_wins: 26, innocent_wins: 24 }), {
    rank: "legend", next: null,
  });
});

test("Gmail envía desde la cuenta autorizada al destinatario de cada OTP", async (t) => {
  const originalEnv = { ...env };
  Object.assign(env, {
    OTP_EMAIL_PROVIDER: "gmail",
    GMAIL_SENDER: "sender@gmail.com",
    GMAIL_CLIENT_ID: "test-client",
    GMAIL_CLIENT_SECRET: "test-secret",
    GMAIL_REFRESH_TOKEN: "",
  });
  t.after(() => Object.assign(env, originalEnv));
  assert.equal(isOtpEmailConfigured(), false);
  Object.assign(env, { GMAIL_REFRESH_TOKEN: "test-refresh-token" });
  assert.equal(isOtpEmailConfigured(), true);

  const request = t.mock.method(OAuth2Client.prototype, "request", async () => ({}));
  await sendOtpEmail("nuevo@example.com", "123456", "verification");
  await sendOtpEmail("existente@example.net", "012345", "recovery");
  assert.equal(request.mock.callCount(), 2);
  for (const [index, recipient] of ["nuevo@example.com", "existente@example.net"].entries()) {
    const options = request.mock.calls[index]!.arguments[0];
    assert.ok(options);
    assert.equal(options.url, "https://gmail.googleapis.com/gmail/v1/users/sender%40gmail.com/messages/send");
    const { raw } = options.data as { raw: string };
    const message = Buffer.from(raw, "base64url").toString();
    const headers = message.slice(0, message.indexOf("\r\n\r\n"));
    assert.ok(headers!.split("\r\n").includes("From: CharacterUs <sender@gmail.com>"));
    assert.ok(headers!.split("\r\n").includes(`To: ${recipient}`));
    const boundary = /multipart\/alternative; boundary="([^"]+)"/.exec(headers)?.[1];
    assert.ok(boundary);
    const [, plain, rich, end] = message.split(`--${boundary}`);
    assert.equal(end, "--\r\n");
    const related = /multipart\/related; type="text\/html"; boundary="([^"]+)"/.exec(rich!)?.[1];
    assert.ok(related);
    const [, html, brand, mascot, relatedEnd] = rich!.split(`--${related}`);
    assert.equal(relatedEnd, "--\r\n");
    const code = index === 0 ? "123456" : "012345";
    const avatar = index === 0 ? "astronaut" : "detective";
    for (const [part, type] of [[plain, "text/plain"], [html, "text/html"]] as const) {
      const [partHeaders, body] = part!.split("\r\n\r\n");
      assert.ok(partHeaders?.includes(`Content-Type: ${type}; charset=UTF-8`));
      const decoded = Buffer.from(body!, "base64").toString();
      assert.ok(decoded.includes(code));
      assert.match(decoded, index === 0 ? /Verifica tu correo/ : /Recupera tu contraseña/);
      if (type === "text/html") {
        assert.match(decoded, /<h1[^>]*>/);
        assert.ok(decoded.includes('src="cid:marca@characterus-front.onrender.com"'));
        assert.ok(decoded.includes(`src="cid:${avatar}@characterus-front.onrender.com"`));
        assert.ok(decoded.includes(`>${code}</strong>`));
      }
    }
    for (const [part, name] of [[brand, "marca"], [mascot, avatar]] as const) {
      const [partHeaders, encoded] = part!.split("\r\n\r\n");
      assert.ok(partHeaders?.includes("Content-Type: image/png"));
      assert.ok(partHeaders?.includes(`Content-ID: <${name}@characterus-front.onrender.com>`));
      const asset = Buffer.from(encoded!, "base64");
      assert.equal(asset.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.equal(asset[25], 2); // RGB opaco
    }
  }

  const log = t.mock.method(console, "error", () => {});
  request.mock.mockImplementationOnce(async () => {
    throw { response: { status: 400, data: { error: "invalid_grant", error_description: "private-details" } } };
  });
  await assert.rejects(sendOtpEmail("nuevo@example.com", "123456", "verification"), /Gmail no aceptó/);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /invalid_grant.*GMAIL_REFRESH_TOKEN/);
  assert.doesNotMatch(String(log.mock.calls[0]?.arguments[0]), /private-details|123456|nuevo@example\.com/);
});

test("registro local y contrato HTTP de recuperación", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/stats", statsRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const httpFetch = globalThis.fetch;
  const authUrl = `http://127.0.0.1:${address.port}/api/auth`;
  const post = (path: string, body: unknown) => httpFetch(`${authUrl}/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  const email = "jugador@example.com";
  const password = " clave 🔐 fuerte ";
  await t.test("guarda el nombre visible de la cuenta autenticada sin cambiar su usuario", async (s) => {
    const account = User.build({ username: "Mi_Usuario", email, email_verified_at: new Date() });
    const token = createAccessToken(toAuthUser(account.dataValues));
    s.mock.method(User, "findByPk", async (id: string) => {
      assert.equal(id, account.dataValues.id);
      return account;
    });
    const update = s.mock.method(User, "update", async (values: { display_name: string }, options: { where: { id: string } }) => {
      assert.deepEqual(options.where, { id: account.dataValues.id });
      assert.deepEqual(values, { display_name: "María Sol" });
      account.set(values);
      return [1];
    });
    const patch = (body: unknown, authorized = true) => httpFetch(`${authUrl}/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...(authorized ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    assert.equal((await patch({ name: "María Sol" }, false)).status, 401);
    for (const body of [
      { name: " " }, { name: "a".repeat(61) }, { name: "María", username: "otro" },
      { name: "María", credential: { rank: "legend" } }, { name: "María", games_won: 50 },
    ]) {
      assert.equal((await patch(body)).status, 400);
    }
    assert.equal(update.mock.callCount(), 0);
    const saved = await patch({ name: "  María Sol  " });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { name: "María Sol" });
    const me = await httpFetch(`${authUrl}/me`, { headers: { Authorization: `Bearer ${token}` } });
    const { user } = await me.json();
    assert.equal(user.name, "María Sol");
    assert.equal(user.username, "Mi_Usuario");
  });

  await t.test("recupera la credencial vigente de la sesión y solo admite lectura", async (s) => {
    const account = User.build({ username: "Mi_Usuario", email, email_verified_at: new Date(), password_hash: "privado" });
    const { id } = account.dataValues;
    const headers = { Authorization: `Bearer ${createAccessToken(toAuthUser(account.dataValues))}` };
    const lookup = s.mock.method(User, "findByPk", async (userId: string, options: { attributes?: string[] }) => {
      assert.equal(userId, id);
      if (!options.attributes) return account;
      const values = Object.fromEntries(options.attributes.map((attribute) => [attribute, account.get(attribute)]));
      return { dataValues: values, toJSON: () => values };
    });
    const statsUrl = `http://127.0.0.1:${address.port}/api/stats/me?id=otro&rank=legend&games_won=50`;
    assert.equal((await httpFetch(statsUrl)).status, 401);
    assert.equal((await httpFetch(statsUrl, { headers: { Authorization: "Bearer inválido" } })).status, 403);
    assert.equal((await httpFetch(statsUrl, { headers, method: "PATCH" })).status, 404);
    assert.equal(lookup.mock.callCount(), 0);

    const first = await httpFetch(statsUrl, { headers });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("cache-control"), "private, no-store");
    const profile = await first.json();
    assert.equal(profile.user.id, id);
    assert.equal(profile.user.password_hash, undefined);
    assert.equal(profile.user.email, undefined);
    assert.equal(profile.credential.rank, "rookie");

    account.set({ games_played: 1, games_won: 1, innocent_wins: 1 });
    const updated = await httpFetch(statsUrl, { headers });
    assert.equal(updated.status, 200);
    assert.deepEqual((await updated.json()).credential, {
      rank: "winner", next: { rank: "veteran", metric: "games_played", current: 1, goal: 25 },
    });
  });

  const signup = { username: "  Mi_Usuario  ", email: " Jugador@EXAMPLE.com ", password, confirmPassword: password };

  await t.test("el perfil público admite invitados y expone solo identidad y estadísticas públicas", async (s) => {
    const player = User.build({
      username: "Jugador", display_name: "Nombre público", email, password_hash: "privado",
      google_sub: "id-privado", email_verified_at: new Date(),
      games_played: 30, games_won: 12, impostor_wins: 10, innocent_wins: 2,
    });
    const { id } = player.dataValues;
    const url = `http://127.0.0.1:${address.port}/api/stats/user/`;
    const lookup = s.mock.method(User, "findByPk", async (requestedId: string, options: { attributes: string[] }) => {
      assert.ok(!options.attributes.some((field) => ["email", "password_hash", "google_sub", "email_verified_at"].includes(field)));
      // El modelo completo permite comprobar la lista de campos de salida.
      return requestedId === id ? player : null;
    });
    assert.equal((await httpFetch(url + "invitado/profile")).status, 400);
    assert.equal(lookup.mock.callCount(), 0);

    const response = await httpFetch(url + id + "/profile?rank=legend");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      user: {
        id, username: "Jugador", name: "Nombre público", games_played: 30, games_won: 12,
        times_impostor: 0, times_eliminated: 0, impostor_wins: 10, impostor_losses: 0,
        innocent_wins: 2, innocent_losses: 0,
      },
      credential: { rank: "impostor", next: { rank: "legend", metric: "games_won", current: 12, goal: 50 } },
    });
    assert.equal((await httpFetch(url + "11111111-1111-4111-8111-111111111111/profile")).status, 404);
  });

  await t.test("anuncia el registro con OTP sin escribir en la base", async (s) => {
    const query = s.mock.method(sequelize, "query", async () => []);
    const response = await httpFetch(`${authUrl}/signup`);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(query.mock.callCount(), 0);
  });

  await t.test("valida tipos, formato, confirmación y límite UTF-8 antes de consultar la BD", async (s) => {
    const lookup = s.mock.method(User, "findOne", async () => null);
    const cases = [
      [{ ...signup, username: 123 }, "username"],
      [{ ...signup, username: "ab" }, "username"],
      [{ ...signup, username: "mi usuario" }, "username"],
      [{ ...signup, email: "invalido" }, "email"],
      [{ ...signup, password: 123 }, "password"],
      [{ ...signup, password: "corta", confirmPassword: "corta" }, "password"],
      [{ ...signup, password: "é".repeat(37), confirmPassword: "é".repeat(37) }, "password"],
      [{ ...signup, confirmPassword: "distinta" }, "confirmPassword"],
    ] as const;
    for (const [body, field] of cases) {
      const response = await post("signup", body);
      assert.equal(response.status, 400);
      assert.ok((await response.json()).errors[field]?.length, field);
    }
    assert.equal(lookup.mock.callCount(), 0);
  });

  await t.test("el registro prepara el alta y recién emite un JWT al verificar el código", async (s) => {
    s.mock.method(User, "findOne", async () => null);
    let rows: object[] = [{ email }];
    const query = s.mock.method(sequelize, "query", async () => rows);
    s.mock.method(sequelize, "transaction", async (_options: unknown, work: (transaction: object) => Promise<unknown>) => work({}));
    const send = s.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
    const create = s.mock.method(User, "create", async (values: {
      username: string;
      email: string;
      password_hash: string;
      google_sub: null;
      email_verified_at: Date;
    }) => User.build(values));
    const response = await post("signup", { ...signup, google_sub: "ignored" });
    assert.equal(response.status, 202);
    const pending = await response.json();
    assert.equal(pending.code, "EMAIL_VERIFICATION_REQUIRED");
    assert.equal(pending.retryAfterSeconds, 600);
    assert.equal(pending.token, undefined);
    assert.equal(pending.user, undefined);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(send.mock.callCount(), 1);
    const [, queryOptions] = query.mock.calls[1]!.arguments as [string, { bind: { passwordHash: string; email: string; username: string; resendSeconds: number } }];
    const staged = queryOptions.bind;
    assert.equal(staged.email, email);
    assert.equal(staged.username, "Mi_Usuario");
    assert.equal(staged.resendSeconds, 600);
    assert.match(String(query.mock.calls[2]?.arguments[0]), /sent_at = statement_timestamp/);
    assert.ok(await bcrypt.compare(password, staged.passwordHash));

    const [, mailOptions] = send.mock.calls[0]!.arguments as [string, RequestInit];
    const otp = /\b[0-9]{6}\b/.exec(JSON.parse(String(mailOptions.body)).text)?.[0];
    assert.ok(otp);
    const verify = () => post("verify-email", { verificationToken: pending.verificationToken, otp });
    rows = [{ matched: false }];
    assert.equal((await verify()).status, 400);
    assert.equal(create.mock.callCount(), 0);
    rows = [{ matched: true, user_id: null, email, username: staged.username, password_hash: staged.passwordHash }];
    const completed = await verify();
    assert.equal(completed.status, 200);
    const [saved] = create.mock.calls[0]!.arguments;
    assert.ok(saved?.password_hash);
    assert.ok(saved.email_verified_at instanceof Date);
    assert.equal(saved.google_sub, null);
    const result = await completed.json();
    assert.equal(result.user.password_hash, undefined);
    assert.equal(verifyAccessToken(result.token)?.id, result.user.id);
  });

  await t.test("un OTP de verificación vencido no activa la cuenta ni emite una sesión", async (s) => {
    const query = s.mock.method(sequelize, "query", async () => []);
    s.mock.method(sequelize, "transaction", async (_options: unknown, work: (transaction: object) => Promise<unknown>) => work({}));
    const create = s.mock.method(User, "create", async () => { throw new Error("No debe crear una cuenta"); });
    const update = s.mock.method(User, "update", async () => { throw new Error("No debe verificar una cuenta"); });

    const response = await post("verify-email", { verificationToken: "a".repeat(64), otp: "123456" });

    assert.equal(response.status, 400);
    const result = await response.json();
    assert.equal(result.code, "INVALID_OTP");
    assert.equal(result.token, undefined);
    assert.equal(query.mock.callCount(), 1);
    assert.match(String(query.mock.calls[0].arguments[0]), /\botp_expires_at > now\(\)/);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(update.mock.callCount(), 0);
  });

  await t.test("devuelve conflicto si ya existe una cuenta", async (s) => {
    s.mock.method(User, "findOne", async () => User.build({ username: "Google", email, password_hash: null, google_sub: "google-id" }));
    const response = await post("signup", signup);
    assert.equal(response.status, 409);
    assert.ok((await response.json()).errors.email?.length);
  });

  await t.test("revierte la reserva si Resend rechaza el alta o el reenvío", async (s) => {
    s.mock.method(User, "findOne", async () => null);
    const create = s.mock.method(User, "create", async () => { throw new Error("El alta exige un OTP válido"); });
    const transaction = {};
    const query = s.mock.method(sequelize, "query", async () => [{ email }]);
    const commit = s.mock.fn();
    s.mock.method(sequelize, "transaction", async (_options: unknown, work: (transaction: object) => Promise<unknown>) => {
      const result = await work(transaction);
      commit();
      return result;
    });
    const send = s.mock.method(globalThis, "fetch", async () => Response.json({
      name: "validation_error", message: `You can only send testing emails to ${email}`,
    }, { status: 403 }));
    const log = s.mock.method(console, "error", () => {});

    const failed = await post("signup", signup);
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).verificationToken, undefined);
    assert.equal(commit.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(send.mock.callCount(), 1);
    assert.match(String(log.mock.calls[0]?.arguments[0]), /Resend.*verification.*HTTP 403/);
    assert.match(String(log.mock.calls[0]?.arguments[0]), /solo admite el destinatario asociado/);
    assert.ok(!String(log.mock.calls[0]?.arguments[0]).includes(email));
    assert.equal((query.mock.calls[1]?.arguments[1] as { transaction: object }).transaction, transaction);

    send.mock.mockImplementationOnce(async () => new Response(null, { status: 200 }));
    const retried = await post("signup", signup);
    assert.equal(retried.status, 202);
    const { verificationToken } = await retried.json();
    assert.equal(commit.mock.callCount(), 1);

    const resend = await post("resend-email-verification", { verificationToken });
    assert.equal(resend.status, 503);
    assert.equal(commit.mock.callCount(), 1);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(query.mock.callCount(), 6);
    assert.equal((query.mock.calls[5]?.arguments[1] as { transaction: object }).transaction, transaction);
  });

  await t.test("bloquea el JWT anterior y pide OTP tras comprobar la contraseña local", async (s) => {
    const account = User.build({ username: "Mi_Usuario", email, password_hash: await bcrypt.hash(password, 4) });
    s.mock.method(User, "findOne", async () => account);
    s.mock.method(User, "findByPk", async () => account);
    let secondsRemaining = 0;
    const stage = s.mock.method(sequelize, "query", async (sql: string) => {
      if (sql.includes('AS "retryAfterSeconds"')) return [{ retryAfterSeconds: secondsRemaining }];
      if (secondsRemaining && sql.includes("RETURNING email")) return [];
      return [{ email }];
    });
    s.mock.method(sequelize, "transaction", async (_options: unknown, work: (transaction: object) => Promise<unknown>) => work({}));
    const send = s.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
    const token = createAccessToken(toAuthUser(account.dataValues));
    const me = await httpFetch(`http://127.0.0.1:${address.port}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(me.status, 403);
    assert.equal((await me.json()).code, "EMAIL_VERIFICATION_REQUIRED");
    assert.equal((await post("login", { email, password: "Incorrecta" })).status, 401);
    assert.equal(stage.mock.callCount(), 0);
    const login = await post("login", { email, password });
    assert.equal(login.status, 403);
    const pending = await login.json();
    assert.equal(pending.code, "EMAIL_VERIFICATION_REQUIRED");
    assert.match(pending.verificationToken, /^[a-f0-9]{64}$/);
    assert.equal(pending.token, undefined);
    assert.equal(send.mock.callCount(), 1);

    const resend = () => post("resend-email-verification", { verificationToken: pending.verificationToken });
    secondsRemaining = 599;
    const limited = await resend();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "599");
    assert.equal((await limited.json()).retryAfterSeconds, 599);
    assert.equal(send.mock.callCount(), 1);
    secondsRemaining = 0;
    const accepted = await resend();
    assert.equal(accepted.status, 202);
    assert.equal((await accepted.json()).retryAfterSeconds, 600);
    assert.equal(send.mock.callCount(), 2);
    stage.mock.mockImplementation(async () => []);
    const expired = await resend();
    assert.equal(expired.status, 400);
    assert.equal((await expired.json()).code, "INVALID_VERIFICATION_TOKEN");
    assert.equal(send.mock.callCount(), 2);
  });

  await t.test("acepta solicitudes con respuesta genérica y envía OTP solo si la BD reservó un envío", async (s) => {
    const query = s.mock.method(sequelize, "query", async () => [{ email }]);
    const send = s.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
    const sent = await post("forgot-password", { email: signup.email });
    assert.equal(sent.status, 202);
    assert.equal(sent.headers.get("cache-control"), "no-store");
    const body = await sent.json();
    assert.equal(body.retryAfterSeconds, 60);
    const [url, options] = send.mock.calls[0]!.arguments as [string, RequestInit];
    assert.equal(url, "https://api.resend.com/emails");
    const mail = JSON.parse(String(options.body));
    assert.deepEqual(mail.to, [email]);
    const otp = /\b[0-9]{6}\b/.exec(mail.text)?.[0];
    assert.ok(otp);
    assert.ok(mail.html.includes(otp));
    assert.match(mail.html, /<h1[^>]*>Recupera tu contraseña/);
    assert.deepEqual(mail.attachments.map(({ content_id }: { content_id: string }) => content_id),
      ["marca@characterus-front.onrender.com", "detective@characterus-front.onrender.com"]);
    const [, queryOptions] = query.mock.calls[0]!.arguments as [string, { bind: { otpHash: string } }];
    assert.equal(queryOptions.bind.otpHash, createHmac("sha256", env.JWT_SECRET).update(`password-recovery:${email}:${otp}`).digest("hex"));
    assert.equal(JSON.stringify(body).includes(otp), false);

    query.mock.mockImplementation(async () => []);
    const skipped = await post("forgot-password", { email: "otro@example.com" });
    assert.equal(skipped.status, 202);
    assert.deepEqual(await skipped.json(), body);
    assert.equal(send.mock.callCount(), 1);
  });

  await t.test("reintenta un fallo transitorio de recuperación sin cambiar la respuesta pública", async (s) => {
    s.mock.method(sequelize, "query", async () => [{ email }]);
    const send = s.mock.method(globalThis, "fetch", async () => new Response(null, { status: 403 }));
    send.mock.mockImplementationOnce(async () => new Response(null, { status: 500 }));
    const log = s.mock.method(console, "error", () => {});

    const response = await post("forgot-password", { email });
    assert.equal(response.status, 202);
    assert.match((await response.json()).message, /^Si el correo/);
    assert.equal(send.mock.callCount(), 2);
    const [, first] = send.mock.calls[0]!.arguments as [string, RequestInit];
    const [, second] = send.mock.calls[1]!.arguments as [string, RequestInit];
    assert.equal(first.body, second.body);
    const key = new Headers(first.headers).get("Idempotency-Key");
    assert.ok(key);
    assert.equal(new Headers(second.headers).get("Idempotency-Key"), key);
    const logged = String(log.mock.calls[0]?.arguments[0]);
    assert.match(logged, /Resend.*recovery.*HTTP 403/);
    assert.ok(!logged.includes(email));
  });

  await t.test("solo autoriza el cambio con un OTP válido y persiste la contraseña hasheada", async (s) => {
    let queryRows: { verified?: boolean }[] = [];
    const query = s.mock.method(sequelize, "query", async () => queryRows);
    const numericOtp = await post("verify-reset-otp", { email, otp: 12345 });
    assert.equal(numericOtp.status, 400);
    assert.ok((await numericOtp.json()).errors.otp?.length);
    assert.equal(query.mock.callCount(), 0);
    const badOtp = await post("verify-reset-otp", { email, otp: "012345" });
    assert.equal(badOtp.status, 400);
    assert.equal((await badOtp.json()).code, "INVALID_OTP");

    queryRows = [{ verified: true }];
    const verified = await post("verify-reset-otp", { email, otp: "012345" });
    assert.equal(verified.status, 200);
    const { resetToken, expiresIn } = await verified.json();
    assert.equal(expiresIn, 600);
    assert.match(resetToken, /^[a-f0-9]{64}$/);
    const [, verifyOptions] = query.mock.calls[1]!.arguments as [string, { bind: { tokenHash: string } }];
    assert.equal(verifyOptions.bind.tokenHash, createHash("sha256").update(resetToken).digest("hex"));

    const mismatch = await post("reset-password", { resetToken, password, confirmPassword: "distinta" });
    assert.equal(mismatch.status, 400);
    assert.ok((await mismatch.json()).errors.confirmPassword?.length);
    assert.equal(query.mock.callCount(), 2);
    const updated = await post("reset-password", { resetToken, password, confirmPassword: password });
    assert.equal(updated.status, 204);
    assert.equal(await updated.text(), "");
    const [, resetOptions] = query.mock.calls[3]!.arguments as [string, { bind: { passwordHash: string } }];
    assert.ok(await bcrypt.compare(password, resetOptions.bind.passwordHash));

    queryRows = [];
    const replay = await post("reset-password", { resetToken, password, confirmPassword: password });
    assert.equal(replay.status, 400);
    assert.equal((await replay.json()).code, "INVALID_RESET_TOKEN");
  });
});
