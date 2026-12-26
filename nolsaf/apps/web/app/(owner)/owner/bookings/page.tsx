"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ChevronLeft, ChevronRight, KeyRound, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { dayWordsFor, detailsHref, GROUP_WORDS, nextJob, pageList, place, type OwnerBooking } from "@/components/owner/bookingRow";
import { StaySteps, StayWire } from "@/components/owner/StayPath";
import { easyName, plural, tzs } from "@/components/owner/lineDays";
import css from "@/components/owner/owner-bookings.module.css";

const STAGES = [
  { key: "all", label: "All" },
  { key: "waiting", label: "Coming" },
  { key: "checked-in", label: "Staying" },
  { key: "checked-out", label: "Left" },
  { key: "cancelled", label: "Cancelled" },
] as const;
type Stage = (typeof STAGES)[number]["key"];

type Answer = {
  counts: Record<Stage, number>;
  today: { leaving: number; arriving: number; missed: number };
  homes: string[];
  total: number;
  page: number;
  pages: number;
  size: number;
  share: number;
  items: OwnerBooking[];
};

export default function OwnerBookingsPage() {
  const router = useRouter();
  const params = useSearchParams();
  // The menu and other pages link here with ?tab=waiting and the like.
  const tab = params?.get("tab");
  const stage: Stage = STAGES.find((s) => s.key === tab)?.key ?? "all";

  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [home, setHome] = useState("");
  const [page, setPage] = useState(1);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<string | null>(null);
  const turn = useRef(0);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const wait = window.setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(wait);
  }, [typed]);

  const load = useCallback(async (quiet = false) => {
    const mine = ++turn.current;
    if (!quiet) setBusy(true);
    try {
      const { data } = await apiClient.get<Answer>("/api/owner/bookings/list", { params: { stage, page, ...(q ? { q } : {}), ...(home ? { home } : {}) } });
      if (mine !== turn.current) return;
      setAnswer(data);
      setProblem(null);
      setNow(Date.now());
    } catch (err) {
      // A quiet refresh that fails leaves the list as it was.
      if (mine === turn.current && !quiet) setProblem(err ?? true);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [stage, page, q, home]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const choose = (next: Stage) => {
    setPage(1);
    setOpen(null);
    const query = new URLSearchParams(params?.toString() ?? "");
    if (next === "all") query.delete("tab");
    else query.set("tab", next);
    router.replace(`/owner/bookings${query.size ? `?${query}` : ""}`, { scroll: false });
  };
  const turnTo = (next: number) => {
    setPage(next);
    setOpen(null);
    list.current?.scrollIntoView({ block: "start" });
  };
  const clear = () => { setTyped(""); setQ(""); setHome(""); choose("all"); };

  const today = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Dar_es_Salaam" }).format(now);
  const narrowed = Boolean(q || home || stage !== "all");
  const items = answer?.items ?? [];

  return (
    <div className="w-full pb-6">
      <section className={css.card} aria-label="Bookings">
        <header className={css.top}>
          <div>
            <h1>Bookings</h1>
            <p>{today}. {answer ? dayWordsFor(answer.today) : ""}</p>
          </div>
          <Link href="/owner/bookings/validate" className={css.go}><KeyRound aria-hidden /> Check a code</Link>
        </header>

        <div className={css.path} role="group" aria-label="Show">
          {STAGES.map((s) => (
            <button key={s.key} type="button" data-stage={s.key} aria-pressed={stage === s.key} onClick={() => choose(s.key)}>
              <b>{answer ? answer.counts[s.key].toLocaleString("en-US") : "-"}</b>{s.label}
            </button>
          ))}
        </div>

        <div className={css.find} role="search">
          <label className={css.box}>
            <Search aria-hidden />
            <input type="search" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} aria-label="Search bookings" placeholder="Guest, home or booking reference" />
          </label>
          {(answer?.homes.length ?? 0) > 1 && (
            <label className={`${css.box} ${css.homes}`}>
              <Building2 aria-hidden />
              <select value={home} aria-label="Home" onChange={(e) => { setHome(e.target.value); setPage(1); }}>
                <option value="">All homes</option>
                {answer?.homes.map((title) => <option key={title} value={title}>{easyName(title)}</option>)}
              </select>
            </label>
          )}
        </div>

        {problem ? (
          <div className={css.trouble}><PageProblem compact what="bookings" title="Your bookings did not open" cause={problem} onRetry={() => load()} /></div>
        ) : !answer ? (
          <div className={css.wait} role="status" aria-label="Loading your bookings">{[0, 1, 2, 3, 4].map((i) => <i key={i} />)}</div>
        ) : items.length === 0 ? (
          <div className={css.empty} role="status">
            {narrowed ? <><p>No booking here.</p><button type="button" onClick={clear}>Show all bookings</button></>
              : <><p>No bookings yet. Guests can book the dates you keep free.</p><Link href="/owner/properties/availability">Open your dates</Link></>}
          </div>
        ) : (
          <section ref={list} className={`${css.list} ${busy ? css.old : ""}`} aria-busy={busy} aria-label="Your bookings">
            {items.map((b, i) => {
              const group = GROUP_WORDS[b.group];
              return (
                <Fragment key={b.bookingReference}>
                  {(i === 0 || GROUP_WORDS[items[i - 1].group].title !== group.title) && <div className={css.day} data-group={b.group}>{group.title}<span>{group.note}</span></div>}
                  <Row booking={b} now={now} open={open === b.bookingReference} onOpen={() => setOpen((old) => (old === b.bookingReference ? null : b.bookingReference))} />
                </Fragment>
              );
            })}
          </section>
        )}

        {answer && !problem && items.length > 0 && (
          <footer className={css.foot}>
            <p>
              <b>{plural(answer.total, "booking", "bookings")}</b>
              {stage !== "cancelled" && <>, your share <b>{tzs(answer.share)}</b>{answer.counts.cancelled > 0 && stage === "all" ? " without cancelled ones" : ""}</>}
            </p>
            {answer.pages > 1 && (
              <nav className={css.pages} aria-label="Pages">
                <button type="button" aria-label="Page before" disabled={answer.page <= 1} onClick={() => turnTo(answer.page - 1)}><ChevronLeft aria-hidden /></button>
                {pageList(answer.page, answer.pages).map((p, i) => (p
                  ? <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === answer.page ? "page" : undefined} onClick={() => turnTo(p)}>{p}</button>
                  : <span key={`gap-${i}`} aria-hidden>...</span>))}
                <button type="button" aria-label="Next page" disabled={answer.page >= answer.pages} onClick={() => turnTo(answer.page + 1)}><ChevronRight aria-hidden /></button>
              </nav>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}

function Row({ booking: b, now, open, onOpen }: { booking: OwnerBooking; now: number; open: boolean; onOpen: () => void }) {
  const job = nextJob(b);

  return (
    <>
      <div className={css.row}>
        <div className={css.who}>
          <button type="button" aria-expanded={open} onClick={onOpen}>{easyName(b.guestName)}</button>
          <span>{place(b)}</span>
        </div>
        <StayWire booking={b} now={now} />
        <div className={css.share}>{b.group === "cancelled" ? <span className={css.none}>No income</span> : b.share > 0 ? tzs(b.share) : <span className={css.none}>Not set</span>}</div>
        <Link href={job.href} className={css.job} data-now={job.now || undefined} aria-label={`${job.label}: ${easyName(b.guestName)}`}>{job.label}</Link>
      </div>
      {open && (
        <div className={css.open}>
          <StaySteps booking={b} now={now} />
          {job.href !== detailsHref(b) && <div className={css.links}><Link href={detailsHref(b)}>All details</Link></div>}
        </div>
      )}
    </>
  );
}
