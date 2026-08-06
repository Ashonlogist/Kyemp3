import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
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

    // Require admin auth OR a shared secret for cron invocation
    const authHeader = req.headers.get("Authorization");
    const cronSecret = Deno.env.get("CRON_SECRET");
    const isCron = cronSecret && authHeader === `Bearer ${cronSecret}`;

    if (!isCron) {
      if (!authHeader) throw new Error("Unauthorized");
      const { data: { user }, error: authErr } = await supabase.auth.getUser(
        authHeader.replace("Bearer ", "")
      );
      if (authErr || !user) throw new Error("Unauthorized");
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (profile?.role !== "admin") throw new Error("Admin only");
    }

    const now = new Date().toISOString();

    // Find all open pools past their deadline
    const { data: expiredPools } = await supabase
      .from("pools")
      .select("id, title, organizer_id, pool_type, moq_units, required_participants, total_amount_needed")
      .eq("status", "open")
      .lt("deadline", now);

    if (!expiredPools || expiredPools.length === 0) {
      return new Response(
        JSON.stringify({ processed: 0, message: "No expired pools found" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const results: { pool_id: string; refunds_initiated: number; already_full: boolean }[] = [];

    for (const pool of expiredPools) {
      // Check if it was actually full (race condition: filled right at deadline)
      const { data: stats } = await supabase
        .from("pool_stats")
        .select("*")
        .eq("pool_id", pool.id)
        .maybeSingle();

      let isFull = false;
      if (pool.pool_type === "product") {
        isFull = (stats?.contribution_count ?? 0) >= (pool.moq_units ?? Infinity);
      } else if (pool.pool_type === "service") {
        isFull = (stats?.participant_count ?? 0) >= (pool.required_participants ?? Infinity);
      } else {
        isFull = (stats?.total_raised ?? 0) >= (pool.total_amount_needed ?? Infinity);
      }

      if (isFull) {
        // Lock it as confirmed instead
        await supabase.from("pools").update({
          status: "confirmed_purchasing",
          confirmed_at: now,
        }).eq("id", pool.id);
        results.push({ pool_id: pool.id, refunds_initiated: 0, already_full: true });
        continue;
      }

      // Mark pool as failed
      await supabase.from("pools")
        .update({ status: "failed_refunded" })
        .eq("id", pool.id);

      // Get all confirmed contributions to refund
      const { data: contribs } = await supabase
        .from("pool_contributions")
        .select("id, user_id, amount, paystack_reference")
        .eq("pool_id", pool.id)
        .eq("status", "confirmed");

      let refundsInitiated = 0;

      for (const contrib of contribs ?? []) {
        if (!contrib.paystack_reference) continue;

        // Initiate Paystack refund
        const refundRes = await fetch("https://api.paystack.co/refund", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            transaction: contrib.paystack_reference,
            amount: Math.round(contrib.amount * 100),
            merchant_note: `Pool failed — ${pool.title}`,
          }),
        });

        const refundData = await refundRes.json();
        const refundId = refundData.data?.id ? String(refundData.data.id) : null;
        const refundStatus = refundData.status ? "pending" : "failed";

        // Record refund event
        await supabase.from("refund_events").insert({
          contribution_id: contrib.id,
          pool_id: pool.id,
          user_id: contrib.user_id,
          amount: contrib.amount,
          paystack_refund_id: refundId,
          status: refundStatus,
          reason: `Pool did not fill by deadline`,
        });

        if (refundStatus === "pending") {
          refundsInitiated++;
        }

        // Notify participant
        await supabase.rpc("create_notification", {
          p_user_id: contrib.user_id,
          p_title: "Pool failed — refund initiated",
          p_body: `"${pool.title}" didn't fill in time. Your GHS ${contrib.amount.toLocaleString()} will be refunded within 3–5 business days.`,
          p_type: "pool_failed",
          p_pool_id: pool.id,
        });

        // Email participant about the refund
        await sendEmail(supabase, {
          userId: contrib.user_id,
          type: "pool_failed",
          subject: `"${pool.title}" didn't fill — refund on the way`,
          title: "Pool failed — refund initiated",
          body: `Unfortunately "${pool.title}" didn't reach its target before the deadline. Your contribution is being refunded.`,
          rows: [
            { label: "Amount", value: `GHS ${contrib.amount.toLocaleString()}` },
            { label: "Status", value: refundStatus === "pending" ? "Refund initiated" : "Refund failed — contact support" },
          ],
          action: { label: "View pools", url: "/pools" },
        });
      }

      // Also refund pending contributions (cancel them)
      await supabase
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("pool_id", pool.id)
        .eq("status", "pending");

      // Notify organizer
      await supabase.rpc("create_notification", {
        p_user_id: pool.organizer_id,
        p_title: "Your pool did not fill",
        p_body: `"${pool.title}" expired without reaching its target. All confirmed contributions are being refunded.`,
        p_type: "pool_failed",
        p_pool_id: pool.id,
      });

      // Email organizer
      await sendEmail(supabase, {
        userId: pool.organizer_id,
        type: "pool_failed",
        subject: `"${pool.title}" didn't fill`,
        title: "Your pool did not fill",
        body: `"${pool.title}" expired without reaching its target. All confirmed contributions are being refunded to participants.`,
        action: { label: "View pools", url: "/pools" },
      });

      results.push({ pool_id: pool.id, refunds_initiated: refundsInitiated, already_full: false });
    }

    return new Response(
      JSON.stringify({ processed: results.length, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
