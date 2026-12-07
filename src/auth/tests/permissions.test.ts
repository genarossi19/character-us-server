import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";

test("la API de catálogo reserva las escrituras al administrador verificado", async (t) => {
  process.env.NODE_ENV = "test";
  process.env.DB_CONNECTION_STRING = "postgres://test:test@127.0.0.1:1/test";
  process.env.JWT_SECRET = "catalog-permissions-test-only";
  process.env.ADMIN_EMAIL = "catalog-admin@example.invalid";
  process.env.ADMIN_HASH = "unused";

  const { createAccessToken, toAuthUser } = await import("../accessToken.ts");
  const { default: User } = await import("../../db/models/User.ts");
  const { default: Category } = await import("../../db/models/Category.ts");
  const { default: Character } = await import("../../db/models/Character.ts");
  const { default: categoryRoutes } = await import("../../api/routes/category.routes.ts");
  const { default: characterRoutes } = await import("../../api/routes/character.routes.ts");

  const admin = User.build({ username: "catalog_admin", email: process.env.ADMIN_EMAIL, password_hash: null, email_verified_at: new Date() });
  const player = User.build({ username: "catalog_player", email: "catalog-player@example.invalid", password_hash: null, email_verified_at: new Date() });
  const accounts = new Map([admin, player].map((user) => [user.dataValues.id, user]));
  t.mock.method(User, "findByPk", async (id: string) => accounts.get(id) ?? null);

  const category = { id: crypto.randomUUID(), name: "Categoría QA", status: "active" } as const;
  const saveCategory = t.mock.method(Category, "create", async () => Category.build(category));
  const saveCharacter = t.mock.method(Character, "create", async () => Character.build({ name: "Personaje QA", category_id: category.id }));
  const findCategory = t.mock.method(Category, "findByPk", async () => null);
  const findCharacter = t.mock.method(Character, "findByPk", async () => null);
  const app = express();
  app.use(express.json());
  app.use("/api/category", categoryRoutes);
  app.use("/api/character", characterRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const write = (path: string, method: string, token?: string) => fetch(`http://127.0.0.1:${address.port}/api/${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ name: "Registro QA", category_id: category.id }),
  });
  const playerToken = createAccessToken(toAuthUser(player.dataValues));
  const adminToken = createAccessToken(toAuthUser(admin.dataValues));

  for (const resource of ["category", "character"]) {
    for (const method of ["POST", "PUT", "DELETE"]) {
      const path = method === "POST" ? resource : `${resource}/${category.id}`;
      const guestResponse = await write(path, method);
      const playerResponse = await write(path, method, playerToken);
      assert.equal(guestResponse.status, 401, `${method} ${resource} sin sesión`);
      assert.equal(playerResponse.status, 403, `${method} ${resource} con cuenta sin permisos`);
      await guestResponse.json();
      await playerResponse.json();
    }
  }
  assert.equal(saveCategory.mock.callCount(), 0);
  assert.equal(saveCharacter.mock.callCount(), 0);
  assert.equal(findCategory.mock.callCount(), 0);
  assert.equal(findCharacter.mock.callCount(), 0);

  for (const resource of ["category", "character"]) {
    const response = await write(resource, "POST", adminToken);
    assert.equal(response.status, 201, `POST ${resource} con administrador`);
    await response.json();
  }
  assert.equal(saveCategory.mock.callCount(), 1);
  assert.equal(saveCharacter.mock.callCount(), 1);
});
