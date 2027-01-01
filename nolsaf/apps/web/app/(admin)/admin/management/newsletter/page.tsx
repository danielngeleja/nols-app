"use client";

// Who asked for travel updates by email. An address signs up in the website
// footer, confirms from the email it gets, and can leave at any time; the line
// at the top is that path, and each stop shows only the people standing there.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Loader2, MailCheck, MailQuestion, MailX, PenLine, Search, Send, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ListState, Said, Why } from "../../disbursements/_components/DeskBits";
import { eatDate, eatTime, whatWentWrong } from "../../disbursements/_components/payoutWords";
import desk from "../../disbursements/_components/desk.module.css";
import shared from "../broadcasts/broadcasts.module.css";
import NewsletterIssues from "./Issues";
import css from "./newsletter.module.css";

type Status = "PENDING" | "SUBSCRIBED" | "UNSUBSCRIBED";
type Person = { email: string; status: Status; source: string; confirmedAt: string | null; unsubscribedAt: string | null; createdAt: string; linkUntil: string | null; linkSent: boolean };
type Page = { items: Person[]; total: number; counts: Record<Status, number>; notMigrated?: boolean };
const SIZE = 25;
const STOPS: Array<{ key: Status; name: string; only: string; tone: string; Icon: LucideIcon }> = [
  { key: "PENDING", name: "To confirm", only: "Only people who have not confirmed", tone: "#b06a10", Icon: MailQuestion },
  { key: "SUBSCRIBED", name: "On the list", only: "Only people on the list", tone: "#02665e", Icon: MailCheck },
  { key: "UNSUBSCRIBED", name: "Left", only: "Only people who left", tone: "#a8400f", Icon: MailX },
];
const open = (person: Person) => person.linkSent && Boolean(person.linkUntil) && new Date(person.linkUntil!).getTime() > Date.now();

export default function NewsletterPage() {
  const [status, setStatus] = useState<Status | "">(""), [typed, setTyped] = useState(""), [query, setQuery] = useState(""), [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null), [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null);
  const [sending, setSending] = useState(""), [said, setSaid] = useState(""), [wrong, setWrong] = useState("");

  useEffect(() => { const wait = setTimeout(() => { setQuery(typed.trim()); setPage(1); }, 300); return () => clearTimeout(wait); }, [typed]);
  const load = useCallback(async () => {
    setLoading(true);
    try { const answer = await apiClient.get<Page>("/api/admin/newsletter", { params: { status: status || undefined, q: query || undefined, page, pageSize: SIZE } }); setData(answer.data); setCause(null); }
    catch (error) { setData(null); setCause(error); } finally { setLoading(false); }
  }, [status, query, page]);
  useEffect(() => { void load(); }, [load]);

  const pick = (next: Status | "") => { setData((now) => now && { ...now, items: [] }); setLoading(true); setPage(1); setStatus(next); };
  const resend = async (email: string) => {
    setSending(email); setSaid(""); setWrong("");
    try { await apiClient.post("/api/admin/newsletter/resend", { email }); setSaid(`A new link is on its way to ${email}. It works for 48 hours.`); await load(); }
    catch (error) { setWrong(whatWentWrong(error, "The link could not be sent.")); } finally { setSending(""); }
  };

  const counts = data?.counts, all = counts ? counts.PENDING + counts.SUBSCRIBED + counts.UNSUBSCRIBED : 0, pages = data ? Math.max(1, Math.ceil(data.total / SIZE)) : 1, stop = STOPS.find(({ key }) => key === status);
  return (
    <div className={shared.page}>
      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}
      {wrong ? <Why>{wrong}</Why> : null}
      <section className={shared.desk} aria-busy={loading}>
        <header className={`${shared.top} ${shared.flow}`}>
          <div><h1>Newsletter</h1></div>
          <nav aria-label="Where people stand">
            {STOPS.map(({ key, name, tone, Icon }) => <button key={key} type="button" aria-pressed={status === key} data-branch={key === "SUBSCRIBED" || undefined} data-done={counts?.[key] ? "" : undefined} style={counts?.[key] ? { ["--tone" as string]: tone } : undefined} onClick={() => pick(status === key ? "" : key)}><i><Icon aria-hidden /></i><span><small>{counts ? counts[key].toLocaleString("en-US") : "..."}</small><b>{name}</b></span></button>)}
          </nav>
          <span className={css.acts}>
            {counts?.SUBSCRIBED ? <a href="/api/admin/newsletter/export.csv" aria-label="Download the list" title="Download the list"><Download aria-hidden /></a> : null}
            <Link className={shared.write} href="/admin/management/newsletter/new"><PenLine aria-hidden /><span>Write<em> a newsletter</em></span></Link>
          </span>
        </header>
        <NewsletterIssues />
        <h2 className={css.part}>People</h2>
        {stop ? <p className={shared.only}>{stop.only}<button type="button" onClick={() => pick("")}>Show all {all.toLocaleString("en-US")}</button></p> : null}
        {all > 10 ? <label className={css.search}><Search aria-hidden /><input type="search" value={typed} placeholder="Search email" aria-label="Search email" onChange={(event) => setTyped(event.target.value)} /></label> : null}

        {!data?.items.length ? <ListState what="newsletter list" cause={cause} loading={loading} empty={data?.notMigrated ? "The newsletter table is not in the database yet." : query ? "No email matches that search." : stop ? "Nobody stands here." : "Nobody has signed up yet. The form is at the bottom of every page on the website."} onRetry={load} /> : (
          <ul className={css.people}>
            {data.items.map((person) => {
              const on = person.status === "SUBSCRIBED", left = person.status === "UNSUBSCRIBED", live = open(person), Icon = STOPS.find(({ key }) => key === person.status)!.Icon;
              return (
                <li key={person.email} data-status={person.status}>
                  <i className={css.face} aria-hidden><Icon /></i>
                  <p className={css.email}><b>{person.email}</b></p>
                  <ol className={css.path}>
                    <li data-on><b>Signed up</b><small>{eatDate(person.createdAt)}</small></li>
                    <li data-on={person.confirmedAt ? "" : undefined} data-wait={person.status === "PENDING" ? "" : undefined}><b>{person.status === "PENDING" ? live ? "Has the link" : person.linkSent ? "Link expired" : "No link sent" : person.confirmedAt ? "Confirmed" : "Never confirmed"}</b><small>{person.status === "PENDING" ? live ? `until ${eatDate(person.linkUntil!)}, ${eatTime(person.linkUntil!)}` : person.linkSent && person.linkUntil ? eatDate(person.linkUntil) : "" : person.confirmedAt ? eatDate(person.confirmedAt) : ""}</small></li>
                    {left ? <li data-on data-left><b>Left</b><small>{person.unsubscribedAt ? eatDate(person.unsubscribedAt) : ""}</small></li> : null}
                  </ol>
                  {!on && !left && !live ? <button type="button" className={desk.quiet} disabled={Boolean(sending)} onClick={() => void resend(person.email)}>{sending === person.email ? <Loader2 className={desk.turn} aria-hidden /> : <Send aria-hidden />}Send a new link</button> : <span />}
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 ? <div className={desk.pager}><span>{data!.total.toLocaleString("en-US")} people</span><button type="button" aria-label="Newer" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><b>{page} of {pages}</b><button type="button" aria-label="Older" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button></div> : null}
      </section>
    </div>
  );
}
