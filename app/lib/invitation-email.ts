import { Resend } from "resend";

// Server-side helper for SPEC 11: renders the brand invitation email and
// sends it through Resend. Only imported from server code ("use server"
// actions) — it reads RESEND_API_KEY and never ships to the client.

// Until a verified domain is registered, Resend's sandbox sender only
// delivers to the account owner's own email (SPEC 11 decision).
const DEFAULT_FROM = "OpenDayCare <onboarding@resend.dev>";

export interface InvitationEmailInput {
  to: string;
  code: string;
  parentName: string;
  childName: string;
  roomName: string;
  /** Absolute URL of /activate-account, built from the request headers. */
  activateUrl: string;
}

export type InvitationEmailResult = { ok: true } | { ok: false; error: string };

/** Brand HTML (table layout for email clients, no external images). */
function invitationEmailHtml(input: InvitationEmailInput): string {
  const code = input.code;
  return `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background-color:#F5EDE2;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F5EDE2;padding:32px 16px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;width:100%;background-color:#FBF4EC;border-radius:24px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;">
        <tr><td bgcolor="#EE8164" style="background-color:#EE8164;padding:30px 32px;text-align:center;">
          <div style="color:#FFFFFF;font-size:24px;font-weight:700;">OpenDayCare</div>
          <div style="color:#FFE3D9;font-size:13px;margin-top:6px;">Guardería Sala Soles</div>
        </td></tr>
        <tr><td style="padding:30px 32px 34px;">
          <h1 style="margin:0 0 10px;color:#3F362E;font-size:22px;font-weight:700;">Hola, ${input.parentName}</h1>
          <p style="margin:0 0 20px;color:#6E6359;font-size:15px;line-height:1.55;">
            Te invitaron a seguir el día de <strong style="color:#3F362E;">${input.childName}</strong> · Sala ${input.roomName}.
            Usá este código para activar tu cuenta:
          </p>
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FBF1D6;border:2px dashed #E6D08A;border-radius:16px;margin:0 0 20px;">
            <tr><td style="padding:18px 16px;text-align:center;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#A88526;margin-bottom:8px;">CÓDIGO DE INVITACIÓN</div>
              <div style="font-size:34px;font-weight:700;letter-spacing:8px;color:#8A7234;">${code}</div>
              <div style="font-size:13px;color:#A88526;margin-top:8px;">Vence en 7 días</div>
            </td></tr>
          </table>
          <table width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" bgcolor="#EE8164" style="border-radius:14px;">
              <a href="${input.activateUrl}" style="display:block;padding:15px;color:#FFFFFF;font-weight:700;font-size:16px;text-decoration:none;">Activar mi cuenta</a>
            </td></tr>
          </table>
          <p style="margin:20px 0 0;color:#A89A8B;font-size:13px;line-height:1.5;">
            Si no esperabas este correo, podés ignorarlo tranquilamente.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** Sends the invitation email; failures are returned, never thrown. */
export async function sendInvitationEmail(
  input: InvitationEmailInput,
): Promise<InvitationEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { ok: false, error: "resend-not-configured" };
  }

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
      from: process.env.RESEND_FROM ?? DEFAULT_FROM,
      to: input.to,
      subject: `Te invitaron a seguir a ${input.childName} · OpenDayCare`,
      html: invitationEmailHtml(input),
    });

    if (error) {
      console.error("[sendInvitationEmail] Resend error:", error);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (cause) {
    console.error("[sendInvitationEmail] unexpected error:", cause);
    return { ok: false, error: "unexpected" };
  }
}
