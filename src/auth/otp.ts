import { createHash, createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.ts";

export const OTP_MINUTES = 10;
export const OTP_ATTEMPTS = 5;
export const OTP_RESEND_SECONDS = 60;
export const EMAIL_VERIFICATION_RESEND_SECONDS = 10 * 60;
export const OTP_EMAILS_PER_HOUR = 5;

export const otpSchema = z.string({ error: "Ingresa el código de 6 dígitos." })
  .regex(/^[0-9]{6}$/, { error: "El código debe tener 6 dígitos." });

export function createOtp(): string {
  return randomInt(1_000_000).toString().padStart(6, "0");
}

export function hashOtp(purpose: "email-verification" | "password-recovery", scope: string, otp: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(`${purpose}:${scope}:${otp}`).digest("hex");
}

export function hashAuthToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
