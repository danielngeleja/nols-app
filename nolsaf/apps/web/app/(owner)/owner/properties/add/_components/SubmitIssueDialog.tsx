"use client";

/**
 * Shown when a listing cannot move on or be submitted. Each problem gets its own fix:
 * a new date right here, a request to NoLSAF, or a jump to the exact step.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowRight, CalendarX2, Check, Clock3, ImageOff, Loader2, Lock, RefreshCw, Send, WifiOff, X } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import { LINE_LABEL, LineTiles, useLineRequest, type SalesLine } from "@/components/sales/SalesLineRequest";
import { firstOfNextMonth, todayEat, yearAfter, type ListingIssue } from "./listingIssue";

const primary = "inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-sm font-semibold text-white no-underline transition hover:bg-[#02554e] hover:no-underline disabled:cursor-default disabled:opacity-60 [font-family:inherit]";
const secondary = "box-border inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-md border border-solid border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 no-underline transition hover:bg-slate-50 hover:no-underline [font-family:inherit]";
const nice = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Not set");

type Props = {
  issue: ListingIssue;
  onClose: () => void;
  /** Opens a listing step. */
  onStep: (step: number) => void;
  onRetry: () => void;
  /** Saves the new date, then submits. */
  onDate: (day: string) => void;
  /** Where to follow a long-stay request (assisted listings). */
  requestHref?: string;
  leaveHref?: string;
};

export function SubmitIssueDialog(props: Props) {
  const { issue, onClose } = props;
  const cardRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cardRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus?.(); };
    // Once per opening: focusing again on every parent render would steal the date field's focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="submit-issue-title" className="relative box-border w-full max-w-md rounded-xl bg-white p-5 shadow-2xl outline-none">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-8 w-8 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" aria-hidden /></button>
        <Body {...props} issue={issue} />
      </div>
    </div>
  );
}

