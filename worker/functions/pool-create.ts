import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { notifyRole } from "../lib/notify.ts";

// Fires the admin "new pool awaiting approval" alert. The pool row itself is
// inserted by the client; this function only verifies the caller is the
// organizer and the pool is actually awaiting review, then notifies every
// admin (in-app + email) through the shared dispatch layer.
export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const db = new Db(env);

    const user = await requireUser(req, env);

    const { pool_id } = await req.json<Record<string, any>>();
    if (!pool_id) throw new Error("pool_id is required");

    const { data: pool } = await db
      .from("pools")
      .select("id, title, pool_type, deadline, status, organizer_id")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");
    if (pool.organizer_id !== user.id) throw new Error("You can only submit your own pool");
    if (pool.pool_type !== "product") throw new Error("Pools are for products only");
    if (pool.status !== "pending_approval") throw new Error("Pool is not awaiting approval");

    const { data: profile } = await db
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();

    await notifyRole(db, "admin", {
      title: "New pool awaiting approval",
      body: `"${pool.title}" was submitted by ${profile?.display_name ?? "an organizer"} for review.`,
      type: "pool_submitted",
      poolId: pool.id,
      email: {
        subject: `New pool "${pool.title}" awaiting approval`,
        title: "New pool awaiting approval",
        body: `"${pool.title}" (${pool.pool_type}) was submitted by ${profile?.display_name ?? "an organizer"} and needs review before members can join.`,
        rows: [
          { label: "Type", value: pool.pool_type },
          { label: "Deadline", value: new Date(pool.deadline).toLocaleString() },
          { label: "Status", value: "pending_approval" },
        ],
        action: { label: "Review pool", url: `/pools/${pool.id}` },
      },
    });

    return json({ ok: true, pool_id: pool.id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}
