import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { notifyUser } from "../lib/notify.ts";
import { cedis, smsAbout } from "../../shared/sms.ts";
import { transferFee } from "../../shared/fee.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const db = new Db(env);

    const user = await requireUser(req, env);

    if (user.role !== "admin") throw new Error("Admin only");

    const body = await req.json<Record<string, any>>();
    const action = body.action as string;

    async function paystack(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
      const res = await fetch(`https://api.paystack.co${path}`, {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET}`, "Content-Type": "application/json" },
        ...init,
      });
      return await res.json();
    }

    // ------------------------------------------------------------------
    // initiate: start a payout transfer for a pool's escrow to its organizer
    // ------------------------------------------------------------------
    if (action === "initiate") {
      const { pool_id, payout_account_id, reason = "" } = body;
      if (!pool_id) throw new Error("pool_id is required");
      if (!payout_account_id) throw new Error("payout_account_id is required");

      const { data: pool } = await db.from("pools").select("*").eq("id", pool_id).maybeSingle();
      if (!pool) throw new Error("Pool not found");
      if (!["purchased", "fulfilled"].includes(pool.status)) {
        throw new Error("Pool must be purchased or fulfilled before payout");
      }

      // Prevent double payouts.
      const { data: existing } = await db
        .from("payout_transfers")
        .select("id, status")
        .eq("pool_id", pool_id)
        .in("status", ["pending", "otp", "success"])
        .maybeSingle();
      if (existing) throw new Error("A transfer for this pool is already pending or complete");

      // The recipient must belong to the pool's organizer.
      const { data: account } = await db
        .from("payout_accounts")
        .select("*")
        .eq("id", payout_account_id)
        .eq("organizer_id", pool.organizer_id)
        .maybeSingle();
      if (!account) throw new Error("Payout account does not belong to this pool's organizer");

      // Escrow total = confirmed contributions.
      const { data: contributions } = await db
        .from("pool_contributions")
        .select("amount")
        .eq("pool_id", pool_id)
        .eq("status", "confirmed");
      const held = (contributions ?? []).reduce((s: number, c: { amount: number }) => s + c.amount, 0);
      if (held <= 0) throw new Error("No confirmed contributions to pay out");

      // Paystack's transfer charge comes out of the payout, not out of our fee.
      const transfer_fee_ghs = transferFee(account.recipient_type);
      const total = Math.round((held - transfer_fee_ghs) * 100) / 100;
      if (total <= 0) throw new Error("This payout is smaller than Paystack's transfer charge");

      const amountPesewas = Math.round(total * 100);
      const reference = `kyemp3_payout_${pool_id.slice(0, 8)}_${Date.now()}`;

      const { data: inserted, error: insErr } = await db
        .from("payout_transfers")
        .insert({
          pool_id,
          amount_ghs: total,
          transfer_fee_ghs,
          recipient_id: pool.organizer_id,
          payout_account_id: account.id,
          recipient_code: account.recipient_code,
          triggered_by: user.id,
          paystack_reference: reference,
          status: "pending",
          reason: reason || `Payout for ${pool.title}`,
        })
        .select("id")
        .single();
      if (insErr) throw new Error(insErr.code === "23505" ? "A transfer for this pool is already pending or complete" : insErr.message);
      const transferId = inserted?.id as string | undefined;

      const transfer = await paystack("/transfer", {
        method: "POST",
        body: JSON.stringify({
          source: "balance",
          amount: amountPesewas,
          recipient: account.recipient_code,
          reason: reason || `Payout for ${pool.title}`,
          reference,
        }),
      });

      const waiting = transfer.data as { status?: string; transfer_code?: string } | undefined;
      if (transfer.status && waiting?.status !== "otp") {
        const td = transfer.data as { transfer_code?: string; status?: string } | undefined;
        await db
          .from("payout_transfers")
          .update({
            status: td?.status === "success" ? "success" : "pending",
            transfer_code: td?.transfer_code ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq("paystack_reference", reference);

        await payoutSent(db, pool, total, transfer_fee_ghs);

        return json({
            ok: true,
            status: td?.status === "success" ? "success" : "pending",
            transfer_code: td?.transfer_code ?? null,
            transfer_id: transferId,
            reference,
          });
      }

      // Paystack is waiting for the code it texted to the account owner.
      const tdata = transfer.data as { transfer_code?: string; otp?: string; reason?: string } | undefined;
      if (waiting?.status === "otp" || tdata?.otp) {
        await db
          .from("payout_transfers")
          .update({
            status: "otp",
            transfer_code: tdata?.transfer_code ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq("paystack_reference", reference);

        return json({
            ok: true,
            status: "otp",
            transfer_code: tdata?.transfer_code ?? null,
            transfer_id: transferId,
            message: "OTP required to complete transfer",
          });
      }

      // Any other failure: record it so the audit trail stays accurate and the
      // pool is NOT blocked from a retry.
      await db
        .from("payout_transfers")
        .update({
          status: "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("paystack_reference", reference);

      throw new Error(transfer.message as string ?? "Transfer initiation failed");
    }

    // ------------------------------------------------------------------
    // finalize: confirm an OTP-protected transfer
    // ------------------------------------------------------------------
    if (action === "finalize") {
      const { transfer_id, otp } = body;
      if (!transfer_id) throw new Error("transfer_id is required");
      if (!otp) throw new Error("otp is required");

      const { data: row } = await db
        .from("payout_transfers")
        .select("*")
        .eq("id", transfer_id)
        .maybeSingle();
      if (!row) throw new Error("Transfer not found");
      if (row.status !== "otp") throw new Error("Transfer is not awaiting OTP");

      const fin = await paystack("/transfer/finalize_transfer", {
        method: "POST",
        body: JSON.stringify({ transfer_code: row.transfer_code, otp: String(otp) }),
      });

      if (!fin.status) throw new Error(fin.message as string ?? "Could not finalize transfer");

      const fd = fin.data as { transfer_code?: string; status?: string } | undefined;
      await db
        .from("payout_transfers")
        .update({
          status: fd?.status === "success" ? "success" : "pending",
          transfer_code: fd?.transfer_code ?? row.transfer_code,
          updated_at: new Date().toISOString(),
        })
        .eq("id", transfer_id);

      const { data: pool } = await db.from("pools").select("id, title, organizer_id").eq("id", row.pool_id).maybeSingle();
      if (pool) await payoutSent(db, pool, row.amount_ghs, row.transfer_fee_ghs ?? 0);

      return json({ ok: true, status: fd?.status === "success" ? "success" : "pending" });
    }

    throw new Error("Unknown action");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}

/** Told once Paystack has it, which is after the bank code if it asks for one. */
async function payoutSent(db: Db, pool: { id: string; title: string; organizer_id: string }, total: number, charge: number) {
  await notifyUser(db, pool.organizer_id, "payments", {
    title: "Payout sent",
    body: `Your payout of GHS ${total.toFixed(2)} for "${pool.title}" has been initiated, after Paystack's GHS ${charge} transfer charge.`,
    type: "payout_initiated",
    poolId: pool.id,
    sms: smsAbout(pool.title, (t) => `Kyemp3: Your payout of ${cedis(total)} for "${t}" is on its way.`),
  });
}
