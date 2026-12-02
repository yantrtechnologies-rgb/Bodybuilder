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

1. **Email through SES** — not done yet, by your choice. It is one function to change: `sendEmail()` in `server/src/mail.js` currently calls Resend; the SES version uses the AWS SDK (`@aws-sdk/client-sesv2`) with the container's IAM role, so no keys. You will need a verified sending domain and to ask AWS to move the SES account out of its sandbox.
2. **Images** — logos and profile photos are small (resized in the browser) and are stored in the database today. That is fine for a pilot. For scale, move them to S3 behind CloudFront; the image fields then hold a URL instead of the picture. This touches the two upload handlers only.
3. **Database row security** — tenant isolation is enforced in the application and covered by tests. On RDS, add PostgreSQL row-level security as a second line of defence before holding real customer data.
4. **Backups** — switch on RDS automated backups (point-in-time recovery) and rehearse one restore. Left out for now at your request.

## Suggested first deployment (pilot)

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
