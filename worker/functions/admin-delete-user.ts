import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  if (user.role !== "admin") throw new Error("Admin only");
  const { user_id } = await req.json<{ user_id?: string }>();
  if (!user_id) throw new Error("user_id is required");
  // The caller is an admin and can't pick themselves, so one always remains.
  if (user_id === user.id) throw new Error("You can't delete your own account");

  // Deleting a person deletes everything of theirs, payment records included.
  // Don't let that happen while somebody's money is still in play.
  const db = new Db(env);
  const busy = await db.sql(
    `SELECT 1 FROM pool_contributions c JOIN pools p ON p.id = c.pool_id
       WHERE c.status IN ('pending', 'confirmed') AND (p.organizer_id = ?1 OR (c.user_id = ?1 AND p.status <> 'fulfilled'))
     UNION ALL
     SELECT 1 FROM market_selections s JOIN markets m ON m.id = s.market_id
       WHERE s.status IN ('confirmed', 'paid') AND m.status <> 'fulfilled' AND (m.creator_id = ?1 OR s.buyer_id = ?1)
     LIMIT 1`, user_id).first();
  if (busy) throw new Error("This person still has money in a pool or market. Finish or refund it first.");

  // The database notes the deletion itself; this adds who did it.
  await env.DB.batch([
    db.sql("DELETE FROM users WHERE id = ?", user_id),
    db.sql("UPDATE deleted_accounts SET deleted_by = ?1, deleted_by_name = (SELECT display_name FROM profiles WHERE id = ?1) WHERE user_id = ?2 AND deleted_by_name IS NULL", user.id, user_id),
  ]);
  return json({ ok: true, user_id });
}
