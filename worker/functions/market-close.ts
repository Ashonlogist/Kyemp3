import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { closeMarket } from "../lib/market.ts";

// Creator-initiated market close. Materialises per-buyer allocations with the
// proportional shipping split and notifies buyers + creator. Only the market
// creator (or an admin) may close their own market.
export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const db = new Db(env);

    const user = await requireUser(req, env);

    const { market_id } = await req.json<Record<string, any>>();
    if (!market_id) throw new Error("market_id is required");

    const { data: market } = await db
      .from("markets")
      .select("creator_id, status")
      .eq("id", market_id)
      .maybeSingle();
    if (!market) throw new Error("Market not found");


    const isCreator = market.creator_id === user.id;
    const isAdmin = user.role === "admin";
    if (!isCreator && !isAdmin) throw new Error("Only the market creator can close this market");
    if (market.status !== "open") throw new Error("Only open markets can be closed");

    await closeMarket(db, market_id);

    return json({ ok: true, market_id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}
