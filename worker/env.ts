export interface Env {
  DB: D1Database
  FILES: R2Bucket
  ASSETS: Fetcher
  /** The site's own address, used in emails and Paystack redirects. */
  SITE_URL?: string
  // Secrets, set with `npx wrangler secret put NAME`. Only Paystack is required:
  // email, SMS and push are skipped until theirs are there.
  PAYSTACK_SECRET_KEY?: string
  RESEND_KEY?: string
  EMAIL_FROM?: string
  ZEND_API_KEY?: string
  /** The name texts come from. Zend has to approve it first. */
  ZEND_SENDER_ID?: string
  ZEND_WEBHOOK_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Who gets emails to the support address, with commas between. */
  SUPPORT_FORWARD_TO?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  STUCK_POOL_DAYS?: string
}
