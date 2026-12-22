// Shared email helper for the server (uses Resend).
// No-ops silently if RESEND_KEY is not set, so functions still work
// without email until the user configures Resend + DNS.

import type { Db } from "../db.ts";
import type { Env } from "../env.ts";

const EMAIL_FROM = "Kyemp3 <no-reply@kyemp3.store>";

export interface EmailMessage {
  type?: string;
  subject: string;
  title: string;
  body: string;
  rows?: { label: string; value: string }[];
  /** `url` may be a path on the site. */
  action?: { label: string; url: string } | null;
}

export type EmailInput = EmailMessage & { userId: string };

// Titles and messages are written by users, so none of it may become HTML.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function buildHtml(input: EmailMessage): string {
  const rowHtml = (input.rows ?? [])
    .map((r) => `
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#64748b;border-bottom:1px solid #eef1f5">${esc(r.label)}</td>
        <td style="padding:8px 0;font-size:13px;color:#0f172a;font-weight:600;text-align:right;border-bottom:1px solid #eef1f5">${esc(r.value)}</td>
      </tr>`)
    .join("");

  const actionHtml = input.action
    ? `<a href="${esc(input.action.url)}" style="display:inline-block;margin-top:20px;background:#166534;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px">${esc(input.action.label)}</a>`
    : "";

  return `
  <div style="background:#f4f5f7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">
      <div style="background:linear-gradient(135deg,#166534,#0f766e);padding:24px 28px">
        <div style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.02em">Kyemp3</div>
        <div style="color:#d1fae5;font-size:12px;margin-top:2px">Ghana's social group-buying platform</div>
      </div>
      <div style="padding:28px">
        <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;line-height:1.35">${esc(input.title)}</h2>
        <p style="margin:0 0 8px;font-size:14px;color:#334155;line-height:1.6">${esc(input.body)}</p>
        ${rowHtml ? `<table style="width:100%;margin-top:14px;border-collapse:collapse">${rowHtml}</table>` : ""}
        ${actionHtml}
      </div>
      <div style="padding:16px 28px;border-top:1px solid #eef1f5">
        <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.5">
          You're receiving this because you have an account on Kyemp3.<br/>
          Questions? Reply to this email and the team will get back to you.
        </p>
      </div>
    </div>
  </div>`;
}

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
        html: buildHtml({ ...input, action }),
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
