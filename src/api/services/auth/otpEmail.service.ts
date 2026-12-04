import { randomUUID } from "node:crypto";
import { OTP_MINUTES } from "../../../auth/otp.ts";
import { env } from "../../../config/env.ts";
import { isGmailConfigured, sendGmail } from "./gmail.service.ts";

export class OtpEmailError extends Error {}

export function isOtpEmailConfigured(): boolean {
  if (env.OTP_EMAIL_PROVIDER === "gmail") return isGmailConfigured();
  return env.OTP_EMAIL_PROVIDER === "resend" && Boolean(env.RESEND_API_KEY && env.PASSWORD_RESET_FROM);
}

export async function sendOtpEmail(email: string, otp: string, purpose: "verification" | "recovery"): Promise<void> {
  const title = purpose === "verification" ? "verificar tu correo" : "recuperar tu contraseña";
  const subject = purpose === "verification" ? "CharacterUs - Verifica tu correo" : "CharacterUs - Recupera tu cuenta";
  const body = `Tu código para ${title} es ${otp}. Vence en ${OTP_MINUTES} minutos. Si no lo solicitaste, puedes ignorar este correo.`;
  if (env.OTP_EMAIL_PROVIDER === "gmail") {
    try {
      await sendGmail(email, subject, body);
      return;
    } catch (error) {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      const detail = typeof status === "number" ? ` (HTTP ${status})` : "";
      console.error(`[Gmail] Error al enviar OTP (${purpose})${detail}. Revisá la autorización de Gmail API.`);
      throw new OtpEmailError("Gmail no aceptó el envío del código.");
    }
  }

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
      subject: `Código para ${title} en CharacterUs`,
      text: body,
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
