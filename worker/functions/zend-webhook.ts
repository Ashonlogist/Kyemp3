// Zend telling us what became of a text.

import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { problem, retryOnce } from '../lib/sms.ts'

const STATUS: Record<string, string> = { 'message.sent': 'sent', 'message.delivered': 'delivered', 'message.failed': 'failed' }

const timeOf = (value: unknown) => {
  const t = new Date(value as string | number)
  return value == null || isNaN(+t) ? null : t.toISOString()
}

export default async function handler(req: Request, env: Env): Promise<Response> {
  const raw = await req.text()
  const stamp = req.headers.get('x-zend-timestamp') ?? ''
  // Only Zend and we know the secret, so nobody else can sign a report.
  const given = Buffer.from(req.headers.get('x-zend-signature-256') ?? '')
  const wanted = Buffer.from('sha256=' + createHmac('sha256', env.ZEND_WEBHOOK_SECRET ?? '').update(`${stamp}.${raw}`).digest('hex'))
  if (!env.ZEND_WEBHOOK_SECRET || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return json({ error: 'Invalid signature' }, 401)

  const report = JSON.parse(raw) as { event?: string; message_id?: unknown; error?: unknown; timestamp?: unknown }
  const status = STATUS[report.event ?? '']
  if (!status || typeof report.message_id !== 'string') return json({ received: true })
  const at = timeOf(report.timestamp) ?? timeOf(Number(stamp)) ?? new Date().toISOString()

  const db = new Db(env)
  // Delivered is final. Otherwise only a newer report counts, so repeats and late
  // ones change nothing. "Sent" and "failed" can carry the same second.
  await db.sql(
    `INSERT INTO sms_messages (id, status, error, reported_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET status = excluded.status, error = excluded.error, reported_at = excluded.reported_at
     WHERE sms_messages.status <> 'delivered' AND (excluded.status = 'delivered' OR sms_messages.reported_at IS NULL
       OR excluded.reported_at > sms_messages.reported_at
       OR (excluded.reported_at = sms_messages.reported_at AND sms_messages.status = 'sent' AND excluded.status = 'failed'))`,
    report.message_id, status, status === 'failed' ? problem(report.error ?? 'Not delivered') : null, at).run()
  if (status === 'failed') await retryOnce(db, report.message_id)
  return json({ received: true })
}
