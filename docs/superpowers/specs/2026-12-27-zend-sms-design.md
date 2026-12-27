# Text messages through Zend

> **Changed on 27 December 2026:** the user chose Kebsend (kebsend.com) instead, because Zend wants a signed letter and ID for the sender name. Kebsend shows no delivery reports for texts, so the webhook, the retry and "Delivery tracking" below no longer apply. A text is recorded as sent when Kebsend takes it and failed when it refuses. Which texts go out, the rules and the pages are unchanged. The README has the current settings.

Status: approved by the user on 27 December 2026. Items marked (proposed) were suggested by Claude and approved with it.

## Why
Members should hear about their money and their orders by text, and we should know when a text didn't arrive. The SMS code exists but was written for Hubtel and has never been switched on.

## Goals
- Send every text through Zend (tryzend.com) instead of Hubtel.
- Record whether each update was delivered, and act when it wasn't.
- Text only what matters, in words that make sense on their own.

## Not included
- Marketing texts, WhatsApp or voice fallback, and Zend's own code service. Our codes already work and limit wrong tries.
- An admin page of all texts. Zend's dashboard has one.
- Queuing for very large pools. Zend takes 100 texts a minute; any it refuses are recorded as failed, and those members still have the in-app notice and any email.

## Approaches
1. Simple swap: send through Zend and only log refusals. Least work, but we never learn that a text failed later.
2. **Swap plus delivery tracking (chosen by the user):** Zend reports back on each text. Needs a table, a webhook and one more secret.

## Which texts go out (proposed)
| Event | Who | Text (example) |
| --- | --- | --- |
| Sign-in or confirmation code | The person asking | As now |
| Payment confirmed (pool or market) | Buyer | Kyemp3: Payment of GHS 120.00 received for "Rice 25kg". You're in the pool. |
| Refund started (pool or market) | Buyer | Kyemp3: GHS 120.00 for "Rice 25kg" is on its way back to the MoMo or card you paid with. |
| Pool full, or closed by an admin at its target | Members | Kyemp3: "Rice 25kg" is full. The organizer is now buying the items. |
| Pool full | Organizer | Kyemp3: Your pool "Rice 25kg" is full. Log in to confirm the purchase. |
| Ready for pickup | Buyer | Kyemp3: "Rice 25kg" is ready for pickup. Your code is ABC123. |
| Out for delivery | Buyer | Kyemp3: "Rice 25kg" is out for delivery. |
| Payout sent | Organizer | Kyemp3: Your payout of GHS 900.00 for "Rice 25kg" is on its way. Sent after the bank code, if Paystack asks for one. |

Everything else stays in-app and email. A refund is texted once, when it starts, not again when it is processed.

## Rules (proposed)
- An update is texted only if its event supplies text. Today every update falls back to its in-app wording; that fallback goes.
- Updates go only to confirmed numbers, and only if the member's SMS setting is on. Codes go to unconfirmed numbers, since that is how a number is confirmed.
- One 160-character part where possible: shorten long titles, not the message. Replace characters outside the basic SMS set, and write "Kyemp3", not "Kyempɛ", because special characters shrink the limit.
- Codes are sent as `urgent`, updates as `normal`.
- A failed text never stops the payment, refund or order that caused it.

## Delivery tracking
- New table `sms_messages`: Zend's message id, member, event type, pool, order, status, error, whether it was retried, and times. It never holds the number or the text, because texts can contain pickup codes. Codes are not recorded; Zend's reports about them leave only an id and status, removed after a day.
- New address `POST /api/zend/webhook`. It checks Zend's HMAC-SHA256 signature over `timestamp.rawBody` and answers 401 if it is wrong.
- A report can arrive before we have saved the message, so both sides insert or update by message id. A late "sent" never replaces "delivered".
- On the first failure, ask Zend to retry once. After a second failure, leave it as failed.
- Texts Zend refuses outright (no credit, sender name not approved) are recorded as failed and not retried.
- Rows are deleted after 90 days by the existing scheduled clean-up, and with the member's account.

## What people see (proposed)
- **Staff page:** beside an order that is ready or out for delivery, "Text didn't arrive. Call them." when its text failed. The phone number is already there.
- **Admins:** an in-app and email alert when Zend refuses texts for lack of credit, at most once a day.
- **Profile settings:** "Confirm your number to get SMS alerts" when a number isn't confirmed.

## What changes
`worker/lib/sms.ts`, `worker/lib/notify.ts`, the events above, `worker/index.ts`, `worker/env.ts`, `worker/tables.ts`, the clean-up in `worker/auth.ts`, a new webhook file, migration `0008`, `StaffDashboard.tsx`, `ProfilePage.tsx`, the README and the tests. The Hubtel code and settings are removed.

## Tests
Request sent to Zend; which events text and which don't; unconfirmed numbers and switched-off settings; length and characters; good and bad signatures; early, repeated and out-of-order reports; one retry only; refusal for no credit; a payment still succeeding when Zend is down; only staff and admins reading the records.

## Going live
1. Zend approves the sender name, and the account has credit.
2. Run `npm run db:live`, then merge to deploy.
3. In Zend, add the webhook `https://kyemp3.store/api/zend/webhook` for sent, delivered and failed.
4. Set `ZEND_WEBHOOK_SECRET` and `ZEND_SENDER_ID`, then `ZEND_API_KEY` last, because that switches texting on.
5. Send a code to a real phone on each network.

Setting the key also turns on sign-in codes and makes members confirm their number before an ID check.

## Left to the builder
Names, file layout and exact wording, within the rules above.

## Sources
https://tryzend.com/docs/sms, https://tryzend.com/docs/sms/delivery, https://tryzend.com/docs/platform/webhooks, https://tryzend.com/docs/platform/status
