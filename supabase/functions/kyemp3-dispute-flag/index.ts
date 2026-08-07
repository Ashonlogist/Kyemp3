import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyRole } from "../_shared/notify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Server-side dispute flagging: inserts the dispute_flags row (bypassing any
// client-side table access) and alerts every admin through the shared dispatch
// layer. The caller must be the flagged pool's organizer or a participant.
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

    const { pool_id, reason } = await req.json();
    if (!pool_id) throw new Error("pool_id is required");
    if (!reason || !reason.trim()) throw new Error("A reason is required");

    const { data: pool } = await supabase
      .from("pools")
      .select("id, title, organizer_id")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");

    const { data: membership } = await supabase
      .from("pool_contributions")
      .select("user_id")
      .eq("pool_id", pool_id)
      .eq("user_id", user.id)
      .eq("status", "confirmed")
      .maybeSingle();

    const isOrganizer = pool.organizer_id === user.id;
    if (!isOrganizer && !membership) throw new Error("Only pool members can flag a dispute");

    const { error: insertErr } = await supabase.from("dispute_flags").insert({
      pool_id,
      flagger_id: user.id,
      reason: reason.trim(),
    });
    if (insertErr) throw new Error(insertErr.message);

    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();

    await notifyRole(supabase, "admin", {
      title: "Dispute flagged",
      body: `"${pool.title}" was flagged by ${profile?.display_name ?? "a member"} for review.`,
      type: "dispute_flagged",
      poolId: pool.id,
      email: {
        subject: `Dispute flagged on "${pool.title}"`,
        title: "Dispute flagged",
        body: `A dispute has been flagged on "${pool.title}".`,
        rows: [
          { label: "Pool", value: pool.title },
          { label: "Flagged by", value: profile?.display_name ?? "Unknown member" },
          { label: "Reason", value: reason.trim() },
        ],
        action: { label: "Review dispute", url: `/pools/${pool.id}` },
      },
    });

    return new Response(
      JSON.stringify({ ok: true, pool_id }),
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
