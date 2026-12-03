# Running Bodybuilder on AWS

The app was written so that moving to AWS is configuration, not a rewrite. This page says what maps to what, and what is still left to do on the day.

## What is already AWS-ready in the code

| Concern | How the code handles it | AWS service |
|---|---|---|
| Packaging | `Dockerfile` builds one container: API + built web app, health check at `/api/health` | App Runner, or ECS on Fargate, behind a load balancer |
| Database | Plain PostgreSQL. Set `DATABASE_URL` and the same code talks to a real server; the schema creates and upgrades itself on start | RDS for PostgreSQL (or Aurora PostgreSQL) |
| Configuration | Everything comes from environment variables (`.env.example` lists them). No config files, no secrets in code | Secrets Manager / SSM Parameter Store, injected into the container |
| More than one instance | Sessions are signed tokens (nothing held in server memory). Rate limiting and the hourly job lock live in the database, so several containers can run side by side | Auto scaling on App Runner / ECS |
| Background jobs | Renewals, reminders and email delivery run hourly inside the app; a database lease makes sure only one instance does each run | Nothing extra. Can move to EventBridge Scheduler later if wanted |
| Email | All sending goes through one function in `server/src/mail.js` | Amazon SES — see below |
| Logs | Written to standard output, one line per event | CloudWatch Logs (automatic on App Runner / ECS) |
| HTTPS, proxies | The app trusts the load balancer's forwarded headers | ACM certificate on the load balancer |
| Mobile app | Bearer-token API, `CORS_ORIGINS` setting for the packaged app's origin | — |

## What changes on the day (small, known pieces)

1. **Email through SES** — done on 3 Dec 2026. `sendEmail()` in `server/src/mail.js` uses the AWS SDK (`@aws-sdk/client-sesv2`) with the server's IAM role, so no keys. `xolnet.in` is the sending domain in SES (Sydney), verified by three DKIM records in MilesWeb DNS; the sender is the `EMAIL_FROM` setting. Until AWS moves the SES account out of its sandbox, mail only reaches verified addresses.
2. **Images** — logos and profile photos are small (resized in the browser) and are stored in the database today. That is fine for a pilot. For scale, move them to S3 behind CloudFront; the image fields then hold a URL instead of the picture. This touches the two upload handlers only.
3. **Database row security** — tenant isolation is enforced in the application and covered by tests. On RDS, add PostgreSQL row-level security as a second line of defence before holding real customer data.
4. **Backups** — switch on RDS automated backups (point-in-time recovery) and rehearse one restore. Left out for now at your request.

## Pilot on the AWS free plan (chosen, December 2026)

**Deployed 3 December 2026** as stack `bodybuilder` in **Sydney (`ap-southeast-2`)**, public address `52.65.228.253`, in a new AWS account separate from other apps (CLI profile `bodybuilder`). The account is AWS’s simplified "project" type and is locked to Sydney; Mumbai is blocked by policy. Consequences: slightly slower pages from India, and Indian SMS with a sender ID (Mumbai or Hyderabad only) cannot be sent from this account until it is moved or advanced features are activated. The free plan runs to 3 June 2027.

A new AWS account on the **free plan** gets USD 100 in credits (up to 200 with the sign-up activities) and is never charged. It ends after **six months or when the credits run out**, whichever is first; the account then closes unless it is upgraded to the paid plan within 90 days. App Runner plus RDS would use the credits up in about two months, so the pilot runs on **one small server** instead:

| Piece | What |
|---|---|
| Server | One EC2 `t4g.small` (2 GB), 20 GB encrypted disk, fixed public address |
| App | Built from this GitHub repository on the server, run by systemd, restarted if it stops |
| Database | PostgreSQL 16 on the same server, reachable only from the server itself |
| HTTPS | Caddy, which gets and renews a free certificate for `bodybuilder.xolnet.in` |
| Secrets | Generated on the server at first start; encrypted copies in Parameter Store under `/bodybuilder/` |
| Access | No SSH port. Session Manager only. Ports 80 and 443 open |
| SMS | The server role may send through AWS End User Messaging, so no keys are needed |

Rough cost against the credits: about USD 14 a month (estimate, not checked against a bill), so USD 100 lasts the six months.

Everything is in one template: `infra/aws/bodybuilder.yaml`.

1. Create the new AWS account (free plan, separate from other apps) and sign the CLI in to it as profile `bodybuilder`.
2. Deploy:
   ```
   aws cloudformation deploy --profile bodybuilder --region ap-southeast-2 --stack-name bodybuilder --template-file infra/aws/bodybuilder.yaml --capabilities CAPABILITY_IAM --parameter-overrides AdminEmail=you@yourcompany.com
   ```
