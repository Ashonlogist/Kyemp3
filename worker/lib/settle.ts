// What happens when money arrives.
//
// The webhook, the checkout page and saved-card charges can all report the same
// payment, in any order and more than once. They all end up here, and each step
// only takes effect the first time.

import type { Db } from "../db.ts";
import { PAYSTACK_PERCENT, paidFor } from "../../shared/fee.ts";
import { cedis, smsAbout } from "../../shared/sms.ts";
import { notifyRole, notifyUser } from "./notify.ts";
import { paystack, receipt } from "./paystack.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payment = Record<string, any>;
export type Outcome = "confirmed" | "refunded";

const ghs = (n: number) => `GHS ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const pesewas = (n: number) => Math.round(n * 100);

/** Settles a successful payment for a pool. */
export async function settlePoolPayment(db: Db, secret: string, payment: Payment): Promise<Outcome> {
  const reference = payment.reference as string;
  const amount = Number(payment.amount) / 100;
  const { data: order } = await db.from("pool_contributions").select("*").eq("paystack_reference", reference).maybeSingle();

  // The buyer started again after this payment, or changed the order.
  if (!order || pesewas(amount) < pesewas(paidFor(order))) {
    await refundStray(db, secret, reference, payment.metadata?.user_id, amount, "It didn't match an open order");
    return "refunded";
  }
  if (order.status === "refunded") return "refunded";

  if (order.status !== "confirmed") {
    // In one statement, so the pool can't end between the check and the change.
    const { results } = await db.sql(
      `UPDATE pool_contributions SET status = 'confirmed', updated_at = ?
       WHERE id = ? AND paystack_reference = ? AND status IN ('pending', 'failed')
         AND pool_id IN (SELECT id FROM pools WHERE pool_type = 'product' AND status IN ('open', 'confirmed_purchasing'))
       RETURNING id`, new Date().toISOString(), order.id, reference).all();
    if (results.length === 0) {
      const { data: now } = await db.from("pool_contributions").select("status").eq("paystack_reference", reference).maybeSingle();
      if (now?.status !== "confirmed") {
        if (now) await db.from("pool_contributions").update({ status: "refunded" }).eq("paystack_reference", reference);
        await refundStray(db, secret, reference, order.user_id, amount, "The pool had already closed");
        return "refunded";
      }
    }
  }

  const { meta } = await db.sql(
    `INSERT INTO payments (id, contribution_id, pool_id, user_id, amount, paystack_reference, paystack_status, channel, metadata)
     VALUES (?, ?, ?, ?, ?, ?, 'success', ?, ?) ON CONFLICT (paystack_reference) DO NOTHING`,
    crypto.randomUUID(), order.id, order.pool_id, order.user_id, amount, reference, payment.channel ?? null, JSON.stringify(receipt(payment))).run();
  if (meta.changes > 0) {
    await saveCard(db, order.user_id, payment);
    const { data: pool } = await db.from("pools").select("title").eq("id", order.pool_id).maybeSingle();
    await notifyUser(db, order.user_id, "payments", {
      title: "Payment confirmed!",
      body: "Your contribution has been confirmed. You're in the pool.",
      type: "payment_confirmed",
      poolId: order.pool_id,
      contributionId: order.id,
      sms: smsAbout(pool?.title, (t) => `Kyemp3: Payment of ${cedis(amount)} received for "${t}". You're in the pool.`),
      email: {
        subject: "Your pool contribution is confirmed",
        title: "Payment confirmed",
        body: "Your contribution has been confirmed and you're now officially in the pool.",
        rows: [{ label: "Reference", value: reference }, { label: "Amount", value: ghs(amount) }],
      },
    });
  }
  await lockIfFull(db, order.pool_id);
  return "confirmed";
}

