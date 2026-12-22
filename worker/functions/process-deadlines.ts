import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { paystackKey } from "../lib/paystack.ts";
import { refundPool } from "../lib/refund.ts";
import { lockIfFull, refundStray } from "../lib/settle.ts";
import { notifyUser, notifyRole } from "../lib/notify.ts";

// Days a pool may sit in confirmed_purchasing before admins get a "stuck pool"
// alert. Configurable via env; default 7. Documented, not a magic number.
const stuckDays = (env: Env) => parseInt(env.STUCK_POOL_DAYS ?? "7", 10);

/** An admin pressing the button. The schedule in worker/index.ts calls processDeadlines itself. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  if (user.role !== "admin") throw new Error("Admin only");
  return json(await processDeadlines(new Db(env), env));
}

export async function processDeadlines(db: Db, env: Env) {
    const PAYSTACK_SECRET = paystackKey(env);
    const STUCK_POOL_DAYS = stuckDays(env);
    const now = new Date().toISOString();

    // Finish refunds for pools that ended earlier: ones Paystack turned down,
    // and pools an admin cancelled before cancelling sent money back.
    let refundsRetried = 0;
    const { results: owed } = await db.sql(
      `SELECT id, title FROM pools WHERE status IN ('cancelled', 'failed_refunded')
         AND id IN (SELECT pool_id FROM pool_contributions WHERE status = 'confirmed')`,
    ).all<{ id: string; title: string }>();
    for (const pool of owed) {
      const { started } = await refundPool(db, PAYSTACK_SECRET, pool, "The pool didn't go ahead");
      refundsRetried += started;
    }
    const { data: strays } = await db.from("stray_payments").select("*").eq("status", "failed");
    for (const s of strays ?? []) {
      await refundStray(db, PAYSTACK_SECRET, s.paystack_reference, s.user_id ?? undefined, s.amount, "Your payment didn't match an open order");
      refundsRetried++;
    }

    // Find all open pools past their deadline
    const { data: expiredPools } = await db
      .from("pools")
      .select("id, title, organizer_id, pool_type, moq_units, required_participants, total_amount_needed")
      .eq("status", "open")
      .lt("deadline", now);

    const results: { pool_id: string; refunds_initiated: number; already_full: boolean }[] = [];

    for (const pool of expiredPools ?? []) {
      // It may have filled right at the deadline.
      if (await lockIfFull(db, pool.id)) {
        results.push({ pool_id: pool.id, refunds_initiated: 0, already_full: true });
        continue;
      }

      const { data: ended } = await db.from("pools").update({ status: "failed_refunded" })
        .eq("id", pool.id).eq("status", "open").select("id");
      if (!ended?.length) continue;

      const { started: refundsInitiated } = await refundPool(db, PAYSTACK_SECRET, pool, "The pool didn't fill in time");

      // Nobody has paid these yet, so there's nothing to send back
      await db
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("pool_id", pool.id)
        .eq("status", "pending");

      // Notify organizer
      await notifyUser(db, pool.organizer_id, "payments", {
        title: "Your pool did not fill",
        body: `"${pool.title}" expired without reaching its target. All confirmed contributions are being refunded.`,
        type: "pool_failed",
        poolId: pool.id,
        email: {
          subject: `"${pool.title}" didn't fill`,
          title: "Your pool did not fill",
          body: `"${pool.title}" expired without reaching its target. All confirmed contributions are being refunded to participants.`,
          action: { label: "View pools", url: "/pools" },
        },
      });

      results.push({ pool_id: pool.id, refunds_initiated: refundsInitiated, already_full: false });
    }

    // "Things falling through the cracks" alert: flag pools stuck in
    // confirmed_purchasing past the threshold with no progress to purchased.
    if (STUCK_POOL_DAYS > 0) {
      const cutoff = new Date(Date.now() - STUCK_POOL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const { data: stuck } = await db
        .from("pools")
        .select("id, title, confirmed_at")
        .eq("status", "confirmed_purchasing")
        .lt("confirmed_at", cutoff)
        .is("purchased_at", null);

      for (const p of stuck ?? []) {
        const { count } = await db
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("type", "pool_stuck")
          .eq("pool_id", p.id)
          .gte("created_at", cutoff);

        if ((count ?? 0) > 0) continue;

        await notifyRole(db, "admin", {
          title: "Pool stuck — no purchase progress",
          body: `"${p.title}" has been locked for purchase for ${STUCK_POOL_DAYS}+ days with no confirmation. Review it.`,
          type: "pool_stuck",
          poolId: p.id,
          email: {
            subject: `"${p.title}" stuck in purchase for ${STUCK_POOL_DAYS}+ days`,
            title: "Pool stuck — no purchase progress",
            body: `"${p.title}" entered the purchase phase ${STUCK_POOL_DAYS}+ days ago and hasn't been confirmed as purchased. Review whether the organizer needs a nudge or the pool needs refunding.`,
            action: { label: "Review pool", url: `/pools/${p.id}` },
          },
        });
      }
    }

    return { processed: results.length, refunds_retried: refundsRetried, results };
}
