# Kyemp3

Group buying for Ghana. A React site and its backend, both served by one
Cloudflare Worker.

| Folder | What it holds |
| --- | --- |
| `src/` | The website |
| `worker/` | The backend: sign-in, data access rules, payments, uploads, the 15-minute schedule |
| `shared/` | Fee sums, phone numbers and the query builder, used by both |
| `migrations/` | The database (Cloudflare D1) |
| `tests/` | Backend tests, run against a local database and a pretend Paystack |

## Run it on your computer

```sh
npm install
npm run db:local     # create the local database (again after a new migration)
npm run dev:api      # backend, on port 8787
npm run dev          # website, in a second terminal
npm test             # backend tests
```

Local secrets go in `.dev.vars` (never committed), one per line, such as
`PAYSTACK_SECRET_KEY=sk_test_...`.

## Put it live

The database (`kyemp3`) and photo storage (`kyemp3-files`) already exist. To set up
a different Cloudflare account, change `account_id` in `wrangler.jsonc` and run:

```sh
npx wrangler login
npx wrangler d1 create kyemp3                 # put the id it prints in wrangler.jsonc as database_id
npx wrangler r2 bucket create kyemp3-files
npm run db:live                               # create the tables
npx wrangler secret put PAYSTACK_SECRET_KEY   # and the others below
```

Then merge to `main`, which deploys. When a change adds a migration, run
`npm run db:live` before merging it.

| Secret | Needed for |
| --- | --- |
| `PAYSTACK_SECRET_KEY` | All payments, refunds and payouts |
| `RESEND_KEY`, `EMAIL_FROM` | Emails, including password resets and confirming email addresses |
| `ZEND_API_KEY` | Text messages, sign-in codes and confirming phone numbers (optional; the site hides codes without it). Set the next two first, because this one switches texting on |
| `ZEND_SENDER_ID` | The name texts come from, approved by Zend. Without it, Zend uses the account's own |
| `ZEND_WEBHOOK_SECRET` | Knowing whether texts arrived |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | "Continue with Google" (optional; hidden without them) |
| `SUPPORT_FORWARD_TO` | Who gets support emails, with commas between. Each must be confirmed in Cloudflare Email Routing |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Browser notifications (optional) |

In Paystack, set the webhook address to `https://<site>/api/paystack/webhook`.
In Zend, add the webhook `https://<site>/api/zend/webhook` for sent, delivered and failed
messages, and copy its signing secret.
For Google, create a "Web application" OAuth client in Google Cloud and allow the
redirect address `https://<site>/api/auth/google/callback`.
Set `SITE_URL` in `wrangler.jsonc` to the site's address; emails link to it, and
any other address the site has forwards there.

Sign up on the site, then make yourself the first admin:

```sh
npx wrangler d1 execute kyemp3 --remote --command "UPDATE profiles SET role = 'admin' WHERE email = 'you@example.com'"
```

## Money

The buyer pays the price, a 3% Kyemp3 fee and Paystack's charge. A refund returns
the price and the 3%. A payout is the money held for the pool, less Paystack's
transfer charge. The sums are in `shared/fee.ts`.
