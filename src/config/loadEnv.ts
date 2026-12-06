import dotenv from "dotenv";

export const nodeEnv = process.env.NODE_ENV || "development";

if (nodeEnv === "production" || nodeEnv === "development") {
  dotenv.config({
    path: nodeEnv === "production" ? ".env" : ".env.development",
    quiet: true,
  });
}