3. Read the `PublicIp` output and add a DNS **A record** `bodybuilder` → that address where `xolnet.in` is managed (its name servers are at mydnsvault.com, not AWS). No transfer of the domain is needed.
4. A few minutes after the record is live, open https://bodybuilder.xolnet.in. The first admin password is in Systems Manager → Parameter Store → `/bodybuilder/admin-password`; change it after signing in.
5. To release a new version: push to GitHub, then run `/usr/local/bin/bodybuilder-update` on the server (Session Manager or Run Command).

Limits of this layout, accepted for a pilot: one server means a short outage during updates or if the server fails; the database lives on the server disk (backed up nightly, see below); moving to RDS and App Runner later is a database dump and restore plus the settings below.

## Backups (set up 3 December 2026)

- **What:** a full database dump every night at 02:00 India time, checked for readability, copied to a private, encrypted S3 bucket (stack output `BackupBucket`, folder `db/`). The last three are also kept on the server in `/var/backups/bodybuilder`.
- **Kept for:** 35 days, then removed automatically. So up to one day of data can be lost if the server disk fails.
- **Schedule:** Systems Manager → State Manager → `bodybuilder-nightly-backup`, which runs `infra/aws/backup.sh`. Its run history shows whether each night succeeded. Nothing alerts you if a night fails; look there now and then.
- **Rehearsed:** on 3 December 2026 the first backup was restored into a scratch database with `infra/aws/restore-test.sh` and matched the live row counts. Run it again after big changes: `bash /opt/bodybuilder/app/infra/aws/restore-test.sh <bucket> ap-southeast-2` (it never touches the live database).
- **Real restore:** stop the app (`systemctl stop bodybuilder`), download the chosen dump from the bucket, `pg_restore --clean --if-exists --no-owner --role=bodybuilder -d bodybuilder <file>` as the postgres user, start the app. The `AUTH_SECRET` in Parameter Store must be the one in use when the backup was taken, or saved payment-gateway secrets cannot be read.
- **Not covered:** the server itself (rebuilt from the template) and the secrets (already in Parameter Store). The bucket is kept even if the stack is deleted.

## Server settings (payment keys, WhatsApp token, DLT IDs)

Optional settings are not typed on the server. They live in Parameter Store and are copied across by `infra/aws/sync-settings.sh`.

1. AWS console (Sydney) → **Systems Manager → Parameter Store → Create parameter**.
   - Name: `/bodybuilder/env/` followed by the setting's name, e.g. `/bodybuilder/env/PLATFORM_RZP_KEY_ID`
   - Type: **SecureString** (default key). Value: the setting.
2. Apply them (also restarts the app, a few seconds):

   ```
   aws ssm send-command --profile bodybuilder --instance-ids <InstanceId> --document-name AWS-RunShellScript --parameters 'commands=["bash /opt/bodybuilder/app/infra/aws/sync-settings.sh ap-southeast-2"]'
   ```

To change a setting, edit the parameter and run the command again; to remove one, delete the parameter and run it again. The database address, sign-in secret and port cannot be changed this way.

## Later, on the paid plan

- **App Runner** service from the container image in ECR — 1 vCPU / 2 GB, minimum 1 instance.
- **RDS PostgreSQL** `db.t4g.micro`, 20 GB gp3, automated backups on, not publicly reachable; App Runner reaches it through a VPC connector.
- **Secrets Manager** for `DATABASE_URL`, `AUTH_SECRET`, `ADMIN_PASSWORD`.
- **Route 53 + ACM** for your domain.

Environment for the container:

```
NODE_ENV=production
PORT=8080
DATABASE_URL=postgres://USER:PASSWORD@your-db.xxxx.ap-south-1.rds.amazonaws.com:5432/bodybuilder?sslmode=require
AUTH_SECRET=<64 random hex characters — never change it afterwards>
ADMIN_EMAIL=you@yourcompany.com
ADMIN_PASSWORD=<10+ characters, used once to create the platform admin>
SEED_DEMO=false
```

When you grow past one instance, the same image moves to ECS on Fargate behind an Application Load Balancer with no code change.

## Not verified

- The Docker image has not been built on this machine (Docker is not installed here). The Dockerfile is standard, but treat the first build as a test.
- The app has only been run against the embedded PostgreSQL engine, not a real PostgreSQL server. Both speak the same SQL and the queries avoid engine-specific features, but the first run against RDS should be followed by the test suite pointed at a scratch database.
