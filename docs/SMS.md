# SMS setup

**Status (2 December 2026):** the app side is built and tested with a stand-in sender. It has **never sent a real SMS**: that needs the DLT registration and AWS sender ID below. SMS is the channel to use until a WhatsApp API number is available; both can run side by side later.

Sending goes through **AWS End User Messaging (SMS)**, in the Mumbai region (`ap-south-1`). AWS only uses Indian local routes, with your own sender ID, from Mumbai or Hyderabad.

## What is needed

In India every business SMS must match a template registered with TRAI on a **DLT portal**. This registration is yours to do: it needs company documents and takes a few days.

| # | What | Where it comes from |
|---|---|---|
| 1 | **DLT entity ID** (Principal Entity ID) | Register the company on a DLT portal (AWS's guide uses Vilpower, Vi's portal). Needs PAN, TAN, GSTIN, CIN and a letter of authorisation. |
| 2 | **Sender ID (header)** | 3–6 letters, e.g. `BDYBLD`. Register it on the DLT portal as a header for transactional / service messages. |
| 3 | **Telemarketer chain IDs** | On the DLT portal, create the telemarketer chains AWS asks for (Route Ledger, Karix, Sinch, Infobip — the AWS form lists the current ones). |
| 4 | **Five DLT template IDs** | Register the five texts below as **Service Implicit** content templates under the sender ID. |
| 5 | **AWS sender ID registration** | AWS console → End User Messaging → SMS → Registrations → Create registration (India sender ID), region **Mumbai**. Enter items 1–3 and the company details. |

AWS's own walk-through: <https://docs.aws.amazon.com/sms-voice/latest/userguide/registrations-sms-senderid-india.html>

## The five templates

Register each text **exactly** as shown; `{#var#}` is DLT's placeholder. The Platform console → Settings → SMS card shows the same texts for copying. A variable holds at most 30 characters, so the app shortens longer names, and it writes amounts as `Rs 1,000` so messages stay in the plain 160-character encoding.

| Name | Text to register |
|---|---|
| `payment_reminder` | Hi {#var#}, {#var#} is due for {#var#} on {#var#}. Please pay at the front desk or in the member app. - Bodybuilder |
| `payment_overdue` | Hi {#var#}, your payment of {#var#} for {#var#} was due on {#var#} and is now overdue. Please pay at the front desk or in the member app. - Bodybuilder |
| `payment_received` | Hi {#var#}, we have received your payment of {#var#} at {#var#}. Your receipt number is {#var#}. Thank you. - Bodybuilder |
| `membership_expiring` | Hi {#var#}, your membership at {#var#} ends on {#var#}. Please renew at the front desk or in the member app. - Bodybuilder |
| `welcome_member` | Welcome to {#var#}, {#var#}! Your membership account has been created. See you at the gym. - Bodybuilder |

The closing name comes from `SMS_SIGNATURE` (default `Bodybuilder`). If you change it, register the texts with the new name. If the DLT portal makes you change any wording, tell me and I change the app to match — the two must be identical or carriers drop the message.

## Switching it on

Set these on the server (locally: the `.env` file; on AWS: the task environment), then restart.

| Setting | Value |
|---|---|
| `SMS_SENDER_ID` | item 2, e.g. `BDYBLD` |
| `SMS_DLT_ENTITY_ID` | item 1 |
| `SMS_DLT_TEMPLATE_PAYMENT_REMINDER` | DLT template ID |
| `SMS_DLT_TEMPLATE_PAYMENT_OVERDUE` | DLT template ID |
| `SMS_DLT_TEMPLATE_PAYMENT_RECEIVED` | DLT template ID |
| `SMS_DLT_TEMPLATE_MEMBERSHIP_EXPIRING` | DLT template ID |
| `SMS_DLT_TEMPLATE_WELCOME_MEMBER` | DLT template ID |
| `SMS_AWS_REGION` | optional, default `ap-south-1` |
| `SMS_CONFIGURATION_SET` | optional, an AWS configuration set for delivery events |

None of these is a secret. **AWS access** is separate: on AWS the server's own role is used, with permission for `sms-voice:SendTextMessage` — no keys in the app. To send from your own computer before deployment, sign in with the AWS CLI (`aws login`) or put an access key in `.env` yourself; never paste keys into chat.

Then:

1. Platform admin → **Settings** → the SMS card should say **Connected** and show which templates have an ID. Send a test SMS to your own phone.
2. A new AWS account starts in the **SMS sandbox** (verified numbers only, low spend limit). In the End User Messaging console, request production access and a higher monthly spend limit.
3. Platform console → Plans: "SMS reminders" is on for Professional and Premium. Switch it per plan as you like.

## How the app uses it

- **What is sent:** welcome, new invoice / payment due, payment overdue, payment received, membership ending. Announcements and campaigns are not sent by SMS (they would need promotional templates and DND checks).
- **To whom:** only members with the SMS consent tick (member form, or the member's own profile), a usable mobile number, in a gym whose plan includes SMS. Ten-digit numbers are treated as Indian.
- **Consent:** who recorded it and when is in the audit log. Only messages created after consent are sent. It is switched off from the member's profile or by staff; sender-ID SMS in India is one-way, so there is no STOP reply.
- **Templates:** a message whose template has no DLT ID is not attempted; once the ID is added, messages from the last three days still go out.
- **Reliability:** each notification is sent at most once; failures keep AWS's reason and are retried on the hourly run, up to three attempts. "Sent" means AWS accepted it. Delivery receipts from the carrier are not read back yet.
- **WhatsApp and SMS together:** they are independent. A member who ticked both gets both.

## Cost

AWS charges per message part sent to India, plus carrier fees; the DLT portal has its own registration fee. Check the current India rate on <https://aws.amazon.com/end-user-messaging/pricing/> before pricing your plans.
