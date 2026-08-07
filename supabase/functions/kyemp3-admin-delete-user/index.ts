import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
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

    const { user_id } = await req.json();
    if (!user_id) throw new Error("user_id is required");
    if (user_id === user.id) throw new Error("You can't delete your own account");

    // Never remove the last admin. Users with no profile are treated as
    // members and can always be deleted.
    const { data: target } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("id", user_id)
      .maybeSingle();

    if (target?.role === "admin") {
      const { count } = await supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) {
        throw new Error("Can't delete the only remaining admin");
      }
    }

    // Deleting the auth user cascades the profile and every related record.
    // The privileged SECURITY DEFINER RPC runs the delete so the cascade is not
    // subject to the role restrictions that break GoTrue's admin delete.
    const caller = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    );
    const { error } = await caller.rpc("kyemp3_admin_delete_user", { uid: user_id });
    if (error) {
      console.error("kyemp3_admin_delete_user failed", JSON.stringify(error));
      throw new Error(error.message);
    }

    return new Response(
      JSON.stringify({ ok: true, user_id }),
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
