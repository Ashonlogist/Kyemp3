import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { notifyUser } from "../_shared/notify.ts";
import { paidFor } from "../_shared/fee.ts";
import { DEAD_POOL_STATUSES, refundPool } from "../_shared/refund.ts";

// Loose client type so helper signatures accept any supabase-js instantiation
// with `any` rows (see _shared/notify.ts for the rationale).
type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const rawBody = await req.text();

    // Only Paystack knows the secret key, so only Paystack can sign a message.
    // No signature or a wrong one means it came from somebody else.
    const given = Buffer.from(req.headers.get("x-paystack-signature") ?? "");
    const wanted = Buffer.from(createHmac("sha512", PAYSTACK_SECRET).update(rawBody).digest("hex"));
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const event = JSON.parse(rawBody);
    const { event: eventType, data } = event;

    if (eventType === "charge.success") {
      await handleChargeSuccess(supabase, data, PAYSTACK_SECRET);
    } else if (eventType === "refund.processed") {
      await handleRefundProcessed(supabase, data);
    } else if (eventType === "refund.failed") {
      await handleRefundFailed(supabase, data);
    } else if (eventType === "transfer.success") {
      await handleTransferEvent(supabase, data, "success");
    } else if (eventType === "transfer.failed" || eventType === "transfer.reversed") {
      await handleTransferEvent(supabase, data, "failed");
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("Webhook error:", msg);
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

async function handleChargeSuccess(supabase: Kyemp3Client, data: Record<string, unknown>, secret: string) {
  const reference = data.reference as string;
  const metadata = (data.metadata as Record<string, unknown>) ?? {};
  const pool_id = metadata.pool_id as string;
  const market_id = metadata.market_id as string;
  const user_id = metadata.user_id as string;
  const units = (metadata.units as number) ?? 1;
  const amount = (data.amount as number) / 100; // convert pesewas → GHS

  if (market_id) {
    await handleMarketChargeSuccess(supabase, data, reference, market_id, user_id, amount);
    return;
  }

  if (!reference || !pool_id || !user_id) {
    console.error("Missing metadata in webhook:", { reference, pool_id, user_id });
    return;
  }

  // 1. Confirm the contribution
  const { error: contribErr } = await supabase
    .from("pool_contributions")
    .update({ status: "confirmed", updated_at: new Date().toISOString() })
    .eq("paystack_reference", reference)
    .eq("pool_id", pool_id)
    .eq("user_id", user_id)
    .in("status", ["pending", "failed"]);

  if (contribErr) {
    console.error("Failed to confirm contribution:", contribErr.message);
    return;
  }

  // 2. Record the payment event
  await supabase.from("payments").insert({
    pool_id,
    user_id,
    amount,
    paystack_reference: reference,
    paystack_status: "success",
    channel: (data.channel as string) ?? null,
    metadata: data,
  });

  // 2b. If the member opted in, save the reusable card authorization so they
  // can pay faster next time. Only tokenized/masked fields are stored.
  if (metadata.save_card && data.channel === "card") {
    await saveCardIfRequested(supabase, user_id, data.authorization as Record<string, unknown> | undefined);
  }

  // 2c. The pool may have ended while the buyer was approving the payment.
  // Send the money straight back instead of telling them they're in.
  const { data: pool } = await supabase.from("pools").select("id, title, status").eq("id", pool_id).maybeSingle();
  if (pool && DEAD_POOL_STATUSES.includes(pool.status)) {
    await refundPool(supabase, secret, pool, "This pool had already closed");
    return;
  }

  // 3. Notify participant (in-app always; email/sms/push per preferences)
  await notifyUser(supabase, user_id, "payments", {
    title: "Payment confirmed!",
    body: "Your contribution has been confirmed. You're in the pool.",
    type: "payment_confirmed",
    poolId: pool_id,
    email: {
      subject: "Your pool contribution is confirmed",
      title: "Payment confirmed",
      body: "Your contribution has been confirmed and you're now officially in the pool.",
      rows: [
        { label: "Reference", value: reference },
        { label: "Amount", value: `GHS ${amount.toLocaleString()}` },
      ],
    },
  });

  // 4. Check if pool is now full → lock it
  await checkAndLockPool(supabase, pool_id);
}

async function handleMarketChargeSuccess(
  supabase: Kyemp3Client,
  data: Record<string, unknown>,
  reference: string,
  market_id: string,
  user_id: string,
  amount: number
) {
  const metadata = (data.metadata as Record<string, unknown>) ?? {};

  // 1. Confirm all pending selections for this reference.
  const { data: selections, error: selErr } = await supabase
    .from("market_selections")
    .select("id, status, amount, fee_ghs, processing_fee_ghs")
    .eq("paystack_reference", reference)
    .eq("buyer_id", user_id);

  if (selErr || !selections || selections.length === 0) {
    console.error("Market webhook: no selections for reference", { reference, market_id, user_id });
    return;
  }

  const total = selections.reduce((sum, s) => sum + paidFor(s), 0) || amount;

  await supabase
    .from("market_selections")
    .update({ status: "confirmed", updated_at: new Date().toISOString() })
    .eq("paystack_reference", reference)
    .in("status", ["pending", "cancelled"]);

  // 2. Record the payment event (idempotent).
  await supabase.from("market_payments").upsert({
    market_id,
    user_id,
    amount: total,
    paystack_reference: reference,
    paystack_status: "success",
    channel: (data.channel as string) ?? null,
    metadata: data,
  }, { onConflict: "paystack_reference" });

  // 2b. Optional saved-card capture for market checkouts.
  if (metadata.save_card && data.channel === "card") {
    await saveCardIfRequested(supabase, user_id, data.authorization as Record<string, unknown> | undefined);
  }

  // 3. Notify the buyer.
  await notifyUser(supabase, user_id, "payments", {
    title: "Order payment confirmed!",
    body: "Your market order has been confirmed. You'll be notified when the market closes.",
    type: "market_paid",
    url: `/markets/${market_id}`,
    email: {
      subject: "Your Kyemp3 market order is confirmed",
      title: "Order confirmed",
      body: "Your order payment has been confirmed. You'll be notified once the market closes and distribution begins.",
      rows: [
        { label: "Reference", value: reference },
        { label: "Amount", value: `GHS ${total.toLocaleString()}` },
      ],
      action: { label: "View market", url: `/markets/${market_id}` },
    },
  });
}

async function checkAndLockPool(supabase: Kyemp3Client, pool_id: string) {
  const { data: pool } = await supabase
    .from("pools")
    .select("*")
    .eq("id", pool_id)
    .eq("status", "open")
    .maybeSingle();

  if (!pool) return;

  const { data: stats } = await supabase
    .from("pool_stats")
    .select("*")
    .eq("pool_id", pool_id)
    .maybeSingle();

  if (!stats) return;

  let isFull = false;
  if (pool.pool_type === "product") {
    isFull = stats.contribution_count >= (pool.moq_units ?? Infinity);
  } else if (pool.pool_type === "service") {
    isFull = stats.participant_count >= (pool.required_participants ?? Infinity);
  } else {
    isFull = stats.total_raised >= (pool.total_amount_needed ?? Infinity);
  }

  if (!isFull) return;

  // Lock the pool
  await supabase.from("pools").update({
    status: "confirmed_purchasing",
    confirmed_at: new Date().toISOString(),
  }).eq("id", pool_id);

  // Notify all confirmed participants
  const { data: contribs } = await supabase
    .from("pool_contributions")
    .select("user_id")
    .eq("pool_id", pool_id)
    .eq("status", "confirmed");

  for (const c of contribs ?? []) {
    await notifyUser(supabase, c.user_id, "payments", {
      title: "Pool is full! Purchase underway.",
      body: `The pool has reached its target. The organizer is now executing the purchase.`,
      type: "pool_confirmed",
      poolId: pool_id,
      email: {
        subject: `"${pool.title}" is full!`,
        title: "Pool is full — purchase underway",
        body: `The pool "${pool.title}" has reached its target. The organizer is now executing the purchase on your behalf.`,
      },
    });
  }

  // Notify organizer
  await notifyUser(supabase, pool.organizer_id, "payments", {
    title: "Your pool is full — time to purchase!",
    body: `All participants have paid. Log in to confirm you've executed the purchase.`,
    type: "pool_confirmed",
    poolId: pool_id,
    email: {
      subject: `"${pool.title}" is full — time to purchase!`,
      title: "Your pool is full",
      body: `All participants in "${pool.title}" have paid. Log in to confirm you've executed the purchase.`,
      action: { label: "Open pools", url: "/pools" },
    },
  });
}

/** The payment a refund event is about, wherever Paystack put it. */
function refundReference(data: Record<string, unknown>): string | undefined {
  const nested = data.transaction as { reference?: string } | string | number | undefined;
  return (data.transaction_reference as string | undefined) ??
    (typeof nested === "object" ? nested?.reference : undefined);
}

/** Moves our record of a refund on, by its id or by the payment it belongs to. */
async function markRefund(supabase: Kyemp3Client, data: Record<string, unknown>, status: "processed" | "failed") {
  if (data.id) {
    const id = String(data.id);
    await supabase.from("refund_events").update({ status }).eq("paystack_refund_id", id);
    await supabase.from("market_refund_events").update({ status }).eq("paystack_refund_id", id);
  }
  const reference = refundReference(data);
  if (!reference) return;
  const { data: contrib } = await supabase
    .from("pool_contributions")
    .select("id")
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (contrib) {
    await supabase.from("refund_events").update({ status }).eq("contribution_id", contrib.id).eq("status", "pending");
  }
}

/** Marked as failed, the deadline check picks the refund up and tries again. */
async function handleRefundFailed(supabase: Kyemp3Client, data: Record<string, unknown>) {
  await markRefund(supabase, data, "failed");
}

async function handleRefundProcessed(supabase: Kyemp3Client, data: Record<string, unknown>) {
  const reference = refundReference(data);
  if (!reference) return;

  await markRefund(supabase, data, "processed");

  // Mark contribution as refunded
  const { data: contrib } = await supabase
    .from("pool_contributions")
    .select("user_id, pool_id")
    .eq("paystack_reference", reference)
    .maybeSingle();

  if (contrib) {
    await supabase
      .from("pool_contributions")
      .update({ status: "refunded" })
      .eq("paystack_reference", reference);

    await notifyUser(supabase, contrib.user_id, "payments", {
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
    const { data: mre } = await supabase
      .from("market_refund_events")
      .select("user_id, market_id")
      .eq("paystack_refund_id", String(data.id ?? ""))
      .maybeSingle();

    if (mre) {
      await notifyUser(supabase, mre.user_id, "payments", {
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

async function saveCardIfRequested(
  supabase: Kyemp3Client,
  user_id: string,
  authorization: Record<string, unknown> | undefined
) {
  if (!authorization) return;
  const authCode = authorization.authorization_code as string | undefined;
  if (!authCode) return;

  const reusable = (authorization.reusable as boolean | undefined) ?? false;
  if (!reusable) {
    console.warn("Card not saved: authorization not reusable", { authCode });
    return;
  }

  const { error } = await supabase.from("saved_payment_methods").upsert(
    {
      user_id,
      paystack_authorization_code: authCode,
      last4: (authorization.last4 as string) ?? "",
      card_type: (authorization.card_type as string) ?? null,
      brand: (authorization.brand as string) ?? null,
      bank: (authorization.bank as string) ?? null,
      exp_month: (authorization.exp_month as string) ?? null,
      exp_year: (authorization.exp_year as string) ?? null,
    },
    { onConflict: "paystack_authorization_code" }
  );

  if (error) {
    console.error("Failed to save card:", error.message);
  }
}

async function handleTransferEvent(
  supabase: Kyemp3Client,
  data: Record<string, unknown>,
  outcome: "success" | "failed"
) {
  const reference = data.reference as string;
  const transferCode = data.transfer_code as string | undefined;
  if (!reference && !transferCode) {
    console.warn("Transfer event missing reference/transfer_code");
    return;
  }

  let query = supabase.from("payout_transfers").select("*");
  if (reference) query = query.eq("paystack_reference", reference);
  else if (transferCode) query = query.eq("transfer_code", transferCode);
  const res = await query.maybeSingle();
  const row = res.data as Record<string, unknown> | null;

  if (!row) {
    console.warn("No payout_transfer row for webhook event", { reference, transferCode });
    return;
  }

  await supabase
    .from("payout_transfers")
    .update({
      status: outcome,
      transfer_code: transferCode ?? row.transfer_code,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id as string);

  if (outcome === "failed") {
    await notifyUser(supabase, row.recipient_id as string, "payments", {
      title: "Payout failed",
      body: `A payout to your account could not be completed (GHS ${row.amount_ghs}). Contact support.`,
      type: "payout_failed",
      poolId: row.pool_id as string | null,
    });
  }
}
