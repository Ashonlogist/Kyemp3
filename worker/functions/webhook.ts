import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { json } from "../http.ts";
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { notifyRole, notifyUser } from "../lib/notify.ts";
import { settleMarketPayment, settlePoolPayment } from "../lib/settle.ts";


export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const db = new Db(env);

    const rawBody = await req.text();

    // Only Paystack knows the secret key, so only Paystack can sign a message.
    // No signature or a wrong one means it came from somebody else.
    const given = Buffer.from(req.headers.get("x-paystack-signature") ?? "");
    const wanted = Buffer.from(createHmac("sha512", PAYSTACK_SECRET).update(rawBody).digest("hex"));
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      return json({ error: "Invalid signature" }, 401);
    }

    const event = JSON.parse(rawBody);
    const { event: eventType, data } = event;

    if (eventType === "charge.success") {
      // Our own checkout puts the pool or market on every payment.
      if (data.metadata?.market_id) await settleMarketPayment(db, PAYSTACK_SECRET, data);
      else if (data.metadata?.pool_id) await settlePoolPayment(db, PAYSTACK_SECRET, data);
      else console.error("Payment without a pool or market:", data.reference);
    } else if (eventType === "refund.processed") {
      await handleRefundProcessed(db, data);
    } else if (eventType === "refund.failed") {
      await handleRefundFailed(db, data);
    } else if (eventType === "transfer.success") {
      await handleTransferEvent(db, data, "success");
    } else if (eventType === "transfer.failed" || eventType === "transfer.reversed") {
      await handleTransferEvent(db, data, "failed");
    }

    return json({ received: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("Webhook error:", msg);
    return json({ error: msg }, 500);
  }
}

/** The payment a refund event is about, wherever Paystack put it. */
function refundReference(data: Record<string, unknown>): string | undefined {
  const nested = data.transaction as { reference?: string } | string | number | undefined;
  return (data.transaction_reference as string | undefined) ??
    (typeof nested === "object" ? nested?.reference : undefined);
}

/** Moves our record of a refund on, by its id or by the payment it belongs to. */
async function markRefund(db: Db, data: Record<string, unknown>, status: "processed" | "failed") {
  if (data.id) {
    const id = String(data.id);
    await db.from("refund_events").update({ status }).eq("paystack_refund_id", id);
    await db.from("market_refund_events").update({ status }).eq("paystack_refund_id", id);
  }
  const reference = refundReference(data);
  if (!reference) return;
  await db.from("stray_payments").update({ status }).eq("paystack_reference", reference);
  const { data: contrib } = await db
    .from("pool_contributions")
    .select("id")
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (contrib) {
    await db.from("refund_events").update({ status }).eq("contribution_id", contrib.id).eq("status", "pending");
  }
}

/** Marked as failed, the deadline check picks the refund up and tries again. */
async function handleRefundFailed(db: Db, data: Record<string, unknown>) {
  await markRefund(db, data, "failed");
  // Pool refunds are retried by themselves; a market one needs a person.
  const reference = refundReference(data);
  await notifyRole(db, "admin", {
    title: "A refund failed",
    body: `Paystack couldn't complete a refund${reference ? ` for ${reference}` : ""}. Check it in your Paystack dashboard.`,
    type: "refund_failed",
    email: { subject: "A Kyemp3 refund failed" },
  });
}

async function handleRefundProcessed(db: Db, data: Record<string, unknown>) {
  const reference = refundReference(data);
  if (!reference) return;

  await markRefund(db, data, "processed");

  // Mark contribution as refunded
  const { data: contrib } = await db
    .from("pool_contributions")
    .select("user_id, pool_id")
    .eq("paystack_reference", reference)
    .maybeSingle();

  if (contrib) {
    await db
      .from("pool_contributions")
      .update({ status: "refunded" })
      .eq("paystack_reference", reference);

    await notifyUser(db, contrib.user_id, "payments", {
      title: "Refund processed",
      body: "Your contribution refund has been processed. Funds will return to your account within 3–5 business days.",
      type: "refund_processed",
      poolId: contrib.pool_id,
      email: {
        subject: "Your Kyemp3 refund has been processed",
        title: "Refund processed",
        body: "Your contribution refund has been processed. The money will return to your payment method within 3–5 business days.",
      },
    });
  } else {
    // Maybe a market refund — notify via that trail.
    const { data: mre } = await db
      .from("market_refund_events")
      .select("user_id, market_id")
      .eq("paystack_refund_id", String(data.id ?? ""))
      .maybeSingle();

    if (mre) {
      await notifyUser(db, mre.user_id, "payments", {
        title: "Refund processed",
        body: "Your market order refund has been processed. Funds will return to your account within 3–5 business days.",
        type: "market_refund_processed",
        url: `/markets/${mre.market_id}`,
        email: {
          subject: "Your Kyemp3 refund has been processed",
          title: "Refund processed",
          body: "Your market order refund has been processed. The money will return to your payment method within 3–5 business days.",
        },
      });
    }
  }
}

async function handleTransferEvent(
  db: Db,
  data: Record<string, unknown>,
  outcome: "success" | "failed"
) {
  const reference = data.reference as string;
  const transferCode = data.transfer_code as string | undefined;
  if (!reference && !transferCode) {
    console.warn("Transfer event missing reference/transfer_code");
    return;
  }

  const { data: row } = await db.from("payout_transfers").select("*")
    .eq(reference ? "paystack_reference" : "transfer_code", reference || transferCode).maybeSingle();

  if (!row) {
    console.warn("No payout_transfer row for webhook event", { reference, transferCode });
    return;
  }

  await db
    .from("payout_transfers")
    .update({
      status: outcome,
      transfer_code: transferCode ?? row.transfer_code,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id as string);

  if (outcome === "failed") {
    await notifyUser(db, row.recipient_id as string, "payments", {
      title: "Payout failed",
      body: `A payout to your account could not be completed (GHS ${row.amount_ghs}). Contact support.`,
      type: "payout_failed",
      poolId: row.pool_id as string | null,
    });
  }
}
