import { ArrowRight, Check, CircleHelp, CircleMinus, Clock3, ShieldCheck, TriangleAlert, X } from "lucide-react";
import type { IncidentRow } from "./securityApi";
import type { RecordLink } from "./TransactionHistory";

export type ReviewEntry = { action: string; at: string; actor: string; status?: string; note: string };
type Incident = IncidentRow & {
  investigation?: ReviewEntry[];
  linkedRecord?: RecordLink | null;
  summary: Record<string, unknown> | null;
  subjectKey: string | null;
  note: string | null;
};
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const stamp = (value: string) => time.format(new Date(value));
const steps = {
  pass: [Check, "bg-teal-700 text-white"],
  fail: [X, "bg-rose-700 text-white"],
  skip: [CircleMinus, "bg-slate-100 text-slate-500"],
  review: [TriangleAlert, "bg-amber-100 text-amber-800"],
  unknown: [CircleHelp, "bg-slate-100 text-slate-600"],
} as const;
type Step = [keyof typeof steps, string, string];
function actionLabel(entry: ReviewEntry) {
  switch (entry.action) {
    case "SECURITY_INCIDENT_ESCALATED": return "Escalated for review";
    case "SECURITY_INCIDENT_ACKNOWLEDGED": return "Acknowledged";
    case "SECURITY_INCIDENT_RESOLVED": return entry.status === "FALSE_POSITIVE" ? "Marked false positive" : "Resolved";
    default: return "Investigation note";
  }
}

