import type { Request, Response, NextFunction } from "express";
import { toAuthUser, verifyAccessToken, type AuthUser } from "../../auth/accessToken.ts";
import { env } from "../../config/env.ts";
import User, { hasVerifiedEmail } from "../../db/models/User.ts";

export type AuthPayload = AuthUser;

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

function getBearerToken(req: Request): string | null {
  const [scheme, token] = req.headers.authorization?.split(" ") || [];
  return scheme === "Bearer" && token ? token : null;
}

async function getAuthenticatedUser(req: Request, res: Response): Promise<AuthPayload | null> {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ message: "Inicia sesión para continuar." });
    return null;
  }

  const user = verifyAccessToken(token);
  if (!user) {
    res.status(403).json({ message: "Tu sesión venció o no es válida. Inicia sesión nuevamente." });
    return null;
  }

  try {
    const account = await User.findByPk(user.id, { logging: false });
    if (!account) {
      res.status(401).json({ message: "Tu cuenta ya no está disponible. Inicia sesión nuevamente." });
      return null;
    }
    if (!hasVerifiedEmail(account)) {
      res.status(403).json({ code: "EMAIL_VERIFICATION_REQUIRED", message: "Verifica tu correo al iniciar sesión." });
      return null;
    }
    return toAuthUser(account.dataValues);
  } catch {
    res.status(503).json({ message: "No pudimos comprobar tu cuenta en este momento." });
    return null;
  }
}

export async function authenticateToken(req: Request, res: Response, next: NextFunction) {
  const user = await getAuthenticatedUser(req, res);
  if (!user) return;

  req.user = user;
  next();
}

export async function authenticateAdmin(req: Request, res: Response, next: NextFunction) {
  const user = await getAuthenticatedUser(req, res);
  if (!user) return;

  if (user.email !== env.ADMIN_EMAIL) {
    return res.status(403).json({ message: "No tienes permiso para realizar esta acción." });
  }

  req.user = user;
  next();
}
