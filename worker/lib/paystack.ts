// Every call to Paystack goes through here.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface PaystackReply { status: boolean; message?: string; data?: any }

export function paystackKey(env: { PAYSTACK_SECRET_KEY?: string }): string {
  if (!env.PAYSTACK_SECRET_KEY) throw new Error("Payments aren't set up yet");
  return env.PAYSTACK_SECRET_KEY;
}

export async function paystack(secret: string, path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<PaystackReply> {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return await res.json();
}

/** The parts of a payment worth keeping. The full reply holds card tokens. */
export function receipt(data: Record<string, unknown>) {
  const { id, channel, paid_at, fees, gateway_response } = data;
  return { id, channel, paid_at, fees, gateway_response };
}
