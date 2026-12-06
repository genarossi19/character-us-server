import { randomUUID } from "node:crypto";
import { env } from "../../../config/env.ts";
import { isGmailConfigured, sendGmail } from "./gmail.service.ts";
import { renderOtpEmail } from "./otpEmail.template.ts";

export class OtpEmailError extends Error {}

export function isOtpEmailConfigured(): boolean {
  if (env.OTP_EMAIL_PROVIDER === "gmail") return isGmailConfigured();
  return env.OTP_EMAIL_PROVIDER === "resend" && Boolean(env.RESEND_API_KEY && env.PASSWORD_RESET_FROM);
}

export async function sendOtpEmail(email: string, otp: string, purpose: "verification" | "recovery"): Promise<void> {
  const message = renderOtpEmail(otp, purpose);
  if (env.OTP_EMAIL_PROVIDER === "gmail") {
    try {
      await sendGmail(email, message);
      return;
    } catch (error) {
      const response = (error as { response?: { status?: number; data?: { error?: unknown } } } | null)?.response;
      const status = response?.status;
      const detail = typeof status === "number" ? ` (HTTP ${status})` : "";
      const guidance = response?.data?.error === "invalid_grant"
        ? "Google rechazó el token OAuth (invalid_grant). Volvé a autorizar la cuenta de soporte y actualizá GMAIL_REFRESH_TOKEN."
        : "Revisá la autorización de Gmail API.";
      console.error(`[Gmail] Error al enviar OTP (${purpose})${detail}. ${guidance}`);
      throw new OtpEmailError("Gmail no aceptó el envío del código.");
    }
  }

  const { subject, text, html, inlineImages } = message;
  const request: RequestInit = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "CharacterUs/1.0",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      from: env.PASSWORD_RESET_FROM,
      to: [email],
      subject,
      text,
      html,
      attachments: inlineImages.map(({ id, filename, content }) => ({
        content_id: id,
        content_type: "image/png",
        filename,
        content: content.toString("base64"),
      })),
    }),
  };

  for (const retry of [true, false]) {
    const signal = AbortSignal.timeout(3_000);
    const response = await fetch("https://api.resend.com/emails", { ...request, signal }).catch(() => null);
    const rejection = response?.status === 403 ? await explainForbidden(response) : "";
    if (response && !response.bodyUsed) await response.body?.cancel().catch(() => {});
    if (response?.ok) return;
    if (retry && (!response || response.status >= 500)) continue;

    const detail = response ? `HTTP ${response.status}` : signal.aborted ? "tiempo de espera agotado" : "error de red";
    const testSender = /@resend\.dev(?:>|$)/i.test(env.PASSWORD_RESET_FROM) ? " (remitente de prueba)" : "";
    console.error(`[Resend] Error al enviar OTP (${purpose}): ${detail}${testSender}.${rejection}`);
    throw new OtpEmailError("El proveedor de correo no aceptó el envío del código.");
  }
}

async function explainForbidden(response: Response): Promise<string> {
  const error = await response.json().catch(() => null);
  const message = typeof error?.message === "string" ? error.message : "";
  if (/only send testing emails/i.test(message)) {
    return " El remitente de prueba solo admite el destinatario asociado a la cuenta de Resend.";
  }
  if (/domain is not verified/i.test(message)) {
    return " El dominio remitente requiere verificación en Resend.";
  }
  if (["invalid_permission", "restricted_api_key", "suspended_api_key"].includes(error?.name)) {
    return " Revisá el estado y los permisos de la clave de envío en Resend.";
  }
  return " Consultá el detalle del rechazo en Logs de Resend.";
}
