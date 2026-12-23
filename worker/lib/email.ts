// Shared email helper for the server (uses Resend).
// No-ops silently if RESEND_KEY is not set, so functions still work
// without email until the user configures Resend + DNS.

import type { Db } from "../db.ts";
import type { Env } from "../env.ts";

const EMAIL_FROM = "Kyemp3 <no-reply@kyemp3.store>";
const SUPPORT = "support@kyemp3.store";

export interface EmailMessage {
  type?: string;
  subject: string;
  title: string;
  body: string;
  /** Shown large, for typing in somewhere. */
  code?: string;
  rows?: { label: string; value: string }[];
  /** `url` may be a path on the site. */
  action?: { label: string; url: string } | null;
}

export type EmailInput = EmailMessage & { userId: string };

// Titles and messages are written by users, so none of it may become HTML.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const FONT = "font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// Tables and inline styles, because that's all some email apps understand. The
// header is a picture with its own background, so dark mode can't hide the logo.
function buildHtml(input: EmailMessage, site: string): string {
  const rows = (input.rows ?? []).map((r) => `
          <tr>
            <td style="${FONT};padding:14px 0;border-top:1px solid #E6E6E2;font-size:15px;line-height:1.4;color:#66666A">${esc(r.label)}</td>
            <td align="right" style="${FONT};padding:14px 0 14px 16px;border-top:1px solid #E6E6E2;font-size:15px;line-height:1.4;color:#0C0C0D;font-weight:600;word-break:break-word">${esc(r.value)}</td>
          </tr>`).join("");
  const code = input.code ? `
        <div style="${FONT};margin:28px 0 0;padding:24px 12px;background:#F3F3F1;border-radius:20px;text-align:center;font-size:40px;line-height:1;font-weight:600;letter-spacing:8px;color:#0C0C0D">${esc(input.code)}</div>` : "";
  const button = input.action ? `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:28px"><tr><td style="background:#0C0C0D;border-radius:999px">
          <a href="${esc(input.action.url)}" style="${FONT};display:inline-block;padding:16px 28px;font-size:16px;line-height:1.2;font-weight:600;color:#FFFFFF;text-decoration:none">${esc(input.action.label)}</a>
        </td></tr></table>` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#F3F3F1">
  <div style="display:none;max-height:0;overflow:hidden">${esc(input.body)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F3F1"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:28px;overflow:hidden">
      <tr><td bgcolor="#FF5A2B" style="background:#FF5A2B;border-radius:28px 28px 0 0">
        <a href="${esc(site)}" style="text-decoration:none"><img src="${esc(site)}/email-header.png" width="560" alt="Kyemp&#603;" style="${FONT};display:block;width:100%;height:auto;border:0;border-radius:28px 28px 0 0;font-size:28px;font-weight:700;color:#0C0C0D"></a>
      </td></tr>
      <tr><td style="padding:36px 32px 40px">
        <h1 style="${FONT};margin:0;font-size:30px;line-height:1.12;font-weight:600;letter-spacing:-0.6px;color:#0C0C0D">${esc(input.title)}</h1>
        <p style="${FONT};margin:14px 0 0;font-size:17px;line-height:1.55;color:#4A4A4E;white-space:pre-line">${esc(input.body)}</p>${code}${rows ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;border-bottom:1px solid #E6E6E2">${rows}
        </table>` : ""}${button}
      </td></tr>
    </table>
    <p style="${FONT};max-width:480px;margin:20px auto 0;padding:0 20px;font-size:13px;line-height:1.55;color:#66666A">Having a problem? Email <a href="mailto:${SUPPORT}" style="color:#0C0C0D;font-weight:600">${SUPPORT}</a>. Replies to this email aren't read.<br>You're getting this because you have a Kyemp&#603; account.</p>
  </td></tr></table>
</body>
</html>`;
}

/** The same message without the design. Spam filters like to see one. */
const buildText = (m: EmailMessage) => [
  m.title, m.body, m.code, m.rows?.map((r) => `${r.label}: ${r.value}`).join("\n"),
  m.action && `${m.action.label}: ${m.action.url}`, `Having a problem? Email ${SUPPORT}. Replies to this email aren't read.`,
].filter(Boolean).join("\n\n");

/** Emails somebody by their account. Does nothing until email is set up. */
export async function sendEmail(db: Db, input: EmailInput): Promise<void> {
  if (!db.env.RESEND_KEY) return;
  const { data: profile } = await db.from("profiles").select("email").eq("id", input.userId).maybeSingle();
  if (profile?.email) await sendEmailTo(db.env, profile.email, input);
}

/** Best effort: a failed email never stops what caused it. True if Resend took it. */
export async function sendEmailTo(env: Env, to: string, input: EmailMessage): Promise<boolean> {
  if (!env.RESEND_KEY) return false;
  try {
    // Links only ever lead to our own site.
    const site = env.SITE_URL;
    const path = input.action?.url.replace(/^https?:\/\/[^/]+/, "") || "/";
    const action = input.action && site ? { label: input.action.label, url: new URL(path, site).href } : null;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM ?? EMAIL_FROM,
        to: [to],
        subject: input.subject,
        html: buildHtml({ ...input, action }, site ?? "https://kyemp3.store"),
        text: buildText({ ...input, action }),
        tags: [{ name: "type", value: input.type ?? "info" }],
      }),
    });
    if (!res.ok) console.error("Resend error:", await res.text());
    return res.ok;
  } catch (err) {
    console.error("Email send failed (non-fatal):", err);
    return false;
  }
}
