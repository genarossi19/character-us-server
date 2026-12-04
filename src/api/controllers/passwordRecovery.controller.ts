import type { Request, Response } from "express";
import { z } from "zod";
import { emailSchema, newPasswordFields, passwordMismatch, passwordsMatch, validationErrors } from "../../auth/credentials.ts";
import { otpSchema, OTP_RESEND_SECONDS } from "../../auth/otp.ts";
import { isOtpEmailConfigured } from "../services/auth/otpEmail.service.ts";
import {
  requestPasswordReset,
  resetPassword,
  RESET_TOKEN_SECONDS,
  verifyPasswordResetOtp,
} from "../services/auth/passwordRecovery.service.ts";

const requestSchema = z.object({ email: emailSchema });
const verifySchema = requestSchema.extend({ otp: otpSchema });
const resetSchema = z.object({
  resetToken: z.string({ error: "Se requiere un token de recuperación." })
    .regex(/^[a-f0-9]{64}$/, { error: "El token de recuperación no es válido." }),
  ...newPasswordFields,
}).refine(passwordsMatch, passwordMismatch);

function invalidFields(res: Response, error: z.ZodError) {
  return res.status(400).json({ message: "Revisa los campos marcados.", errors: validationErrors(error) });
}

function unavailable(res: Response) {
  return res.status(503).json({ message: "La recuperación de contraseña no está disponible en este momento." });
}

export async function forgotPassword(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return invalidFields(res, parsed.error);
  if (!isOtpEmailConfigured()) return unavailable(res);

  try {
    await requestPasswordReset(parsed.data.email);
    return res.status(202).json({
      message: "Si el correo corresponde a una cuenta local verificada, podrás recibir un código de recuperación.",
      retryAfterSeconds: OTP_RESEND_SECONDS,
    });
  } catch {
    console.error("Error interno al solicitar recuperación de contraseña.");
    return unavailable(res);
  }
}

export async function verifyResetOtp(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return invalidFields(res, parsed.error);

  try {
    const { email, otp } = parsed.data;
    const resetToken = await verifyPasswordResetOtp(email, otp);
    if (!resetToken) {
      return res.status(400).json({
        code: "INVALID_OTP",
        message: "El código es incorrecto o ya no está disponible.",
      });
    }
    return res.json({ resetToken, expiresIn: RESET_TOKEN_SECONDS });
  } catch {
    console.error("Error interno al verificar un código de recuperación.");
    return unavailable(res);
  }
}

export async function completePasswordReset(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) return invalidFields(res, parsed.error);

  try {
    const { resetToken, password } = parsed.data;
    if (!await resetPassword(resetToken, password)) {
      return res.status(400).json({
        code: "INVALID_RESET_TOKEN",
        message: "La autorización ya no es válida. Solicita un nuevo código.",
      });
    }
    return res.sendStatus(204);
  } catch {
    console.error("Error interno al actualizar la contraseña.");
    return unavailable(res);
  }
}