/** Settles a successful payment for a cart of market products. */
export async function settleMarketPayment(db: Db, secret: string, payment: Payment): Promise<Outcome> {
  const reference = payment.reference as string;
  const amount = Number(payment.amount) / 100;
  const { data } = await db.from("market_selections").select("*").eq("paystack_reference", reference);
  const lines = (data ?? []) as Payment[];
  const due = lines.reduce((sum, l) => sum + pesewas(paidFor(l as { amount: number })), 0);

  if (lines.length === 0 || pesewas(amount) < due) {
    await refundStray(db, secret, reference, payment.metadata?.user_id, amount, "It didn't match an open order");
    return "refunded";
  }
  const { market_id, buyer_id } = lines[0];

  if (lines.some((l) => ["pending", "cancelled"].includes(l.status))) {
    const { results } = await db.sql(
      `UPDATE market_selections SET status = 'confirmed', updated_at = ?
       WHERE paystack_reference = ? AND status IN ('pending', 'cancelled')
         AND market_id IN (SELECT id FROM markets WHERE status = 'open')
       RETURNING id`, new Date().toISOString(), reference).all();
    if (results.length === 0) {
      const late = await db.sql(
        "UPDATE market_selections SET status = 'refunded' WHERE paystack_reference = ? AND status IN ('pending', 'cancelled') RETURNING id", reference).all();
      if (late.results.length > 0) {
        await refundStray(db, secret, reference, buyer_id, amount, "The market had already closed");
        return "refunded";
      }
    }
  } else if (lines.every((l) => l.status === "refunded")) return "refunded";

  const { meta } = await db.sql(
    `INSERT INTO market_payments (id, market_id, user_id, amount, paystack_reference, paystack_status, channel, metadata)
     VALUES (?, ?, ?, ?, ?, 'success', ?, ?) ON CONFLICT (paystack_reference) DO NOTHING`,
    crypto.randomUUID(), market_id, buyer_id, amount, reference, payment.channel ?? null, JSON.stringify(receipt(payment))).run();
  if (meta.changes > 0) {
    await saveCard(db, buyer_id, payment);
    const { data: market } = await db.from("markets").select("title").eq("id", market_id).maybeSingle();
    await notifyUser(db, buyer_id, "payments", {
      title: "Order payment confirmed!",
      body: "Your market order has been confirmed. You'll be notified when the market closes and items are packed.",
      type: "market_paid",
      sms: smsAbout(market?.title, (t) => `Kyemp3: Payment of ${cedis(amount)} received for "${t}". Your order is confirmed.`),
      url: `/markets/${market_id}`,
      email: {
        subject: "Your Kyemp3 market order is confirmed",
        title: "Order confirmed",
        body: "Your order payment has been confirmed. You'll be notified once the market closes and distribution begins.",
        rows: [{ label: "Reference", value: reference }, { label: "Amount", value: ghs(amount) }],
        action: { label: "View market", url: `/markets/${market_id}` },
      },
    });
  }
  return "confirmed";
}

/**
 * Sends back money that has no order to land on. Paystack keeps its own charge,
 * as with every refund. A failed one is retried by the deadline check.
 */
export async function refundStray(db: Db, secret: string, reference: string, userId: string | undefined, amount: number, why: string) {
  const back = Math.floor(pesewas(amount) * (100 - PAYSTACK_PERCENT) / 100) / 100;
  const claimed = await db.sql(
    `INSERT INTO stray_payments (paystack_reference, user_id, amount, refund_ghs) VALUES (?, ?, ?, ?)
     ON CONFLICT (paystack_reference) DO UPDATE SET status = 'pending' WHERE stray_payments.status = 'failed'
     RETURNING paystack_reference`, reference, userId ?? null, amount, back).first();
  if (!claimed) return;

  let id: string | null = null;
  try {
    const reply = await paystack(secret, "/refund", { transaction: reference, amount: pesewas(back), merchant_note: why });
    if (reply.status) id = String(reply.data?.id ?? "sent");
    else console.error("Stray refund refused:", reference, reply.message);
  } catch (err) {
    console.error("Stray refund failed:", reference, err);
  }
  await db.from("stray_payments").update({ status: id ? "pending" : "failed", paystack_refund_id: id }).eq("paystack_reference", reference);

  if (!id) {
    const body = `A payment of ${ghs(amount)} (${reference}) needs refunding, but Paystack didn't accept it. The next deadline check tries again.`;
    await notifyRole(db, "admin", { title: "A refund didn't go through", body, type: "refund_failed", email: { subject: "A Kyemp3 refund needs attention" } });
  } else if (userId && await db.sql("SELECT 1 FROM profiles WHERE id = ?", userId).first()) {
    await notifyUser(db, userId, "payments", {
      title: "Your refund is on its way",
      body: `${why}, so we're sending ${ghs(back)} back to the MoMo or card you paid with.`,
      type: "stray_refund_started",
      sms: `Kyemp3: ${why}, so ${cedis(back)} is on its way back to the MoMo or card you paid with.`,
      email: { subject: "Your Kyemp3 refund is on its way", rows: [{ label: "Refund", value: ghs(back) }, { label: "Reference", value: reference }] },
    });
  }
}

