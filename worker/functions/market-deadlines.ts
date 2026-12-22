import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { closeMarket, finishClosing } from "../lib/market.ts";

// Auto-close sweep: any market still `open` past its close_at gets closed via
// the same allocation path as a creator-initiated close. Runs on the schedule in
// worker/index.ts, or when an admin asks.
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  if (user.role !== "admin") throw new Error("Admin only");
  return json(await closeExpiredMarkets(new Db(env)));
}

export async function closeExpiredMarkets(db: Db) {
    const now = new Date().toISOString();

    const { data: expired } = await db
      .from("markets")
      .select("id, title")
      .eq("status", "open")
      .lt("close_at", now);

    const closed: { market_id: string; title: string }[] = [];
    for (const m of expired ?? []) {
      const ok = await closeMarket(db, m.id as string);
      if (ok) closed.push({ market_id: m.id as string, title: m.title as string });
    }

    // Any that closed but were cut short before the packing list was done.
    const { results: unfinished } = await db.sql(
      "SELECT * FROM markets WHERE status = 'closed' AND id IN (SELECT market_id FROM market_selections WHERE status = 'confirmed')").all<Record<string, unknown>>();
    for (const m of unfinished) await finishClosing(db, m);

    return { processed: closed.length, closed };
}
