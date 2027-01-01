"use client";

// Security review: payouts a safety check stopped. Nothing here is sent until
// another admin has confirmed the reason no longer applies and written down how.
// Data: /api/admin/disbursements/security-review.

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import DeskHeader, { DeskTabs } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "../_components/DisbursementModal";
import { ListState, Reason, Said, Why } from "../_components/DeskBits";
import { count, eatDate, eatTime, flagsOf, initials, money, providerName, severe, sourceName, tidyName, waited, whatWentWrong } from "../_components/payoutWords";
import css from "../_components/desk.module.css";

type Held = {
  id: number; externalReferenceId: string; amount: string; currency: string; sourceType: string; riskLevel: string | null; riskFlags: string[] | null;
  securityReviewReason: string | null; updatedAt: string; approvedByYou?: boolean; approvedBy?: { name: string | null; email: string | null } | null;
  payoutAccount: { accountName: string; accountNumber: string; provider: string };
};
type Kind = "account" | "changed" | "risk";
const KINDS: Record<Kind, { name: string; ask: string }> = {
  account: { name: "Account check failed", ask: "The name on the account no longer matches. Call the payee on the number NoLSAF already has, never one from a message." },
  changed: { name: "Changed after approval", ask: "The amount or the account is not what was approved. Find out who changed it and why." },
  risk: { name: "Too risky or over a limit", ask: "Confirm with the payee that they expect this amount on this account." },
};
/** Read from the reason the batcher recorded. */
const kindOf = (item: Held): Kind => {
  const reason = String(item.securityReviewReason ?? "").toLowerCase();
  return reason.startsWith("risk score") ? "risk" : reason.includes("fingerprint") ? "changed" : "account";
};
export default function SecurityReviewPage() {
  const [items, setItems] = useState<Held[]>([]), [loading, setLoading] = useState(true), [read, setRead] = useState(false), [cause, setCause] = useState<unknown>(null);
  const [kind, setKind] = useState<Kind | "">(""), [open, setOpen] = useState<Held | null>(null), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [said, setSaid] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems((await apiClient.get("/api/admin/disbursements/security-review")).data?.disbursements ?? []); setCause(null); setRead(true); } catch (error) { setCause(error); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const show = (item: Held) => { setOpen(item); setNote(""); setProblem(""); setSaid(""); };

  const clear = async () => {
    if (!open) return;
    setBusy(true); setProblem("");
    try {
      await apiClient.post(`/api/admin/disbursements/${open.id}/security-review/clear`, { note: note.trim() });
      setSaid(`${money(Number(open.amount), open.currency)} to ${tidyName(open.payoutAccount.accountName)} is cleared. It joins the next batch.`);
      setOpen(null);
      await load();
    } catch (error) { setProblem(whatWentWrong(error, "The hold could not be cleared.")); } finally { setBusy(false); }
  };

  const total = items.reduce((sum, item) => sum + (item.currency === "TZS" ? Number(item.amount) : 0), 0), oldest = items.reduce<string | null>((first, item) => !first || item.updatedAt < first ? item.updatedAt : first, null);
  const n = (key: Kind) => items.filter((item) => kindOf(item) === key).length, keys = Object.keys(KINDS) as Kind[], shown = kind ? items.filter((item) => kindOf(item) === kind) : items;
  return (
    <div className={css.desk}>
      <DeskHeader title="Security review" busy={loading} onRefresh={() => void load()} links={[{ href: "/admin/management/settings#payoutsafeguards", label: "Payout limits" }]}
        scene={<div className={css.sum} data-calm={read && !items.length || undefined}>
          {!read ? <p>{cause ? "Not read yet" : "Reading what is held"}</p> : items.length ? <p><b>{money(total)}</b>stopped, in {count(items.length, "payout", "payouts")}{oldest ? `, the oldest for ${waited(oldest)}` : ""}</p> : <p><ShieldCheck aria-hidden />Nothing is held. Every approved payout passed its checks.</p>}
        </div>}
        foot={items.length ? <DeskTabs label="Why it is held" tabs={keys.map((key) => ({ name: KINDS[key].name, count: String(n(key)), on: kind === key, onPick: () => setKind(kind === key ? "" : key) }))} /> : undefined} />

      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}
      {cause && read ? <Why>These are the last holds that were read. The page could not be read again.</Why> : null}

      {!read || items.length ? (
        <section className={css.list} aria-busy={loading}>
          {!shown.length ? <ListState what="holds" cause={read ? null : cause} loading={loading} empty="Nothing is held for this reason." onRetry={load} /> : (
            <div className={css.scroll}>
              <table>
                <thead><tr><th>Paid to</th><th>For</th><th className={css.right}>Amount</th><th>Why it is held</th><th>Held</th><th><span className="sr-only">Next step</span></th></tr></thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.id} onClick={() => show(item)}>
                      <td><div className={css.who}><i aria-hidden>{initials(item.payoutAccount.accountName)}</i><span><strong>{tidyName(item.payoutAccount.accountName)}</strong><small>{providerName(item.payoutAccount.provider)} · {item.payoutAccount.accountNumber}</small></span></div></td>
                      <td>{sourceName(item.sourceType)}<small className={css.ref}>{item.externalReferenceId}</small></td>
                      <td className={css.right}><b>{money(Number(item.amount), item.currency)}</b></td>
                      <td><span className={css.where} data-tone={severe(item) || kindOf(item) !== "risk" ? "bad" : "need"}>{KINDS[kindOf(item)].name}{item.riskLevel === "CRITICAL" ? <AlertTriangle aria-label="Critical risk" /> : null}</span>{flagsOf(item).length ? <small>{flagsOf(item)[0]}{flagsOf(item).length > 1 ? ` and ${flagsOf(item).length - 1} more` : ""}</small> : null}</td>
                      <td>{waited(item.updatedAt)}<small>{eatDate(item.updatedAt)}, {eatTime(item.updatedAt)}</small></td>
                      <td className={css.right}><button type="button" className={css.step} data-main={!item.approvedByYou || undefined} onClick={(event) => { event.stopPropagation(); show(item); }}>{item.approvedByYou ? "Open" : "Review"}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {open ? (
        <DisbursementModal title={money(Number(open.amount), open.currency)} subtitle={`${sourceName(open.sourceType)} · ${open.externalReferenceId}`} icon={<b>{initials(open.payoutAccount.accountName)}</b>} onClose={() => setOpen(null)} locked={busy} wide
          footer={<div className={css.row}>{open.approvedByYou ? <p>You approved this payout, so another admin has to clear it.</p> : <>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}<button type="button" className={css.main} disabled={busy || note.trim().length < 10} onClick={() => void clear()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : <ShieldCheck aria-hidden />}Clear and let it go</button></>}</div>}>
          <div className={`${css.record} ${css.form}`}>
            <div className={css.payee}><p><b>{tidyName(open.payoutAccount.accountName)}</b><span>{providerName(open.payoutAccount.provider)} · <em>{open.payoutAccount.accountNumber}</em></span></p><p><span>Approved by {open.approvedByYou ? "you" : open.approvedBy?.name || open.approvedBy?.email || "the system"}</span></p></div>
            <Why><b>{KINDS[kindOf(open)].name}.</b> {open.securityReviewReason ?? "No reason was recorded."}</Why>
            {flagsOf(open).length ? <ul className={css.signals}>{flagsOf(open).map((flag) => <li key={flag}><AlertTriangle aria-hidden />{flag}</li>)}</ul> : null}
            <p>{KINDS[kindOf(open)].ask}</p>
            {open.approvedByYou ? null : <Reason label="How you confirmed it" value={note} min={10} max={300} busy={busy} hint="Who you spoke to, on which number, and what they confirmed" onChange={setNote} />}
          </div>
        </DisbursementModal>
      ) : null}
    </div>
  );
}
