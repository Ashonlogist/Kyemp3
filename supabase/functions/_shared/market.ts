// Shared logic for Kyemp3 market lifecycle edge functions.
//
// `computeAllocations` distributes the market's shipping_fee_ghs across the
// confirmed selections proportionally to each selection's amount, rounding to
// pesewas and adjusting the last row so the total exactly equals the fee.
//
// `closeMarket` is the single code path that closes a market, materialises the
// per-buyer allocations (order-distribution / packing list), marks confirmed
// selections `paid` and notifies everyone involved. It is used both by the
// creator-initiated close (`kyemp3-market-close`) and by the deadline sweep
// (`kyemp3-market-deadlines`).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { notifyUser } from "./notify.ts";

type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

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

export async function closeMarket(supabase: Kyemp3Client, marketId: string): Promise<boolean> {
  const { data: market } = await supabase
    .from("markets")
    .select("*")
    .eq("id", marketId)
    .eq("status", "open")
    .maybeSingle();

  if (!market) return false;

  const shippingFee = Number(market.shipping_fee_ghs ?? 0);

  const { data: selections } = await supabase
    .from("market_selections")
    .select("id, buyer_id, amount, status")
    .eq("market_id", marketId)
    .eq("status", "confirmed");

  const confirmed = (selections ?? []) as { id: string; buyer_id: string; amount: number }[];

  // Move market to closed.
  await supabase
    .from("markets")
    .update({ status: "closed" })
    .eq("id", marketId);

  if (confirmed.length === 0) {
    // Nothing confirmed — leave pending selections untouched (they lapse).
    return true;
  }

  // Materialise allocations (proportional shipping split).
  const drafts = computeAllocations(shippingFee, confirmed);
  for (const d of drafts) {
    await supabase.from("market_allocations").upsert(d, {
      onConflict: "market_selection_id",
    });
  }

  // Mark confirmed selections paid (escrow settled into the group-buy).
  await supabase
    .from("market_selections")
    .update({ status: "paid" })
    .eq("market_id", marketId)
    .eq("status", "confirmed");

  // Notify buyers.
  for (const sel of confirmed) {
    await notifyUser(supabase, sel.buyer_id, "fulfillment", {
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
  await notifyUser(supabase, market.creator_id, "fulfillment", {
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

  return true;
}
