"use client";

// The payout queue: every shilling on its way from NoLSAF to a payee. The line
// at the top shows where the money stands and which gates wait for a person;
// each stop filters the list. A payout opens in a popup with its history and
// the one thing to do next. Data: /api/admin/disbursements.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, BadgeCheck, ChevronLeft, ChevronRight, CircleCheck, FileText, Layers, Loader2, LockOpen, PlusCircle, Radio, Search, Send, UserCheck, X, Zap, type LucideIcon } from "lucide-react";
import DeskHeader, { DeskNext, DeskTabs } from "@/components/admin/DeskHeader";
import PageProblem from "@/components/ui/PageProblem";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";
import { whileVisible } from "@/lib/whileVisible";
import NewRequest, { type RequestDraft } from "./_components/NewRequest";
import PayoutLine, { type LineStop } from "./_components/PayoutLine";
import PayoutRecord from "./_components/PayoutRecord";
import Safeguards from "./_components/Safeguards";
import { ROAD, SOURCES, STALE_MINUTES, STATUS_NAME, count, eatDate, eatTime, initials, isStale, money, providerName, shortMoney, sourceName, statusName, tidyName, waited, whatWentWrong, type Controls, type Payout, type Stats, type Totals } from "./_components/payoutWords";
import css from "./_components/desk.module.css";

type Lane = "" | "AUTO" | "ADMIN";
const PAGE_SIZES = [25, 50, 100];
const EMPTY_DRAFT: RequestDraft = { sourceType: "OWNER_INVOICE", sourceId: "", payoutAccountId: "", remarks: "" };
const STOPS: Record<(typeof ROAD)[number], { Icon: LucideIcon; empty: string; then?: string }> = {
  REQUESTED: { Icon: FileText, empty: "none to approve", then: "you approve" }, APPROVED: { Icon: BadgeCheck, empty: "none waiting", then: "joins a batch" }, BATCHED: { Icon: Layers, empty: "none to release", then: "released with a code" },
  AUTHORIZED: { Icon: LockOpen, empty: "none to send", then: "about to be sent" }, SUBMITTED: { Icon: Send, empty: "none just sent", then: "awaiting a reply" }, PROCESSING: { Icon: Radio, empty: "none at AzamPay", then: "AzamPay is paying" }, PAID: { Icon: CircleCheck, empty: "none today" },
};

/** How far along the road a payout is, drawn small. */
function Progress({ payout }: { payout: Payout }) {
  const off = payout.status === "FAILED" || payout.status === "SECURITY_REVIEW";
  const reached = off ? (payout.submittedAt ? 5 : payout.batchId ? 3 : 2) : ROAD.indexOf(payout.status as (typeof ROAD)[number]) + 1;
  return <span className={css.progress} data-off={off || undefined} aria-hidden>{ROAD.map((step, i) => <i key={step} data-on={i < reached || undefined} />)}</span>;
}

