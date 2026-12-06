import { readFileSync } from "node:fs";
import { OTP_MINUTES, otpSchema } from "../../../auth/otp.ts";

// Los colores replican los tokens y el panel accent/5 de las pantallas de acceso.
const colors = {
  background: "#edf9f8",
  panel: "#f5fcfb",
  surface: "#ffffff",
  foreground: "#111827",
  muted: "#64748b",
  border: "#e2e8f0",
  cardBorder: "#d6f2ef",
  codeBackground: "#eaf9f7",
  codeBorder: "#83d8d0",
};
const font = "Fredoka, Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

type EmailImage = { id: string; filename: string; content: Buffer };

function loadEmailImage(name: string): EmailImage {
  const filename = `${name}.png`;
  return {
    id: `${name}@characterus-front.onrender.com`,
    filename,
    content: readFileSync(new URL(`../../../../assets/email/${filename}`, import.meta.url)),
  };
}

const brand = loadEmailImage("marca");

const copy = {
  verification: {
    subject: "CharacterUs - Verifica tu correo",
    heading: "Verifica tu correo",
    instructions: "Confirma tu correo para terminar de crear tu cuenta en CharacterUs.",
    avatar: loadEmailImage("astronaut"),
  },
  recovery: {
    subject: "CharacterUs - Recupera tu cuenta",
    heading: "Recupera tu contraseña",
    instructions: "Confirma la solicitud en CharacterUs para elegir una contraseña nueva.",
    avatar: loadEmailImage("detective"),
  },
};

export function renderOtpEmail(otp: string, purpose: keyof typeof copy) {
  const code = otpSchema.parse(otp);
  const { subject, heading, instructions, avatar } = copy[purpose];
  const expiry = `El código vence en ${OTP_MINUTES} minutos.`;
  const notice = "Si no solicitaste este código, puedes ignorar este correo.";

  return {
    subject,
    inlineImages: [brand, avatar],
    text: `${heading}\n\n${instructions}\n\nTu código es ${code}.\n${expiry}\n\n${notice}`,
    html: `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${heading} · CharacterUs</title>
</head>
<body style="margin:0;padding:0;background-color:${colors.background};color:${colors.foreground};font-family:${font};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${colors.background}" style="font-family:${font};">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${colors.surface}"
          style="max-width:520px;border:1px solid ${colors.cardBorder};border-radius:16px;">
          <tr>
            <td style="padding:16px 20px;color:${colors.foreground};font-size:24px;font-weight:600;">
              <img src="cid:${brand.id}" width="224" height="40" alt="CharacterUs" style="display:block;border:0;">
            </td>
          </tr>
          <tr>
            <td bgcolor="${colors.panel}" style="padding:20px;border-top:1px solid ${colors.border};border-bottom:1px solid ${colors.border};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td valign="middle" style="padding-right:8px;">
                    <h1 style="margin:0 0 8px;color:${colors.foreground};font-size:27px;line-height:32px;font-weight:600;">${heading}</h1>
                    <p style="margin:0;color:${colors.muted};font-size:15px;line-height:22px;">${instructions}</p>
                  </td>
                  <td width="80" valign="middle" align="center">
                    <img src="cid:${avatar.id}" width="80" height="80" alt="" style="display:block;border:0;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 18px 22px;">
              <p style="margin:0 0 8px;color:${colors.foreground};font-size:15px;font-weight:600;">Tu código de un solo uso</p>
              <table role="presentation" cellspacing="0" cellpadding="0" align="center">
                <tr>
                  <td align="center" bgcolor="${colors.codeBackground}" style="padding:8px 18px;border:1px solid ${colors.codeBorder};border-radius:12px;">
                    <strong dir="ltr" style="color:${colors.foreground};font-size:32px;line-height:42px;letter-spacing:0.18em;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;user-select:all;">${code}</strong>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;color:${colors.muted};font-size:14px;line-height:21px;">Copia los seis dígitos y pégalos en CharacterUs.<br>${expiry}</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:16px 20px;border-top:1px solid ${colors.border};color:${colors.muted};font-size:13px;line-height:20px;">${notice}</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  };
}
