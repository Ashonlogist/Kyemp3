import type { Db } from "../db.ts";
import type { Viewer } from "../tables.ts";
import { feesOn, paidFor } from "../../shared/fee.ts";
import { tidyPicks, type Option } from "../../shared/options.ts";

/**
 * Prices a place in a pool and saves it as a pending order, before any money is
 * asked for. Starting again replaces the earlier attempt; if that one gets paid
 * after all, it's refunded when it arrives.
 */
export async function openPoolOrder(db: Db, user: Viewer, poolId: unknown, units: unknown, picked: unknown, card: { save_card: boolean }) {
  if (typeof poolId !== "string") throw new Error("pool_id is required");
  if (!Number.isInteger(units) || (units as number) < 1 || (units as number) > 10_000) throw new Error("Choose a whole number of units");

  const { data: pool } = await db.from("pools").select("*").eq("id", poolId).eq("status", "open").maybeSingle();
  if (!pool) throw new Error("Pool not found or not open");
  if (pool.deadline < new Date().toISOString()) throw new Error("This pool's deadline has passed");

  // A service is one place per person.
  const count = pool.pool_type === "service" ? 1 : units as number;
  const picks = tidyPicks(pool.options as Option[] | null, picked, count);
  const each = pool.pool_type === "product" ? pool.price_per_participant ?? pool.unit_bulk_price
    : pool.pool_type === "service" ? pool.discounted_price : pool.price_per_unit;
  const amount = Math.round((each ?? 0) * count * 100) / 100;
  if (!(amount > 0)) throw new Error("Invalid pool amount");

  const fees = feesOn(amount);
  const total = paidFor({ amount, ...fees });
  const reference = `kyemp3_${poolId.slice(0, 8)}_${user.id.slice(0, 8)}_${Date.now()}`;

  const { data: existing } = await db.from("pool_contributions").select("id, status").eq("pool_id", poolId).eq("user_id", user.id).maybeSingle();
  if (existing?.status === "confirmed") throw new Error("You have already joined this pool");
  // A refunded order keeps its history; joining again is a new one.
  if (existing?.status === "refunded") await db.from("pool_contributions").delete().eq("id", existing.id).eq("status", "refunded");

  const order = { amount, ...fees, units: count, picks, status: "pending", paystack_reference: reference, paystack_access_code: null };
  const { data: saved, error } = existing && existing.status !== "refunded"
    ? await db.from("pool_contributions").update(order).eq("id", existing.id).neq("status", "confirmed").select("id")
    : await db.from("pool_contributions").insert({ pool_id: poolId, user_id: user.id, ...order }).select("id");
  if (error || !saved?.length) throw new Error("Could not record your order. Please try again.");

  const { data: profile } = await db.from("profiles").select("display_name, email").eq("id", user.id).maybeSingle();
  return {
    reference,
    total,
    /** What every Paystack charge for this order starts from. */
    charge: {
      email: profile?.email ?? `${user.id}@kyemp3.local`,
      amount: Math.round(total * 100),
      currency: "GHS",
      reference,
      metadata: { pool_id: poolId, user_id: user.id, units: count, display_name: profile?.display_name ?? "", ...card },
    },
    fail: () => db.from("pool_contributions").update({ status: "failed" }).eq("paystack_reference", reference).eq("status", "pending"),
  };
}
