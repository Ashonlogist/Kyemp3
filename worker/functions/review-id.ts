import { requireUser } from '../auth.ts'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { notifyUser } from '../lib/notify.ts'

/** An admin's decision on somebody's ID. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env)
  if (user.role !== 'admin') throw new Error('Admin only')
  const body = await req.json<Record<string, unknown>>()
  if (typeof body.request_id !== 'string' || typeof body.approve !== 'boolean') throw new Error('Bad request')
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : ''
  if (!body.approve && !reason) throw new Error('Say why, so they can fix it')

  const db = new Db(env)
  const status = body.approve ? 'approved' : 'rejected'
  // Together, so a decision can't be saved without reaching their account. Only the first one counts.
  const [, decided] = await env.DB.batch<{ user_id: string }>([
    db.sql(
      `UPDATE profiles SET kyc_status = ?1, is_verified = CASE WHEN ?2 THEN 1 ELSE is_verified END,
         verification_level = CASE WHEN ?2 AND COALESCE(verification_level, 'none') = 'none' THEN 'blue' ELSE verification_level END
       WHERE id = (SELECT user_id FROM verification_requests WHERE id = ?3 AND status = 'pending')`,
      body.approve ? 'verified' : 'rejected', body.approve ? 1 : 0, body.request_id),
    db.sql("UPDATE verification_requests SET status = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending' RETURNING user_id",
      status, reason || null, user.id, new Date().toISOString(), body.request_id),
  ])
  const person = decided.results[0]?.user_id
  if (!person) throw new Error('Somebody already decided this one')

  await notifyUser(db, person, 'account', body.approve ? {
    title: 'Your ID is verified',
    body: 'You can now create pools and markets, and a verified badge shows beside your name.',
    type: 'verification_approved', url: '/profile',
    email: { subject: 'Your Kyemp3 ID check is done', action: { label: 'View your profile', url: '/profile' } },
  } : {
    title: "We couldn't verify your ID",
    body: `${reason}${/[.!?]$/.test(reason) ? '' : '.'} You can send new photos.`,
    type: 'verification_rejected', url: '/verify',
    email: { subject: "We couldn't verify your ID", action: { label: 'Send new photos', url: '/verify' } },
  })
  return json({ ok: true, status })
}
