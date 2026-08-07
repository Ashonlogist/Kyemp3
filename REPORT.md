# Kyemp3 — Implementation Report

Status: **Built, deployed, and tested end-to-end (Paystack test mode).**
Supabase project: `edehthykkcqcfxgqjjxk` — 6 edge functions deployed `--no-verify-jwt`, 2 migrations applied. All real-money paths remain in Paystack **test mode**.

## What was delivered

### MVP 3a — Member experience

1. **My Pools monitoring page** (`/my-pools`)
   - New `src/pages/MyPoolsPage.tsx`, route wired in `App.tsx`, entry points in `Navbar` (desktop link + profile menu).
   - Pulls the member's contributions, organized pools, and live `pool_stats` (view) in one fetch.
   - Groups pools into **Needs action** (pending/failed payments), **Active** (confirmed, in progress), **Completed**.
   - Shows progress bars (`total_raised`/target), contribution/participant counts, fulfillment status badges, and a pay-now rejoin link for pending/failed.

2. **Saved cards for faster checkout**
   - Migration `20260808000001_kyemp3_saved_payment_methods.sql`: stores only Paystack **authorization code + masked display fields** (last4, brand, bank, card_type, exp). Never a full PAN or CVV.
   - RLS: member sees/manages only their own cards; no client write access otherwise.
   - `kyemp3-webhook`: on `charge.success`, saves the card only if the member opted in (`metadata.save_card` + card channel) via `saveCardIfRequested` (upsert on `paystack_authorization_code`, skips non-reusable authorizations).
   - `kyemp3-charge-card`: charges a saved authorization (`POST /transaction/charge_authorization`), records the payment, refreshes stored card fields, returns status for client polling on `pending`.
   - `kyemp3-card-remove`: deactivates at Paystack first (`POST /customer/authorization/deactivate`), then deletes the local row.
   - `JoinPoolPage`: card selector with remove buttons, "Use a new card" path, save-card checkbox; `initiatePayment` gained `save_card?: boolean`.

### MVP 3b — Payouts / escrow monitoring

1. **Organizer payout accounts**
   - Migration `20260808000002_kyemp3_payouts.sql` + `payout_accounts` (GHS bank/ghipss or mobile money) and `payout_transfers` (full audit trail with `paystack_reference`, `transfer_code`, status, `triggerer_id`, `recipient_id`, `pool_id`).
   - RLS: organizer manages own; admins read; staff no access; transfers are select **admin-or-recipient** only.
   - `kyemp3-payout-account`: `list_banks` (filters unsupported Ghana banks), `resolve` (verify account), `create` (ghipss verifies holder name via `/bank/resolve`; momo uses supplied name), `remove` (DELETE `/transferrecipient` then local delete).
   - `ProfilePage`: Payment Methods card (saved cards) + Payout Accounts card (add/remove bank or mobile money) for organizers.

2. **Admin-only transfers (escrow disbursement)**
   - `kyemp3-payout-transfer` (admin role enforced server-side): `initiate` (POST `/transfer` from balance, returns `transfer_id` + `transfer_code`/`otp`; duplicate guard blocks while a pending/otp/success transfer exists; failures are marked `failed` so a pool is never stuck); `finalize` (POST `/transfer/finalize_transfer` with OTP).
   - `kyemp3-webhook`: `transfer.success` / `transfer.failed` / `transfer.reversed` → updates the audit row and notifies the recipient on failure.
   - `AdminDashboard` → **Payouts** tab: eligible pools (purchased/fulfilled, with confirmed totals and organizer payout account), initiate button, OTP card, and a transfer-history table.

## What was verified

- `tsc -b` and `vite build` pass (single chunk-size warning only).
- Deno typecheck: the 4 new functions and initiate-payment are clean; webhook remains at its 32 pre-existing errors (no additions from this work).
- E2E webhook run: contribution confirmed, payment row created, card saved — on an open pool (`c699e633-…`).
- RLS isolation: user B saw no user A cards/accounts and could not delete A's account; momo recipient created (`RCP_19ytwwavy8p1c77`) and removed.
- Initiate-payment regression: returns access codes with and without `save_card`.
- Payout initiate: correctly records `failed` when Paystack rejects, does **not** block retries, and duplicate-initiate guard works.

