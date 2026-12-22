import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { notifyRole } from "../lib/notify.ts";

// Server-side dispute flagging: inserts the dispute_flags row (bypassing any
// client-side table access) and alerts every admin through the shared dispatch
// layer. The caller must be the flagged pool's organizer or a participant.
export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const db = new Db(env);

    const user = await requireUser(req, env);

    const { pool_id, reason } = await req.json<Record<string, any>>();
    if (!pool_id) throw new Error("pool_id is required");
    if (!reason || !reason.trim()) throw new Error("A reason is required");

    const { data: pool } = await db
      .from("pools")
      .select("id, title, organizer_id")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");

    const { data: membership } = await db
      .from("pool_contributions")
      .select("user_id")
      .eq("pool_id", pool_id)
      .eq("user_id", user.id)
      .eq("status", "confirmed")
      .maybeSingle();

    const isOrganizer = pool.organizer_id === user.id;
    if (!isOrganizer && !membership) throw new Error("Only pool members can flag a dispute");

    const { error: insertErr } = await db.from("dispute_flags").insert({
      pool_id,
      flagger_id: user.id,
      reason: reason.trim(),
    });
    if (insertErr) throw new Error(insertErr.message);

    const { data: profile } = await db
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();

    await notifyRole(db, "admin", {
      title: "Dispute flagged",
      body: `"${pool.title}" was flagged by ${profile?.display_name ?? "a member"} for review.`,
      type: "dispute_flagged",
      poolId: pool.id,
      email: {
        subject: `Dispute flagged on "${pool.title}"`,
        title: "Dispute flagged",
        body: `A dispute has been flagged on "${pool.title}".`,
        rows: [
          { label: "Pool", value: pool.title },
          { label: "Flagged by", value: profile?.display_name ?? "Unknown member" },
          { label: "Reason", value: reason.trim() },
        ],
        action: { label: "Review dispute", url: `/pools/${pool.id}` },
      },
    });

    return json({ ok: true, pool_id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}
