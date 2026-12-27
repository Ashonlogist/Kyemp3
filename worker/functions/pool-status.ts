import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { smsAbout } from "../../shared/sms.ts";
import { notifyUser, notifyRole } from "../lib/notify.ts";
import { refundPool } from "../lib/refund.ts";
import { targetMet } from "../lib/settle.ts";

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

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const db = new Db(env);

    // Admin only (organizers may additionally close their own pool)
    const user = await requireUser(req, env);

    const { action, pool_id, reason } = await req.json<Record<string, any>>();
    if (!action || !pool_id) throw new Error("action and pool_id are required");
    const transition = TRANSITIONS[action as string];
    if (!transition) throw new Error(`Unknown action: ${action}`);

    const { data: pool } = await db
      .from("pools")
      .select("id, title, status, organizer_id, pool_type, moq_units, request_id")
      .eq("id", pool_id)
      .maybeSingle();
    if (!pool) throw new Error("Pool not found");

    if (action === "close" || action === "mark_purchased") {
      if (user.role !== "admin" && pool.organizer_id !== user.id) {
        throw new Error("Organizer or admin only");
      }
    } else if (user.role !== "admin") {
      throw new Error("Admin only");
    }

    if (!transition.from.includes(pool.status)) {
      throw new Error(
        `Invalid transition: cannot move pool from '${pool.status}' to '${transition.to}'`
      );
    }

    // Older kinds of pool can still be ended and refunded, but not opened.
    if (action === "approve" && pool.pool_type !== "product") throw new Error("Pools are for products only");

    // Closing ends the opt-in phase and starts the purchase — only allowed once
    // the pool has actually met its target (MOQ / participants / amount).
    if (action === "close") {
      const { data: stats } = await db
        .from("pool_stats")
        .select("contribution_count, participant_count, total_raised")
        .eq("pool_id", pool_id)
        .maybeSingle();
      if (!targetMet(pool, stats)) {
        throw new Error("Pool hasn't reached its target yet. It must fill before it can be closed.");
      }
    }

    // Ending a pool sends money back, so check we can before touching anything.
    const endsPool = action === "cancel" || action === "fail";
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (endsPool && !PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: transition.to };
    if (transition.to === "confirmed_purchasing") patch.confirmed_at = now;
    if (transition.to === "purchased") patch.purchased_at = now;
    if (transition.to === "fulfilled") patch.fulfilled_at = now;

    // Guarded update: only succeeds if the status hasn't changed under us.
    const { data: updated, error: updateErr } = await db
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
    await db
      .from("pool_status_history")
      .update({ actor_id: user.id, reason: reason ?? null })
      .eq("pool_id", pool_id)
      .eq("from_status", pool.status)
      .eq("to_status", transition.to)
      .is("actor_id", null);

    // The first step of following the order.
    if (action === "mark_purchased" && pool.pool_type === "product") {
      await db.sql("INSERT INTO pool_tracking (pool_id, stage) VALUES (?, 'ordered') ON CONFLICT DO NOTHING", pool_id).run();
    }

    let refunds: { started: number; failed: number } | undefined;
    if (endsPool) {
      refunds = await refundPool(db, PAYSTACK_SECRET!, pool, action === "cancel" ? "The pool was cancelled" : "The pool didn't go ahead");
      // Nobody has paid these yet, so there's nothing to send back.
      await db
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("pool_id", pool_id)
        .eq("status", "pending");
    }

    // Get confirmed contributors for notifications
    const { data: contribs } = await db
      .from("pool_contributions")
      .select("user_id, amount")
      .eq("pool_id", pool_id)
      .eq("status", "confirmed");

    const members = (contribs ?? []).map((c: { user_id: string }) => c.user_id);

    // ── Notifications / emails per transition ──
    if (action === "approve") {
      await notifyUser(db, pool.organizer_id, "payments", {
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
      // Everyone who asked for this product. In one go, however many there are.
      if (pool.request_id) {
        await db.sql(
          `INSERT INTO notifications (id, user_id, title, body, type, pool_id)
           SELECT lower(hex(randomblob(16))), user_id, 'You asked for this', ?, 'request_answered', ?
           FROM product_request_votes WHERE request_id = ? AND user_id <> ?`,
          `There's now a pool for "${pool.title}". Join before it closes.`, pool_id, pool.request_id, pool.organizer_id).run();
      }
    }

    if (action === "cancel") {
      await notifyUser(db, pool.organizer_id, "payments", {
        title: "Pool cancelled",
        body: `"${pool.title}" was cancelled${reason ? `: ${reason}` : "."}`,
        type: "pool_cancelled",
        poolId: pool_id,
      });
    }

    if (action === "close") {
      await notifyUser(db, pool.organizer_id, "payments", {
        title: "Pool closed",
        body: `"${pool.title}" reached its target and has been closed. The purchase is starting.`,
        type: "pool_closed",
        poolId: pool_id,
      });
      for (const uid of members) {
        await notifyUser(db, uid, "payments", {
          title: "Pool closed",
          body: `"${pool.title}" reached its target and has been closed. The purchase is starting.`,
          type: "pool_closed",
          sms: smsAbout(pool.title, (t) => `Kyemp3: "${t}" is full. The organizer is now buying the items.`),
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
        await notifyUser(db, uid, "payments", {
          title: "Purchase confirmed",
          body: pool.pool_type === "product"
            ? `The order for "${pool.title}" is with the supplier. You can follow it on the pool's page.`
            : `The items for "${pool.title}" have been purchased. Fulfilment is starting soon.`,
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
      // Products still have to arrive: pool-tracking tells staff when they do.
      if (pool.pool_type !== "product") await notifyRole(db, "staff", {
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
        await notifyUser(db, uid, "payments", {
          title: "Pool fulfilled",
          body: `All items for "${pool.title}" have been distributed. Thanks for joining!`,
          type: "pool_fulfilled",
          poolId: pool_id,
        });
      }
    }

    if (action === "fail") {
      await notifyUser(db, pool.organizer_id, "payments", {
        title: "Pool failed",
        body: `"${pool.title}" was marked as failed. Everyone who paid is being refunded.`,
        type: "pool_failed",
        poolId: pool_id,
      });
    }

    return json({ ok: true, pool_id, status: transition.to, refunds });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}