## Money-movement sign-off — REQUIRED before go-live

- **The transfer path cannot be exercised in this test project**: Paystack rejected the API transfer with *"You cannot initiate third party payouts as a starter business."* The live project must be on a Paystack plan that supports third-party transfers (Grow/Scale or above), and a `PAYSTACK_SECRET_KEY` for that business must be configured before real money moves.
- Escrow money only ever sits in the platform's Paystack balance (test-mode project). Nothing is moved to any individual in tests.
- Recommend a human sign-off on the admin-transfer trigger (who may initiate, OTP finalize flow, and the failed-transfer retry policy) before production.
- Live `charge.success` will save cards only for members who explicitly opted in; verify the checkout checkbox copy with the product owner.

---

## Update — Notification overhaul (deployed `2026-08-07`)

### What was delivered

1. **Centralized dispatch layer** (`supabase/functions/_shared/notify.ts`)
   - `notifyUser(supabase, userId, category, payload)` — single path for member notifications: always writes the in-app notification via the `create_notification` RPC, then gates email/SMS/web-push on `notification_preferences` (fallback `DEFAULT_PREFERENCES`). Payments→email is hard-locked on (never disableable).
   - `notifyRole(supabase, "admin"|"staff", payload)` — ops path; always in-app + email, no preference UI (email address always available).
   - `_shared/email.ts` (Resend), `_shared/sms.ts` (Hubtel), `_shared/push.ts` (VAPID) — each no-ops cleanly without its env keys, so the stack degrades gracefully.
2. **Preferences + push schema** — migration `20260809000001_kyemp3_notification_preferences.sql`: `notification_preferences` (12 rows/user, composite key `user_id+category+channel`, own-row RLS, seeded by an AFTER INSERT trigger on `profiles`) and `push_subscriptions` (`endpoint` UNIQUE, own-row RLS). Category defaults: payments/fulfillment all-on, social all-off, account email+push on / sms off. In-app is never optional.
3. **All legacy call sites refactored** — 10 `sendEmail` + 19 `create_notification` sites across `kyemp3-pool-status`, `kyemp3-process-deadlines`, `kyemp3-webhook`, `kyemp3-charge-card`, `kyemp3-payout-transfer`, `kyemp3-fulfillment` now route through the dispatch layer. Stuck-pool alert added to `process-deadlines` (`STUCK_POOL_DAYS=7`, dedupes on existing `pool_stuck`).
4. **New admin-alert functions** — `kyemp3-pool-create` (organizer-submission alert) and `kyemp3-dispute-flag` (server-side dispute insert + admin alert) + `src/lib/api.ts` helpers wired into `CreatePoolPage`/`PoolDetailPage`.
5. **Web push client** — `public/sw.js` + `src/lib/push.ts`; `ProfilePage` "Notifications" card: per-category/per-channel toggles (payments→email locked) and an enable/disable push button.

### What was verified (live, project `edehthykkcqcfxgqjjxk`)

- Seed trigger fires on real profile insert → exactly 12 rows with correct defaults.
- `kyemp3-pool-create` and `kyemp3-dispute-flag` return `{"ok":true}` with a real user; dispute row written with `status=open`; admin alert dispatch ran.
- `create_notification` RPC (204), preference toggle upsert (`resolution=merge-duplicates`, 200), push-subscription insert (201) + endpoint-duplicate guard (409) all pass REST + RLS.
- `tsc -b` + `vite build` pass; Deno check clean (only benign webusn/DOM-lib noise matching baseline); all 8 functions deployed (new versions ACTIVE).
- Secrets set on remote: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY`, `STUCK_POOL_DAYS`.

### Notes / follow-ups

- `auth.signup` does not create a `profiles` row in this project (no auth trigger), so the seed trigger only runs when the app inserts a profile — verified against a real profile insert, and the trigger coexists with any explicit seeding (ON CONFLICT DO NOTHING).
- SMS and push are dormant until `HUBTEL_*` / VAPID keys are populated with production credentials; VAPID keys are generated and already set.
- Push delivery uses web-push best-effort semantics: silent failure without VAPID keys, and 404/410 subscriptions are pruned on send.
