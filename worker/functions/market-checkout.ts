import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { feesOn, paidFor } from "../../shared/fee.ts";
import { momoFor } from "../../shared/phone.ts";
import { paystack } from "../lib/paystack.ts";
import { settleMarketPayment } from "../lib/settle.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const db = new Db(env);

    const user = await requireUser(req, env);

    const {
      market_id,
      items,
      channel,
      phone,
      save_card = false,
      payment_method_id,
    } = await req.json<Record<string, any>>();

    if (!market_id) throw new Error("market_id is required");
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("items is required");
    }
    const momo = channel === "mobile_money" ? momoFor(String(phone ?? "")) : null;
    if (channel === "saved_card" && !payment_method_id) throw new Error("payment_method_id is required for saved_card");

    // Load market
    const { data: market } = await db
      .from("markets")
      .select("id, title, status, close_at, creator_id")
      .eq("id", market_id)
      .eq("status", "open")
      .maybeSingle();
    if (!market) throw new Error("Market not found or not open");

    const now = new Date().toISOString();
    if (market.close_at && new Date(market.close_at).toISOString() < now) {
      throw new Error("This market has already closed");
    }

    // Load profile
    const { data: profile } = await db
      .from("profiles")
      .select("phone, display_name, email")
      .eq("id", user.id)
      .maybeSingle();

    // Load saved card if provided and verify ownership
    let savedAuthCode: string | undefined;
    if (channel === "saved_card") {
      const { data: method } = await db
        .from("saved_payment_methods")
        .select("paystack_authorization_code")
        .eq("id", payment_method_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!method?.paystack_authorization_code) throw new Error("Saved card not found");
      savedAuthCode = method.paystack_authorization_code as string;
    }

    // Validate items against products and compute totals
    const productIds = items.map((i: { market_product_id: string }) => i.market_product_id);
    const { data: products } = await db
      .from("market_products")
      .select("id, name, unit_price, max_quantity, min_quantity")
      .eq("market_id", market_id)
      .in("id", productIds);

    if (!products || products.length !== new Set(productIds).size) {
      throw new Error("One or more products do not belong to this market");
    }

    if (new Set(productIds).size !== productIds.length) throw new Error("Each product can only be in the order once");

    const prodById = new Map((products as { id: string; name: string; unit_price: number; max_quantity: number | null; min_quantity: number | null }[]).map((p) => [p.id, p]));

    let amount = 0;
    const validated: { market_product_id: string; quantity: number; amount: number; fee_ghs: number; processing_fee_ghs: number }[] = [];
    for (const item of items as { market_product_id: string; quantity: number }[]) {
      const qty = Math.floor(Number(item.quantity));
      if (!qty || qty <= 0) throw new Error("Invalid quantity");
      const prod = prodById.get(item.market_product_id);
      if (!prod) throw new Error("Invalid product");
      if (prod.min_quantity != null && qty < prod.min_quantity) {
        throw new Error(`Minimum quantity for "${prod.name}" is ${prod.min_quantity}`);
      }
      if (prod.max_quantity != null && qty > prod.max_quantity) {
        throw new Error(`Maximum quantity for "${prod.name}" is ${prod.max_quantity}`);
      }
      const line = Math.round(Number(prod.unit_price) * qty * 100) / 100;
      amount += line;
      validated.push({ market_product_id: prod.id, quantity: qty, amount: line, ...feesOn(line) });
    }
    if (amount <= 0) throw new Error("Invalid order amount");

    // Each line carries its own fees, so one line can be refunded exactly.
    const total = Math.round(validated.reduce((sum, v) => sum + paidFor(v), 0) * 100) / 100;
    const amountPesewas = Math.round(total * 100);
    const reference = `kyemp3m_${market_id.slice(0, 8)}_${user.id.slice(0, 8)}_${Date.now()}`;
    const email = profile?.email ?? `${user.id}@kyemp3.local`;

    const paystackMetadata = {
      market_id,
      user_id: user.id,
      item_count: validated.length,
      display_name: profile?.display_name ?? "",
      save_card: channel === "card" && !!save_card,
    };

    // A buyer has one order row per product, so a second checkout would replace
    // the first. Never let that happen to one that's already paid for.
    const { data: alreadyPaid, error: paidErr } = await db
      .from("market_selections")
      .select("market_product_id")
      .eq("market_id", market_id)
      .eq("buyer_id", user.id)
      .in("market_product_id", productIds)
      .in("status", ["confirmed", "paid"]);
    if (paidErr) throw new Error("Could not check your earlier orders. Please try again.");
    if (alreadyPaid && alreadyPaid.length > 0) {
      throw new Error(`You've already paid for "${prodById.get(alreadyPaid[0].market_product_id)?.name}" in this market`);
    }

    // Save the order before asking for money, so every payment has an order to
    // land on. One reference covers the whole cart.
    // The last condition keeps a line that got paid this very second as it is.
    const saved = await env.DB.batch(validated.map((v) => db.sql(
      `INSERT INTO market_selections (id, market_id, market_product_id, buyer_id, quantity, amount, fee_ghs, processing_fee_ghs, paystack_reference)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (market_id, market_product_id, buyer_id) DO UPDATE SET quantity = excluded.quantity, amount = excluded.amount,
         fee_ghs = excluded.fee_ghs, processing_fee_ghs = excluded.processing_fee_ghs, paystack_reference = excluded.paystack_reference,
         status = 'pending', updated_at = ?
       WHERE market_selections.status NOT IN ('confirmed', 'paid')`,
      crypto.randomUUID(), market_id, v.market_product_id, user.id, v.quantity, v.amount, v.fee_ghs, v.processing_fee_ghs, reference, now)));
    if (saved.some((r) => r.meta.changes === 0)) throw new Error("Could not record your order. Please try again.");

    let txStatus: string | null = null;
    let gatewayStatus: string | null = null;
    let displayText: string | null = null;

    if (channel === "saved_card") {
      const chargeData = await paystack(PAYSTACK_SECRET, "/transaction/charge_authorization", {
        email,
        amount: amountPesewas,
        authorization_code: savedAuthCode,
        reference,
        currency: "GHS",
        metadata: paystackMetadata,
      });
      if (!chargeData.status) throw new Error(chargeData.message ?? "Paystack charge error");
      txStatus = chargeData.data?.status ?? null;
      if (txStatus === "success") {
        const outcome = await settleMarketPayment(db, PAYSTACK_SECRET, { ...chargeData.data, reference, amount: amountPesewas, metadata: paystackMetadata });
        if (outcome === "refunded") throw new Error("This market just closed, so your payment is being refunded");
      }
      gatewayStatus = chargeData.data?.gateway_response ?? null;
      displayText = chargeData.data?.gateway_response ?? null;
    } else if (channel === "mobile_money") {
      const chargeData = await paystack(PAYSTACK_SECRET, "/charge", {
        email,
        amount: amountPesewas,
        currency: "GHS",
        reference,
        mobile_money: momo,
        metadata: paystackMetadata,
      });
      if (!chargeData.status) throw new Error(chargeData.message ?? "Paystack error");
      txStatus = chargeData.data?.status ?? null;
      displayText = chargeData.data?.display_text ?? null;
    } else {
      // card — standard initialize, client redirects to Paystack.
      const initData = await paystack(PAYSTACK_SECRET, "/transaction/initialize", {
        email,
        amount: amountPesewas,
        currency: "GHS",
        reference,
        callback_url: `${env.SITE_URL}/markets/${market_id}`,
        metadata: paystackMetadata,
      });
      if (!initData.status) throw new Error(initData.message ?? "Paystack error");

      return json({
          reference,
          channel,
          authorization_url: initData.data?.authorization_url ?? null,
          access_code: initData.data?.access_code ?? null,
          amount: total,
        });
    }

    return json({
        reference,
        channel,
        status: txStatus ?? "pending",
        gateway_status: gatewayStatus,
        display_text: displayText ?? "Payment pending verification…",
        amount: total,
      });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}
