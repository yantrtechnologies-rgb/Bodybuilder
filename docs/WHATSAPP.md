# WhatsApp reminders — what is needed and how to get it

WhatsApp messages to customers go through Meta's **WhatsApp Business Platform (Cloud API)**. It is not the WhatsApp Business phone app. Business-initiated messages (reminders, receipts) may only be sent using **message templates that Meta has approved**, and each one is charged per message.

**Status (6 December 2026):** the app side is built and tested with a stand-in sender. On Meta, the app **Bodybuilder** (ID 1940783316889862) sits under the verified business Xolnettechnologies. The real sender **+91 98611 83558** was added and registered on 6 December 2026 in a new WhatsApp Business account named **Xolnet Technologies**; the same number is meant to serve Bodybuilder and Superstar customers, which is why it carries the company name. It has not sent a message yet. The five templates were submitted in the new account on 6 December 2026 (English, Utility) and are **in review** with Meta. Funds were added and the permanent token was created the same day (system user `bodybuilder-server`, Employee role, token never expires); the token, number ID and display number are on the live server and Meta accepts the token. **First message delivered on 6 December 2026:** a plain text reply sent from the live server to the owner's phone arrived (within the 24-hour window after that phone messaged the number). No template message has been sent yet. The system user now has full access to the messaging account "Xolnettechnologies" (without it Meta answers "(#10) no WhatsApp granular permission"). Meta's sample `hello_world` cannot be used for a test: it is only allowed from Meta's own test numbers ("#131058"). So the first real message has to wait until Meta approves one of the five templates, or be a plain reply within 24 hours of someone messaging the number. **Webhook (6 December 2026):** the app secret and a verify token are on the live server, Meta verified the callback `https://bodybuilder.xolnet.in/api/webhooks/whatsapp`, the `messages` field is subscribed and "Subscribe webhooks" is on for the WhatsApp account. The Meta app was **published** the same day (privacy policy URL `https://www.xolnet.in/privacy-policy`), which is what lets real delivery receipts and STOP replies through; no real receipt has been seen on the server yet. The app secret was reset the same day after it was shown on screen by mistake. Until the templates are approved, keep "WhatsApp reminders" switched off on the plans, or reminders created meanwhile fail three times and are dropped. Decision taken: **one platform sender number for all gyms**.

## What is needed from Meta

| # | Item | Looks like | Where it comes from |
|---|---|---|---|
| 1 | **Phone number ID** | a 15–16 digit number | Step 4 |
| 2 | **WhatsApp Business Account ID** (WABA ID) | a 15–16 digit number | Step 4 |
| 3 | **Permanent access token** | a long string starting `EAA…` | Step 5 |
| 4 | **Approved template names and language** | e.g. `payment_reminder`, `en` | Step 6 |
| 5 | **App secret** | 32 characters | Meta app → App settings → Basic |

Do **not** paste the access token into chat. Put it in the server's environment as `WHATSAPP_TOKEN` (on AWS: Secrets Manager). The app secret is a secret too (`WHATSAPP_APP_SECRET`). The IDs and template names are not.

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
| `payment_received` | Hi {{1}}, we have received your payment of {{2}} at {{3}}. Your receipt number is {{4}}. Thank you for training with us! |
| `membership_expiring` | Hi {{1}}, your membership at {{2}} ends on {{3}}. Please renew at the front desk or in the member app to keep your access. |
| `welcome_member` | Welcome to {{1}}, {{2}}! Your membership account has been created. You can check in at the front desk or with the member app. See you at the gym. |

   Marketing messages (offers, win-back campaigns) need separate templates in the **Marketing** category, cost more, and members must have opted in. Leave those until the utility ones are working.
7. **Add a payment method** — WhatsApp Manager → Payment settings. Meta bills you directly.
8. **Put the values on the server** (next section) and send one test message from the Platform console.

   Meta refuses short texts with many placeholders, and treats "your ID is {{n}}" as a login code, which is why three of these are longer than first drafted and the welcome message no longer carries the member ID.

## Where things stand on Meta

| Item | Value |
|---|---|
| Meta app | Bodybuilder, ID `1940783316889862`, business Xolnettechnologies (verified) |
| API-enabled WhatsApp account | "Test WhatsApp Business Account", ID `1112401951830781` — holds the five templates |
| Test sender | +1 555 149 0675, phone number ID `1571497989373623` (can message up to five phones you add under API Setup) |
| **Real sender** | **+91 98611 83558**, phone number ID `1450490104821668`, status Registered. WhatsApp Business account "Xolnet Technologies", ID `1192945046742776` (created 6 Dec 2026). Shared by Bodybuilder and Superstar. Holds the five Bodybuilder templates (in review since 6 Dec 2026) and Meta's sample `hello_world`. Superstar would need its own templates here. |
| Your existing number | Already on a second WhatsApp account, "Xolnet Technologies" (ID `1802919950814970`, phone number ID `1530019906851159`), display name "Xolnet Technologies", status Offline. That account is the **phone-app kind**: Meta answers "WABA not allowed to manage templates" and it cannot send through the API. |

