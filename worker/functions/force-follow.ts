import { requireUser } from "../auth.ts";
import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { json } from "../http.ts";

/** Makes everyone follow one account, such as Kyemp3's own. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  if (user.role !== "admin") throw new Error("Admin only");
  const { targetId } = await req.json<{ targetId?: string }>();
  const db = new Db(env);
  if (!targetId || !await db.sql("SELECT 1 FROM profiles WHERE id = ?", targetId).first()) throw new Error("Target account not found");
  await db.sql(
    `INSERT INTO follows (follower_id, following_id) SELECT id, ? FROM profiles WHERE id <> ?
     ON CONFLICT (follower_id, following_id) DO NOTHING`, targetId, targetId).run();
  const row = await db.sql("SELECT COUNT(*) AS n FROM follows WHERE following_id = ?", targetId).first<{ n: number }>();
  return json({ ok: true, total: row?.n ?? 0 });
}
