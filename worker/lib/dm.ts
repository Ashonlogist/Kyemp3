import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import type { Viewer } from "../tables.ts";
import { sendEmail } from "./email.ts";

/** Emails about the first unread message from somebody, not every one after it. */
export async function emailAboutDm(env: Env, sender: Viewer, dm: Record<string, unknown>) {
  const db = new Db(env);
  const to = String(dm.recipient_id);
  const { count } = await db.from("dms").select("id", { count: "exact", head: true }).eq("sender_id", sender.id).eq("recipient_id", to).eq("read", false);
  if (count !== 1) return;
  const { data: from } = await db.from("profiles").select("display_name").eq("id", sender.id).maybeSingle();
  const title = `New message from ${from?.display_name ?? "a Kyemp3 user"}`;
  await sendEmail(db, {
    userId: to, type: "dm", subject: title, title,
    body: String(dm.content).slice(0, 200),
    action: { label: "Open messages", url: "/messages" },
  });
}