function Head({ icon, title, text, calm }: { icon: ReactNode; title: string; text: ReactNode; calm?: boolean }) {
  return (
    <div className="flex items-start gap-3 pr-8">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${calm ? "bg-[#02665e]/10 text-[#02665e]" : "bg-amber-50 text-amber-700"}`}>{icon}</span>
      <div className="min-w-0">
        <h2 id="submit-issue-title" className="m-0 text-base font-semibold leading-snug text-slate-900">{title}</h2>
        <p className="m-0 mt-0.5 text-sm leading-relaxed text-slate-600">{text}</p>
      </div>
    </div>
  );
}

function Body({ issue, onClose, onStep, onRetry, onDate, requestHref, leaveHref }: Props) {
  if (issue.kind === "date") return <DateFix issue={issue} onDate={onDate} onStep={onStep} />;
  if (issue.kind === "line") return <LineFix line={issue.line} held={issue.held as SalesLine[]} requested={issue.requested as SalesLine[]} onClose={onClose} onRetry={onRetry} leaveHref={leaveHref} />;
  if (issue.kind === "missing") {
    return (
      <>
        <Head icon={<AlertCircle className="h-5 w-5" aria-hidden />} title={issue.items.length === 1 ? "One thing left" : `${issue.items.length} things left`} text="Tap one to finish it." />
        <ul className="m-0 mt-4 list-none space-y-2 p-0">
          {issue.items.map((item) => (
            <li key={item.label}>
              <button type="button" onClick={() => onStep(item.step)} className="group box-border flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border border-solid border-slate-200 bg-white px-3 py-2 text-left text-sm font-medium text-slate-800 hover:border-[#02665e] hover:bg-[#02665e]/[0.04] [font-family:inherit]">
                <span className="h-4 w-4 shrink-0 rounded-full border-2 border-dashed border-amber-400" aria-hidden />
                <span className="min-w-0 flex-1">{item.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#02665e]" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (issue.kind === "step") {
    return (
      <>
        <Head icon={<AlertCircle className="h-5 w-5" aria-hidden />} title={issue.title} text={issue.text} />
        <div className="mt-5 flex gap-2"><button type="button" className={primary} onClick={() => onStep(issue.step)}>{issue.action}<ArrowRight className="h-4 w-4" aria-hidden /></button></div>
      </>
    );
  }
  if (issue.kind === "retry") {
    return (
      <>
        <Head icon={issue.title === "No connection" ? <WifiOff className="h-5 w-5" aria-hidden /> : <AlertCircle className="h-5 w-5" aria-hidden />} title={issue.title} text={issue.text} />
        <div className="mt-5 flex gap-2"><button type="button" className={primary} onClick={onRetry}><RefreshCw className="h-4 w-4" aria-hidden />Try again</button></div>
      </>
    );
  }
  if (issue.kind === "list") {
    return (
      <>
        <Head icon={<AlertCircle className="h-5 w-5" aria-hidden />} title={issue.title} text={issue.text} />
        <ul className="m-0 mt-4 list-none space-y-2.5 rounded-lg bg-slate-50 px-4 py-3">
          {issue.items.map((item) => (
            <li key={item} className="flex items-start gap-3 text-sm leading-relaxed text-slate-800">
              <span className="mt-1 box-border h-3.5 w-3.5 shrink-0 rounded-full border-2 border-dashed border-amber-400" aria-hidden />{item}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex gap-2"><button type="button" className={primary} onClick={onClose}>Fix it</button></div>
      </>
    );
  }
  if (issue.kind === "upload") {
    const one = issue.count === 1;
    return (
      <>
        <Head icon={<ImageOff className="h-5 w-5" aria-hidden />} title={`${issue.count} ${one ? "photo" : "photos"} did not upload`}
          text={issue.signedOut ? `You were signed out. Sign in, come back here, then choose ${one ? "it" : "them"} again.` : `Your other photos are fine. Check your internet, then choose ${one ? "it" : "them"} again.`} />
        <div className="mt-5 flex gap-2">
          {issue.signedOut ? <a href="/login" target="_blank" rel="noopener" className={secondary}>Sign in</a> : null}
          <button type="button" className={primary} onClick={onClose}>Got it</button>
        </div>
      </>
    );
  }
  if (issue.kind === "reload") {
    return (
      <>
        <Head icon={<WifiOff className="h-5 w-5" aria-hidden />} title="This listing did not open" text="Reload before you change anything, so your saved details stay safe." />
        <div className="mt-5 flex gap-2"><button type="button" className={primary} onClick={() => window.location.reload()}><RefreshCw className="h-4 w-4" aria-hidden />Reload</button></div>
      </>
    );
  }
  const waiting = issue.kind === "owner_switch";
  return (
    <>
      <Head calm={waiting} icon={waiting ? <Clock3 className="h-5 w-5" aria-hidden /> : <AlertCircle className="h-5 w-5" aria-hidden />} title={issue.title} text={issue.text} />
      <div className="mt-5 flex gap-2">
        {waiting && requestHref
          ? <><button type="button" className={secondary} onClick={onClose}>Later</button><a href={requestHref} className={primary}>Check request<ArrowRight className="h-4 w-4" aria-hidden /></a></>
          : <button type="button" className={primary} onClick={onClose}>Got it</button>}
      </div>
    </>
  );
}

function DateFix({ issue, onDate, onStep }: { issue: Extract<ListingIssue, { kind: "date" }>; onDate: (day: string) => void; onStep: (step: number) => void }) {
  const today = todayEat();
  const next = firstOfNextMonth(today);
  const [day, setDay] = useState(today);
  const pick = (value: string, label: string) => (
    <button type="button" aria-pressed={day === value} onClick={() => setDay(value)}
      className={`box-border min-h-14 flex-1 cursor-pointer rounded-lg border border-solid px-3 py-2 text-left [font-family:inherit] ${day === value ? "border-[#02665e] bg-[#02665e]/[0.06] text-[#02665e]" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}>
      <span className="block text-sm font-semibold">{label}</span><span className="block text-xs">{nice(value)}</span>
    </button>
  );
  return (
    <>
      <Head icon={<CalendarX2 className="h-5 w-5" aria-hidden />} title={issue.late ? "Move-in date is too far away" : "The move-in date has passed"}
        text={issue.late ? "Choose a day within the next 12 months." : "When can a tenant move in now?"} />
      <div className="mt-4 flex items-center gap-3 rounded-lg bg-slate-50 px-4 py-3" aria-live="polite">
        <span className="text-sm text-slate-500 line-through">{nice(issue.date)}</span>
        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <strong className="text-lg font-bold text-[#02665e]">{nice(day)}</strong>
      </div>
      <div className="mt-3 flex gap-2">{pick(today, "Now")}{pick(next, "Next month")}</div>
      <div className="mt-3"><DatePickerField label="Another day" value={day} min={today} max={yearAfter(today)} size="sm" squared strongBorder widthClassName="w-full" onChangeAction={(iso) => { const value = String(iso).slice(0, 10); if (value) setDay(value); }} /></div>
      <div className="mt-5 flex gap-2">
        <button type="button" className={secondary} onClick={() => onStep(2)}>See all terms</button>
        <button type="button" className={primary} onClick={() => onDate(day)}><Check className="h-4 w-4" aria-hidden />Save and submit</button>
      </div>
    </>
  );
}

