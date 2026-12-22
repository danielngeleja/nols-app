# AWS and environment configuration checklist

Everything the API needs configured for the current production build, including
the Security Centre additions. Work top to bottom. Tick each item as you set it.

The fastest way to see what is still missing is the script, which reads the live
environment and reports each item as OK, MISSING, WEAK or REVIEW without ever
printing a secret value:

```
node scripts/aws-config-check.mjs
```

Run it from `apps/api`, on the Elastic Beanstalk instance (SSH in first so EB's
environment is present), or against a file with `node scripts/aws-config-check.mjs path/to/.env`.
It exits non-zero when a production-required secret is missing, so it doubles as
a release pre-check. The app's own live view is Security Centre, Posture and
Audit integrity (admin plus passkey).

## 1. AWS resources (create or confirm in the console)

These are not environment variables. They are the AWS pieces the variables point at.

- [ ] **S3 bucket for the audit anchor.** A dedicated bucket with Object Lock in
  COMPLIANCE mode, so the hourly outside anchor cannot be deleted or rewritten,
  even by an account owner. This is the new backbone of tamper-evident audit.
- [ ] **IAM user or role** with keys for the region (eu-north-1), scoped to the
  anchor bucket (PutObject plus object retention), the media and source-map
  buckets, the sales-contract bucket, and the contract KMS key.
- [ ] **CloudTrail on, plus an EventBridge rule** that posts to
  `POST /webhooks/security/aws` with header `x-nolsaf-feed-key`. This is the AWS
  door feed; it powers R18 (cloud control change).
- [ ] **Stable egress IP (NAT Gateway or Elastic IP) allowlisted with AzamPay**
  for disbursement. The previously allowlisted address is gone, so payouts stay
  blocked until a current egress IP is registered with AzamPay.
- [ ] **SES or Resend** able to send from the security and anchor sender
  addresses (daily anchor proof email, security alerts).
- [ ] **GitHub repository webhook** to `POST /webhooks/security/github` with the
  shared secret (the GitHub door feed).
- [ ] Media and source-map S3 buckets (if not Cloudinary-only), and the
  sales-contract bucket with its KMS key.

## 2. Core secrets (the app refuses to boot in production without these)

- [ ] `JWT_SECRET` (random, 32+ chars) signs every session
- [ ] `ENCRYPTION_KEY` (32+) application encryption key
- [ ] `DATABASE_URL` the mysql:// connection string
- [ ] `INTERNAL_PROXY_SECRET` (32+) must match the web app; signs the real client IP
- [ ] `PUBLIC_LINK_TOKEN_SECRET` (32+) separate from JWT_SECRET; signs public links
- [ ] `WEB_ORIGIN`, `APP_ORIGIN` (https) and `CORS_ORIGIN` (comma-separated https)

## 3. Payments

- [ ] `AZAMPAY_CLIENT_ID`, `AZAMPAY_CLIENT_SECRET`, `AZAMPAY_WEBHOOK_SECRET`, `AZAMPAY_CARD_RETURN_URL`
- [ ] `AZAMPAY_WEBHOOK_ALLOWED_IPS` AzamPay source IPs for the collection webhook
- [ ] `AZAMPAY_DISBURSE_CALLBACK_SECRET` (24+) or `AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS`
- [ ] `AZAMPAY_WEBHOOK_ENFORCE_TIMESTAMP=true` rejects replayed webhooks older than 5 minutes

## 4. Uploads and media (Cloudinary)

- [ ] `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## 5. Redis

Backs the security store, heartbeats, finance grants, rate limits and sockets.

- [ ] `REDIS_URL` managed Redis or ElastiCache; required before strict mode
- [ ] `REDIS_CA_CERT_PATH` only if Redis uses a private CA for TLS

## 6. Security Centre, audit anchor

- [ ] `AUDIT_ANCHOR_S3_BUCKET` the Object Lock bucket from section 1
- [ ] `AUDIT_ANCHOR_S3_REGION` defaults to `AWS_REGION`
- [ ] `AUDIT_ANCHOR_EMAIL` receives the daily anchor proof email
- [ ] `AUDIT_ANCHOR_RETAIN_DAYS` optional; has a safe default

## 7. Security Centre, external door feeds

- [ ] `SECURITY_FEED_AWS_KEY` (32+) shared key for the CloudTrail feed endpoint
- [ ] `SECURITY_FEED_GITHUB_SECRET` (20+) HMAC for the GitHub webhook feed

## 8. Security Centre, alerts and detection

- [ ] `SECURITY_ALERT_EMAIL` where alerts go (watched by the env fingerprint)
- [ ] `EMAIL_FROM_SECURITY` sender for security mail, e.g. security@nolsaf.com
- [ ] `SECURITY_TRIPWIRE_KEY` (32+) keys the decoy tokens (else falls back to JWT_SECRET)
- [ ] `PRIVILEGED_ADMIN_IDS` at least two admin ids held to passkey-only sign-in
- [ ] `PAYOUT_DUAL_CONTROL_LIMITS` e.g. TZS:5000000; large payouts need a second releaser
- [ ] `OWNER_MFA_POLICY_START` ISO date paid owners must have strong sign-in

## 9. Hardening switches (turn on in this order, once the script and Posture are clean)

- [ ] `FINANCE_GRANT_REQUIRE_REDIS=true`
- [ ] `SECURITY_STORE_MODE=strict` after about 7 days of healthy Redis
- [ ] `OWNER_MFA_POLICY_REQUIRED=true` after the owner MFA start date
- [ ] `SECURITY_BOOT_GUARD=enforce` last; it refuses to start on any critical finding

## 10. Must stay off in production

- [ ] `DRIVER_APP_ONLY_LOGIN` (broke web sign-in before)
- [ ] `ALLOW_DEV_PAYMENTS`
- [ ] `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` (MITM risk on the DB connection)
- [ ] `ALLOW_MANUAL_AGENT_CREATION`
- [ ] `PAYROLL_ALLOW_SELF_APPROVAL`
- [ ] `MAINTENANCE_MODE` (operational; off unless you are in a maintenance window)
