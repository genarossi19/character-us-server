import assert from "node:assert/strict";
import { test } from "node:test";
import { Sequelize } from "sequelize";
import { postgresTlsConfig } from "../postgresTls.ts";

test("Sequelize conserva la validación TLS ante los modos de conexión de PostgreSQL", async () => {
  const url = "postgresql://qa:example@127.0.0.1:1/qa";
  for (const mode of ["require", "verify-ca", "verify-full"]) {
    const config = postgresTlsConfig(`${url}?application_name=qa&sslmode=${mode}`);
    const sequelize = new Sequelize(config.connectionString, { dialectOptions: { ssl: config.ssl }, logging: false });
    try {
      const { dialectOptions } = Reflect.get(sequelize, "options");
      assert.deepEqual(dialectOptions.ssl, { rejectUnauthorized: true });
      assert.equal(dialectOptions.application_name, "qa");
    } finally {
      await sequelize.close();
    }
  }
});

test("permite configurar una CA explícita sin depender del formato multilínea del entorno", () => {
  const { ssl } = postgresTlsConfig("postgresql://qa:example@127.0.0.1:1/qa", " CERTIFICADO\\nDE QA ");
  assert.deepEqual(ssl, { rejectUnauthorized: true, ca: "CERTIFICADO\nDE QA" });
});
