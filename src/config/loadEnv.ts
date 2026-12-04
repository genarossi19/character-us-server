import dotenv from "dotenv";

export const nodeEnv = process.env.NODE_ENV || "development";

dotenv.config({
  path: [`.env.${nodeEnv}.local`, `.env.${nodeEnv}`, ".env"],
  quiet: true,
});
