// Shared email helper for Supabase Edge Functions (uses Resend).
// No-ops silently if RESEND_API_KEY is not set, so functions still work
// without email until the user configures Resend + DNS.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Loosely-typed client so rows are `any` (not `never`) for any instantiation.
type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

export const EMAIL_FROM = "Kyemp3 <no-reply@ashonlogist.website>";

export interface EmailInput {
  userId: string;
  type?: string;
  subject: string;
  title: string;
  body: string;
  rows?: { label: string; value: string }[];
  action?: { label: string; url: string } | null;
}

function buildHtml(input: EmailInput): string {
  const rowHtml = (input.rows ?? [])
    .map((r) => `
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#64748b;border-bottom:1px solid #eef1f5">${r.label}</td>
        <td style="padding:8px 0;font-size:13px;color:#0f172a;font-weight:600;text-align:right;border-bottom:1px solid #eef1f5">${r.value}</td>
      </tr>`)
    .join("");

  const actionHtml = input.action
    ? `<a href="${input.action.url}" style="display:inline-block;margin-top:20px;background:#166534;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px">${input.action.label}</a>`
    : "";

  return `
  <div style="background:#f4f5f7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">
      <div style="background:linear-gradient(135deg,#166534,#0f766e);padding:24px 28px">
        <div style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.02em">Kyemp3</div>
        <div style="color:#d1fae5;font-size:12px;margin-top:2px">Ghana's social group-buying platform</div>
      </div>
      <div style="padding:28px">
        <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;line-height:1.35">${input.title}</h2>
        <p style="margin:0 0 8px;font-size:14px;color:#334155;line-height:1.6">${input.body}</p>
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

// Send an email to a user (resolved from profiles.email). Best-effort.
export async function sendEmail(
  supabase: Kyemp3Client,
  input: EmailInput
): Promise<void> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return;

  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("email, display_name")
      .eq("id", input.userId)
      .maybeSingle();

    if (!profile?.email) return;

    const site = Deno.env.get("SITE_URL") ?? Deno.env.get("APP_URL");
    const action = input.action
      ? site
        ? { ...input.action, url: input.action.url.replace(/^https?:\/\/[^/]+/, site.replace(/\/$/, "")) }
        : null
      : null;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [profile.email],
        subject: input.subject,
        html: buildHtml({ ...input, action }),
        tags: [{ name: "type", value: input.type ?? "info" }],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.error("Resend error:", errBody);
    }
  } catch (err: unknown) {
    console.error("Email send failed (non-fatal):", err instanceof Error ? err.message : err);
  }
}
