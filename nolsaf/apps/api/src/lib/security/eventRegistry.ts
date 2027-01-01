// Security event registry: gives security meaning to AuditLog actions.
//
// AuditLog stays the single source of events. This registry says which
// actions are security events, what they are about, and how serious one
// occurrence is on its own. Detection rules (S2) and the Security Centre read
// events through this map.
//
// eventRegistry.test.ts scans the API source: any audit action whose name
// looks security-relevant must be listed here or in NOT_SECURITY_EVENTS with
// a reason. A new security action cannot ship unclassified.

export type SecurityCategory =
  | "AUTH" // sign-in and sign-out, login protection
  | "OTP" // one-time code sent, used, failed
  | "MFA" // second factor setup, use, failure
  | "CREDENTIAL_CHANGE" // password, passkey, email, phone
  | "PRIVILEGED" // admin role, recovery, finance roles
  | "SESSION" // revocation
  | "IMPERSONATION"
  | "MONEY_DESTINATION" // where money goes, and integrity checks on it
  | "DATA_ACCESS" // exports, prints, sensitive views
  | "ACCOUNT_STATUS" // suspend, unsuspend
  | "INTEGRATION_SECRET" // third-party credentials
  | "PLATFORM" // the security system itself
  | "EXTERNAL"; // doors outside the app: AWS, GitHub

/** Severity of one occurrence on its own. Rules raise severity by pattern. */
export type EventWeight = "info" | "notice" | "warning";

/** Who or what the event is about, for correlating events into incidents. */
export type SubjectKind = "user" | "admin" | "destination" | "integration" | "instance";

export type SecurityEventDef = {
  category: SecurityCategory;
  weight: EventWeight;
  subject: SubjectKind;
};

const ev = (category: SecurityCategory, weight: EventWeight, subject: SubjectKind = "user"): SecurityEventDef => ({
  category,
  weight,
  subject,
});

