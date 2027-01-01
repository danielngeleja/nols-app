"use client";

// The newsletters that went out or wait, each with its line of readers filling up.

import { useCallback, useEffect, useState } from "react";
import { Ban, CalendarClock, Check, Loader2, Send, TriangleAlert, type LucideIcon } from "lucide-react";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { whileVisible } from "@/lib/whileVisible";
import { eatDate, eatTime, whatWentWrong } from "../../disbursements/_components/payoutWords";
import shared from "../broadcasts/broadcasts.module.css";
import Letter from "./Letter";
import { daysToSend, readers, type Issue, type Issues, type IssueState } from "./issueWords";
import css from "./newsletter.module.css";

const NAMES: Record<IssueState | "LATE", { name: string; Icon: LucideIcon }> = { SCHEDULED: { name: "Waiting", Icon: CalendarClock }, SENDING: { name: "Sending", Icon: Send }, SENT: { name: "Sent", Icon: Check }, STOPPED: { name: "Stopped", Icon: Ban }, LATE: { name: "Late", Icon: TriangleAlert } };
/** The sender looks every 20 seconds, so minutes past the time mean it is not running. */
const stateOf = (issue: Issue) => issue.state === "SCHEDULED" && Date.now() - new Date(issue.sendAt).getTime() > 3 * 60_000 ? "LATE" : issue.state;
const NEAR = 3;

export default function NewsletterIssues() {
  const [data, setData] = useState<Issues | null>(null), [cause, setCause] = useState(""), [all, setAll] = useState(false);
  const [open, setOpen] = useState(""), [stopping, setStopping] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const load = useCallback(async () => {
    try { const answer = await apiClient.get<Issues>("/api/admin/newsletter/issues"); setData(answer.data); setCause(""); }
    catch (error) { setCause(whatWentWrong(error, "The newsletters could not be read.")); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const moving = Boolean(data?.items.some(({ state }) => state === "SENDING" || state === "SCHEDULED"));
  useEffect(() => moving ? whileVisible(load, 15_000) : undefined, [moving, load]);

  const issue = data?.items.find(({ reference }) => reference === open), state = issue && stateOf(issue), going = issue?.state === "SCHEDULED" || issue?.state === "SENDING";
  const stop = async () => {
    setBusy(true); setWrong("");
    try { await apiClient.post(`/api/admin/newsletter/issues/${open}/stop`); setOpen(""); await load(); }
    catch (error) { setWrong(whatWentWrong(error, "The newsletter could not be stopped.")); } finally { setBusy(false); }
  };
  if (cause && !data) return <p className={css.issuesWrong} role="alert">{cause}<button type="button" onClick={() => void load()}>Try again</button></p>;
  if (!data?.items.length) return null;
  const Gate = state ? NAMES[state].Icon : Check;
  return (
    <section className={css.letters} aria-label="Newsletters">
      <h2 className={css.part}>Newsletters</h2>
      <ul className={css.issues}>
        {data.items.slice(0, all ? undefined : NEAR).map((one) => {
          const now = stateOf(one), { name, Icon } = NAMES[now], total = one.sent + one.waiting + one.failed + one.skipped || one.expected;
          return (
            <li key={one.reference}><button type="button" data-state={now} onClick={() => { setOpen(one.reference); setStopping(false); setWrong(""); }}>
              <i><Icon aria-hidden /></i>
              <span><b>{one.subject}</b><small>{eatDate(one.sendAt)}, {eatTime(one.sendAt)}</small></span>
              <span className={css.fill} aria-hidden><em style={{ width: `${total ? one.sent / total * 100 : 0}%` }} /></span>
              <span><b>{one.startedAt ? `${one.sent.toLocaleString("en-US")} of ${readers(total)}` : readers(one.expected)}</b><small>{name}{one.failed ? `, ${one.failed.toLocaleString("en-US")} failed` : ""}</small></span>
            </button></li>
          );
        })}
      </ul>
      {data.items.length > NEAR ? <button type="button" className={css.more} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show the latest only" : `Show all ${data.items.length}`}</button> : null}

      <Popup open={Boolean(issue)} busy={busy} onClose={() => setOpen("")} title={issue?.subject ?? ""} note={issue?.by ? `Written by ${issue.by}` : ""}
        foot={issue && (going || wrong) ? <div className={shared.go}>
          {wrong ? <p className={shared.wrong} role="alert">{wrong}</p> : null}
          {!going ? null : !stopping ? <button type="button" className={shared.calm} data-stop onClick={() => setStopping(true)}><Ban aria-hidden />Stop this newsletter</button>
            : <><p className={shared.ask}>{issue.startedAt ? "People who already got it keep it. Nobody else gets it." : "Nobody will get it."}</p><div className={shared.two}><button type="button" className={shared.calm} disabled={busy} onClick={() => setStopping(false)}>Let it go on</button><button type="button" className={shared.calm} data-stop data-sure disabled={busy} onClick={() => void stop()}>{busy ? <Loader2 className={shared.turn} aria-hidden /> : null}Yes, stop it</button></div></>}
        </div> : null}>
        {issue && state ? (
          <div className={shared.road} data-state={state}>
            <Letter {...issue} />
            <i className={shared.wire} aria-hidden />
            <p className={shared.gate}><i><Gate aria-hidden /></i><span><b>{NAMES[state].name}</b><small>{eatDate(issue.finishedAt ?? issue.startedAt ?? issue.sendAt)}, {eatTime(issue.finishedAt ?? issue.startedAt ?? issue.sendAt)}</small></span></p>
            {issue.startedAt ? <><div className={shared.bar} aria-hidden>{([["sent", issue.sent], ["failed", issue.failed], ["waiting", issue.waiting]] as const).map(([part, n]) => n ? <i key={part} data-part={part} style={{ flexGrow: n }} /> : null)}</div>
              <p className={shared.facts}>
                <span data-part="sent"><em /><b>{issue.sent.toLocaleString("en-US")}</b>sent</span>
                {issue.failed ? <span data-part="failed"><em /><b>{issue.failed.toLocaleString("en-US")}</b>failed</span> : null}
                {issue.waiting ? <span data-part="waiting"><em /><b>{issue.waiting.toLocaleString("en-US")}</b>to go</span> : null}
                {issue.skipped ? <span><b>{issue.skipped.toLocaleString("en-US")}</b>not sent, left or stopped</span> : null}
              </p></> : <p className={shared.facts}><span>To <b>{readers(issue.expected)}</b></span></p>}
            {state === "LATE" || !data.mailReady && going ? <p className={shared.late} role="status">{data.mailReady ? "The sender is not running. This goes out as soon as it starts again." : "No email service is set on this server, so nothing leaves."}</p>
              : issue.waiting > data.daily ? <p className={shared.hint}>At most {data.daily} leave in a day, so the rest takes about {daysToSend(issue.waiting, data.daily)} days.</p> : null}
          </div>
        ) : null}
      </Popup>
    </section>
  );
}
