import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { notifyRole, notifyUser } from "./notify.ts";
import { refundFor } from "./fee.ts";

type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

/** Pools that ended without a purchase. Nobody's money should stay in them. */
export const DEAD_POOL_STATUSES = ["cancelled", "failed_refunded"];

/**
 * Sends everyone's money back for a pool that isn't going ahead.
 *
 * Safe to run again: anyone whose refund is already on its way is skipped, and
 * refunds that failed are retried. The daily deadline check does exactly that.
 */
export async function refundPool(
  supabase: Kyemp3Client,
  secret: string,
  pool: { id: string; title: string },
  why: string,
): Promise<{ started: number; failed: number }> {
  const [{ data: contribs, error }, { data: events, error: eventsErr }] = await Promise.all([
    supabase
      .from("pool_contributions")
      .select("id, user_id, amount, fee_ghs, processing_fee_ghs, paystack_reference")
      .eq("pool_id", pool.id)
      .eq("status", "confirmed"),
    supabase
      .from("refund_events")
      .select("contribution_id")
      .eq("pool_id", pool.id)
      .in("status", ["pending", "processed"]),
  ]);
  // Without the earlier refunds we could pay someone twice, so stop here.
  if (error || eventsErr) throw new Error("Could not load the payments to refund");

  const done = new Set((events ?? []).map((e) => e.contribution_id));
  let started = 0;
  let failed = 0;

  for (const c of contribs ?? []) {
    if (done.has(c.id)) continue;
    const amount = refundFor(c);

    let refund: { status?: boolean; data?: { id?: number | string } } = {};
    if (c.paystack_reference) {
      try {
        const res = await fetch("https://api.paystack.co/refund", {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            transaction: c.paystack_reference,
            amount: Math.round(amount * 100),
            merchant_note: `${why}: ${pool.title}`,
          }),
        });
        refund = await res.json();
      } catch (err) {
        console.error("Refund request failed:", c.id, err);
      }
    }

    const ok = !!refund.status;
    const { error: logErr } = await supabase.from("refund_events").insert({
      contribution_id: c.id,
      pool_id: pool.id,
      user_id: c.user_id,
      amount,
      paystack_refund_id: refund.data?.id ? String(refund.data.id) : null,
      status: ok ? "pending" : "failed",
      reason: why,
    });
    if (logErr) console.error("Could not record refund:", c.id, logErr.message);

    if (!ok) {
      failed++;
      continue;
    }
    started++;

    const value = `GHS ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    try {
      await notifyUser(supabase, c.user_id, "payments", {
        title: "Your refund is on its way",
        body: `${why}: "${pool.title}". We're sending ${value} back to the MoMo or card you paid with.`,
        type: "pool_refund_started",
        poolId: pool.id,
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
      await notifyRole(supabase, "admin", {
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
