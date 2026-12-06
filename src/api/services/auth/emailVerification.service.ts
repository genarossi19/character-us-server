import { randomBytes } from "node:crypto";
import { Op, QueryTypes, type Transaction } from "sequelize";
import { authResponse, toAuthUser } from "../../../auth/accessToken.ts";
import { createOtp, EMAIL_VERIFICATION_RESEND_SECONDS, hashAuthToken, hashOtp, OTP_ATTEMPTS, OTP_EMAILS_PER_HOUR, OTP_MINUTES } from "../../../auth/otp.ts";
import User from "../../../db/models/User.ts";
import sequelize from "../../../db/sequelize.ts";
import { sendOtpEmail } from "./otpEmail.service.ts";

const limits = {
  otpMinutes: OTP_MINUTES,
  attempts: OTP_ATTEMPTS,
  resendSeconds: EMAIL_VERIFICATION_RESEND_SECONDS,
  maxEmails: OTP_EMAILS_PER_HOUR,
};

async function deliverVerificationOtp(email: string, otp: string, tokenHash: string, transaction: Transaction) {
  await sendOtpEmail(email, otp, "verification");
  await sequelize.query(
    `UPDATE characterus_internal.email_verifications
     SET sent_at = statement_timestamp(), otp_expires_at = statement_timestamp() + $otpMinutes * interval '1 minute'
     WHERE token_hash = $tokenHash`,
    { bind: { tokenHash, otpMinutes: OTP_MINUTES }, transaction, logging: false },
  );
}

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
    await deliverVerificationOtp(account.email, otp, tokenHash, transaction);
    return verificationToken;
  });
}

export async function resendVerificationOtp(verificationToken: string): Promise<"sent" | "expired" | { retryAfterSeconds: number }> {
  const tokenHash = hashAuthToken(verificationToken);
  const otp = createOtp();
  return sequelize.transaction({ logging: false }, async (transaction) => {
    const [delivery] = await sequelize.query<{ email: string }>(
      `UPDATE characterus_internal.email_verifications
     SET otp_hash = $otpHash, attempts_left = $attempts,
       send_window_started_at = CASE WHEN send_window_started_at <= now() - interval '1 hour'
         THEN now() ELSE send_window_started_at END,
       send_count = CASE WHEN send_window_started_at <= now() - interval '1 hour'
         THEN 1 ELSE send_count + 1 END
     WHERE token_hash = $tokenHash AND expires_at > now()
       AND sent_at <= now() - $resendSeconds * interval '1 second'
       AND (send_window_started_at <= now() - interval '1 hour' OR send_count < $maxEmails)
     RETURNING email`,
      {
        bind: {
          attempts: limits.attempts, resendSeconds: limits.resendSeconds, maxEmails: limits.maxEmails,
          tokenHash, otpHash: hashOtp("email-verification", tokenHash, otp),
        },
        type: QueryTypes.SELECT,
        transaction,
        logging: false,
      },
    );
    if (delivery) {
      await deliverVerificationOtp(delivery.email, otp, tokenHash, transaction);
      return "sent";
    }
    const [active] = await sequelize.query<{ retryAfterSeconds: number }>(
      `SELECT greatest(1, ceil(extract(epoch FROM (greatest(
         sent_at + $resendSeconds * interval '1 second',
         CASE WHEN send_count >= $maxEmails THEN send_window_started_at + interval '1 hour' END
       ) - statement_timestamp()))))::integer AS "retryAfterSeconds"
       FROM characterus_internal.email_verifications
       WHERE token_hash = $tokenHash AND expires_at > statement_timestamp()`,
      { bind: { tokenHash, resendSeconds: limits.resendSeconds, maxEmails: limits.maxEmails }, type: QueryTypes.SELECT, transaction, logging: false },
    );
    return active ?? "expired";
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
    return account ? authResponse(toAuthUser(account.dataValues)) : null;
  });
}
