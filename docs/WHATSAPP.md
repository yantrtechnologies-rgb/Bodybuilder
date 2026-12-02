# WhatsApp reminders — what is needed and how to get it

WhatsApp messages to customers go through Meta's **WhatsApp Business Platform (Cloud API)**. It is not the WhatsApp Business phone app. Business-initiated messages (reminders, receipts) may only be sent using **message templates that Meta has approved**, and each one is charged per message.

## What I need from you (5 things)

| # | Item | Looks like | Where it comes from |
|---|---|---|---|
| 1 | **Phone number ID** | a 15–16 digit number | Step 4 |
| 2 | **WhatsApp Business Account ID** (WABA ID) | a 15–16 digit number | Step 4 |
| 3 | **Permanent access token** | a long string starting `EAA…` | Step 5 |
| 4 | **Approved template names and language** | e.g. `payment_reminder`, `en` | Step 6 |
| 5 | **Decision: one sender or one per gym?** | see "One number or many" below | you |

Do **not** paste the access token into chat. Put it in the server's environment as `WHATSAPP_TOKEN` (on AWS: Secrets Manager). The other four are not secret.

## Steps

1. **Create a Meta Business portfolio** at business.facebook.com (free). Use your company's legal name.
2. **Verify the business** — Business settings → Security Centre → Start verification. You upload a business document (GST certificate, incorporation certificate or similar) and confirm a phone or email. Usually a few days. Without verification you are limited to a small number of recipients.
3. **Create an app** at developers.facebook.com → My Apps → Create app → type **Business** → add the **WhatsApp** product. Meta gives you a test number immediately, which is enough for me to build and test against.
4. **Add your real phone number** — WhatsApp → API Setup → Add phone number. The number must **not** be registered on the WhatsApp or WhatsApp Business phone app (delete that account first, or use a new number). Verify it by SMS or call. This page now shows the **Phone number ID** and the **WhatsApp Business Account ID** — items 1 and 2.
5. **Create a permanent token** — Business settings → Users → System users → Add (role: Admin) → Assign assets: your app and your WhatsApp account, full control → Generate token with permissions `whatsapp_business_messaging` and `whatsapp_business_management`, expiry "Never". That is item 3. (The token shown on the API Setup page expires in 24 hours — do not use that one.)
6. **Submit the message templates** — WhatsApp Manager → Message templates → Create. Category **Utility**, language **English** (add Hindi later). Create these five exactly, so the wording matches what the app will fill in. Approval usually takes minutes to a day.

| Template name | Body |
|---|---|
| `payment_reminder` | Hi {{1}}, a payment of {{2}} for {{3}} is due on {{4}}. Please pay at the front desk or in the member app. |
| `payment_overdue` | Hi {{1}}, your payment of {{2}} for {{3}} was due on {{4}}. Please clear it to keep your membership active. |
| `payment_received` | Hi {{1}}, we received {{2}} at {{3}}. Receipt number {{4}}. Thank you! |
| `membership_expiring` | Hi {{1}}, your membership at {{2}} ends on {{3}}. Renew to keep your access. |
| `welcome_member` | Welcome to {{1}}, {{2}}! Your member ID is {{3}}. See you at the gym. |

   Marketing messages (offers, win-back campaigns) need separate templates in the **Marketing** category, cost more, and members must have opted in. Leave those until the utility ones are working.
7. **Add a payment method** — WhatsApp Manager → Payment settings. Meta bills you directly.
8. **Send me items 1, 2 and 4**, and tell me the token is in place. I then build the WhatsApp channel next to email (same delivery log, same retry and de-duplication) and test it against Meta's test number before your real one.

## One number or many

- **One platform number for all gyms** (recommended to start). Messages come from "Bodybuilder" and name the gym in the text, as in the templates above. One verification, one set of templates, one bill; you recover the cost in the subscription price.
- **Each gym's own number.** Messages come from the gym itself, but every gym must go through steps 1–7 (or you become a Meta Tech Provider and onboard them with embedded signup, which is a larger project and its own Meta review).

## Cost and rules to know

- Charged **per delivered template message**. In India, utility messages are a fraction of a rupee each and marketing messages cost several times more; Meta revises the rates, so check the current rate card in WhatsApp Manager before pricing your plans.
- Replies you send within 24 hours of a member messaging you are free-form and not charged as templates.
- Members must have agreed to be contacted on WhatsApp. I will add a consent tick on the member form and an opt-out before the first message goes out.
- New numbers start with a daily limit on how many different people you can message; it rises automatically as you send good-quality messages.
