import { Sequelize } from "sequelize";
import { nodeEnv } from "../config/loadEnv.ts";

if (!process.env.DB_CONNECTION_STRING) {
  throw new Error("DB_CONNECTION_STRING no está definida en el .env");
}

const sequelize = new Sequelize(process.env.DB_CONNECTION_STRING, {
  dialect: "postgres",
  logging: nodeEnv !== "production" ? console.log : false,
  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: false,
    },
  },
});

export default sequelize;
