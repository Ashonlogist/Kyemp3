import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { notifyUser } from "../_shared/notify.ts";
import { getDeliveryAdapter } from "../_shared/delivery.ts";

// Loose client type so helper signatures accept any supabase-js instantiation
// with `any` rows (ReturnType<typeof createClient> resolves to a `never`-row
// client under Deno's npm resolution, which breaks .from()/.update() typing).
type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const ACTIVE_POOL_STATUSES = ["purchased", "fulfilled"];

// Pickup code alphabet (no 0/O/1/I to avoid confusion when read aloud).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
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
    const isStaff = profile?.role === "admin" || profile?.role === "staff";

    const body = await req.json();
    const { action } = body;
    if (!action) throw new Error("action is required");

    const handlers: Record<string, () => Promise<unknown>> = {
      async set_method() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id, method, delivery_fee_ghs } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        if (method !== "pickup" && method !== "delivery") {
          throw new Error("method must be 'pickup' or 'delivery'");
        }
        const order = await requireFulfillableOrder(supabase, contribution_id);
        const patch: Record<string, unknown> = {
          fulfillment_method: method,
        };
        if (delivery_fee_ghs != null) {
          if (typeof delivery_fee_ghs !== "number" || delivery_fee_ghs < 0) {
            throw new Error("delivery_fee_ghs must be a non-negative number");
          }
          patch.delivery_fee_ghs = delivery_fee_ghs;
        }
        const ok = await guardedUpdate(supabase, contribution_id, "pending", patch);
        if (!ok) throw new Error("Order is no longer in 'pending' state");
        return { contribution_id, fulfillment_method: method };
      },

      async ready_pickup() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        const order = await requireFulfillableOrder(supabase, contribution_id);
        if (order.fulfillment_method !== "pickup") {
          throw new Error("Order fulfillment method must be 'pickup'");
        }

        let code = "";
        for (let i = 0; i < 10; i++) {
          const candidate = randomCode();
          const { data: clash } = await supabase
            .from("pool_contributions")
            .select("id")
            .eq("pool_id", order.pool_id)
            .eq("pickup_code", candidate)
            .maybeSingle();
          if (!clash) { code = candidate; break; }
        }
        if (!code) throw new Error("Could not generate a unique pickup code");

        const ok = await guardedUpdate(supabase, contribution_id, "pending", {
          pickup_code: code,
          fulfillment_status: "ready_pickup",
        });
        if (!ok) throw new Error("Order is no longer in 'pending' state");

        await notifyMember(supabase, order.user_id, order.pool_id, order.pool_title, {
          title: "Ready for pickup",
          body: `Your item is ready for pickup. Show this code: ${code}`,
          type: "order_ready_pickup",
          subject: `"${order.pool_title}" is ready for pickup`,
          rows: [{ label: "Pickup code", value: code }],
        });
        return { contribution_id, pickup_code: code, fulfillment_status: "ready_pickup" };
      },

      async out_for_delivery() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id, partner, tracking_ref, delivery_fee_ghs } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        const order = await requireFulfillableOrder(supabase, contribution_id);
        if (order.fulfillment_method !== "delivery") {
          throw new Error("Order fulfillment method must be 'delivery'");
        }

        let finalPartner = partner as string | undefined;
        let finalTracking = tracking_ref as string | undefined;
        if (!finalTracking) {
          const adapter = getDeliveryAdapter();
          const shipment = await adapter.createShipment({
            orderRef: contribution_id,
            poolTitle: order.pool_title,
            recipientName: order.display_name ?? "Member",
            recipientPhone: order.phone ?? "",
          });
          finalTracking = shipment.trackingRef;
          finalPartner = finalPartner ?? shipment.partner;
        }

        const patch: Record<string, unknown> = {
          delivery_partner: finalPartner ?? "Kyemp3 Courier",
          delivery_tracking_ref: finalTracking,
          fulfillment_status: "out_for_delivery",
        };
        if (delivery_fee_ghs != null) {
          if (typeof delivery_fee_ghs !== "number" || delivery_fee_ghs < 0) {
            throw new Error("delivery_fee_ghs must be a non-negative number");
          }
          patch.delivery_fee_ghs = delivery_fee_ghs;
        }

        const ok = await guardedUpdate(supabase, contribution_id, "pending", patch);
        if (!ok) throw new Error("Order is no longer in 'pending' state");

        await notifyMember(supabase, order.user_id, order.pool_id, order.pool_title, {
          title: "Out for delivery",
          body: `Your item from "${order.pool_title}" is out for delivery via ${finalPartner}.`,
          type: "order_out_for_delivery",
          subject: `"${order.pool_title}" is out for delivery`,
          rows: [
            { label: "Courier", value: finalPartner ?? "Kyemp3 Courier" },
            { label: "Tracking", value: finalTracking ?? "—" },
          ],
        });
        return {
          contribution_id,
          fulfillment_status: "out_for_delivery",
          delivery_partner: finalPartner,
          delivery_tracking_ref: finalTracking,
        };
      },

      async delivered() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        const order = await requireFulfillableOrder(supabase, contribution_id);

        const now = new Date().toISOString();
        const { error } = await supabase
          .from("pool_contributions")
          .update({ fulfillment_status: "delivered", delivered_at: now })
          .eq("id", contribution_id)
          .in("fulfillment_status", ["ready_pickup", "out_for_delivery"]);

        if (error) throw new Error(error.message);
        await notifyMember(supabase, order.user_id, order.pool_id, order.pool_title, {
          title: "Order delivered",
          body: `Your item from "${order.pool_title}" has been delivered. Enjoy!`,
          type: "order_delivered",
          subject: `"${order.pool_title}" delivered`,
        });
        return { contribution_id, fulfillment_status: "delivered", delivered_at: now };
      },

      async verify_pickup() {
        // Member-facing: the member proves they hold their own pickup code.
        const { pool_id, pickup_code } = body;
        if (!pool_id || !pickup_code) throw new Error("pool_id and pickup_code are required");

        const { data: order } = await supabase
          .from("pool_contributions")
          .select("*")
          .eq("pool_id", pool_id)
          .eq("user_id", user.id)
          .eq("pickup_code", pickup_code)
          .eq("fulfillment_status", "ready_pickup")
          .maybeSingle();

        if (!order) throw new Error("Pickup code does not match a ready order");

        const now = new Date().toISOString();
        const { error } = await supabase
          .from("pool_contributions")
          .update({
            fulfillment_status: "delivered",
            pickup_verified_at: now,
            delivered_at: now,
          })
          .eq("id", order.id)
          .eq("fulfillment_status", "ready_pickup");

        if (error) throw new Error(error.message);
        await notifyUser(supabase, user.id, "fulfillment", {
          title: "Pickup verified",
          body: `You've confirmed pickup of your item. Thanks for using Kyemp3!`,
          type: "order_delivered",
          poolId: pool_id,
        });
        return { ok: true, contribution_id: order.id, fulfillment_status: "delivered" };
      },
    };

    const handler = handlers[action as string];
    if (!handler) throw new Error(`Unknown action: ${action}`);
    const result = await handler();

    return new Response(
      JSON.stringify({ ok: true, ...(result as object) }),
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

// Loads an order + its pool, verifying the pool is in an active fulfillment state.
async function requireFulfillableOrder(
  supabase: Kyemp3Client,
  contribution_id: string
) {
  const { data: order } = await supabase
    .from("pool_contributions")
    .select("*, pool:pools(title, status), member:profiles!pool_contributions_user_id_fkey(display_name, phone)")
    .eq("id", contribution_id)
    .maybeSingle();

  if (!order) throw new Error("Contribution not found");
  if (!ACTIVE_POOL_STATUSES.includes(order.pool?.status)) {
    throw new Error("Pool is not in a fulfillment state");
  }
  return {
    id: order.id,
    pool_id: order.pool_id,
    pool_title: order.pool?.title ?? "Pool",
    pool_status: order.pool?.status,
    user_id: order.user_id,
    fulfillment_status: order.fulfillment_status,
    fulfillment_method: order.fulfillment_method,
    display_name: order.member?.display_name,
    phone: order.member?.phone,
  };
}

// Guarded status transition: only succeeds if the order is in `from` status.
async function guardedUpdate(
  supabase: Kyemp3Client,
  contribution_id: string,
  from: string,
  patch: Record<string, unknown>
): Promise<boolean> {
  const { data, error } = await supabase
    .from("pool_contributions")
    .update(patch)
    .eq("id", contribution_id)
    .eq("fulfillment_status", from)
    .select("id");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

async function notifyMember(
  supabase: Kyemp3Client,
  userId: string,
  poolId: string,
  poolTitle: string,
  input: {
    title: string;
    body: string;
    type: string;
    subject: string;
    rows?: { label: string; value: string }[];
  }
) {
  await notifyUser(supabase, userId, "fulfillment", {
    title: input.title,
    body: input.body,
    type: input.type,
    poolId,
    email: {
      subject: input.subject,
      rows: input.rows,
      action: { label: "View pool", url: `/pools/${poolId}` },
    },
  });
}
