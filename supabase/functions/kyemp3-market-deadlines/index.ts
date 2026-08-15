import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { closeMarket } from "../_shared/market.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Auto-close sweep: any market still `open` past its close_at gets closed via
// the same allocation path as a creator-initiated close. Invoked on a cron
// schedule (CRON_SECRET bearer), or manually by an admin.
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

    const { data: expired } = await supabase
      .from("markets")
      .select("id, title")
      .eq("status", "open")
      .lt("close_at", now);

    const closed: { market_id: string; title: string }[] = [];
    for (const m of expired ?? []) {
      const ok = await closeMarket(supabase, m.id as string);
      if (ok) closed.push({ market_id: m.id as string, title: m.title as string });
    }

    return new Response(
      JSON.stringify({ processed: closed.length, closed }),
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