function LineFix({ line, held, requested, onClose, onRetry, leaveHref }: { line: SalesLine; held: SalesLine[]; requested: SalesLine[]; onClose: () => void; onRetry: () => void; leaveHref?: string }) {
  const request = useLineRequest(line, { held, requested });
  const label = LINE_LABEL[line];
  const steps = [
    { text: "Listing saved", done: true },
    { text: request.held ? `${label} is on` : request.asked ? "NoLSAF is checking your request" : `NoLSAF switches on ${label}`, done: request.held },
    { text: "You submit it", done: false },
  ];
  const current = steps.findIndex((step) => !step.done);
  return (
    <>
      <Head calm={request.asked || request.held} icon={request.held ? <Check className="h-5 w-5" aria-hidden /> : request.asked ? <Clock3 className="h-5 w-5" aria-hidden /> : <Lock className="h-5 w-5" aria-hidden />}
        title={request.held ? `${label} is on now` : request.asked ? "NoLSAF has your request" : `You need ${label} to submit this`}
        text={request.held ? "You can submit this listing." : request.asked ? "You will get a notification when it is on." : "Ask once. Nothing you typed is lost."} />
      <div className="mt-4"><LineTiles line={line} state={request.state} /></div>
      <ol className="m-0 mt-4 list-none p-0">
        {steps.map((step, index) => (
          <li key={index} className="relative flex items-center gap-3 pb-3 last:pb-0">
            {index < steps.length - 1 ? <span className={`absolute bottom-0 left-[9px] top-5 w-0.5 ${step.done ? "bg-[#02665e]" : "bg-slate-200"}`} aria-hidden /> : null}
            <span className={`relative box-border grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-solid ${step.done ? "border-[#02665e] bg-[#02665e] text-white" : index === current ? "border-amber-500 bg-white" : "border-slate-200 bg-white"}`}>{step.done ? <Check className="h-3 w-3" aria-hidden /> : null}</span>
            <span className={`text-sm ${index === current ? "font-semibold text-slate-900" : step.done ? "text-slate-700" : "text-slate-500"}`}>{step.text}</span>
          </li>
        ))}
      </ol>
      {request.error ? <p role="alert" className="m-0 mt-3 text-sm text-red-700">{request.error}</p> : null}
      <div className="mt-5 flex gap-2">
        {request.held ? <button type="button" className={primary} onClick={onRetry}>Submit now<ArrowRight className="h-4 w-4" aria-hidden /></button>
          : request.asked ? <><button type="button" className={secondary} onClick={onClose}>Keep editing</button>{leaveHref ? <a className={primary} href={leaveHref}>Back to the lead</a> : null}</>
            : <><button type="button" className={secondary} onClick={onClose}>Later</button><button type="button" className={primary} disabled={request.busy} onClick={request.ask}>{request.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Ask NoLSAF</button></>}
      </div>
    </>
  );
}
