"use client";

// Batches: approved payouts are grouped here, released by a person with a code
// or passkey, then sent by the worker. The line shows how much money stands at
// each step and filters the list. Data: /api/admin/disbursements/batches.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleCheck, Layers, Loader2, LockOpen, PlusCircle, Send, Zap } from "lucide-react";
import DeskHeader, { DeskNext, DeskTabs, type FlowStop } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";
import { whileVisible } from "@/lib/whileVisible";
import { ListState, Said, Why } from "../_components/DeskBits";
import { count, eatDate, eatTime, initials, money, providerName, shortMoney, sourceName, tidyName, waited, whatWentWrong } from "../_components/payoutWords";
import css from "../_components/desk.module.css";

type Person = { name: string | null; email: string | null } | null;
type Batch = { id: number; batchReference: string; status: string; totalAmount: string; currency: string; createdAt: string; authorizedAt: string | null; formedBy: Person; authorizedBy: Person; _count: { items: number }; mode?: "MANUAL" | "AUTO" };
type Ready = { count: number; amount: number; oldestApprovedAt: string | null; autoWaiting: number; preview: Array<{ id: number; externalReferenceId: string; amount: number; currency: string; sourceType: string; approvedAt: string | null; riskLevel: string | null; payoutAccount: { accountName: string; provider: string; accountNumber: string } | null }> };
type View = "" | "DRAFT" | "SENDING" | "COMPLETED" | "SECURITY_REVIEW" | "ABANDONED";

const NONE: Ready = { count: 0, amount: 0, oldestApprovedAt: null, autoWaiting: 0, preview: [] };
const STATE: Record<string, { name: string; tone?: "need" | "bad" | "paid" }> = {
  DRAFT: { name: "Waits for release", tone: "need" }, AUTHORIZED: { name: "Released" }, PROCESSING: { name: "Being sent" },
  COMPLETED: { name: "Finished", tone: "paid" }, SECURITY_REVIEW: { name: "Held for review", tone: "bad" }, ABANDONED: { name: "Closed" },
};
const EMPTY: Record<View, string> = { "": "No batches yet. Approved payouts gather here first.", DRAFT: "No batch waits for release.", SENDING: "Nothing is being sent.", COMPLETED: "No batch has finished yet.", SECURITY_REVIEW: "No batch is held.", ABANDONED: "No closed batches." };
const VIEWS: Record<Exclude<View, "" | "ABANDONED">, string[]> = { DRAFT: ["DRAFT"], SENDING: ["AUTHORIZED", "PROCESSING"], COMPLETED: ["COMPLETED"], SECURITY_REVIEW: ["SECURITY_REVIEW"] };
const who = (person: Person) => person?.name || person?.email || "An admin";
const byPerson = (batch: Batch) => batch.mode !== "AUTO";

