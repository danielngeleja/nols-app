// Request-scoped observations only. Never store payloads, headers, tokens or raw external IDs.
type Finding = "Authentication failed" | "Integration error" | "Invalid payload" | "Timing anomaly" | "Reconciliation needed" | "Processing error";
const traces = new WeakMap<object, CallbackTrace>();

function masked(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const id = String(value).trim();
  if (!id) return null;
  return /^[a-zA-Z0-9_.:-]{5,160}$/.test(id) ? "••••" + id.slice(-4) : "Withheld";
}

class CallbackTrace {
  classification: Finding | null = null;
  reason = "";
  signature = "Not checked";
  authentication = "Not verified";
  impact = "No financial writes by this callback";
  transactionRef: string | null = null;
  paymentRef: string | null = null;
  record: string | null = null;
  linkedRecord: { kind: "payment" | "disbursement" | "inbox"; id: number } | null = null;
  link(kind: "payment" | "disbursement" | "inbox", id: number) {
    this.linkedRecord = { kind, id };
    this.record = { payment: "Payment event", disbursement: "Disbursement", inbox: "Inbox" }[kind] + " #" + id;
  }
  constructor(public channel: string) {}
  references(transaction: unknown, payment: unknown) {
    this.transactionRef = masked(transaction);
    this.paymentRef = masked(payment);
  }
  flag(classification: Finding, reason: string) {
    this.classification = classification;
    this.reason = reason;
  }
}

export function callbackTrace(req: object, channel: string) {
  const trace = new CallbackTrace(channel);
  traces.set(req, trace);
  return trace;
}
export function callbackFinding(req: object) {
  const trace = traces.get(req);
  return trace?.classification ? trace : null;
}