function DisbursementsView() {
  const recordHref = useAdminHref(), params = useSearchParams(), router = useRouter(), pathname = usePathname();
  // The address holds the filters, so the sidebar, other desks and Back all agree.
  const status = params.get("status") ?? "", urlQuery = params.get("q") ?? "", urlSource = params.get("source") ?? "";
  const source = SOURCES[urlSource] ? urlSource : "";
  const [lane, setLane] = useState<Lane>(""), [page, setPage] = useState(1), [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [query, setQuery] = useState(urlQuery), [asked, setAsked] = useState(urlQuery);
  const [items, setItems] = useState<Payout[]>([]), [total, setTotal] = useState(0), [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null);
  const [controls, setControls] = useState<Controls | null>(null), [controlsCause, setControlsCause] = useState<unknown>(null), [guards, setGuards] = useState(false);
  const [open, setOpen] = useState<Payout | null>(null), [draft, setDraft] = useState<RequestDraft | null>(null);
  const [busy, setBusy] = useState(""), [problem, setProblem] = useState(""), [said, setSaid] = useState("");

  useEffect(() => { setQuery(urlQuery); setAsked(urlQuery); setPage(1); }, [urlQuery]);
  useEffect(() => { setPage(1); }, [status, source]);
  useEffect(() => {
    if (query.trim() === asked) return;
    const timer = setTimeout(() => { setAsked(query.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [query, asked]);

  // Other desks link here with something they just approved: open the request ready filled.
  useEffect(() => {
    const type = params.get("sourceType") ?? "", id = params.get("sourceId") ?? "";
    if (SOURCES[type] && id) setDraft({ ...EMPTY_DRAFT, sourceType: type, sourceId: id });
    // Read once on arrival; the form belongs to the admin after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Only the latest read may fill the page, so a slow old answer never replaces a newer one.
  const turn = useRef(0);
  const load = useCallback(async (silent = false) => {
    const mine = ++turn.current;
    if (!silent) setLoading(true);
    try {
      const { data } = await apiClient.get("/api/admin/disbursements", { params: { page, pageSize, status: status || undefined, sourceType: source || undefined, q: asked || undefined, lane: lane || undefined } });
      if (mine !== turn.current) return;
      const rows: Payout[] = data?.disbursements ?? [];
      setItems(rows); setTotal(data?.total ?? 0); setStats(data?.stats ?? null); setCause(null);
      setOpen((now) => now && (rows.find((row) => row.id === now.id) ?? now));
    } catch (error) {
      // A background read that fails leaves the last good figures in place.
      if (mine === turn.current && !silent) setCause(error);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [status, source, page, pageSize, asked, lane]);
  const loadControls = useCallback(async () => {
    try { setControls((await apiClient.get("/api/admin/disbursements/controls")).data ?? null); setControlsCause(null); } catch (error) { setControls(null); setControlsCause(error); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadControls(); }, [loadControls]);

  // While money is moving, read again every 30 seconds so AzamPay's answer shows by itself.
  const stage = (key: string): Totals => stats?.pipeline?.[key] ?? { count: 0, amount: 0 };
  const moving = useMemo(() => items.some((item) => ["SUBMITTED", "PROCESSING"].includes(item.status)), [items]);
  useEffect(() => {
    if ((!moving && !stats?.stuck) || busy) return;
    return whileVisible(() => load(true), 30_000);
  }, [moving, stats?.stuck, busy, load]);

  const go = (change: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(change)) { if (value) next.set(key, value); else next.delete(key); }
    router.push(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
    setPage(1);
  };
  const pick = (value: string) => go({ status: status === value ? "" : value });
  const clear = () => { setLane(""); setQuery(""); setAsked(""); go({ status: "", source: "", q: "" }); };
  const show = (payout: Payout) => { setProblem(""); setSaid(""); setOpen(payout); };

  const act = async (payout: Payout, action: "approve" | "check-status") => {
    setBusy(`${action}-${payout.id}`); setProblem(""); setSaid("");
    try {
      const { data } = await apiClient.post(`/api/admin/disbursements/${payout.id}/${action}`);
      const now: string = data?.disbursement?.status ?? payout.status;
      setOpen((shown) => shown?.id === payout.id ? { ...shown, ...data?.disbursement, payoutAccount: shown.payoutAccount, stoppedBecause: shown.stoppedBecause } : shown);
      setSaid(action === "approve" ? "Approved. It joins the next batch." : now === "PAID" ? "AzamPay says it is paid." : now === "FAILED" ? "AzamPay says it failed." : "AzamPay has no final answer yet.");
      await load(true);
    } catch (error) {
      setProblem(whatWentWrong(error, action === "approve" ? "It could not be approved." : "AzamPay could not be asked."));
    } finally { setBusy(""); }
  };
  const again = (payout: Payout) => {
    const { payoutAccount: account } = payout;
    setOpen(null);
    setDraft({ sourceType: payout.sourceType, sourceId: String(payout.sourceId), payoutAccountId: account?.id ? String(account.id) : "", remarks: payout.remarks ?? "", from: account?.id ? { name: account.accountName, provider: account.provider, number: account.accountNumber } : undefined });
  };

  const stops: LineStop[] = ROAD.map((key) => {
    const { count: n, amount } = stage(key), today = stats?.paidToday, paid = key === "PAID";
    return {
      status: key, name: STATUS_NAME[key], Icon: STOPS[key].Icon, count: n, amount, value: stats ? String(n) : loading ? "..." : "?",
      detail: !stats ? "" : paid ? (today?.count ? `${shortMoney(today.amount)} today` : STOPS.PAID.empty) : (n ? STOPS[key].then : null) ?? STOPS[key].empty,
      need: key === "REQUESTED" ? n > 0 : key === "BATCHED" ? Boolean(stats?.batchesAwaitingRelease) : false, on: status === key, onPick: () => pick(key),
    };
  });

  // The one next move: money that is stopped or unanswered first, then the gates, then failures.
  const held = stage("SECURITY_REVIEW").count;
  const next: { text: string; label?: string; href?: string; onPick?: () => void; need?: boolean } | null = !stats ? null
    : held ? { text: `${count(held, "payout is", "payouts are")} held by a safety check.`, label: "Review", href: "/admin/disbursements/security-review", need: true }
    : stats.stuck ? { text: `${count(stats.stuck, "payout has", "payouts have")} no result after ${STALE_MINUTES} minutes.`, label: "Show them", onPick: () => go({ status: stage("PROCESSING").count ? "PROCESSING" : "SUBMITTED" }), need: true }
    : stats.batchesAwaitingRelease ? { text: `${count(stats.batchesAwaitingRelease, "batch waits", "batches wait")} for your code.`, label: "Release", href: "/admin/disbursements/batches", need: true }
    : stats.adminToApprove ? { text: `${count(stats.adminToApprove, "request waits", "requests wait")} for approval.`, label: "Show them", onPick: () => go({ status: "REQUESTED" }), need: true }
    : stats.failed ? { text: `${count(stats.failed, "payout", "payouts")} failed.`, label: "See why", onPick: () => go({ status: "FAILED" }) }
    : { text: "Nothing waits on you." };

  const filtered = Boolean(status || source || lane || query), pages = Math.max(1, Math.ceil(total / pageSize)), first = total ? (page - 1) * pageSize + 1 : 0;
  return (
    <div className={css.desk}>
      <DeskHeader title="Disbursements" busy={loading} onRefresh={() => { void load(); void loadControls(); }} links={[{ href: "/admin/finance", label: "All revenue" }]}
        scene={<PayoutLine stops={stops} controls={controls} onControls={() => setGuards(true)} />}
        foot={<>
          <DeskTabs label="Off the line" tabs={[["FAILED", "Failed", stats?.failed], ["SECURITY_REVIEW", "Held for review", held]].map(([key, name, n]) => ({ name: String(name), count: stats ? String(n ?? 0) : "...", need: Number(n) > 0, on: status === key, onPick: () => pick(String(key)) }))} />
          {next ? <><p style={{ marginLeft: "auto" }} data-need={next.need || undefined}>{next.text}</p>{next.label ? <span><DeskNext href={next.href} onPick={next.onPick}>{next.label}</DeskNext></span> : null}</> : null}
        </>} />

      {said && !open ? <p className={css.said} role="status"><CircleCheck aria-hidden />{said}<button type="button" aria-label="Close message" onClick={() => setSaid("")}><X aria-hidden /></button></p> : null}
      {cause && items.length ? <p className={css.why} role="alert"><AlertTriangle aria-hidden />{whatWentWrong(cause, "The list could not be read again. These are the last figures.")}</p> : null}

      <section className={css.list} aria-busy={loading}>
        <div className={css.tools}>
          <label className={css.search}><Search aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, reference, or last 4 digits of the account" aria-label="Search payouts" />{query ? <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X aria-hidden /></button> : null}</label>
          <select value={source} onChange={(event) => go({ source: event.target.value })} aria-label="What the payout is for"><option value="">Every kind</option>{Object.entries(SOURCES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
          <div className={css.lanes} role="group" aria-label="Who approves it">
            {([["", "All", null], ["AUTO", "Automatic", Zap], ["ADMIN", "Admin", UserCheck]] as Array<[Lane, string, LucideIcon | null]>).map(([value, name, Icon]) => <button key={name} type="button" aria-pressed={lane === value} onClick={() => { setLane(value); setPage(1); }}>{Icon ? <Icon aria-hidden /> : null}{name}</button>)}
          </div>
          {filtered ? <button type="button" className={css.quiet} onClick={clear}>Show all</button> : null}
          <button type="button" className={css.main} onClick={() => setDraft(EMPTY_DRAFT)}><PlusCircle aria-hidden />New request</button>
        </div>

        {cause && !items.length ? <PageProblem what="payouts" title="The payouts did not open" cause={cause} onRetry={() => load()} compact />
          : loading && !items.length ? <p className={css.empty}><Loader2 className={css.turn} aria-hidden />Reading the payouts</p>
          : !items.length ? <p className={css.empty}>{filtered ? "No payout matches." : "No payouts yet."}</p> : (
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Paid to</th><th>For</th><th className={css.right}>Amount</th><th>Where it is</th><th>Requested</th><th><span className="sr-only">Next step</span></th></tr></thead>
              <tbody>
                {items.map((item) => {
                  const stale = isStale(item), off = ["FAILED", "SECURITY_REVIEW"].includes(item.status), name = tidyName(item.payoutAccount.accountName);
                  const note = item.stoppedBecause || (off ? item.securityReviewReason || item.providerMessage : null) || (stale ? `No result for ${waited(item.submittedAt!)}` : null);
                  const batch = item.batchId && ["BATCHED", "AUTHORIZED"].includes(item.status);
                  return (
                    <tr key={item.id} onClick={() => show(item)}>
                      <td><div className={css.who}><i aria-hidden>{initials(item.payoutAccount.accountName)}</i><span><button type="button" onClick={(event) => { event.stopPropagation(); show(item); }}>{name}</button><small>{providerName(item.payoutAccount.provider)} · {item.payoutAccount.accountNumber}</small></span></div></td>
                      <td>{sourceName(item.sourceType)}<small className={css.ref}>{item.externalReferenceId}</small></td>
                      <td className={css.right}><b>{money(item.amount, item.currency)}</b></td>
                      <td><span className={css.where} data-tone={off ? "bad" : note || item.status === "REQUESTED" ? "need" : item.status === "PAID" ? "paid" : undefined}><Progress payout={item} />{statusName(item.status)}{item.releaseLane === "AUTO" ? <Zap aria-label="Automatic" /> : null}</span>{note ? <small className={css.note} title={note}>{note}</small> : null}</td>
                      <td>{eatDate(item.createdAt)}<small>{eatTime(item.createdAt)}</small></td>
                      <td className={css.right} onClick={(event) => event.stopPropagation()}>
                        {item.status === "SECURITY_REVIEW" ? <Link className={css.step} href="/admin/disbursements/security-review">Review</Link>
                          : batch ? <Link className={css.step} href={recordHref("disbursement-batch", item.batchId!)}>Batch</Link>
                          : <button type="button" className={css.step} data-main={item.status === "REQUESTED" || undefined} onClick={() => show(item)}>{item.status === "REQUESTED" ? "Check and approve" : "Open"}</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > 0 ? (
          <div className={css.pager}>
            <span>{first} to {Math.min(page * pageSize, total)} of {total}</span>
            <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} aria-label="Rows on a page">{PAGE_SIZES.map((size) => <option key={size} value={size}>{size} a page</option>)}</select>
            <button type="button" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage((now) => Math.max(1, now - 1))}><ChevronLeft aria-hidden /></button>
            <b>{page} / {pages}</b>
            <button type="button" aria-label="Next page" disabled={page >= pages || loading} onClick={() => setPage((now) => Math.min(pages, now + 1))}><ChevronRight aria-hidden /></button>
          </div>
        ) : null}
      </section>

      {open ? <PayoutRecord key={open.id} payout={open} batchHref={open.batchId ? recordHref("disbursement-batch", open.batchId) : null} busy={busy} problem={problem} said={said} onAct={(payout, action) => void act(payout, action)} onAgain={again} onClose={() => { setOpen(null); setProblem(""); setSaid(""); }} /> : null}
      {draft ? <NewRequest draft={draft} onClose={() => setDraft(null)} onDone={() => { setDraft(null); setSaid("Requested. It now waits for approval."); void load(true); }} /> : null}
      {guards ? <Safeguards controls={controls} cause={controlsCause} onRetry={loadControls} onClose={() => setGuards(false)} /> : null}
    </div>
  );
}

/** useSearchParams() needs a Suspense boundary, or the server and browser renders disagree. */
export default function AdminDisbursementsPage() {
  return <Suspense fallback={null}><DisbursementsView /></Suspense>;
}