export default function DisbursementBatchesPage() {
  const recordHref = useAdminHref();
  const [live, setLive] = useState<Batch[]>([]), [closed, setClosed] = useState<Batch[]>([]), [closedCount, setClosedCount] = useState(0), [ready, setReady] = useState<Ready>(NONE);
  const [view, setView] = useState<View>(""), [loading, setLoading] = useState(true), [read, setRead] = useState(false), [cause, setCause] = useState<unknown>(null);
  const [forming, setForming] = useState(false), [said, setSaid] = useState(""), [problem, setProblem] = useState("");
  const lastReady = useRef<number | null>(null), wantClosed = view === "ABANDONED";

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await apiClient.get("/api/admin/disbursements/batches", { params: wantClosed ? { status: "ABANDONED" } : undefined });
      (wantClosed ? setClosed : setLive)(data?.batches ?? []);
      setClosedCount(data?.abandonedCount ?? 0);
      const next: Ready = { ...NONE, ...data?.readyToBatch };
      // Approvals arrive from other pages; say so when they do.
      if (lastReady.current !== null && next.count > lastReady.current) setSaid(`${count(next.count - lastReady.current, "newly approved payout", "newly approved payouts")} just arrived.`);
      lastReady.current = next.count;
      setReady(next); setCause(null); setRead(true);
    } catch (error) { if (!silent) setCause(error); } finally { if (!silent) setLoading(false); }
  }, [wantClosed]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => forming ? undefined : whileVisible(() => load(true), 30_000), [load, forming]);

  const form = async () => {
    setForming(true); setProblem(""); setSaid("");
    try {
      const { data } = await apiClient.post("/api/admin/disbursements/batches");
      const formed: Array<{ batchReference: string; itemCount: number; totalAmount: string; currency: string }> = data?.batches ?? [], held = data?.excluded?.length ?? 0, later = data?.deferred?.length ?? 0;
      const tail = (held ? ` ${held} held for review.` : "") + (later ? ` ${later} did not fit and wait for the next batch.` : "");
      setSaid(formed.length ? `${formed.map((batch) => `${batch.batchReference} is ready: ${count(batch.itemCount, "payout", "payouts")}, ${money(Number(batch.totalAmount), batch.currency)}`).join(". ")}. Release it to send.${tail}` : tail ? `No batch was formed.${tail}` : "No approved payout waits for a batch.");
      lastReady.current = null;
      if (formed.length) setView("DRAFT");
      await load(true);
    } catch (error) { setProblem(whatWentWrong(error, "The batch could not be formed.")); } finally { setForming(false); }
  };

  const at = (key: Exclude<View, "" | "ABANDONED">) => live.filter((batch) => VIEWS[key].includes(batch.status));
  const sum = (batches: Batch[]) => batches.reduce((total, batch) => total + (batch.currency === "TZS" ? Number(batch.totalAmount) || 0 : 0), 0);
  const release = at("DRAFT").filter(byPerson), sending = at("SENDING"), done = at("COMPLETED"), held = at("SECURITY_REVIEW");
  const pick = (key: View) => setView((now) => now === key ? "" : key), shown = wantClosed ? closed : view ? at(view as keyof typeof VIEWS) : live;
  const top = Math.max(1, ready.amount, sum(at("DRAFT")), sum(sending), sum(done)), level = (amount: number) => amount ? 0.18 + 0.82 * Math.sqrt(amount / top) : 0.04;
  const stop = (name: string, Icon: FlowStop["Icon"], n: number, amount: number, empty: string, more: Partial<FlowStop> = {}): FlowStop => ({ name, Icon, value: read ? String(n) : cause ? "?" : "...", detail: n ? shortMoney(amount) : empty, level: level(amount), ...more });
  const next = !read ? null : held.length ? { text: `${count(held.length, "batch is", "batches are")} held by a safety check.`, label: "Show", go: () => setView("SECURITY_REVIEW") }
    : release.length ? { text: `${count(release.length, "batch waits", "batches wait")} for release.`, label: "Show", go: () => setView("DRAFT") }
    : ready.count ? { text: `${count(ready.count, "payout is", "payouts are")} ready to group.` } : { text: "Nothing waits on you." };

  return (
    <div className={css.desk}>
      <DeskHeader title="Batches" busy={loading} onRefresh={() => void load()}
        flow={[
          stop("Approved", Layers, ready.count, ready.amount, "none to group", { need: ready.count > 0 }),
          stop("Wait for release", LockOpen, at("DRAFT").length, sum(at("DRAFT")), "none waiting", { need: release.length > 0, on: view === "DRAFT", onPick: () => pick("DRAFT") }),
          stop("Being sent", Send, sending.length, sum(sending), "none right now", { on: view === "SENDING", onPick: () => pick("SENDING") }),
          stop("Finished", CircleCheck, done.length, sum(done), "none yet", { on: view === "COMPLETED", onPick: () => pick("COMPLETED") }),
        ]}
        foot={<>
          <DeskTabs label="Off the line" tabs={[{ name: "Held for review", count: read ? String(held.length) : "...", need: held.length > 0, on: view === "SECURITY_REVIEW", onPick: () => pick("SECURITY_REVIEW") }, { name: "Closed", count: read ? String(closedCount) : "...", on: wantClosed, onPick: () => pick("ABANDONED") }]} />
          {next ? <><p style={{ marginLeft: "auto" }} data-need={Boolean(next.go) || undefined}>{next.text}</p>{next.go ? <span><DeskNext onPick={next.go}>{next.label}</DeskNext></span> : null}</> : null}
        </>} />

      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}
      {problem ? <Why>{problem}</Why> : null}
      {cause && read ? <Why>These are the last figures. The page could not be read again.</Why> : null}

      {ready.count > 0 && !view ? (
        <section className={css.list}>
          <div className={css.tools}>
            <h2>Ready to group</h2><p>Oldest approved {ready.oldestApprovedAt ? `${waited(ready.oldestApprovedAt)} ago` : "today"}. Every account is checked again first.</p>
            <button type="button" className={css.main} disabled={forming} onClick={() => void form()}>{forming ? <Loader2 className={css.turn} aria-hidden /> : <PlusCircle aria-hidden />}Form a batch of {ready.count}</button>
          </div>
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Paid to</th><th>For</th><th>Approved</th><th>Risk</th><th className={css.right}>Amount</th></tr></thead>
              <tbody>
                {ready.preview.map((item) => (
                  <tr key={item.id} data-still>
                    <td><div className={css.who}><i aria-hidden>{initials(item.payoutAccount?.accountName ?? "")}</i><span><strong>{item.payoutAccount ? tidyName(item.payoutAccount.accountName) : "No account"}</strong><small>{item.payoutAccount ? `${providerName(item.payoutAccount.provider)} · ${item.payoutAccount.accountNumber}` : ""}</small></span></div></td>
                    <td>{sourceName(item.sourceType)}<small className={css.ref}>{item.externalReferenceId}</small></td>
                    <td>{item.approvedAt ? <>{eatDate(item.approvedAt)}<small>{eatTime(item.approvedAt)}</small></> : "Not recorded"}</td>
                    <td><span className={css.where} data-tone={["HIGH", "CRITICAL"].includes(item.riskLevel ?? "") ? "bad" : item.riskLevel === "MEDIUM" ? "need" : undefined}>{item.riskLevel ? tidyName(item.riskLevel) : "Scored on grouping"}</span></td>
                    <td className={css.right}><b>{money(item.amount, item.currency)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ready.count > ready.preview.length ? <div className={css.pager}><span>And {ready.count - ready.preview.length} more, {shortMoney(ready.amount)} in all</span></div> : null}
        </section>
      ) : null}
      {ready.autoWaiting > 0 ? <p className={css.faint}><Zap aria-hidden />{count(ready.autoWaiting, "automatic payout waits", "automatic payouts wait")} for the system. Nothing for you to do.</p> : null}

      <section className={css.list} aria-busy={loading}>
        {!shown.length ? <ListState what="batches" cause={read && !wantClosed ? null : cause} loading={loading} empty={EMPTY[view]} onRetry={() => load()} /> : (
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Batch</th><th className={css.right}>Total</th><th>Where it is</th><th>Formed</th><th>Released</th><th><span className="sr-only">Next step</span></th></tr></thead>
              <tbody>
                {shown.map((batch) => {
                  const href = recordHref("disbursement-batch", batch.id), state = STATE[batch.status] ?? { name: batch.status }, wait = batch.status === "DRAFT";
                  return (
                    <tr key={batch.id} data-still>
                      <td><div className={css.who}><i aria-hidden>{batch._count.items}</i><span><Link href={href}>{batch.batchReference}</Link><small>{count(batch._count.items, "payout", "payouts")}</small></span></div></td>
                      <td className={css.right}><b>{money(Number(batch.totalAmount), batch.currency)}</b></td>
                      <td><span className={css.where} data-tone={wait && !byPerson(batch) ? undefined : state.tone}>{wait && !byPerson(batch) ? "Waits for the daily limit" : state.name}{byPerson(batch) ? null : <Zap aria-label="Automatic" />}</span></td>
                      <td>{eatDate(batch.createdAt)}, {eatTime(batch.createdAt)}<small>{byPerson(batch) ? who(batch.formedBy) : "The system"}</small></td>
                      <td>{batch.authorizedAt ? <>{eatDate(batch.authorizedAt)}, {eatTime(batch.authorizedAt)}<small>{byPerson(batch) ? who(batch.authorizedBy) : "The system"}</small></> : <small>Not yet</small>}</td>
                      <td className={css.right}><Link className={css.step} data-main={wait && byPerson(batch) || undefined} href={href}>{wait && byPerson(batch) ? "Check and release" : "Open"}</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