export default function CallbackReview({ incident, openHistory }: { incident: Incident; openHistory: () => void }) {
  const data = incident.summary ?? {};
  const text = (key: string, fallback = "Unknown") => {
    const value = data[key];
    return typeof value === "number" || (typeof value === "string" && value) ? String(value) : fallback;
  };
  const link = incident.linkedRecord;
  const kind = text("classification");
  const authFail = kind === "Authentication failed";
  const config = kind === "Integration error";
  const auth = text("authentication");
  const verified = ["Signature verified", "Configured payout checks passed", "Trusted source IP", "Callback token verified"].includes(auth);
  const impact = text("impact", "Financial changes could not be determined from this incident.");
  const noWrites = impact === "No financial writes by this callback";
  const stopped = noWrites && (authFail || config || kind === "Invalid payload" || kind === "Timing anomaly");
  const closed = incident.status === "RESOLVED" || incident.status === "FALSE_POSITIVE";
  const record = link ? ({ disbursement: "Disbursement", inbox: "Payment inbox", payment: "Payment event" }[link.kind] + " #" + link.id) : "";
  const sequence: Step[] = [
    ["pass", "Callback received", "HTTP " + text("lastStatus") + " response"],
    [verified ? "pass" : authFail ? "fail" : config ? "review" : "unknown", "Authentication", verified ? auth : authFail ? "Failed" : config ? "Configuration issue" : auth],
    [link ? "pass" : stopped ? "skip" : "unknown", "Record lookup", record || (stopped ? "Skipped" : "No verified link")],
    [noWrites ? "skip" : link || kind === "Processing error" ? "review" : "unknown", "Financial processing", noWrites ? "No writes" : link ? "Check transaction history" : "Unconfirmed"],
  ];
  const advice = authFail ? "Compare the delivery time and masked reference with the provider log. Check credentials before treating this as fraud."
    : config ? "Check the signing secret and callback settings for this environment. Verify the next delivery before closing."
    : kind === "Invalid payload" ? "Compare the content type and required fields with the provider’s delivery log."
    : kind === "Timing anomaly" ? "Check the provider timestamp, delivery delays and server clock for signs of a replay."
    : link ? "Compare the transaction history with the provider statement before retrying a payment or releasing funds."
    : "Use the time window and source IP to locate the request in the server logs. Confirm the outcome with the provider.";
  const entries = incident.investigation ?? [];
  const fields = [
    ["Signature", text("signature", "Not recorded")], ["Source IP", text("lastIp", "Not recorded")],
    ["Transaction ref", text("transactionRef", "Unavailable")], ["Payment ref", text("paymentRef", "Unavailable")],
    ["First seen", stamp(incident.firstSeenAt)], ["Last seen", stamp(incident.lastSeenAt)],
    // R9 counts failures in a rolling window at each update; it is the burst
    // that raised the alarm, not a total since First seen.
    ["Latest burst", text("observations", text("rejected", "—")) + " failed within " + text("windowMinutes", "—") + " min"],
    ["Incident updates", String(incident.eventCount)],
  ];
  return <div className="text-[13px] leading-5 text-slate-900">
    <section className={noWrites ? "flex flex-wrap items-center gap-3 rounded-md bg-teal-50 p-3 text-teal-950" : "flex flex-wrap items-center gap-3 rounded-md bg-amber-50 p-3 text-amber-950"}>
      {noWrites ? <ShieldCheck size={23} aria-hidden /> : <TriangleAlert size={22} aria-hidden />}
      <div className="min-w-[11rem] flex-1">
        <p className="m-0 text-[10px] font-bold uppercase tracking-widest">Financial impact · latest callback</p>
        <p className="m-0 text-sm font-semibold">{noWrites ? "This callback made no changes to financial records." : impact}</p>
      </div>
      {link && <button type="button" onClick={openHistory} className="flex cursor-pointer items-center gap-3 rounded border-0 bg-[#075d55] px-3 py-2 text-left text-xs font-semibold text-white hover:bg-teal-900">
        <span>{record}<span className="block font-normal text-teal-100">View history</span></span><ArrowRight size={16} />
      </button>}
    </section>
    <div className="grid gap-4 border-0 border-b border-solid border-slate-200 py-4 md:grid-cols-[1fr_1fr]">
      <section>
        <h3 className="m-0 text-sm font-semibold">Verification timeline</h3>
        <ol className="m-0 mt-3 list-none p-0">
          {sequence.map(([state,label,detail], i) => {
            const [Icon, style] = steps[state];
            return <li key={label} className="relative flex items-start gap-2.5 pb-4 last:pb-0">
              {i < sequence.length - 1 && <span className="absolute bottom-0 left-[10px] top-5 w-px bg-slate-200" />}
              <span className={"relative grid h-[21px] w-[21px] shrink-0 place-items-center rounded-full " + style}><Icon size={14} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap justify-between gap-x-2"><strong className="font-semibold">{label}</strong><span className={state === "fail" ? "font-semibold text-rose-700" : "text-xs leading-5 text-slate-600"}>{detail}</span></div>
              </div>
            </li>;
          })}
        </ol>
        <p className="m-0 mt-3 break-words rounded bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700"><strong>Finding · </strong>{text("reason","Only aggregate evidence is available. The cause was not recorded.")}</p>
      </section>
      <section className="min-w-0 md:border-0 md:border-l md:border-solid md:border-slate-200 md:pl-4">
        <div className="flex items-center justify-between"><h3 className="m-0 text-sm font-semibold">Evidence</h3><span className="text-xs text-slate-500">EAT</span></div>
        <dl className="m-0 mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-5">
          {fields.map(([label,value]) => <div key={label} className="contents"><dt className="text-slate-500">{label}</dt><dd className="m-0 break-words text-right font-medium tabular-nums">{value}</dd></div>)}
        </dl>
        {!link && <p className="m-0 mt-2 text-xs text-slate-500">No verified financial record is linked.</p>}
      </section>
    </div>
    {!closed && <p className="m-0 border-0 border-b border-solid border-slate-200 py-3 text-slate-700"><strong className="text-teal-800">Next step · </strong>{advice}</p>}
    <section className="pt-3">
      <h3 className="m-0 flex items-center gap-2 text-sm font-semibold"><Clock3 size={15} aria-hidden />Investigation history</h3>
      {entries.length ? <ol className="m-0 mt-2 list-none space-y-2 p-0">
        {entries.map((entry,i) => <li key={i} className="border-0 border-l-2 border-solid border-teal-600 pl-3">
          <div className="flex flex-wrap justify-between gap-x-2 text-xs"><span><strong>{actionLabel(entry)}</strong> · {entry.actor}</span><time dateTime={entry.at} className="text-slate-500">{stamp(entry.at)} EAT</time></div>
          <p className="m-0 whitespace-pre-wrap break-words text-slate-700">{entry.note}</p>
        </li>)}
      </ol> : <p className="m-0 mt-1 text-xs text-slate-500">{incident.note || "No investigation notes recorded."}</p>}
    </section>
  </div>;
}
