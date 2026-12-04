import { OAuth2Client } from "google-auth-library";
import { emailSchema } from "../../../auth/credentials.ts";
import { env } from "../../../config/env.ts";

let client: OAuth2Client | undefined;

export function isGmailConfigured(): boolean {
  return emailSchema.safeParse(env.GMAIL_SENDER).success
    && Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
}

export async function sendGmail(recipient: string, subject: string, body: string): Promise<void> {
  const sender = emailSchema.parse(env.GMAIL_SENDER);
  const to = emailSchema.parse(recipient);
  if (!client) {
    client = new OAuth2Client({
      clientId: env.GMAIL_CLIENT_ID,
      clientSecret: env.GMAIL_CLIENT_SECRET,
      transporterOptions: { timeout: 5_000 },
    });
    client.setCredentials({ refresh_token: env.GMAIL_REFRESH_TOKEN });
  }

  const message = [
    `From: CharacterUs <${sender}>`,
    `To: ${to}`,
    `Date: ${new Date().toUTCString()}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...(Buffer.from(body).toString("base64").match(/.{1,76}/g) ?? []),
    "",
  ].join("\r\n");

  await client.request({
    url: `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`,
    method: "POST",
    data: { raw: Buffer.from(message).toString("base64url") },
    retry: false,
    timeout: 5_000,
  });
}
