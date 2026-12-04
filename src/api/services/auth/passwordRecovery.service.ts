import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { QueryTypes } from "sequelize";
import { createOtp, hashAuthToken, hashOtp, OTP_ATTEMPTS, OTP_EMAILS_PER_HOUR, OTP_MINUTES, OTP_RESEND_SECONDS } from "../../../auth/otp.ts";
import sequelize from "../../../db/sequelize.ts";
import { sendOtpEmail } from "./otpEmail.service.ts";

export const RESET_TOKEN_SECONDS = 600;

export async function requestPasswordReset(email: string): Promise<void> {
  const otp = createOtp();
  const [delivery] = await sequelize.query<{ email: string }>(
    `WITH reserved AS (
       INSERT INTO characterus_internal.password_recovery AS recovery
         (user_id, otp_hash, otp_expires_at, attempts_left, sent_at, send_window_started_at, send_count)
       SELECT id, $otpHash, now() + $otpMinutes * interval '1 minute', $attempts, now(), now(), 1
       FROM public.users
       WHERE lower(email) = $email AND google_sub IS NULL AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL
       ON CONFLICT (user_id) DO UPDATE SET
         otp_hash = EXCLUDED.otp_hash,
         otp_expires_at = EXCLUDED.otp_expires_at,
         attempts_left = EXCLUDED.attempts_left,
         sent_at = EXCLUDED.sent_at,
         send_window_started_at = CASE WHEN recovery.send_window_started_at <= now() - interval '1 hour'
           THEN now() ELSE recovery.send_window_started_at END,
         send_count = CASE WHEN recovery.send_window_started_at <= now() - interval '1 hour'
           THEN 1 ELSE recovery.send_count + 1 END
       WHERE recovery.sent_at <= now() - $resendSeconds * interval '1 second'
         AND (recovery.send_window_started_at <= now() - interval '1 hour' OR recovery.send_count < $maxEmails)
       RETURNING user_id
     )
     SELECT users.email FROM reserved JOIN public.users ON users.id = reserved.user_id`,
    {
      bind: {
        email,
        otpHash: hashOtp("password-recovery", email, otp),
        otpMinutes: OTP_MINUTES,
        attempts: OTP_ATTEMPTS,
        resendSeconds: OTP_RESEND_SECONDS,
        maxEmails: OTP_EMAILS_PER_HOUR,
      },
      type: QueryTypes.SELECT,
      logging: false,
    },
  );

  // La respuesta HTTP conserva el mismo resultado y no espera al proveedor de correo.
  if (delivery) void sendOtpEmail(delivery.email, otp, "recovery").catch(() => {});
}

export async function verifyPasswordResetOtp(email: string, otp: string): Promise<string | null> {
  const resetToken = randomBytes(32).toString("hex");
  const [result] = await sequelize.query<{ verified: boolean | null }>(
    `UPDATE characterus_internal.password_recovery AS recovery
     SET attempts_left = recovery.attempts_left - 1,
         otp_hash = CASE WHEN recovery.otp_hash = $otpHash OR recovery.attempts_left = 1
           THEN NULL ELSE recovery.otp_hash END,
         reset_token_hash = CASE WHEN recovery.otp_hash = $otpHash
           THEN $tokenHash ELSE recovery.reset_token_hash END,
         reset_expires_at = CASE WHEN recovery.otp_hash = $otpHash
           THEN now() + $tokenSeconds * interval '1 second' ELSE recovery.reset_expires_at END
     FROM public.users
     WHERE users.id = recovery.user_id AND lower(users.email) = $email
       AND users.google_sub IS NULL AND users.password_hash IS NOT NULL AND users.email_verified_at IS NOT NULL
       AND recovery.otp_hash IS NOT NULL AND recovery.attempts_left > 0 AND recovery.otp_expires_at > now()
     RETURNING recovery.reset_token_hash = $tokenHash AS verified`,
    {
      bind: { email, otpHash: hashOtp("password-recovery", email, otp), tokenHash: hashAuthToken(resetToken), tokenSeconds: RESET_TOKEN_SECONDS },
      type: QueryTypes.SELECT,
      logging: false,
    },
  );
  return result?.verified ? resetToken : null;
}

export async function resetPassword(resetToken: string, password: string): Promise<boolean> {
  const tokenHash = hashAuthToken(resetToken);
  // La consulta inicial evita calcular bcrypt para tokens arbitrarios.
  const [validToken] = await sequelize.query(
    `SELECT 1 FROM characterus_internal.password_recovery
     WHERE reset_token_hash = $tokenHash AND reset_expires_at > now()`,
    { bind: { tokenHash }, type: QueryTypes.SELECT, logging: false },
  );
  if (!validToken) return false;

  const passwordHash = await bcrypt.hash(password, 12);
  // La escritura de la contraseña y el consumo del token forman una sola operación atómica.
  const [updated] = await sequelize.query(
    `WITH consumed AS (
       UPDATE characterus_internal.password_recovery AS recovery
       SET reset_token_hash = NULL, reset_expires_at = NULL, otp_hash = NULL, attempts_left = 0
       FROM public.users
       WHERE users.id = recovery.user_id AND users.google_sub IS NULL AND users.password_hash IS NOT NULL
         AND users.email_verified_at IS NOT NULL
         AND recovery.reset_token_hash = $tokenHash AND recovery.reset_expires_at > now()
       RETURNING recovery.user_id
     )
     UPDATE public.users SET password_hash = $passwordHash, updated_at = now()
     FROM consumed
     WHERE users.id = consumed.user_id AND users.google_sub IS NULL AND users.password_hash IS NOT NULL
       AND users.email_verified_at IS NOT NULL
     RETURNING users.id`,
    { bind: { tokenHash, passwordHash }, type: QueryTypes.SELECT, logging: false },
  );
  return Boolean(updated);
}
