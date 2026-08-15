import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { closeMarket } from "../_shared/market.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Creator-initiated market close. Materialises per-buyer allocations with the
// proportional shipping split and notifies buyers + creator. Only the market
// creator (or an admin) may close their own market.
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
    const { data: { user }, error: authErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (authErr || !user) throw new Error("Unauthorized");

    const { market_id } = await req.json();
    if (!market_id) throw new Error("market_id is required");

    const { data: market } = await supabase
      .from("markets")
      .select("creator_id, status")
      .eq("id", market_id)
      .maybeSingle();
    if (!market) throw new Error("Market not found");

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const isCreator = market.creator_id === user.id;
    const isAdmin = profile?.role === "admin";
    if (!isCreator && !isAdmin) throw new Error("Only the market creator can close this market");
    if (market.status !== "open") throw new Error("Only open markets can be closed");

    await closeMarket(supabase, market_id);

    return new Response(
      JSON.stringify({ ok: true, market_id }),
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
