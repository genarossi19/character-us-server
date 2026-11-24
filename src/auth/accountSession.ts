import { createHash, randomBytes } from "node:crypto";
import type { Request, Response, CookieOptions } from "express";
import { DataTypes, Model, Op } from "sequelize";
import sequelize from "../db/sequelize.ts";
import { env } from "../config/env.ts";

const LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
const COOKIE_NAME = "characterus_account";
const cookieOptions = (): CookieOptions => {
  const secure = env.NODE_ENV === "production";
  return { httpOnly: true, secure, sameSite: secure ? "none" : "lax", partitioned: secure, path: "/api/auth" };
};

export const AccountSession = sequelize.define<Model<{ token_hash: string; user_id: string; expires_at: Date }>>(
  "AccountSession",
  {
    token_hash: { type: DataTypes.STRING(64), primaryKey: true },
    user_id: { type: DataTypes.UUID, allowNull: false },
    expires_at: { type: DataTypes.DATE, allowNull: false },
  },
  { tableName: "account_sessions", schema: "characterus_internal", timestamps: false },
);

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function readSessionHash(req: Request): string | null {
  const token = req.headers.cookie?.match(/(?:^|;\s*)characterus_account=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? hash(token) : null;
}

export function isAccountSessionRequest(req: Request): boolean {
  const origin = req.get("origin");
  return Boolean(req.is("application/json") && origin && env.CORS_ORIGINS.includes(origin));
}

export async function issueAccountSession(req: Request, res: Response, userId: string): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  const oldHash = readSessionHash(req);
  await sequelize.transaction({ logging: false }, async (transaction) => {
    await AccountSession.destroy({ where: { user_id: userId, expires_at: { [Op.lte]: now } }, transaction, logging: false });
    if (oldHash) await AccountSession.destroy({ where: { token_hash: oldHash }, transaction, logging: false });
    await AccountSession.create({ token_hash: hash(token), user_id: userId, expires_at: new Date(+now + LIFETIME_MS) }, { transaction, logging: false });
  });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: LIFETIME_MS });
}

export async function findAccountSession(req: Request): Promise<string | null> {
  const token_hash = readSessionHash(req);
  if (!token_hash) return null;
  const session = await AccountSession.findOne({ where: { token_hash, expires_at: { [Op.gt]: new Date() } }, logging: false });
  return session?.dataValues.user_id ?? null;
}

export async function revokeAccountSession(req: Request, res: Response): Promise<void> {
  const token_hash = readSessionHash(req);
  if (token_hash) await AccountSession.destroy({ where: { token_hash }, logging: false });
  res.clearCookie(COOKIE_NAME, cookieOptions());
}
