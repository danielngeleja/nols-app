import { ADMIN_RECORD_BASE, type AdminRecordKind } from "./adminRecordBase";

export type AdminActivity = {
  action: string;
  at: string;
  by: { me: boolean; name: string | null } | null;
  subject: { kind: AdminRecordKind; ref: string | null; name: string | null } | null;
  /** Done inside somebody else's account, in a support session. */
  support?: boolean;
};
export type ActivityTone = "good" | "stop" | "print" | "plain";

const VERBS: Record<string, [string, ActivityTone]> = {
  APPROVE: ["approved", "good"], APPROVED: ["approved", "good"], VERIFY: ["verified", "good"], VERIFIED: ["verified", "good"],
  UNSUSPEND: ["restored", "good"], RESTORE: ["restored", "good"], RESUME: ["resumed", "good"], GRANT: ["granted", "good"],
  REJECT: ["rejected", "stop"], REJECTED: ["rejected", "stop"], SUSPEND: ["suspended", "stop"], FREEZE: ["froze", "stop"],
  REVOKE: ["revoked", "stop"], DISABLE: ["turned off", "stop"], CLOSE: ["closed", "stop"], CANCEL: ["canceled", "stop"], RESET: ["reset", "stop"],
  UPDATE: ["updated", "plain"], ASSIGN: ["assigned", "plain"], UNASSIGN: ["unassigned", "plain"], RESOLVE: ["resolved", "good"],
  EXPORT: ["exported", "print"], PRINT: ["printed", "print"], NOTIFY: ["wrote to", "plain"], RETRY: ["retried", "plain"], ENABLE: ["turned on", "good"],
  CREATE: ["created", "good"], CREATED: ["created", "good"], ADD: ["added", "good"], PUBLISH: ["published", "good"], UNPUBLISH: ["took down", "stop"], ARCHIVE: ["archived", "plain"], ACTIVATE: ["activated", "good"], ISSUE: ["issued", "good"], ISSUED: ["issued", "good"],
  PAID: ["paid", "good"], RECORDED: ["recorded", "plain"], CONFIRMED: ["confirmed", "good"], COMPLETED: ["completed", "good"], REINSTATE: ["restored", "good"], UNFREEZE: ["unfroze", "good"], UNBLOCK: ["unblocked", "good"], RELEASE: ["released", "good"],
  CHANGED: ["changed", "plain"], UPDATED: ["updated", "plain"], ADJUST: ["adjusted", "plain"], ADJUSTED: ["adjusted", "plain"], SET: ["set", "plain"], SENT: ["sent", "plain"], RESENT: ["sent again", "plain"], REVIEW: ["reviewed", "plain"], ROTATE: ["renewed", "plain"], ACKNOWLEDGE: ["noted", "plain"], ACKNOWLEDGED: ["noted", "plain"],
  DELETE: ["deleted", "stop"], REMOVE: ["removed", "stop"], BLOCK: ["blocked", "stop"], BLOCKED: ["blocked", "stop"], PAUSE: ["paused", "stop"], VOID: ["voided", "stop"], REVERSED: ["reversed", "stop"], CANCELLED: ["canceled", "stop"], SUSPENDED: ["suspended", "stop"], FAILED: ["failed", "stop"], LOCKED: ["locked", "stop"], RETIRED: ["retired", "stop"],
  VIEW: ["opened", "print"], VIEWED: ["opened", "print"], EXPORTED: ["exported", "print"], PRINTED: ["printed", "print"],
};
/** Actions whose own words read better than the general rule. */
const WHOLE: Record<string, [string, ActivityTone]> = {
  REPORT_PRINT: ["printed a report", "print"],
  INVOICE_MARK_PAID: ["marked an invoice paid", "good"],
  ADD_NOTE: ["added a note", "plain"],
  USER_LOGIN: ["signed in", "plain"], USER_LOGOUT: ["signed out", "plain"], ADMIN_OTP_VERIFIED: ["passed the finance code", "good"], ADMIN_OTP_VERIFY_FAILED: ["entered a wrong finance code", "stop"],
  DISBURSEMENT_APPROVED_AUTO: ["approved a disbursement by rule", "good"], OWNER_INVOICE_APPROVED_AUTO: ["approved an owner invoice by rule", "good"],
  AUDIT_LOG_EXPORTED: ["exported the audit log", "print"],
  IMPERSONATE_ISSUE: ["opened a support session for", "print"], OWNER_IMPERSONATE_ISSUE: ["opened a support session for", "print"], AGENT_IMPERSONATE_ISSUE: ["opened a support session for", "print"], IMPERSONATE_END: ["closed a support session", "plain"],
  ADMIN_USER_PROMOTED_TO_ADMIN: ["gave administrator access to", "stop"], ADMIN_USER_DEMOTED_FROM_ADMIN: ["removed administrator access from", "stop"],
};
/** Words that only repeat what the record's name already says. */
const PLAIN_RECORDS = new Set(["PROPERTY", "OWNER", "DRIVER", "USER", "CUSTOMER", "AGENT", "OPERATOR", "PROFILE", "BOOKING"]);
const A_RECORD: Partial<Record<AdminRecordKind, string>> = {
  property: "a property", owner: "an owner", driver: "a driver", agent: "an operator", user: "a customer", booking: "a booking", "owner-invoice": "an invoice",
};

/** Short names stay in capitals, as people write them. */
const CAPITALS = new Set(["NRMS", "FX", "ID", "KYC", "QR", "OTP", "CSV", "AWS", "TIN"]);
const spoken = (words: string[]) => words.map((word) => (CAPITALS.has(word) ? word : word.toLowerCase())).join(" ");

/** One audit row as a sentence: who, what was done, and to which record. */
export function sayActivity(item: AdminActivity): { who: string; did: string; name: string | null; tone: ActivityTone } {
  const who = item.by ? (item.by.me ? "You" : item.by.name || "An admin") : "NoLSAF";
  const name = item.subject?.name ?? null;
  const action = String(item.action || "").toUpperCase();
  if (WHOLE[action]) return { who, did: name || !/ (for|to|from)$/.test(WHOLE[action][0]) ? WHOLE[action][0] : `${WHOLE[action][0]} an account`, name, tone: WHOLE[action][1] };

  const words = action.split(/[^A-Z0-9]+/).filter(Boolean);
  const at = words.findIndex((word) => VERBS[word]);
  if (at < 0) return { who, did: words.length ? `did: ${spoken(words)}` : "made a change", name, tone: "plain" };

  const [verb, tone] = VERBS[words[at]];
  const rest = words.filter((_, i) => i !== at);
  const extra = rest.some((word) => !PLAIN_RECORDS.has(word));
  if (extra) return { who, did: `${verb} ${spoken(rest)}${name ? "," : ""}`, name, tone };
  // Only the record itself: "approved Hotel A", or "approved a property" when it has no name.
  const record = item.subject ? A_RECORD[item.subject.kind] : undefined;
  return { who, did: name ? verb : `${verb} ${record ?? (spoken(rest) || "a record")}`, name, tone };
}

export function activityHref(item: AdminActivity): string | null {
  const subject = item.subject;
  if (!subject?.ref) return null;
  const ref = encodeURIComponent(subject.ref);
  return subject.kind === "property" ? `/admin/properties/previews?previewId=${ref}` : `${ADMIN_RECORD_BASE[subject.kind]}/${ref}`;
}