export const SECURITY_EVENTS: Record<string, SecurityEventDef> = {
  // AUTH
  USER_LOGIN: ev("AUTH", "info"),
  USER_LOGOUT: ev("AUTH", "info"),
  ACCOUNT_SIGNED_UP: ev("AUTH", "info"),
  CHECKOUT_STARTED: ev("AUTH", "info"),
  LOGIN_ACCOUNT_LOCKED: ev("AUTH", "warning"),
  LOGIN_RATE_LIMITED: ev("AUTH", "notice"),

  // OTP
  NO4P_OTP_SENT: ev("OTP", "info"),
  NO4P_OTP_SEND_FAILED: ev("OTP", "notice"),
  NO4P_OTP_USED: ev("OTP", "info"),
  NO4P_OTP_VERIFY_FAILED: ev("OTP", "notice"),
  USER_2FA_SMS_SENT: ev("OTP", "info"),
  ADMIN_OTP_SENT: ev("OTP", "info", "admin"),
  ADMIN_OTP_VERIFIED: ev("OTP", "info", "admin"),
  ADMIN_OTP_VERIFY_FAILED: ev("OTP", "notice", "admin"),
  ADMIN_OTP_LOCKED: ev("OTP", "warning", "admin"),
  OWNER_WITHDRAWAL_OTP_UNLOCKED: ev("OTP", "warning"),

  // MFA
  ADMIN_MFA_CHALLENGE_STARTED: ev("MFA", "info", "admin"),
  ADMIN_MFA_VERIFIED: ev("MFA", "info", "admin"),
  USER_2FA_ENABLED: ev("MFA", "notice"),
  USER_2FA_DISABLED: ev("MFA", "warning"),
  USER_2FA_CODES_REGEN: ev("MFA", "notice"),
  RESET_2FA: ev("MFA", "warning"),
  OWNER_BACKUP_CODE_USED: ev("MFA", "notice"),

  // CREDENTIAL_CHANGE
  USER_PASSWORD_CHANGE: ev("CREDENTIAL_CHANGE", "notice"),
  USER_PASSWORD_CHANGE_FAILED: ev("CREDENTIAL_CHANGE", "notice"),
  ACCOUNT_PASSWORD_RESET: ev("CREDENTIAL_CHANGE", "notice"),
  ACCOUNT_PASSWORD_CREATED: ev("CREDENTIAL_CHANGE", "info"),
  ADMIN_PASSKEY_ADDED: ev("CREDENTIAL_CHANGE", "warning", "admin"),
  ADMIN_PASSKEY_REMOVED: ev("CREDENTIAL_CHANGE", "warning", "admin"),
  EMAIL_CHANGED: ev("CREDENTIAL_CHANGE", "notice"),
  ADMIN_EMAIL_CHANGE_SEND: ev("CREDENTIAL_CHANGE", "notice", "admin"),
  ADMIN_EMAIL_CHANGED: ev("CREDENTIAL_CHANGE", "warning", "admin"),
  CONTACT_CHANGE_REQUESTED: ev("CREDENTIAL_CHANGE", "info"),
  CONTACT_CHANGE_AUTHORIZED: ev("CREDENTIAL_CHANGE", "notice"),
  CONTACT_CHANGED: ev("CREDENTIAL_CHANGE", "notice"),

  // PRIVILEGED
  PROPERTY_LOCATION_UNLOCKED: ev("PRIVILEGED", "notice", "admin"),
  ADMIN_RECOVERY_APPROVED: ev("PRIVILEGED", "warning", "admin"),
  ADMIN_USER_PROMOTED_TO_ADMIN: ev("PRIVILEGED", "warning", "admin"),
  ADMIN_USER_DEMOTED_FROM_ADMIN: ev("PRIVILEGED", "notice", "admin"),
  NRMS_FINANCE_ROLE_CHANGE: ev("PRIVILEGED", "notice"),
  NRMS_STAFF_REVOKE: ev("PRIVILEGED", "info"),
  SALES_PARTNER_PROMOTE: ev("PRIVILEGED", "notice"),

  // SESSION
  SESSION_MOVED: ev("SESSION", "warning", "admin"),
  USER_SESSION_REVOKE: ev("SESSION", "info"),
  USER_SESSION_REVOKE_OTHERS: ev("SESSION", "notice"),
  SIGN_IN_ALERT_SESSION_REVOKED: ev("SESSION", "warning"),

  // IMPERSONATION
  IMPERSONATE_ISSUE: ev("IMPERSONATION", "notice", "admin"),
  IMPERSONATE_END: ev("IMPERSONATION", "info", "admin"),
  AGENT_IMPERSONATE_ISSUE: ev("IMPERSONATION", "notice", "admin"),
  OWNER_IMPERSONATE_ISSUE: ev("IMPERSONATION", "notice", "admin"),

  // MONEY_DESTINATION
  USER_PAYOUT_DESTINATION_VERIFIED: ev("MONEY_DESTINATION", "notice", "destination"),
  USER_PAYOUT_DESTINATION_LOOKED_UP: ev("MONEY_DESTINATION", "info", "destination"),
  USER_PAYOUT_LOOKUP_MISMATCH: ev("MONEY_DESTINATION", "warning", "destination"),
  EMPLOYEE_PAY_ACCOUNT_CHANGED: ev("MONEY_DESTINATION", "warning", "destination"),
  EMPLOYEE_PAY_ACCOUNT_CONFIRMED: ev("MONEY_DESTINATION", "notice", "destination"),
  DISBURSEMENT_BATCH_INTEGRITY_MISMATCH: ev("MONEY_DESTINATION", "warning", "destination"),
  DISBURSEMENT_SECURITY_REVIEW_FLAGGED: ev("MONEY_DESTINATION", "warning", "destination"),
  DISBURSEMENT_SECURITY_REVIEW_CLEARED: ev("MONEY_DESTINATION", "notice", "admin"),

  // DATA_ACCESS
  USER_DATA_EXPORT: ev("DATA_ACCESS", "notice"),
  USER_DATA_EXPORT_REQUESTED: ev("DATA_ACCESS", "info"),
  USER_DATA_EXPORT_VERIFIED: ev("DATA_ACCESS", "info"),
  PAYMENTS_CSV_EXPORT: ev("DATA_ACCESS", "notice", "admin"),
  OWNERS_CSV_EXPORT: ev("DATA_ACCESS", "notice", "admin"),
  PAYMENT_DEALT_WITH: ev("DATA_ACCESS", "notice", "admin"),
  REPORT_PRINT: ev("DATA_ACCESS", "info", "admin"),
  OWNER_PAYOUT_RECORD_EXPORTED: ev("DATA_ACCESS", "notice", "admin"),
  DISBURSEMENT_REPORT_EXPORTED: ev("DATA_ACCESS", "notice", "admin"),
  DISBURSEMENT_ACCOUNT_NUMBER_VIEWED: ev("DATA_ACCESS", "notice", "admin"),
  NRMS_DISPUTE_EXPORT: ev("DATA_ACCESS", "info"),
  AUDIT_LOG_ACCESSED: ev("DATA_ACCESS", "info", "admin"),
  AUDIT_LOG_EXPORTED: ev("DATA_ACCESS", "notice", "admin"),
  NEWSLETTER_EXPORTED: ev("DATA_ACCESS", "notice", "admin"),
  COMPANY_PACK_PRINTED: ev("DATA_ACCESS", "info", "admin"),
  DOCUMENT_VIEWED: ev("DATA_ACCESS", "info", "admin"),
  LONG_STAY_TENANT_ID_VIEW: ev("DATA_ACCESS", "info", "admin"),
  LONG_STAY_TENANCY_VIEW: ev("DATA_ACCESS", "info", "admin"),
  LONG_STAY_INSPECTION_PHOTO_VIEW: ev("DATA_ACCESS", "info", "admin"),
  SALES_CONTRACT_VIEW: ev("DATA_ACCESS", "info"),

  // ACCOUNT_STATUS
  SUSPEND_USER: ev("ACCOUNT_STATUS", "notice"),
  UNSUSPEND_USER: ev("ACCOUNT_STATUS", "notice"),
  SUSPEND_OWNER: ev("ACCOUNT_STATUS", "notice"),
  UNSUSPEND_OWNER: ev("ACCOUNT_STATUS", "notice"),
  SUSPEND_DRIVER: ev("ACCOUNT_STATUS", "notice"),
  UNSUSPEND_DRIVER: ev("ACCOUNT_STATUS", "notice"),
  AGENT_SUSPEND: ev("ACCOUNT_STATUS", "notice"),
  AGENT_SUSPENDED: ev("ACCOUNT_STATUS", "notice"),
  SALES_PARTNER_SUSPEND: ev("ACCOUNT_STATUS", "notice"),
  SALES_AGENCY_SUSPEND: ev("ACCOUNT_STATUS", "notice"),

  // INTEGRATION_SECRET
  NRMS_CHANNEL_CREDENTIAL_ROTATE: ev("INTEGRATION_SECRET", "notice", "integration"),
  NRMS_CHANNEL_CREDENTIALS_REVOKE: ev("INTEGRATION_SECRET", "notice", "integration"),
  NRMS_FISCAL_CREDENTIAL_STAGED: ev("INTEGRATION_SECRET", "notice", "integration"),
  NRMS_FISCAL_CREDENTIAL_VALIDATION_FAILED: ev("INTEGRATION_SECRET", "notice", "integration"),
  NRMS_FISCAL_CREDENTIALS_REVOKED: ev("INTEGRATION_SECRET", "notice", "integration"),
  NRMS_ICAL_EXPORT_ROTATED: ev("INTEGRATION_SECRET", "info", "integration"),

  // PLATFORM
  SECURITY_STORE_FALLBACK: ev("PLATFORM", "warning", "instance"),
  SECURITY_ENV_FINGERPRINT: ev("PLATFORM", "notice", "instance"),

  // The Security Centre's own actions (every one audited before it runs)
  SECURITY_INCIDENT_ACKNOWLEDGED: ev("PLATFORM", "info", "admin"),
  SECURITY_INCIDENT_ESCALATED: ev("PLATFORM", "info", "admin"),
  SECURITY_INCIDENT_NOTE: ev("PLATFORM", "info", "admin"),
  SECURITY_INCIDENT_RESOLVED: ev("PLATFORM", "info", "admin"),
  SECURITY_EVIDENCE_VIEW: ev("DATA_ACCESS", "info", "admin"),
  SECURITY_ACCOUNT_UNLOCKED: ev("PLATFORM", "notice"),
  SECURITY_SESSIONS_REVOKED: ev("SESSION", "notice"),
  SECURITY_SESSION_REVOKED: ev("SESSION", "notice"),
  SECURITY_IP_BLOCKED: ev("PLATFORM", "notice", "admin"),
  SECURITY_IP_UNBLOCKED: ev("PLATFORM", "notice", "admin"),
  SECURITY_SMS_PAUSED: ev("PLATFORM", "notice", "admin"),
  SECURITY_SMS_RESUMED: ev("PLATFORM", "notice", "admin"),
  SECURITY_RULE_CHANGED: ev("PLATFORM", "warning", "admin"),
  SECURITY_TRIPWIRE_ADDED: ev("PLATFORM", "notice", "admin"),
  SECURITY_TRIPWIRE_DISABLED: ev("PLATFORM", "warning", "admin"),
  SECURITY_PASSWORD_RESET_FORCED: ev("CREDENTIAL_CHANGE", "warning"),
  SECURITY_PASSWORD_RESET_CANCELLED: ev("CREDENTIAL_CHANGE", "notice"),
  SECURITY_STEP_UP_CLEARED: ev("AUTH", "notice"),
  SECURITY_MFA_RESET: ev("MFA", "warning"),
  SECURITY_PAYOUTS_HELD: ev("MONEY_DESTINATION", "warning"),
  SECURITY_PAYOUTS_RELEASED: ev("MONEY_DESTINATION", "warning"),
  SECURITY_RECOVERY_APPROVAL: ev("PRIVILEGED", "warning"),
  SECURITY_CHAIN_VERIFY_REQUESTED: ev("PLATFORM", "info", "admin"),
  SECURITY_RELEASE_WINDOW_OPENED: ev("PLATFORM", "notice", "admin"),
  SECURITY_RELEASE_WINDOW_CLOSED: ev("PLATFORM", "info", "admin"),

  // Someone looked at the whole number a refund goes back to
  REFUND_DESTINATION_VIEW: ev("MONEY_DESTINATION", "notice", "admin"),

  // Audit integrity (S4)
  AUDIT_CHAIN_VERIFIED: ev("PLATFORM", "info", "instance"),
  AUDIT_CHAIN_ANCHORED: ev("PLATFORM", "info", "instance"),
  AUDIT_CHAIN_ANCHOR_FAILED: ev("PLATFORM", "warning", "instance"),

  // Outside doors (A9): AWS CloudTrail and GitHub
  EXTERNAL_AWS_ROOT_SIGNIN: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_CONSOLE_SIGNIN: ev("EXTERNAL", "notice", "integration"),
  EXTERNAL_AWS_ROOT_ACTIVITY: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_IAM_CHANGE: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_MONITORING_CHANGE: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_PORT_OPENED: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_NETWORK_CHANGE: ev("EXTERNAL", "info", "integration"),
  EXTERNAL_AWS_DATA_COPY: ev("EXTERNAL", "notice", "integration"),
  EXTERNAL_AWS_DATA_SHARED: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_AWS_ENV_CHANGE: ev("EXTERNAL", "notice", "integration"),
  EXTERNAL_AWS_DEPLOY_CHANGE: ev("EXTERNAL", "info", "integration"),
  EXTERNAL_AWS_SHELL_ACCESS: ev("EXTERNAL", "notice", "integration"),
  EXTERNAL_GITHUB_ACCESS_CHANGE: ev("EXTERNAL", "warning", "integration"),
  EXTERNAL_GITHUB_FEED_CONNECTED: ev("EXTERNAL", "info", "integration"),
};

