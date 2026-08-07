import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyRole } from "../_shared/notify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Fires the admin "new pool awaiting approval" alert. The pool row itself is
// inserted by the client; this function only verifies the caller is the
// organizer and the pool is actually awaiting review, then notifies every
// admin (in-app + email) through the shared dispatch layer.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");

    const { pool_id } = await req.json();
    if (!pool_id) throw new Error("pool_id is required");

    const { data: pool } = await supabase
      .from("pools")
      .select("id, title, pool_type, deadline, status, organizer_id")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");
    if (pool.organizer_id !== user.id) throw new Error("You can only submit your own pool");
    if (pool.status !== "pending_approval") throw new Error("Pool is not awaiting approval");

    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();

    await notifyRole(supabase, "admin", {
      title: "New pool awaiting approval",
      body: `"${pool.title}" was submitted by ${profile?.display_name ?? "an organizer"} for review.`,
      type: "pool_submitted",
      poolId: pool.id,
      email: {
        subject: `New pool "${pool.title}" awaiting approval`,
        title: "New pool awaiting approval",
        body: `"${pool.title}" (${pool.pool_type}) was submitted by ${profile?.display_name ?? "an organizer"} and needs review before members can join.`,
        rows: [
          { label: "Type", value: pool.pool_type },
          { label: "Deadline", value: new Date(pool.deadline).toLocaleString() },
          { label: "Status", value: "pending_approval" },
        ],
        action: { label: "Review pool", url: `/pools/${pool.id}` },
      },
    });

    return new Response(
      JSON.stringify({ ok: true, pool_id: pool.id }),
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
