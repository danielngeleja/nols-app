"use client";

/**
 * Owners' "Request a NoLSAF visit" queue (docs/SALES_VISIT_REQUESTS.md): who
 * has waited longest, one touch to give them a Sales Partner, and how far each
 * partner has come since. Regional leads assign their own region's from My
 * region; anything they have not picked up stays here.
 */
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ArrowRight, Check, DoorOpen, Inbox, MapPin, Phone, UserCheck, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesAdminHeader from "@/components/admin/sales/SalesAdminHeader";
import VisitDialog from "./VisitDialog";
import { INTEREST, STAGES, dial, failure, initials, origin, place, waited, when, type Payload, type Status, type VisitRequest } from "./model";
import css from "./visits.module.css";

const NOTHING: Record<Status, string> = { NEW: "Every owner has a partner", ASSIGNED: "Nothing given yet", CLOSED: "Nothing closed" };

export default function SalesVisitRequestsPage() {
  const [tab, setTab] = useState<Status>("NEW");
  const [region, setRegion] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<VisitRequest | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData((await apiClient.get<Payload>("/api/admin/sales/visit-requests", { params: { status: tab, ...(region ? { region } : {}) } })).data);
      setError("");
    } catch (cause) { setError(failure(cause)); } finally { setLoading(false); }
  }, [tab, region]);
  useEffect(() => { void load(); }, [load]);

  // Rows of the tab just left are never shown under the one just opened.
  const requests = data?.requests.filter((r) => r.status === tab) ?? [];
  const first = loading && !requests.length;

  return (
    <div className={css.page}>
      <SalesAdminHeader<Status>
        title="Visit requests" description="Owners who asked NoLSAF to come. Give each one a Sales Partner."
        metrics={[
          { label: "Waiting", value: data?.counts.NEW ?? "-" },
          { label: "Over 2 days", value: data?.late ?? "-", tone: data?.late ? "warn" : "default" },
          { label: "Given", value: data?.counts.ASSIGNED ?? "-" },
        ]}
        onRefresh={() => void load()} loading={loading}
        tabs={[{ key: "NEW", label: "Waiting", Icon: Inbox, count: data?.counts.NEW || undefined }, { key: "ASSIGNED", label: "Given", Icon: UserCheck }, { key: "CLOSED", label: "Closed", Icon: XCircle }]}
        activeTab={tab} onTab={(key) => { setTab(key); setNotice(""); }}
      />

      <section className={css.list} aria-busy={loading}>
        <header>
          <p role="status">{notice ? <><Check aria-hidden />{notice}</> : tab === "NEW" ? "Longest wait first" : "Newest first"}</p>
          <label><MapPin aria-hidden /><span>Region</span><select value={region} onChange={(e) => setRegion(e.target.value)}><option value="">All regions</option>{(data?.regions ?? []).map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}<option value="NONE">No region</option></select></label>
        </header>
        {error ? <p className={css.error} role="alert">{error}</p> : null}

        {first ? <ol aria-hidden>{[0, 1, 2].map((i) => <li key={i} className={css.ghost}><i /><span /><span /></li>)}</ol>
          : !requests.length ? (error ? null : <div className={css.none}><i aria-hidden><DoorOpen /></i><b>{NOTHING[tab]}</b>{region ? <button type="button" onClick={() => setRegion("")}>See all regions</button> : null}</div>)
            : (
              <ol data-tab={tab}>
                {requests.map((r, i) => {
                  const late = r.status === "NEW" ? r.waitedHours >= data!.promisedHours : Boolean(r.progress?.late);
                  const part = r.status === "NEW" ? Math.min(1, Math.max(0.06, r.waitedHours / data!.promisedHours)) : 1;
                  return (
                    <li key={r.ref} data-late={late || undefined} style={{ "--part": `${Math.round(part * 100)}%`, animationDelay: `${Math.min(i, 6) * 45}ms` } as CSSProperties}>
                      <i className={css.ring} aria-hidden><span>{r.status === "NEW" ? waited(r.waitedHours) : r.status === "ASSIGNED" ? initials(r.assignedTo?.name ?? "") : <XCircle />}</span></i>
                      <button type="button" className={css.name} onClick={() => setOpen(r)}><b>{r.propertyName}</b><small>{place(r)}</small>{r.from ? <small>{origin(r)}</small> : null}</button>
                      {r.status === "NEW" ? (
                        <>
                          <p className={css.owner}><b>{r.contactName}</b><a href={`tel:+${dial(r.contactPhone)}`}><Phone aria-hidden />{r.contactPhone}</a></p>
                          <p className={css.wants}><b>{INTEREST[r.interest] ?? r.interest}</b><small>{r.region ?? "No region"}</small></p>
                          <button type="button" className={css.give} data-main={i === 0 || undefined} onClick={() => setOpen(r)}>Choose partner<ArrowRight aria-hidden /></button>
                        </>
                      ) : r.status === "ASSIGNED" ? (
                        <>
                          <p className={css.owner}><b>{r.assignedTo?.name}</b><small>{r.progress?.nextAt && r.progress.stage !== "JOINED" && r.progress.stage !== "ENDED" ? `Next ${when(r.progress.nextAt)}` : r.assignedTo?.code}</small></p>
                          <Track request={r} />
                        </>
                      ) : <p className={css.why}><b>{r.closedReason}</b><small>{when(r.closedAt)}</small></p>}
                    </li>
                  );
                })}
              </ol>
            )}
      </section>

      {open ? <VisitDialog key={open.ref} request={open} onClose={close} onDone={(said) => { setOpen(null); setNotice(said); void load(); }} /> : null}
    </div>
  );
}

/** The day, and the time under it. */
function Stamp({ at }: { at: string }) {
  const [day, time] = when(at).split(", ");
  return <time dateTime={at}>{day}<br />{time}</time>;
}

/** Given, called, visited, joined: filled as far as the partner has come, each with its own time. */
function Track({ request: { progress, assignedAt } }: { request: VisitRequest }) {
  if (progress?.stage === "ENDED") return <p className={css.why}><b>Did not go on</b><small>{progress.why ?? "No reason written"}</small></p>;
  const at = Math.max(0, STAGES.findIndex(([stage]) => stage === progress?.stage));
  const times = { GIVEN: assignedAt, CALLED: progress?.calledAt, VISITED: progress?.visitedAt, JOINED: progress?.joinedAt };
  return (
    <ol className={css.track} aria-label={progress?.late ? "Owner not reached after 48 hours" : `${STAGES[at][1]}`}>{STAGES.map(([stage, name], i) => {
      // An owner can join without a visit, and then no visit is claimed.
      const done = i <= at && (stage !== "VISITED" || Boolean(times.VISITED)), time = done ? times[stage] : null;
      return <li key={stage} data-is={done ? "" : undefined}><i aria-hidden>{done ? <Check /> : null}</i><span>{progress?.late && i === 1 ? "Not reached" : name}</span>{time ? <Stamp at={time} /> : null}</li>;
    })}</ol>
  );
}
