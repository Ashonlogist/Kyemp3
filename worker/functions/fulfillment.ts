import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { notifyUser } from "../lib/notify.ts";
import { smsAbout } from "../../shared/sms.ts";
import { getDeliveryAdapter } from "../lib/delivery.ts";


const ACTIVE_POOL_STATUSES = ["purchased", "fulfilled"];

// Pickup code alphabet (no 0/O/1/I to avoid confusion when read aloud).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    // 32 letters, so each random byte picks one evenly.
    out += CODE_ALPHABET[crypto.getRandomValues(new Uint8Array(1))[0] % CODE_ALPHABET.length];
  }
  return out;
}

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const db = new Db(env);

    const user = await requireUser(req, env);

    const isStaff = user.role === "admin" || user.role === "staff";

    const body = await req.json<Record<string, any>>();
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
        const order = await requireFulfillableOrder(db, contribution_id);
        const patch: Record<string, unknown> = {
          fulfillment_method: method,
        };
        if (delivery_fee_ghs != null) {
          if (typeof delivery_fee_ghs !== "number" || delivery_fee_ghs < 0) {
            throw new Error("delivery_fee_ghs must be a non-negative number");
          }
          patch.delivery_fee_ghs = delivery_fee_ghs;
        }
        const ok = await guardedUpdate(db, contribution_id, "pending", patch);
        if (!ok) throw new Error("Order is no longer in 'pending' state");
        return { contribution_id, fulfillment_method: method };
      },

      async ready_pickup() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        const order = await requireFulfillableOrder(db, contribution_id);
        if (order.fulfillment_method !== "pickup") {
          throw new Error("Order fulfillment method must be 'pickup'");
        }

        let code = "";
        for (let i = 0; i < 10; i++) {
          const candidate = randomCode();
          const { data: clash } = await db
            .from("pool_contributions")
            .select("id")
            .eq("pool_id", order.pool_id)
            .eq("pickup_code", candidate)
            .maybeSingle();
          if (!clash) { code = candidate; break; }
        }
        if (!code) throw new Error("Could not generate a unique pickup code");

        const ok = await guardedUpdate(db, contribution_id, "pending", {
          pickup_code: code,
          fulfillment_status: "ready_pickup",
        });
        if (!ok) throw new Error("Order is no longer in 'pending' state");

        await notifyMember(db, order.user_id, order.pool_id, order.pool_title, {
          title: "Ready for pickup",
          body: `Your item is ready for pickup. Show this code: ${code}`,
          type: "order_ready_pickup",
          contributionId: contribution_id,
          sms: smsAbout(order.pool_title, (t) => `Kyemp3: "${t}" is ready for pickup. Your code is ${code}.`),
          subject: `"${order.pool_title}" is ready for pickup`,
          rows: [{ label: "Pickup code", value: code }],
        });
        return { contribution_id, pickup_code: code, fulfillment_status: "ready_pickup" };
      },

      async out_for_delivery() {
        if (!isStaff) throw new Error("Staff or admin only");
        const { contribution_id, partner, tracking_ref, delivery_fee_ghs } = body;
        if (!contribution_id) throw new Error("contribution_id is required");
        const order = await requireFulfillableOrder(db, contribution_id);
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

        const ok = await guardedUpdate(db, contribution_id, "pending", patch);
        if (!ok) throw new Error("Order is no longer in 'pending' state");

        await notifyMember(db, order.user_id, order.pool_id, order.pool_title, {
          title: "Out for delivery",
          body: `Your item from "${order.pool_title}" is out for delivery via ${finalPartner}.`,
          type: "order_out_for_delivery",
          contributionId: contribution_id,
          sms: smsAbout(order.pool_title, (t) => `Kyemp3: "${t}" is out for delivery.`),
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
        const order = await requireFulfillableOrder(db, contribution_id);

        const now = new Date().toISOString();
        const { error } = await db
          .from("pool_contributions")
          .update({ fulfillment_status: "delivered", delivered_at: now })
          .eq("id", contribution_id)
          .in("fulfillment_status", ["ready_pickup", "out_for_delivery"]);

        if (error) throw new Error(error.message);
        await notifyMember(db, order.user_id, order.pool_id, order.pool_title, {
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

        const { data: order } = await db
          .from("pool_contributions")
          .select("*")
          .eq("pool_id", pool_id)
          .eq("user_id", user.id)
          .eq("pickup_code", pickup_code)
          .eq("fulfillment_status", "ready_pickup")
          .maybeSingle();

        if (!order) throw new Error("Pickup code does not match a ready order");

        const now = new Date().toISOString();
        const { error } = await db
          .from("pool_contributions")
          .update({
            fulfillment_status: "delivered",
            pickup_verified_at: now,
            delivered_at: now,
          })
          .eq("id", order.id)
          .eq("fulfillment_status", "ready_pickup");

        if (error) throw new Error(error.message);
        await notifyUser(db, user.id, "fulfillment", {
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

    return json({ ok: true, ...(result as object) });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}

// Loads an order + its pool, verifying the pool is in an active fulfillment state.
async function requireFulfillableOrder(
  db: Db,
  contribution_id: string
) {
  const { data: order } = await db
    .from("pool_contributions")
    .select("*, pool:pools(title, status), member:profiles!user_id(display_name, phone)")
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
  db: Db,
  contribution_id: string,
  from: string,
  patch: Record<string, unknown>
): Promise<boolean> {
  const { data, error } = await db
    .from("pool_contributions")
    .update(patch)
    .eq("id", contribution_id)
    .eq("fulfillment_status", from)
    .select("id");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

async function notifyMember(
  db: Db,
  userId: string,
  poolId: string,
  poolTitle: string,
  input: {
    title: string;
    body: string;
    type: string;
    subject: string;
    sms?: string;
    contributionId?: string;
    rows?: { label: string; value: string }[];
  }
) {
  await notifyUser(db, userId, "fulfillment", {
    title: input.title,
    body: input.body,
    type: input.type,
    poolId,
    sms: input.sms,
    contributionId: input.contributionId,
    email: {
      subject: input.subject,
      rows: input.rows,
      action: { label: "View pool", url: `/pools/${poolId}` },
    },
  });
}
