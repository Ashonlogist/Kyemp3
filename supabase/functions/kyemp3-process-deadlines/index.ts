import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { DEAD_POOL_STATUSES, refundPool } from "../_shared/refund.ts";
import { notifyUser, notifyRole } from "../_shared/notify.ts";

// Days a pool may sit in confirmed_purchasing before admins get a "stuck pool"
// alert. Configurable via env; default 7. Documented, not a magic number.
const STUCK_POOL_DAYS = parseInt(Deno.env.get("STUCK_POOL_DAYS") ?? "7", 10);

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

    // Finish refunds for pools that ended earlier: ones Paystack turned down,
    // and pools an admin cancelled before cancelling sent money back.
    let refundsRetried = 0;
    const { data: owed } = await supabase
      .from("pool_contributions")
      .select("pool_id, pool:pools!inner(id, title, status)")
      .eq("status", "confirmed")
      .in("pool.status", DEAD_POOL_STATUSES);
    const owedPools = new Map<string, { id: string; title: string }>();
    for (const row of owed ?? []) {
      const pool = (Array.isArray(row.pool) ? row.pool[0] : row.pool) as { id: string; title: string };
      owedPools.set(row.pool_id, pool);
    }
    for (const pool of owedPools.values()) {
      const { started } = await refundPool(supabase, PAYSTACK_SECRET, pool, "The pool didn't go ahead");
      refundsRetried += started;
    }

    // Find all open pools past their deadline
    const { data: expiredPools } = await supabase
      .from("pools")
      .select("id, title, organizer_id, pool_type, moq_units, required_participants, total_amount_needed")
      .eq("status", "open")
      .lt("deadline", now);

    if (!expiredPools || expiredPools.length === 0) {
      return new Response(
        JSON.stringify({ processed: 0, refunds_retried: refundsRetried, message: "No expired pools found" }),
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

      const { started: refundsInitiated } = await refundPool(supabase, PAYSTACK_SECRET, pool, "The pool didn't fill in time");

      // Nobody has paid these yet, so there's nothing to send back
      await supabase
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("pool_id", pool.id)
        .eq("status", "pending");

      // Notify organizer
      await notifyUser(supabase, pool.organizer_id, "payments", {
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
      const { data: stuck } = await supabase
        .from("pools")
        .select("id, title, confirmed_at")
        .eq("status", "confirmed_purchasing")
        .lt("confirmed_at", cutoff)
        .is("purchased_at", null);

      for (const p of stuck ?? []) {
        const { count } = await supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("type", "pool_stuck")
          .eq("pool_id", p.id)
          .gte("created_at", cutoff);

        if ((count ?? 0) > 0) continue;

        await notifyRole(supabase, "admin", {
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

    return new Response(
      JSON.stringify({ processed: results.length, refunds_retried: refundsRetried, results }),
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
