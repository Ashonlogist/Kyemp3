import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createHmac } from "node:crypto";
import { sendEmail } from "../_shared/email.ts";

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

    // Verify Paystack signature
    const signature = req.headers.get("x-paystack-signature");
    if (signature) {
      const hash = createHmac("sha512", PAYSTACK_SECRET)
        .update(rawBody)
        .digest("hex");
      if (hash !== signature) {
        return new Response(JSON.stringify({ error: "Invalid signature" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const event = JSON.parse(rawBody);
    const { event: eventType, data } = event;

    if (eventType === "charge.success") {
      await handleChargeSuccess(supabase, data);
    } else if (eventType === "refund.processed") {
      await handleRefundProcessed(supabase, data);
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

async function handleChargeSuccess(supabase: ReturnType<typeof createClient>, data: Record<string, unknown>) {
  const reference = data.reference as string;
  const metadata = (data.metadata as Record<string, unknown>) ?? {};
  const pool_id = metadata.pool_id as string;
  const user_id = metadata.user_id as string;
  const units = (metadata.units as number) ?? 1;
  const amount = (data.amount as number) / 100; // convert pesewas → GHS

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
    .eq("user_id", user_id);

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

  // 3. Notify participant
  await supabase.rpc("create_notification", {
    p_user_id: user_id,
    p_title: "Payment confirmed!",
    p_body: "Your contribution has been confirmed. You're in the pool.",
    p_type: "payment_confirmed",
    p_pool_id: pool_id,
  });

  // 3b. Email the participant
  await sendEmail(supabase, {
    userId: user_id,
    type: "payment_confirmed",
    subject: "Your pool contribution is confirmed",
    title: "Payment confirmed",
    body: "Your contribution has been confirmed and you're now officially in the pool.",
    rows: [
      { label: "Reference", value: reference },
      { label: "Amount", value: `GHS ${amount.toLocaleString()}` },
    ],
  });

  // 4. Check if pool is now full → lock it
  await checkAndLockPool(supabase, pool_id);
}

async function checkAndLockPool(supabase: ReturnType<typeof createClient>, pool_id: string) {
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
    await supabase.rpc("create_notification", {
      p_user_id: c.user_id,
      p_title: "Pool is full! Purchase underway.",
      p_body: `The pool has reached its target. The organizer is now executing the purchase.`,
      p_type: "pool_confirmed",
      p_pool_id: pool_id,
    });

    await sendEmail(supabase, {
      userId: c.user_id,
      type: "pool_confirmed",
      subject: `"${pool.title}" is full!`,
      title: "Pool is full — purchase underway",
      body: `The pool "${pool.title}" has reached its target. The organizer is now executing the purchase on your behalf.`,
    });
  }

  // Notify organizer
  await supabase.rpc("create_notification", {
    p_user_id: pool.organizer_id,
    p_title: "Your pool is full — time to purchase!",
    p_body: `All participants have paid. Log in to confirm you've executed the purchase.`,
    p_type: "pool_confirmed",
    p_pool_id: pool_id,
  });

  await sendEmail(supabase, {
    userId: pool.organizer_id,
    type: "pool_confirmed",
    subject: `"${pool.title}" is full — time to purchase!`,
    title: "Your pool is full",
    body: `All participants in "${pool.title}" have paid. Log in to confirm you've executed the purchase.`,
    action: { label: "Open pools", url: "/pools" },
  });
}

async function handleRefundProcessed(supabase: ReturnType<typeof createClient>, data: Record<string, unknown>) {
  const reference = data.transaction_reference as string;
  if (!reference) return;

  await supabase
    .from("refund_events")
    .update({ status: "processed" })
    .eq("paystack_refund_id", data.id as string);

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

    await supabase.rpc("create_notification", {
      p_user_id: contrib.user_id,
      p_title: "Refund processed",
      p_body: "Your contribution refund has been processed. Funds will return to your account within 3–5 business days.",
      p_type: "refund_processed",
      p_pool_id: contrib.pool_id,
    });

    await sendEmail(supabase, {
      userId: contrib.user_id,
      type: "refund_processed",
      subject: "Your Kyemp3 refund has been processed",
      title: "Refund processed",
      body: "Your contribution refund has been processed. The money will return to your payment method within 3–5 business days.",
    });
  }
}

async function saveCardIfRequested(
  supabase: SupabaseClient,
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
  supabase: SupabaseClient,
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
    await supabase.rpc("create_notification", {
      p_user_id: row.recipient_id,
      p_title: "Payout failed",
      p_body: `A payout to your account could not be completed (GHS ${row.amount_ghs}). Contact support.`,
      p_type: "payout_failed",
      p_pool_id: row.pool_id,
    });
  }
}