Option 1 below is what was done on 6 December 2026. The options that were considered for a real number:

1. **Use a different number for Bodybuilder** (simplest). Any number that is not on WhatsApp; add it under the Bodybuilder app → WhatsApp → Step 2. Production setup → Add phone number, with display name "Bodybuilder". The Xolnet number and its chats stay as they are.
2. **Move your existing number to the API.** Delete its account in the WhatsApp Business phone app (Settings → Account → Delete account), then add it as in option 1. The phone app stops working on that number and its chat history is lost; members would see the name it is registered with.
3. **Keep it on the phone app and the API together** ("coexistence"). Only possible by onboarding through a Meta business partner's signup flow, not from this dashboard.

A payment method must also be added in WhatsApp Manager before business-initiated messages go out from a real number.

## Switching it on

Set these on the server (locally: a `.env` file in the project folder, which is never committed; on AWS: Secrets Manager / task environment), then restart.

| Setting | Value |
|---|---|
| `WHATSAPP_TOKEN` | item 3 |
| `WHATSAPP_PHONE_NUMBER_ID` | item 1 — for the real sender: `1450490104821668` |
| `WHATSAPP_DISPLAY_NUMBER` | the sender number as members see it: `+91 98611 83558` |
| `WHATSAPP_APP_SECRET` | item 5 — needed for delivery receipts and STOP replies |
| `WHATSAPP_VERIFY_TOKEN` | any long random string you make up |

Then:

1. Sign in as the platform admin → **Settings** → the WhatsApp card should say **Connected**. Send a test message to your own phone. (With Meta's test number, first add your phone under API Setup → "To".)
2. **Receipts and opt-out** need the app to be reachable on the internet, so do this after deployment: Meta app → WhatsApp → Configuration → Webhook → Callback URL `https://<your-domain>/api/webhooks/whatsapp`, Verify token = your `WHATSAPP_VERIFY_TOKEN`, then subscribe to the **messages** field. Until then messages still send; they just stay at "sent" instead of "delivered"/"read".
3. Platform console → Plans: "WhatsApp reminders" is on for Professional and Premium. Switch it per plan as you like.

## How the app uses it

- **What is sent:** welcome, new invoice / payment due, payment overdue, payment received, membership ending — the five templates above. Announcements and campaigns are **not** sent on WhatsApp (they would need Marketing templates).
- **To whom:** only members with the WhatsApp consent tick (member form, or the member's own profile), a usable mobile number, in a gym whose plan includes WhatsApp. Ten-digit numbers are treated as Indian (+91).
- **Consent:** who recorded it and when is in the audit log. Only messages created after consent are sent. A member can untick it in their profile or reply **STOP**; a STOP applies in every gym that has that number.
- **Reliability:** each notification is sent at most once; failures keep Meta's reason and are retried on the hourly run, up to three attempts. Nothing is shown as sent unless Meta accepted it. The Reminders page shows the WhatsApp status of every message.
- **Run it now:** Reminders → "Run now" sends anything pending without waiting for the hourly job.

## Name or number: what members see

Meta's rule (Display names page, June 2026): the display name always shows in the number's WhatsApp profile. It shows at the top of the chat and in the chat list, in place of the number, only after the number passes **display name verification**, which Meta runs by itself when the number reaches a higher messaging limit. Until then members see the phone number, with the name in the profile. A member who saves the contact sees whatever name they saved. The number itself cannot be hidden.

The number is new: its name status is "available without review" and its limit is 250 customers per 24 hours, so today recipients see +91 98611 83558. The display name is "Xolnet Technologies" because the number is shared with Superstar. It can be changed in WhatsApp Manager → Phone numbers → the number → Profile → Display name (Meta reviews the new name, and the number must be re-registered with its PIN after approval); every customer of both products would then see the new name.

## Each gym's own number (not built)

Messages would come from the gym itself, but every gym must go through steps 1–7, or you become a Meta Tech Provider and onboard them with embedded signup — a larger project with its own Meta review.

## Cost and rules to know

- Charged **per delivered template message**. In India, utility messages are a fraction of a rupee each and marketing messages cost several times more; Meta revises the rates, so check the current rate card in WhatsApp Manager before pricing your plans.
- Replies you send within 24 hours of a member messaging you are free-form and not charged as templates. The app does not have an inbox for replies yet.
- New numbers start with a daily limit on how many different people you can message; it rises automatically as you send good-quality messages.
- The template wording must match the table above exactly (same number of {{n}} placeholders in the same order), or Meta rejects the message.
