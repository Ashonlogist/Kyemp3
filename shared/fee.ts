// What a buyer pays on top of the price, and what comes back in a refund.
// The website imports this file too, so the price shown at checkout and the
// price charged always come from the same sum.

/** Kyemp3's transaction fee. */
export const FEE_PERCENT = 3;

/** Paystack Ghana's charge on every payment (MoMo and cards, local or foreign). */
export const PAYSTACK_PERCENT = 1.95;

/** Paystack Ghana's flat charge for sending money out, in GHS. */
export const TRANSFER_FEE_GHS = { mobile_money: 1, bank: 8 };

type Ghs = number | string | null | undefined;
interface Order {
  amount: Ghs;
  fee_ghs?: Ghs;
  processing_fee_ghs?: Ghs;
}

const toPesewas = (ghs: Ghs) => Math.round(Number(ghs ?? 0) * 100);

/** The two fees on a price in GHS, as they are stored on the order. */
export function feesOn(amount: number): { fee_ghs: number; processing_fee_ghs: number } {
  const price = toPesewas(amount);
  const fee = Math.round((price * FEE_PERCENT) / 100);
  // Paystack takes its cut of the whole payment, its own charge included, so
  // adding 1.95% to the subtotal would leave us short.
  const total = Math.ceil(((price + fee) * 10000) / (10000 - PAYSTACK_PERCENT * 100));
  return { fee_ghs: fee / 100, processing_fee_ghs: (total - price - fee) / 100 };
}

/** Everything the buyer pays. Orders from before the fees have none. */
export function paidFor(order: Order): number {
  return (toPesewas(order.amount) + toPesewas(order.fee_ghs) + toPesewas(order.processing_fee_ghs)) / 100;
}

/** What a refund returns. Paystack keeps its charge, so that part can't. */
export function refundFor(order: Order): number {
  return (toPesewas(order.amount) + toPesewas(order.fee_ghs)) / 100;
}

/** Paystack's charge for paying out to this kind of account. */
export function transferFee(recipientType: string | null | undefined): number {
  return recipientType === "mobile_money" ? TRANSFER_FEE_GHS.mobile_money : TRANSFER_FEE_GHS.bank;
}
