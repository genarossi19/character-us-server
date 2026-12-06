import { nodeEnv } from "./loadEnv.ts";

const corsOrigins = [...new Set([
  process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  ...(process.env.CORS_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
])];

const required = [
  "DB_CONNECTION_STRING",
  "JWT_SECRET",
  "ADMIN_EMAIL",
  "ADMIN_HASH",
] as const;

const requiredForMode = nodeEnv === "production" ? [...required, "COOKIE_SECRET", "FRONTEND_ORIGIN"] : required;
for (const key of requiredForMode) {
  if (!process.env[key]) {
    throw new Error(`Variable de entorno requerida no definida: ${key}`);
  }
}

export const env = {
  DB_CONNECTION_STRING: process.env.DB_CONNECTION_STRING!,
  JWT_SECRET: process.env.JWT_SECRET!,
  JWT_ISSUER: process.env.JWT_ISSUER || "character-us-server",
  JWT_AUDIENCE: process.env.JWT_AUDIENCE || "character-us-client",
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID?.trim() || "",
  OTP_EMAIL_PROVIDER: process.env.OTP_EMAIL_PROVIDER?.trim() || "gmail",
  GMAIL_SENDER: process.env.GMAIL_SENDER?.trim() || "",
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID?.trim() || "",
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET?.trim() || "",
  GMAIL_REFRESH_TOKEN: process.env.GMAIL_REFRESH_TOKEN?.trim() || "",
  RESEND_API_KEY: process.env.RESEND_API_KEY?.trim() || "",
  PASSWORD_RESET_FROM: process.env.PASSWORD_RESET_FROM?.trim() || "",
  COOKIE_SECRET:
    process.env.COOKIE_SECRET || "dev-only-secret-change-in-production",
  ADMIN_EMAIL: process.env.ADMIN_EMAIL!,
  ADMIN_HASH: process.env.ADMIN_HASH!,
  PORT: parseInt(process.env.PORT || "3000", 10),
  NODE_ENV: nodeEnv,
  CORS_ORIGINS: corsOrigins,
} as const;
