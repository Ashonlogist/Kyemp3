// The whole backend: one Worker that answers /api/* and serves the site.

import { DbError, type Query } from '../shared/query.ts'
import { cleanUp, handleAuth, viewerOf } from './auth.ts'
import { needConfirmed } from './confirm.ts'
import { Db } from './db.ts'
import type { Env } from './env.ts'
import { handleFiles } from './files.ts'
import { isLocal } from './google.ts'
import { json } from './http.ts'
import { emailAboutDm } from './lib/dm.ts'
import { clearIdPhotos } from './lib/id-photos.ts'
import { finishSends } from './lib/sends.ts'
import { forwardSupport } from './lib/support.ts'
import { servePage } from './pages.ts'
import { rpc } from './rpc.ts'
import adminDeleteUser from './functions/admin-delete-user.ts'
import cardRemove from './functions/card-remove.ts'
import chargeCard from './functions/charge-card.ts'
import checkPayment from './functions/check-payment.ts'
import disputeFlag from './functions/dispute-flag.ts'
import forceFollow from './functions/force-follow.ts'
import fulfillment from './functions/fulfillment.ts'
import initiatePayment from './functions/initiate-payment.ts'
import marketCheckPayment from './functions/market-check-payment.ts'
import marketCheckout from './functions/market-checkout.ts'
import marketClose from './functions/market-close.ts'
import marketDeadlines, { closeExpiredMarkets } from './functions/market-deadlines.ts'
import marketOrder from './functions/market-order.ts'
import payoutAccount from './functions/payout-account.ts'
import payoutTransfer from './functions/payout-transfer.ts'
import poolCreate from './functions/pool-create.ts'
import poolStatus from './functions/pool-status.ts'
import poolTracking from './functions/pool-tracking.ts'
import processDeadlinesNow, { processDeadlines } from './functions/process-deadlines.ts'
import readLink from './functions/read-link.ts'
import requestProduct from './functions/request-product.ts'
import reviewId from './functions/review-id.ts'
import sendEmail from './functions/send-email.ts'
import textMembers from './functions/text-members.ts'
import webhook from './functions/webhook.ts'

const FUNCTIONS: Record<string, (req: Request, env: Env) => Promise<Response>> = {
  'admin-delete-user': adminDeleteUser,
  'card-remove': cardRemove,
  'charge-card': chargeCard,
  'check-payment': checkPayment,
  'dispute-flag': disputeFlag,
  'force-follow': forceFollow,
  fulfillment,
  'initiate-payment': initiatePayment,
  'market-check-payment': marketCheckPayment,
  'market-checkout': marketCheckout,
  'market-close': marketClose,
  'market-deadlines': marketDeadlines,
  'market-order': marketOrder,
  'payout-account': payoutAccount,
  'payout-transfer': payoutTransfer,
  'pool-create': poolCreate,
  'pool-status': poolStatus,
  'pool-tracking': poolTracking,
  'process-deadlines': processDeadlinesNow,
  'read-link': readLink,
  'request-product': requestProduct,
  'review-id': reviewId,
  'send-email': sendEmail,
  'text-members': textMembers,
}

/** Browsers say where a request came from. Only our own pages may change things. */
function fromOurSite(req: Request): boolean {
  const site = req.headers.get('Sec-Fetch-Site')
  if (site) return site === 'same-origin' || site === 'none'
  const origin = req.headers.get('Origin')
  return !origin || origin === new URL(req.url).origin
}

async function api(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const [area, ...rest] = new URL(req.url).pathname.slice('/api/'.length).split('/')
  const name = rest.join('/')

  // Paystack isn't a browser and signs its messages instead.
  if (area === 'paystack' && name === 'webhook' && req.method === 'POST') return webhook(req, env)
  if (req.method !== 'GET' && !fromOurSite(req)) return json({ error: 'Not allowed' }, 403)

  if (area === 'auth') return handleAuth(name, req, env)
  if (area === 'files') return handleFiles(decodeURIComponent(name), req, env)
  if (area === 'push-key') return json({ key: env.VAPID_PUBLIC_KEY ?? null })

  if (req.method === 'POST') {
    if (area === 'fn' && Object.hasOwn(FUNCTIONS, name)) return FUNCTIONS[name](req, env)
    if (area === 'rpc') return json({ data: await rpc(name, await req.json(), await viewerOf(req, env), env) })
    if (area === 'db') {
      const text = await req.text()
      if (text.length > 100_000) throw new DbError('That is too much data at once', 'size', 413)
      const viewer = await viewerOf(req, env)
      const query = checked(JSON.parse(text))
      if (viewer && query.table === 'verification_requests' && query.op === 'insert') await needConfirmed(new Db(env), env, viewer)
      const result = await new Db(env, viewer).run(query)
      if (query.table === 'dms' && query.op === 'insert') ctx.waitUntil(emailAboutDm(env, viewer!, query.values![0]))
      return json(result)
    }
  }
  return json({ error: 'Not found' }, 404)
}

/** Queries come from the browser, so make sure they have the right shape. */
function checked(q: Query): Query {
  const isList = Array.isArray
  if (!q || typeof q.table !== 'string' || !isList(q.filters) || !isList(q.any) || !q.any.every(isList) || !isList(q.order) ||
    (q.values !== undefined && !(isList(q.values) && q.values.every(v => v && typeof v === 'object'))) ||
    (q.columns !== undefined && typeof q.columns !== 'string') || (q.onConflict !== undefined && !isList(q.onConflict))) {
    throw new DbError('Bad request')
  }
  return q
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url)
    const site = env.SITE_URL ? new URL(env.SITE_URL) : url
    // 308 keeps the page, and what was sent to it.
    if (url.host !== site.host && !isLocal(url)) return Response.redirect(`${site.origin}${url.pathname}${url.search}`, 308)
    if (!url.pathname.startsWith('/api/')) return servePage(req, env)
    try {
      return await api(req, { ...env, SITE_URL: env.SITE_URL || url.origin }, ctx)
    } catch (err) {
      if (err instanceof DbError) return json({ error: err.message, code: err.code }, err.status)
      if (err instanceof SyntaxError) return json({ error: 'Bad request' }, 400)
      const message = err instanceof Error ? err.message : 'Something went wrong'
      console.error(url.pathname, message)
      // The payment functions throw messages meant for the person paying.
      return json({ error: message }, url.pathname.startsWith('/api/fn/') ? 400 : 500)
    }
  },

  // Cloudflare Email Routing hands us what's sent to the support address.
  email: (message, env) => forwardSupport(message, env),

  // Every 15 minutes (wrangler.jsonc). One job failing doesn't stop the others.
  async scheduled(_event, env) {
    const db = new Db(env)
    const jobs = { deadlines: () => processDeadlines(db, env), markets: () => closeExpiredMarkets(db), cleanUp: () => cleanUp(db), idPhotos: () => clearIdPhotos(db, env), texts: () => finishSends(db) }
    for (const [name, job] of Object.entries(jobs)) {
      try { await job() } catch (err) { console.error(`Scheduled ${name} failed:`, err) }
    }
  },
} satisfies ExportedHandler<Env>
