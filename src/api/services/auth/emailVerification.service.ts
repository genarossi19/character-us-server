import { randomBytes } from "node:crypto";
import { Op, QueryTypes } from "sequelize";
import { createOtp, hashAuthToken, hashOtp, OTP_ATTEMPTS, OTP_EMAILS_PER_HOUR, OTP_MINUTES, OTP_RESEND_SECONDS } from "../../../auth/otp.ts";
import User from "../../../db/models/User.ts";
import sequelize from "../../../db/sequelize.ts";
import { sendOtpEmail } from "./otpEmail.service.ts";

const limits = {
  otpMinutes: OTP_MINUTES,
  attempts: OTP_ATTEMPTS,
  resendSeconds: OTP_RESEND_SECONDS,
  maxEmails: OTP_EMAILS_PER_HOUR,
};

type VerificationAccount = { email: string; passwordHash: string } & (
  | { userId: null; username: string }
  | { userId: string; username: null }
);

export async function startEmailVerification(account: VerificationAccount): Promise<string | null> {
  const verificationToken = randomBytes(32).toString("hex");
  const tokenHash = hashAuthToken(verificationToken);
  const otp = createOtp();
  await sequelize.query(
    `DELETE FROM characterus_internal.email_verifications
     WHERE email <> $email AND expires_at <= now() AND send_window_started_at <= now() - interval '1 hour'`,
    { bind: { email: account.email }, logging: false },
  );

  return sequelize.transaction({ logging: false }, async (transaction) => {
    const [reserved] = await sequelize.query(
      `INSERT INTO characterus_internal.email_verifications AS verification
       (email, user_id, username, password_hash, token_hash, expires_at,
        otp_hash, otp_expires_at, attempts_left, sent_at, send_window_started_at, send_count)
     VALUES ($email, $userId, $username, $passwordHash, $tokenHash, now() + interval '1 hour',
       $otpHash, now() + $otpMinutes * interval '1 minute', $attempts, now(), now(), 1)
     ON CONFLICT (email) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       username = EXCLUDED.username,
       password_hash = EXCLUDED.password_hash,
       token_hash = EXCLUDED.token_hash,
       expires_at = EXCLUDED.expires_at,
       otp_hash = EXCLUDED.otp_hash,
       otp_expires_at = EXCLUDED.otp_expires_at,
       attempts_left = EXCLUDED.attempts_left,
       sent_at = EXCLUDED.sent_at,
       send_window_started_at = CASE WHEN verification.send_window_started_at <= now() - interval '1 hour'
         THEN now() ELSE verification.send_window_started_at END,
       send_count = CASE WHEN verification.send_window_started_at <= now() - interval '1 hour'
         THEN 1 ELSE verification.send_count + 1 END
     WHERE verification.sent_at <= now() - $resendSeconds * interval '1 second'
       AND (verification.send_window_started_at <= now() - interval '1 hour' OR verification.send_count < $maxEmails)
     RETURNING email`,
      {
        bind: { ...account, ...limits, tokenHash, otpHash: hashOtp("email-verification", tokenHash, otp) },
        type: QueryTypes.SELECT,
        transaction,
        logging: false,
      },
    );
    if (!reserved) return null;
    await sendOtpEmail(account.email, otp, "verification");
    return verificationToken;
  });
}

export async function resendVerificationOtp(verificationToken: string): Promise<"sent" | "limited" | "expired"> {
  const tokenHash = hashAuthToken(verificationToken);
  const otp = createOtp();
  return sequelize.transaction({ logging: false }, async (transaction) => {
    const [delivery] = await sequelize.query<{ email: string }>(
      `UPDATE characterus_internal.email_verifications
     SET otp_hash = $otpHash, otp_expires_at = now() + $otpMinutes * interval '1 minute',
       attempts_left = $attempts, sent_at = now(),
       send_window_started_at = CASE WHEN send_window_started_at <= now() - interval '1 hour'
         THEN now() ELSE send_window_started_at END,
       send_count = CASE WHEN send_window_started_at <= now() - interval '1 hour'
         THEN 1 ELSE send_count + 1 END
     WHERE token_hash = $tokenHash AND expires_at > now()
       AND sent_at <= now() - $resendSeconds * interval '1 second'
       AND (send_window_started_at <= now() - interval '1 hour' OR send_count < $maxEmails)
     RETURNING email`,
      {
        bind: { ...limits, tokenHash, otpHash: hashOtp("email-verification", tokenHash, otp) },
        type: QueryTypes.SELECT,
        transaction,
        logging: false,
      },
    );
    if (delivery) {
      await sendOtpEmail(delivery.email, otp, "verification");
      return "sent";
    }
    const [active] = await sequelize.query(
      `SELECT 1 FROM characterus_internal.email_verifications WHERE token_hash = $tokenHash AND expires_at > now()`,
      { bind: { tokenHash }, type: QueryTypes.SELECT, transaction, logging: false },
    );
    return active ? "limited" : "expired";
  });
}

export async function verifyAccountEmail(verificationToken: string, otp: string) {
  const tokenHash = hashAuthToken(verificationToken);
  return sequelize.transaction({ logging: false }, async (transaction) => {
    const [challenge] = await sequelize.query<{
      email: string; user_id: string | null; username: string | null; password_hash: string; matched: boolean;
    }>(
      `UPDATE characterus_internal.email_verifications
       SET attempts_left = attempts_left - 1
       WHERE token_hash = $tokenHash AND expires_at > now()
         AND otp_expires_at > now() AND attempts_left > 0
       RETURNING email, user_id, username, password_hash, otp_hash = $otpHash AS matched`,
      {
        bind: { tokenHash, otpHash: hashOtp("email-verification", tokenHash, otp) },
        type: QueryTypes.SELECT,
        transaction,
        logging: false,
      },
    );
    if (!challenge?.matched) return null;

    const email_verified_at = new Date();
    let account;
    if (challenge.user_id) {
      const [, [existing]] = await User.update({ email_verified_at }, {
        where: {
          id: challenge.user_id,
          password_hash: challenge.password_hash,
          google_sub: null,
          email_verified_at: null,
          [Op.and]: sequelize.where(sequelize.fn("lower", sequelize.col("email")), challenge.email),
        },
        returning: true, transaction, logging: false,
      });
      account = existing ?? null;
      if (account) {
        await sequelize.query(
          `DELETE FROM characterus_internal.password_recovery WHERE user_id = $userId`,
          { bind: { userId: challenge.user_id }, transaction, logging: false },
        );
      }
    } else {
      account = await User.create({
        email: challenge.email,
        username: challenge.username!,
        password_hash: challenge.password_hash,
        google_sub: null,
        email_verified_at,
      }, { transaction, logging: false });
    }

    await sequelize.query(
      `DELETE FROM characterus_internal.email_verifications WHERE token_hash = $tokenHash`,
      { bind: { tokenHash }, transaction, logging: false },
    );
    return account;
  });
}