// ── When a pool fills up ──

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function targetMet(pool: Record<string, any>, stats: Record<string, any> | null): boolean {
  // Anything else is an older kind of pool. It never fills, so it ends in refunds.
  return pool.pool_type === "product" && (stats?.contribution_count ?? 0) >= (pool.moq_units ?? Infinity);
}

/** Starts the purchase once the target is met. True if this call did it. */
export async function lockIfFull(db: Db, poolId: string): Promise<boolean> {
  const { data: pool } = await db.from("pools").select("*").eq("id", poolId).eq("status", "open").maybeSingle();
  if (!pool) return false;
  const { data: stats } = await db.from("pool_stats").select("*").eq("pool_id", poolId).maybeSingle();
  if (!targetMet(pool, stats)) return false;

  const { data: locked } = await db.from("pools")
    .update({ status: "confirmed_purchasing", confirmed_at: new Date().toISOString() })
    .eq("id", poolId).eq("status", "open").select("id");
  if (!locked?.length) return false;

  const { data: members } = await db.from("pool_contributions").select("user_id").eq("pool_id", poolId).eq("status", "confirmed");
  for (const m of members ?? []) {
    await notifyUser(db, m.user_id, "payments", {
      title: "Pool is full! Purchase underway.",
      body: "The pool has reached its target. The organizer is now executing the purchase.",
      type: "pool_confirmed",
      poolId,
      sms: smsAbout(pool.title, (t) => `Kyemp3: "${t}" is full. The organizer is now buying the items.`),
      email: {
        subject: `"${pool.title}" is full!`,
        title: "Pool is full, purchase underway",
        body: `The pool "${pool.title}" has reached its target. The organizer is now executing the purchase on your behalf.`,
      },
    });
  }
  await notifyUser(db, pool.organizer_id, "payments", {
    title: "Your pool is full. Time to purchase!",
    body: "All participants have paid. Log in to confirm you've executed the purchase.",
    type: "pool_confirmed",
    poolId,
    sms: smsAbout(pool.title, (t) => `Kyemp3: Your pool "${t}" is full. Log in to confirm the purchase.`),
    email: {
      subject: `"${pool.title}" is full. Time to purchase!`,
      title: "Your pool is full",
      body: `All participants in "${pool.title}" have paid. Log in to confirm you've executed the purchase.`,
      action: { label: "Open pool", url: `/pools/${poolId}` },
    },
  });
  return true;
}

/** Keeps a card for next time, only if the buyer ticked the box at checkout. */
async function saveCard(db: Db, userId: string, payment: Payment) {
  const auth = payment.authorization;
  if (!payment.metadata?.save_card || payment.channel !== "card" || !auth?.authorization_code || !auth.reusable) return;
  const { error } = await db.from("saved_payment_methods").upsert({
    user_id: userId,
    paystack_authorization_code: auth.authorization_code,
    last4: String(auth.last4 ?? ""),
    card_type: auth.card_type ?? null,
    brand: auth.brand ?? null,
    bank: auth.bank ?? null,
    exp_month: auth.exp_month ? String(auth.exp_month) : null,
    exp_year: auth.exp_year ? String(auth.exp_year) : null,
  }, { onConflict: "paystack_authorization_code" });
  if (error) console.error("Failed to save card:", error.message);
}
