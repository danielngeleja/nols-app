import { ADMIN_RECORD_BASE, type AdminRecordKind } from "./adminRecordBase";

export type AdminActivity = {
  action: string;
  at: string;
  by: { me: boolean; name: string | null } | null;
  subject: { kind: AdminRecordKind; ref: string | null; name: string | null } | null;
};
export type ActivityTone = "good" | "stop" | "print" | "plain";

const VERBS: Record<string, [string, ActivityTone]> = {
  APPROVE: ["approved", "good"], APPROVED: ["approved", "good"], VERIFY: ["verified", "good"], VERIFIED: ["verified", "good"],
  UNSUSPEND: ["restored", "good"], RESTORE: ["restored", "good"], RESUME: ["resumed", "good"], GRANT: ["granted", "good"],
  REJECT: ["rejected", "stop"], REJECTED: ["rejected", "stop"], SUSPEND: ["suspended", "stop"], FREEZE: ["froze", "stop"],
  REVOKE: ["revoked", "stop"], DISABLE: ["turned off", "stop"], CLOSE: ["closed", "stop"], CANCEL: ["canceled", "stop"], RESET: ["reset", "stop"],
  UPDATE: ["updated", "plain"], ASSIGN: ["assigned", "plain"], UNASSIGN: ["unassigned", "plain"], RESOLVE: ["resolved", "good"],
  EXPORT: ["exported", "print"], PRINT: ["printed", "print"], NOTIFY: ["wrote to", "plain"], RETRY: ["retried", "plain"], ENABLE: ["turned on", "good"],
};
/** Actions whose own words read better than the general rule. */
const WHOLE: Record<string, [string, ActivityTone]> = {
  REPORT_PRINT: ["printed a report", "print"],
  INVOICE_MARK_PAID: ["marked an invoice paid", "good"],
  ADD_NOTE: ["added a note", "plain"],
};
/** Words that only repeat what the record's name already says. */
const PLAIN_RECORDS = new Set(["PROPERTY", "OWNER", "DRIVER", "USER", "CUSTOMER", "AGENT", "OPERATOR", "PROFILE", "BOOKING"]);
const A_RECORD: Partial<Record<AdminRecordKind, string>> = {
  property: "a property", owner: "an owner", driver: "a driver", agent: "an operator", user: "a customer", booking: "a booking", "owner-invoice": "an invoice",
};

/** One audit row as a sentence: who, what was done, and to which record. */
export function sayActivity(item: AdminActivity): { who: string; did: string; name: string | null; tone: ActivityTone } {
  const who = item.by ? (item.by.me ? "You" : item.by.name || "An admin") : "NoLSAF";
  const name = item.subject?.name ?? null;
  const action = String(item.action || "").toUpperCase();
  if (WHOLE[action]) return { who, did: WHOLE[action][0], name, tone: WHOLE[action][1] };

  const words = action.split(/[^A-Z0-9]+/).filter(Boolean);
  const at = words.findIndex((word) => VERBS[word]);
  if (at < 0) return { who, did: words.length ? `did: ${words.join(" ").toLowerCase()}` : "made a change", name, tone: "plain" };

  const [verb, tone] = VERBS[words[at]];
  const rest = words.filter((_, i) => i !== at);
  const extra = rest.some((word) => !PLAIN_RECORDS.has(word));
  if (extra) return { who, did: `${verb} ${rest.join(" ").toLowerCase()}${name ? "," : ""}`, name, tone };
  // Only the record itself: "approved Hotel A", or "approved a property" when it has no name.
  const record = item.subject ? A_RECORD[item.subject.kind] : undefined;
  return { who, did: name ? verb : `${verb} ${record ?? (rest.join(" ").toLowerCase() || "a record")}`, name, tone };
}

export function activityHref(item: AdminActivity): string | null {
  const subject = item.subject;
  if (!subject?.ref) return null;
  const ref = encodeURIComponent(subject.ref);
  return subject.kind === "property" ? `/admin/properties/previews?previewId=${ref}` : `${ADMIN_RECORD_BASE[subject.kind]}/${ref}`;
}
