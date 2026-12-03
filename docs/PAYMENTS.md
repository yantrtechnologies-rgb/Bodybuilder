# Online payments (Razorpay)

There are two separate money flows, on two separate Razorpay accounts. They never mix.

| | Who pays whom | Whose Razorpay account | Where the keys go |
|---|---|---|---|
| Member payments | A member pays their gym | The gym's own | The gym owner pastes them in **Settings → Payments** |
| Subscription payments | A gym pays the platform for its plan | Yours (the platform's) | Server settings: `PLATFORM_RZP_*` |

In both, the browser never marks anything as paid. Money counts only when Razorpay calls the app's webhook with a valid signature, and a repeated webhook changes nothing.

Use **Test mode** keys (they start with `rzp_test_`) until one full payment has worked end to end. Test mode has its own keys and its own webhooks; nothing real is charged.

## 1. Member payments (per gym)

Done by the gym owner, in their own Razorpay dashboard and their own Bodybuilder workspace.

1. Razorpay dashboard → **Account & Settings → API keys → Generate key**. Copy the Key ID and Key Secret (the secret is shown once).
2. Razorpay dashboard → **Account & Settings → Webhooks → Add new webhook**.
   - URL: shown in Bodybuilder under **Settings → Payments** — `https://<your-site>/api/webhooks/razorpay/<gym-address>`
   - Secret: any long random text you make up. Keep it; you paste the same text into Bodybuilder.
   - Active events: **payment_link.paid** only.
3. Bodybuilder → **Settings → Payments**: paste Key ID, Key Secret and the webhook secret. Save. They are stored encrypted and never shown again.
4. Try it: open an unpaid invoice → **Payment link** → pay it (in test mode use Razorpay's test UPI ID `success@razorpay`). Within a minute the invoice shows as paid, with the method and Razorpay's payment ID.

If the invoice stays unpaid: Razorpay dashboard → Webhooks → the webhook → recent deliveries. `401` means the secret in Razorpay and in Bodybuilder differ; no delivery at all means the event `payment_link.paid` is not ticked.

## 2. Subscription payments (the platform's own account)

1. In **your** Razorpay account: generate API keys, and add a webhook
   - URL: `https://<your-site>/api/webhooks/razorpay-platform` (also shown in the Platform console → Subscription payments)
   - Secret: a long random text of your own
   - Active events: **payment_link.paid** only.
2. Give the server three settings:

   ```
   PLATFORM_RZP_KEY_ID=rzp_test_...
   PLATFORM_RZP_KEY_SECRET=...
   PLATFORM_RZP_WEBHOOK_SECRET=...
   ```

   On the AWS server these are entered in Parameter Store, not in a file — see "Server settings" in [AWS.md](AWS.md).
3. Platform console → **Subscription payments** shows *Connected* (and *Test mode* while the key is a test key).
4. Gym owners now see **Pay** under **Settings → Subscription**: they pick a plan and monthly or yearly, pay on Razorpay's page, and the plan is extended from its current end date when the webhook arrives. A gym whose subscription has lapsed into read-only can still pay.

Rules the code enforces:
- The amount is the plan's price at the moment the link is made; a payment smaller than that is logged (`subscription.webhook_unapplied` in the audit log) and not applied.
- A gym cannot buy a plan whose member or staff limit it already exceeds.
- Recording a payment by hand in the Platform console still works, for bank transfers and cash.

Not built: automatic recurring charges (UPI AutoPay / card mandates). Each term is paid by the owner; the app reminds them before the plan ends.
