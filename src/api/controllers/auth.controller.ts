import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { UniqueConstraintError } from "sequelize";
import { env } from "../../config/env.ts";
import { GoogleAuthError, verifyGoogleCredential } from "../../auth/google.ts";
import { findOrCreateGoogleUser } from "../services/auth/google.service.ts";
import User, { findUserByEmail, hasVerifiedEmail } from "../../db/models/User.ts";
import { emailSchema, newPasswordFields, passwordMismatch, passwordsMatch, validationErrors } from "../../auth/credentials.ts";
import { otpSchema, OTP_RESEND_SECONDS } from "../../auth/otp.ts";
import { resendVerificationOtp, startEmailVerification, verifyAccountEmail } from "../services/auth/emailVerification.service.ts";
import { isOtpEmailConfigured, OtpEmailError } from "../services/auth/otpEmail.service.ts";
import { findAccountSession, isAccountSessionRequest, issueAccountSession, revokeAccountSession } from "../../auth/accountSession.ts";
import {
  ACCESS_TOKEN_EXPIRES_IN_SECONDS,
  createAccessToken,
  toAuthUser,
  type AuthUser,
} from "../../auth/accessToken.ts";

const signupSchema = z
  .object({
    username: z
      .string({ error: "Ingresa un nombre de usuario." })
      .trim()
      .min(3, { error: "El nombre de usuario debe tener al menos 3 caracteres." })
      .max(30, { error: "El nombre de usuario puede tener hasta 30 caracteres." })
      .regex(/^[a-zA-Z0-9_]+$/, {
        error: "El nombre de usuario solo puede usar letras, números y guion bajo, sin espacios.",
      }),
    email: emailSchema,
    ...newPasswordFields,
  })
  .refine(passwordsMatch, passwordMismatch);

const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: "Ingresa tu contraseña." })
    .min(1, { error: "Ingresa tu contraseña." })
    .max(72, { error: "La contraseña puede tener hasta 72 caracteres." }),
});

const verificationTokenSchema = z.object({
  verificationToken: z.string({ error: "Se requiere una autorización de verificación." })
    .regex(/^[a-f0-9]{64}$/, { error: "La autorización de verificación no es válida." }),
});
const verifyEmailSchema = verificationTokenSchema.extend({ otp: otpSchema });

function authResponse(user: AuthUser) {
  return {
    user: { ...user, isGuest: false },
    token: createAccessToken(user),
    tokenType: "Bearer" as const,
    expiresIn: ACCESS_TOKEN_EXPIRES_IN_SECONDS,
  };
}

const googleSchema = z.object({ credential: z.string().trim().min(1).max(16_384) });

export async function googleLogin(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (!req.is("application/json")) {
    return res.status(415).json({ message: "Envia la credencial como application/json." });
  }
  const origin = req.get("origin");
  if (origin && !env.CORS_ORIGINS.includes(origin)) {
    return res.status(403).json({ message: "Origen no permitido." });
  }
  const parsed = googleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Envia una credencial de Google valida.", errors: validationErrors(parsed.error) });
  }

  try {
    const identity = await verifyGoogleCredential(parsed.data.credential);
    const user = await findOrCreateGoogleUser(identity);
    const authUser = toAuthUser(user.dataValues);
    if (origin) await issueAccountSession(req, res, authUser.id);
    return res.json(authResponse(authUser));
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return res.status(error.status).json({ message: error.message });
    }
    // Errores de Sequelize pueden contener email y SQL: no volcar el objeto.
    console.error("Error interno al iniciar sesion con Google.");
    return res.status(500).json({ message: "No pudimos iniciar sesion. Intenta nuevamente." });
  }
}

export async function refreshGoogleSession(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (!isAccountSessionRequest(req)) return res.status(403).json({ message: "Origen no permitido." });
  try {
    const userId = await findAccountSession(req);
    const user = userId ? await User.findByPk(userId) : null;
    if (!user?.get("google_sub")) return res.status(401).json({ message: "La sesión ya no está disponible." });
    return res.json(authResponse(toAuthUser(user.dataValues)));
  } catch {
    return res.status(503).json({ message: "No pudimos renovar la sesión en este momento." });
  }
}

export async function closeGoogleSession(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (!isAccountSessionRequest(req)) return res.status(403).json({ message: "Origen no permitido." });
  try {
    await revokeAccountSession(req, res);
    return res.sendStatus(204);
  } catch {
    return res.status(503).json({ message: "No pudimos cerrar la sesión en este momento." });
  }
}

export function checkSignup(_req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (!isOtpEmailConfigured()) return verificationUnavailable(res);
  return res.status(204).end();
}

