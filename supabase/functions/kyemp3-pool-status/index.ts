import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyUser, notifyRole } from "../_shared/notify.ts";
import { refundPool } from "../_shared/refund.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// The only legal pool transitions. Every change goes through this function;
// webhook/cron transitions (lock, fail) are guarded in their own functions but
// all of them are recorded by the pool_status_history trigger.
const TRANSITIONS: Record<string, { from: string[]; to: string }> = {
  approve: { from: ["pending_approval"], to: "open" },
  close: { from: ["open"], to: "confirmed_purchasing" },
  cancel: { from: ["pending_approval", "open"], to: "cancelled" },
  mark_purchased: { from: ["confirmed_purchasing"], to: "purchased" },
  mark_fulfilled: { from: ["purchased"], to: "fulfilled" },
  fail: { from: ["open"], to: "failed_refunded" },
};

function targetMet(pool: Record<string, unknown>, stats: Record<string, unknown> | null): boolean {
  if (pool.pool_type === "product") {
    return (stats?.contribution_count ?? 0) >= (pool.moq_units ?? Infinity);
  }
  if (pool.pool_type === "service") {
    return (stats?.participant_count ?? 0) >= (pool.required_participants ?? Infinity);
  }
  return (stats?.total_raised ?? 0) >= (pool.total_amount_needed ?? Infinity);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Admin only (organizers may additionally close their own pool)
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const { action, pool_id, reason } = await req.json();
    if (!action || !pool_id) throw new Error("action and pool_id are required");
    const transition = TRANSITIONS[action as string];
    if (!transition) throw new Error(`Unknown action: ${action}`);

    const { data: pool } = await supabase
      .from("pools")
      .select("id, title, status, organizer_id, pool_type, moq_units, required_participants, total_amount_needed")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");

    if (action === "close" || action === "mark_purchased") {
      if (profile?.role !== "admin" && pool.organizer_id !== user.id) {
        throw new Error("Organizer or admin only");
      }
    } else if (profile?.role !== "admin") {
      throw new Error("Admin only");
    }

    if (!transition.from.includes(pool.status)) {
      throw new Error(
        `Invalid transition: cannot move pool from '${pool.status}' to '${transition.to}'`
      );
    }

    // Closing ends the opt-in phase and starts the purchase — only allowed once
    // the pool has actually met its target (MOQ / participants / amount).
    if (action === "close") {
      const { data: stats } = await supabase
        .from("pool_stats")
        .select("contribution_count, participant_count, total_raised")
        .eq("pool_id", pool_id)
        .maybeSingle();
      if (!targetMet(pool as Record<string, unknown>, stats as Record<string, unknown> | null)) {
        throw new Error("Pool hasn't reached its target yet. It must fill before it can be closed.");
      }
    }

    // Ending a pool sends money back, so check we can before touching anything.
    const endsPool = action === "cancel" || action === "fail";
    const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (endsPool && !PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: transition.to };
    if (transition.to === "confirmed_purchasing") patch.confirmed_at = now;
    if (transition.to === "purchased") patch.purchased_at = now;
    if (transition.to === "fulfilled") patch.fulfilled_at = now;

    // Guarded update: only succeeds if the status hasn't changed under us.
    const { data: updated, error: updateErr } = await supabase
      .from("pools")
      .update(patch)
      .eq("id", pool_id)
      .eq("status", pool.status)
      .select("id, status, confirmed_at, purchased_at, fulfilled_at");

    if (updateErr) throw new Error(updateErr.message);
    if (!updated || updated.length === 0) {
      throw new Error("Pool status changed concurrently; please retry");
    }

    // Attribute the transition in the audit trail (trigger inserted the row).
    await supabase
      .from("pool_status_history")
      .update({ actor_id: user.id, reason: reason ?? null })
      .eq("pool_id", pool_id)
      .eq("from_status", pool.status)
      .eq("to_status", transition.to)
      .is("actor_id", null)
      .order("created_at", { ascending: false })
      .limit(1);

    let refunds: { started: number; failed: number } | undefined;
    if (endsPool) {
      refunds = await refundPool(supabase, PAYSTACK_SECRET!, pool, action === "cancel" ? "The pool was cancelled" : "The pool didn't go ahead");
      // Nobody has paid these yet, so there's nothing to send back.
      await supabase
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("pool_id", pool_id)
        .eq("status", "pending");
    }

    // Get confirmed contributors for notifications
    const { data: contribs } = await supabase
      .from("pool_contributions")
      .select("user_id, amount")
      .eq("pool_id", pool_id)
      .eq("status", "confirmed");

    const members = (contribs ?? []).map((c) => c.user_id);

    // ── Notifications / emails per transition ──
    if (action === "approve") {
      await notifyUser(supabase, pool.organizer_id, "payments", {
        title: "Pool approved",
        body: `"${pool.title}" has been approved and is now open to members.`,
        type: "pool_approved",
        poolId: pool_id,
        email: {
          subject: `"${pool.title}" is approved and live`,
          title: "Your pool is live",
          body: `"${pool.title}" has been approved. Members can now join until the deadline.`,
          action: { label: "View pool", url: `/pools/${pool_id}` },
        },
      });
    }

    if (action === "cancel") {
      await notifyUser(supabase, pool.organizer_id, "payments", {
        title: "Pool cancelled",
        body: `"${pool.title}" was cancelled${reason ? `: ${reason}` : "."}`,
        type: "pool_cancelled",
        poolId: pool_id,
      });
    }

    if (action === "close") {
      await notifyUser(supabase, pool.organizer_id, "payments", {
        title: "Pool closed",
        body: `"${pool.title}" reached its target and has been closed. The purchase is starting.`,
        type: "pool_closed",
        poolId: pool_id,
      });
      for (const uid of members) {
        await notifyUser(supabase, uid, "payments", {
          title: "Pool closed",
          body: `"${pool.title}" reached its target and has been closed. The purchase is starting.`,
          type: "pool_closed",
          poolId: pool_id,
          email: {
            subject: `"${pool.title}" is closed — purchase starting`,
            title: "Pool closed — purchase starting",
            body: `"${pool.title}" reached its target and the group purchase is starting. You'll get your item via your chosen fulfilment method.`,
          },
        });
      }
    }

    if (action === "mark_purchased") {
      for (const uid of members) {
        await notifyUser(supabase, uid, "payments", {
          title: "Purchase confirmed",
          body: `The items for "${pool.title}" have been purchased. Fulfilment is starting soon.`,
          type: "pool_purchased",
          poolId: pool_id,
          email: {
            subject: `"${pool.title}" has been purchased`,
            title: "Purchase confirmed",
            body: `The group purchase for "${pool.title}" is complete. You'll get your item via your chosen fulfilment method.`,
          },
        });
      }
      // Staff now own fulfillment for this pool — operational alert, no prefs.
      await notifyRole(supabase, "staff", {
        title: "Purchase confirmed — fulfillment ready",
        body: `"${pool.title}" has been purchased. Orders are ready for fulfillment (pickup/delivery).`,
        type: "fulfillment_ready",
        poolId: pool_id,
        email: {
          subject: `"${pool.title}" purchased — fulfillment ready`,
          title: "Fulfillment ready",
          body: `"${pool.title}" has been purchased. Open the staff dashboard to set pickup/delivery for each order.`,
          action: { label: "Staff dashboard", url: "/staff" },
        },
      });
    }

    if (action === "mark_fulfilled") {
      for (const uid of members) {
        await notifyUser(supabase, uid, "payments", {
          title: "Pool fulfilled",
          body: `All items for "${pool.title}" have been distributed. Thanks for joining!`,
          type: "pool_fulfilled",
          poolId: pool_id,
        });
      }
    }

    if (action === "fail") {
      await notifyUser(supabase, pool.organizer_id, "payments", {
        title: "Pool failed",
        body: `"${pool.title}" was marked as failed. Everyone who paid is being refunded.`,
        type: "pool_failed",
        poolId: pool_id,
      });
    }

    return new Response(
      JSON.stringify({ ok: true, pool_id, status: transition.to, refunds }),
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
