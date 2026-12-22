// Shared logic for the market lifecycle.
//
// `computeAllocations` distributes the market's shipping_fee_ghs across the
// confirmed selections proportionally to each selection's amount, rounding to
// pesewas and adjusting the last row so the total exactly equals the fee.
//
// `closeMarket` is the single code path that closes a market, materialises the
// per-buyer allocations (order-distribution / packing list), marks confirmed
// selections `paid` and notifies everyone involved. It is used both by the
// creator-initiated close (`market-close`) and by the deadline sweep
// (`market-deadlines`).

import type { Db } from "../db.ts";
import { notifyUser } from "./notify.ts";


export interface AllocationDraft {
  market_selection_id: string;
  shipping_allocated: number;
}

export function computeAllocations(
  shippingFee: number,
  selections: { id: string; amount: number }[]
): AllocationDraft[] {
  const total = selections.reduce((sum, s) => sum + s.amount, 0);
  if (total <= 0 || selections.length === 0) return [];

  let used = 0;
  const drafts: AllocationDraft[] = selections.map((s, i) => {
    const isLast = i === selections.length - 1;
    const raw = (shippingFee * s.amount) / total;
    let share = Math.round(raw * 100) / 100;
    if (isLast) share = Math.round((shippingFee - used) * 100) / 100;
    used += share;
    return { market_selection_id: s.id, shipping_allocated: share };
  });

  return drafts;
}

export async function closeMarket(db: Db, marketId: string): Promise<boolean> {
  const { data: market } = await db
    .from("markets")
    .select("*")
    .eq("id", marketId)
    .eq("status", "open")
    .maybeSingle();

  if (!market) return false;

  // Closed first, so nothing can be paid for after the list is drawn up.
  const { data: closed } = await db.from("markets").update({ status: "closed" })
    .eq("id", marketId).eq("status", "open").select("id");
  if (!closed?.length) return false;

  await finishClosing(db, market);
  return true;
}

/**
 * Draws up the packing list and tells everyone. Safe to run again, so the
 * schedule can finish a market whose closing was cut short.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function finishClosing(db: Db, market: Record<string, any>): Promise<void> {
  const marketId = market.id as string;
  const shippingFee = Number(market.shipping_fee_ghs ?? 0);

  const { data: selections } = await db
    .from("market_selections")
    .select("id, buyer_id, amount, status")
    .eq("market_id", marketId)
    .in("status", ["confirmed", "paid"]);

  const confirmed = (selections ?? []) as { id: string; buyer_id: string; amount: number }[];

  if (confirmed.length === 0) {
    // Nothing confirmed — leave pending selections untouched (they lapse).
    return;
  }

  // Materialise allocations (proportional shipping split).
  const drafts = computeAllocations(shippingFee, confirmed);
  for (const d of drafts) {
    await db.from("market_allocations").upsert({ ...d }, {
      onConflict: "market_selection_id",
    });
  }

  // Mark confirmed selections paid (escrow settled into the group-buy).
  // Whoever does this sends the messages, so nobody hears twice.
  const { data: locked } = await db
    .from("market_selections")
    .update({ status: "paid" })
    .eq("market_id", marketId)
    .eq("status", "confirmed")
    .select("id");
  if (!locked?.length) return;

  // Notify buyers.
  for (const sel of confirmed) {
    await notifyUser(db, sel.buyer_id, "fulfillment", {
      title: "Market closed — order locked in!",
      body: `"${market.title}" has closed. Your order is being processed and packed for distribution.`,
      type: "market_closed",
      url: `/markets/${marketId}`,
      email: {
        subject: `"${market.title}" closed — your order is locked in`,
        title: "Market closed",
        body: `"${market.title}" has closed and your order has been locked in for purchase and distribution.`,
        rows: [
          { label: "Market", value: market.title },
          { label: "Order", value: "Locked in — see packing list" },
        ],
        action: { label: "View market", url: `/markets/${marketId}` },
      },
    });
  }

  // Notify creator.
  await notifyUser(db, market.creator_id, "fulfillment", {
    title: "Market closed — pack and distribute",
    body: `"${market.title}" closed with ${confirmed.length} order(s). Review the allocation list and start handing over items.`,
    type: "market_closed",
    url: `/markets/${marketId}/allocate`,
    email: {
      subject: `"${market.title}" closed — time to distribute`,
      title: "Market closed — pack and distribute",
      body: `"${market.title}" has closed with ${confirmed.length} order(s). Open the allocation list, mark items as handed over, and settle shipping.`,
      rows: [
        { label: "Orders", value: String(confirmed.length) },
        { label: "Shipping pool", value: `GHS ${shippingFee.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
      ],
      action: { label: "Open allocation list", url: `/markets/${marketId}/allocate` },
    },
  });
}
