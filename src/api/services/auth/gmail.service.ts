import { randomUUID } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { emailSchema } from "../../../auth/credentials.ts";
import { env } from "../../../config/env.ts";
import type { renderOtpEmail } from "./otpEmail.template.ts";

let client: OAuth2Client | undefined;

export function isGmailConfigured(): boolean {
  return emailSchema.safeParse(env.GMAIL_SENDER).success
    && Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
}

function mimePart(boundary: string, headers: string[], body: string | Buffer) {
  const content = typeof body === "string" ? Buffer.from(body.replace(/\r?\n/g, "\r\n")) : body;
  return [
    `--${boundary}`,
    ...headers,
    "Content-Transfer-Encoding: base64",
    "",
    ...(content.toString("base64").match(/.{1,76}/g) ?? []),
  ];
}

export async function sendGmail(recipient: string, { subject, text, html, inlineImages }: ReturnType<typeof renderOtpEmail>): Promise<void> {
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

  const boundary = `characterus-${randomUUID()}`;
  const related = `characterus-images-${randomUUID()}`;
  const message = [
    `From: CharacterUs <${sender}>`,
    `To: ${to}`,
    `Date: ${new Date().toUTCString()}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    ...mimePart(boundary, ["Content-Type: text/plain; charset=UTF-8"], text),
    `--${boundary}`,
    `Content-Type: multipart/related; type="text/html"; boundary="${related}"`,
    "",
    ...mimePart(related, ["Content-Type: text/html; charset=UTF-8"], html),
    ...inlineImages.flatMap(({ id, filename, content }) => mimePart(related, [
      "Content-Type: image/png",
      `Content-ID: <${id}>`,
      `Content-Disposition: inline; filename="${filename}"`,
    ], content)),
    `--${related}--`,
    `--${boundary}--`,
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
