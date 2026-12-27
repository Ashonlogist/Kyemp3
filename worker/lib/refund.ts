import type { Db } from "../db.ts";
import { notifyRole, notifyUser } from "./notify.ts";
import { paystack } from "./paystack.ts";
import { refundFor } from "../../shared/fee.ts";
import { cedis, smsAbout } from "../../shared/sms.ts";


/** Pools that ended without a purchase. Nobody's money should stay in them. */
export const DEAD_POOL_STATUSES = ["cancelled", "failed_refunded"];

/**
 * Sends everyone's money back for a pool that isn't going ahead.
 *
 * Safe to run again: anyone whose refund is already on its way is skipped, and
 * refunds that failed are retried. The daily deadline check does exactly that.
 */
export async function refundPool(
  db: Db,
  secret: string,
  pool: { id: string; title: string },
  why: string,
): Promise<{ started: number; failed: number }> {
  const [{ data: contribs, error }, { data: events, error: eventsErr }] = await Promise.all([
    db
      .from("pool_contributions")
      .select("id, user_id, amount, fee_ghs, processing_fee_ghs, paystack_reference")
      .eq("pool_id", pool.id)
      .eq("status", "confirmed"),
    db
      .from("refund_events")
      .select("id, contribution_id, paystack_refund_id, created_at")
      .eq("pool_id", pool.id)
      .in("status", ["pending", "processed"]),
  ]);
  // Without the earlier refunds we could pay someone twice, so stop here.
  if (error || eventsErr) throw new Error("Could not load the payments to refund");

  // A refund noted but never sent (the server stopped halfway) is tried again.
  // If it did reach Paystack, they refuse to return more than was paid.
  const cutoff = new Date(Date.now() - 15 * 60_000).toISOString();
  const done = new Set<string>();
  for (const e of events ?? []) {
    if (e.paystack_refund_id || e.created_at > cutoff) done.add(e.contribution_id);
    else await db.from("refund_events").update({ status: "failed" }).eq("id", e.id).is("paystack_refund_id", null);
  }
  let started = 0;
  let failed = 0;

  for (const c of contribs ?? []) {
    if (done.has(c.id)) continue;
    const amount = refundFor(c);

    // Noted before it's sent. Only one live refund per order is allowed, so two
    // checks running at once can't both send the money.
    const { data: event, error: claimErr } = await db.from("refund_events").insert({
      contribution_id: c.id, pool_id: pool.id, user_id: c.user_id, amount, reason: why,
    }).select("id").single();
    if (claimErr) continue;

    let id: string | null = null;
    if (c.paystack_reference) {
      try {
        const reply = await paystack(secret, "/refund", {
          transaction: c.paystack_reference, amount: Math.round(amount * 100), merchant_note: `${why}: ${pool.title}`,
        });
        if (reply.status) id = String(reply.data?.id ?? "sent");
        else console.error("Refund refused:", c.id, reply.message);
      } catch (err) {
        console.error("Refund request failed:", c.id, err);
      }
    }
    const ok = id !== null;
    await db.from("refund_events").update({ status: ok ? "pending" : "failed", paystack_refund_id: id }).eq("id", event.id);

    if (!ok) {
      failed++;
      continue;
    }
    started++;

    const value = `GHS ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    try {
      await notifyUser(db, c.user_id, "payments", {
        title: "Your refund is on its way",
        body: `${why}: "${pool.title}". We're sending ${value} back to the MoMo or card you paid with.`,
        type: "pool_refund_started",
        poolId: pool.id,
        contributionId: c.id,
        sms: smsAbout(pool.title, (t) => `Kyemp3: ${cedis(amount)} for "${t}" is on its way back to the MoMo or card you paid with.`),
        email: {
          subject: `Your refund for "${pool.title}" is on its way`,
          title: "Your refund is on its way",
          body: `${why}: "${pool.title}". Your money is going back to the MoMo or card you paid with.`,
          rows: [{ label: "Refund", value }],
          action: { label: "View pools", url: "/pools" },
        },
      });
    } catch (err) {
      console.error("Could not notify about refund:", c.id, err);
    }
  }

  if (failed > 0) {
    try {
      await notifyRole(db, "admin", {
        title: "Some refunds didn't go through",
        body: `${failed} refund${failed === 1 ? "" : "s"} for "${pool.title}" failed. Check your Paystack balance. The next deadline check tries again.`,
        type: "refund_failed",
        poolId: pool.id,
        email: {
          subject: `Refunds for "${pool.title}" need attention`,
          title: "Some refunds didn't go through",
          body: `${failed} refund${failed === 1 ? "" : "s"} for "${pool.title}" failed. Check your Paystack balance. The next deadline check tries again.`,
          action: { label: "Open admin", url: "/admin" },
        },
      });
    } catch (err) {
      console.error("Could not notify admins:", err);
    }
  }

  return { started, failed };
}
