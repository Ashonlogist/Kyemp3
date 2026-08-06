import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendEmail } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// The only legal pool transitions. Every change goes through this function
// (admin-initiated); webhook/cron transitions (lock, fail) are guarded in their
// own functions but all of them are recorded by the pool_status_history trigger.
const TRANSITIONS: Record<string, { from: string[]; to: string }> = {
  approve: { from: ["pending_approval"], to: "open" },
  cancel: { from: ["pending_approval", "open"], to: "cancelled" },
  mark_purchased: { from: ["confirmed_purchasing"], to: "purchased" },
  mark_fulfilled: { from: ["purchased"], to: "fulfilled" },
  fail: { from: ["open"], to: "failed_refunded" },
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Admin only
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
    if (profile?.role !== "admin") throw new Error("Admin only");

    const { action, pool_id, reason } = await req.json();
    if (!action || !pool_id) throw new Error("action and pool_id are required");
    const transition = TRANSITIONS[action as string];
    if (!transition) throw new Error(`Unknown action: ${action}`);

    const { data: pool } = await supabase
      .from("pools")
      .select("id, title, status, organizer_id, pool_type, purchased_at, fulfilled_at")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");
    if (!transition.from.includes(pool.status)) {
      throw new Error(
        `Invalid transition: cannot move pool from '${pool.status}' to '${transition.to}'`
      );
    }

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: transition.to };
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

    // Get confirmed contributors for notifications
    const { data: contribs } = await supabase
      .from("pool_contributions")
      .select("user_id, amount")
      .eq("pool_id", pool_id)
      .eq("status", "confirmed");

    const members = (contribs ?? []).map((c) => c.user_id);

    // ── Notifications / emails per transition ──
    if (action === "approve") {
      await supabase.rpc("create_notification", {
        p_user_id: pool.organizer_id,
        p_title: "Pool approved",
        p_body: `"${pool.title}" has been approved and is now open to members.`,
        p_type: "pool_approved",
        p_pool_id: pool_id,
      });
      await sendEmail(supabase, {
        userId: pool.organizer_id,
        type: "pool_approved",
        subject: `"${pool.title}" is approved and live`,
        title: "Your pool is live",
        body: `"${pool.title}" has been approved. Members can now join until the deadline.`,
        action: { label: "View pool", url: `/pools/${pool_id}` },
      });
    }

    if (action === "cancel") {
      await supabase.rpc("create_notification", {
        p_user_id: pool.organizer_id,
        p_title: "Pool cancelled",
        p_body: `"${pool.title}" was cancelled${reason ? `: ${reason}` : "."}`,
        p_type: "pool_cancelled",
        p_pool_id: pool_id,
      });
      for (const uid of members) {
        await supabase.rpc("create_notification", {
          p_user_id: uid,
          p_title: "Pool cancelled",
          p_body: `"${pool.title}" was cancelled. No funds were charged.`,
          p_type: "pool_cancelled",
          p_pool_id: pool_id,
        });
      }
    }

    if (action === "mark_purchased") {
      for (const uid of members) {
        await supabase.rpc("create_notification", {
          p_user_id: uid,
          p_title: "Purchase confirmed",
          p_body: `The items for "${pool.title}" have been purchased. Fulfilment is starting soon.`,
          p_type: "pool_purchased",
          p_pool_id: pool_id,
        });
        await sendEmail(supabase, {
          userId: uid,
          type: "pool_purchased",
          subject: `"${pool.title}" has been purchased`,
          title: "Purchase confirmed",
          body: `The group purchase for "${pool.title}" is complete. You'll get your item via your chosen fulfilment method.`,
        });
      }
    }

    if (action === "mark_fulfilled") {
      for (const uid of members) {
        await supabase.rpc("create_notification", {
          p_user_id: uid,
          p_title: "Pool fulfilled",
          p_body: `All items for "${pool.title}" have been distributed. Thanks for joining!`,
          p_type: "pool_fulfilled",
          p_pool_id: pool_id,
        });
      }
    }

    if (action === "fail") {
      await supabase.rpc("create_notification", {
        p_user_id: pool.organizer_id,
        p_title: "Pool failed",
        p_body: `"${pool.title}" was marked as failed. Confirmed contributions will be refunded.`,
        p_type: "pool_failed",
        p_pool_id: pool_id,
      });
    }

    return new Response(
      JSON.stringify({ ok: true, pool_id, status: transition.to }),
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