/**
 * Actions whose names look security-relevant but are not security events.
 * Each needs a reason, so the exemption is a decision, not an oversight.
 */
export const NOT_SECURITY_EVENTS: Record<string, string> = {
  OWNER_PAYOUT_RECOVERY_OPENED: "Finance debt recovery after a refund, not account recovery",
  OWNER_PAYOUT_RECOVERY_DEDUCTED: "Finance debt recovery after a refund, not account recovery",
  OWNER_PAYOUT_RECOVERY_WAIVED: "Finance debt recovery after a refund, not account recovery",
  OWNER_PAYOUT_SETTLED_BY_RECOVERY: "Finance debt recovery after a refund, not account recovery",
  PLATFORM_EXPENSE_RATE_LOCKED: "Accounting period lock, not an account lock",
  PROPERTY_SUSPEND: "Listing moderation, not an account",
  PROPERTY_UNSUSPEND: "Listing moderation, not an account",
  NRMS_PARTNERSHIP_SUSPEND: "Commercial partnership status between properties and agents",
  NRMS_PARTNERSHIP_SUSPEND_VERIFICATION: "Commercial partnership status between properties and agents",
};

/** Names that look security-relevant; the registry test holds every match to account. */
export const SECURITY_ACTION_PATTERN =
  /LOGIN|LOGOUT|PASSWORD|2FA|MFA|OTP|PASSKEY|SESSION|IMPERSONAT|RECOVERY|EMAIL_CHANGE|CONTACT_CHANGE|PAYOUT_DESTINATION|PAYOUT_LOOKUP|PAY_ACCOUNT|PROMOTE|DEMOTED|ROLE_CHANGE|EXPORT|CREDENTIAL|SECURITY|LOCKED|SUSPEND|AUDIT_LOG|BACKUP_CODE|INTEGRITY|STAFF_REVOKE|_VIEW$|VIEWED|PRINT/;

export function securityEvent(action: string): SecurityEventDef | null {
  return SECURITY_EVENTS[String(action || "").toUpperCase()] ?? null;
}

export function securityActionsIn(categories: SecurityCategory[]): string[] {
  const wanted = new Set(categories);
  return Object.entries(SECURITY_EVENTS)
    .filter(([, def]) => wanted.has(def.category))
    .map(([action]) => action);
}
