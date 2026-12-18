# Phase 1 security rollout

This release uses the existing user, passkey, session, AdminOtp and audit tables. It does not require a database migration. Do not use live money or real customer accounts for acceptance tests.

## Deploy with the new settings unset first

Use the same configuration on API replicas and payout workers. Review existing OWNER_MFA_POLICY_START values before restarting. The API now rejects malformed dates and invalid policy settings. Keep the existing DISBURSEMENT_REQUIRE_TWO_PERSON policy.

An administrator password change signs out all sessions. The new finance grant key is bound to the verified account and session. Existing grants may require one new OTP. A paid owner who signs in with a backup code must sign in again with a passkey or authenticator before a protected payout action when the owner policy applies. Ordinary non-privileged admin sign-in still supports TOTP.

## Readiness and privileged administrators

1. Register at least two distinct passkeys per intended administrator before enabling enforcement. Keep the backup on a separate device and test both. Credential counts alone cannot prove the keys are on separate devices.
2. Confirm at least two independent active admins can sign in, have verified email addresses, and can reach the configured HTTPS WEB_ORIGIN or APP_ORIGIN. Keep an authorized deployment operator available for rollback.
3. Sign in with a passkey and call GET /admin/2fa/readiness on the API within five minutes. Check the admin IDs, backupReady values and aggregate enrollment counts for owners with paid disbursements. No secret material is returned. After activation this endpoint is restricted to listed administrators.
4. Set PRIVILEGED_ADMIN_IDS to a comma-separated list of those numeric IDs. The API rejects a single distinct ID. It cannot validate access to physical authenticators. Existing privileged TOTP sessions lose API and socket access. Sign in again with a passkey. Changes to privileged passkeys and passwords require a passkey sign-in less than five minutes old. Add a replacement before removing a key. These changes revoke sessions.
5. To test recovery, independently verify the other administrator's identity through a trusted channel. A different listed admin signed in with a passkey within five minutes can POST /admin/2fa/recovery/<target-id>/approve with JSON {"identityVerified":true}. This is an API operation. Delivery goes only to the target's verified address. The link lasts ten minutes, is single use, and a new link supersedes the old one. A successful reset revokes existing sessions. Public admin reset requests remain barred. This process does not remove MFA or replace lost passkeys.
6. Confirm the approval and reset in the audit log. Verify self-approval, an expired link, a previous link and reuse all fail. Use the backup key for a lost device. If all keys are lost, escalate for independent identity verification and supervised restoration. Password recovery alone cannot restore key access.

## Owners

Set OWNER_MFA_POLICY_START to an agreed ISO date with time zone. The existing 14-day grace period for sign-in runs from the later of the start and first payout. Money actions already require a strong session once the policy applies. Set OWNER_MFA_POLICY_REQUIRED=true only after the start date. This requires an active policy at startup. Check both a newly paid owner and an enrolled owner. Confirm backup-code sign-in is audited, normal access works and payout changes require a strong sign-in.

## Payments

1. Confirm shared Redis and its availability monitoring before setting FINANCE_GRANT_REQUIRE_REDIS=true. Verify a grant on a second API instance and verify a different session cannot reuse it. Strict mode refuses local fallback. Test an outage in staging.
2. Obtain approved thresholds from finance. PAYOUT_DUAL_CONTROL_LIMITS takes comma-separated uppercase ISO currency codes and positive major-unit amounts with at most two decimal places, such as TZS:1000000,USD:500.00. Those are examples only. Leave unset until limits are agreed. Once configured, unlisted currencies require independent approval too.
3. Reconcile pending automatic payouts and drafts before changing thresholds. An existing automatic draft at or above the threshold will wait for review. Do not resubmit it. Use the existing finance reconciliation process. Confirm two independent finance operators are available.
4. Verify values below, equal to and above each threshold in staging. At or above the limit, the person releasing a manual batch must be independent of the person who formed it and every member approver. The releaser completes the existing batch-bound passkey or code challenge. Confirm the audit entry contains the verification method and fingerprint. Test a changed batch and repeated confirmation. Confirm automatic payouts above the limit require manual review.
5. These limits cover individual payouts and batch totals. Existing daily caps remain separate. Verify existing lower-value workflows, including the global two-person switch.

## Rollback and acceptance

If an issue occurs, pause affected releases, reconcile pending transactions and restore the prior settings consistently across replicas and workers. Do not remove a control to complete a pending transaction. Redeploy the previous application version if necessary. Revoked sessions and spent codes stay revoked. Reauthenticate after rollback.

Before production activation, exercise real WebAuthn devices, email delivery, Redis replication, disposable MySQL integration tests and sandbox payment callbacks. Confirm monitoring and audit delivery. No production settings or business thresholds are selected by this change.
