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
    const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (authErr || !user) throw new Error("Unauthorized");

    const { payment_method_id } = await req.json();
    if (!payment_method_id) throw new Error("payment_method_id is required");

    // Verify ownership.
    const { data: method, error: methodErr } = await supabase
      .from("saved_payment_methods")
      .select("*")
      .eq("id", payment_method_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (methodErr || !method) throw new Error("Saved card not found");

    // Deactivate the authorization at Paystack FIRST so a removed card can
    // never be charged again, then delete the local row.
    const deactRes = await fetch("https://api.paystack.co/customer/authorization/deactivate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ authorization_code: method.paystack_authorization_code }),
    });
    const deactData = await deactRes.json();
    if (!deactData.status) {
      console.warn("Paystack deactivate returned non-ok:", deactData);
    }

    const { error: delErr } = await supabase
      .from("saved_payment_methods")
      .delete()
      .eq("id", method.id)
      .eq("user_id", user.id);
    if (delErr) throw new Error(delErr.message);

    return new Response(
      JSON.stringify({ ok: true, payment_method_id }),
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