export async function signup(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Revisa los campos marcados.",
      errors: validationErrors(parsed.error),
    });
  }

  const { username, email, password } = parsed.data;

  try {
    const existing = await findUserByEmail(email);
    if (existing) {
      return duplicateEmail(res);
    }
    if (!isOtpEmailConfigured()) return verificationUnavailable(res);

    const passwordHash = await bcrypt.hash(password, 12);
    const verificationToken = await startEmailVerification({ email, passwordHash, userId: null, username });
    return verificationPending(res, 202, verificationToken);
  } catch (error) {
    if (!(error instanceof OtpEmailError)) console.error("Error interno al solicitar el registro.");
    return verificationUnavailable(res);
  }
}

function duplicateEmail(res: Response) {
  const message = "El correo electrónico ya está registrado.";
  return res.status(409).json({ message, errors: { email: [message] } });
}

export async function login(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Revisa los campos marcados.",
      errors: validationErrors(parsed.error),
    });
  }

  const { email, password } = parsed.data;

  try {
    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: "El correo o la contraseña no son correctos." });
    }

    const { id, password_hash: passwordHash, google_sub: googleSub } = user.dataValues;
    if (googleSub || !passwordHash || !await bcrypt.compare(password, passwordHash)) {
      return res.status(401).json({ message: "El correo o la contraseña no son correctos." });
    }

    if (!hasVerifiedEmail(user)) {
      if (!isOtpEmailConfigured()) return verificationUnavailable(res);
      const verificationToken = await startEmailVerification({ email, passwordHash, userId: id, username: null });
      return verificationPending(res, 403, verificationToken);
    }
    return res.json(authResponse(toAuthUser(user.dataValues)));
  } catch (error) {
    if (error instanceof OtpEmailError) return verificationUnavailable(res);
    console.error("Error interno al iniciar sesión.");
    return res.status(500).json({ message: "No pudimos iniciar sesión. Intenta nuevamente." });
  }
}

function verificationRateLimited(res: Response) {
  return res.set("Retry-After", String(OTP_RESEND_SECONDS)).status(429).json({
    code: "VERIFICATION_RATE_LIMITED",
    message: "Espera antes de volver a solicitar un código.",
    retryAfterSeconds: OTP_RESEND_SECONDS,
  });
}

function verificationPending(res: Response, status: 202 | 403, verificationToken: string | null) {
  if (!verificationToken) return verificationRateLimited(res);
  return res.status(status).json({
    code: "EMAIL_VERIFICATION_REQUIRED",
    message: "Ingresa el código que enviamos a tu correo para confirmar tu cuenta.",
    verificationToken,
    retryAfterSeconds: OTP_RESEND_SECONDS,
  });
}

function verificationUnavailable(res: Response) {
  return res.status(503).json({ message: "La verificación de correo no está disponible en este momento." });
}

export async function verifyEmail(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = verifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Revisa los campos marcados.", errors: validationErrors(parsed.error) });
  }
  try {
    const account = await verifyAccountEmail(parsed.data.verificationToken, parsed.data.otp);
    if (!account) return res.status(400).json({ code: "INVALID_OTP", message: "El código es incorrecto o ya no está disponible." });
    return res.json(authResponse(toAuthUser(account.dataValues)));
  } catch (error) {
    if (error instanceof UniqueConstraintError) return duplicateEmail(res);
    console.error("Error interno al verificar correo.");
    return verificationUnavailable(res);
  }
}

export async function resendEmailVerification(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = verificationTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Revisa los campos marcados.", errors: validationErrors(parsed.error) });
  }
  if (!isOtpEmailConfigured()) return verificationUnavailable(res);
  try {
    const result = await resendVerificationOtp(parsed.data.verificationToken);
    if (result === "limited") return verificationRateLimited(res);
    if (result === "expired") {
      return res.status(400).json({
        code: "INVALID_VERIFICATION_TOKEN",
        message: "La autorización venció o ya se usó. Vuelve al registro o al inicio de sesión.",
      });
    }
    return res.status(202).json({ message: "Solicitaste un nuevo código.", retryAfterSeconds: OTP_RESEND_SECONDS });
  } catch (error) {
    if (!(error instanceof OtpEmailError)) console.error("Error interno al reenviar un código de verificación.");
    return verificationUnavailable(res);
  }
}

export function getCurrentUser(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Inicia sesión para continuar." });
  return res.json({ user: { ...req.user, isGuest: false } });
}

const displayNameSchema = z.object({
  name: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]+$/u),
}).strict();

export async function updateDisplayName(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  if (!req.user) return res.status(401).json({ message: "Inicia sesión para continuar." });

  const parsed = displayNameSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Ingresa un nombre de 1 a 60 caracteres, sin saltos de línea." });
  }

  const { name } = parsed.data;
  try {
    const [updated] = await User.update({ display_name: name }, { where: { id: req.user.id }, logging: false });
    if (!updated) return res.status(404).json({ message: "No se encontró tu cuenta." });
    return res.json({ name });
  } catch {
    return res.status(503).json({ message: "No pudimos guardar tu nombre. Intenta nuevamente." });
  }
}
