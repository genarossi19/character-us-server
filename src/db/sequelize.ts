import { Sequelize } from "sequelize";
import { nodeEnv } from "../config/loadEnv.ts";
import { postgresTlsConfig } from "./postgresTls.ts";

if (!process.env.DB_CONNECTION_STRING) {
  throw new Error("DB_CONNECTION_STRING no está definida en el .env");
}

const { connectionString, ssl } = postgresTlsConfig(process.env.DB_CONNECTION_STRING, process.env.DB_SSL_CA);

const sequelize = new Sequelize(connectionString, {
  dialect: "postgres",
  logging: nodeEnv !== "production" ? console.log : false,
  dialectOptions: { ssl },
});

export default sequelize;
