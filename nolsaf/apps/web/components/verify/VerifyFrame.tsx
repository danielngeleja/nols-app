"use client";

/**
 * One frame for every public NoLSAF check (/verify/*).
 *
 * Someone lands here from a QR code on paper, usually on a phone, often a
 * stranger to NoLSAF. So every check reads the same way:
 *   1. a white NoLSAF bar, so the page is recognisable before anything loads;
 *   2. one plain question ("Is this payslip genuine?");
 *   3. one answer card that is always in one of five states: checking, no code,
 *      genuine, not genuine, or NoLSAF unreachable (with Retry);
 *   4. a short trust strip.
 *
 * "No code in the link" is NOT a failed check: nothing was checked. It gets a
 * calm explanation and a way to paste the printed link, never a red alarm.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, BadgeCheck, CheckCircle2, LockKeyhole, PhoneCall, QrCode, RotateCw, ShieldAlert, ShieldCheck, Smartphone, WifiOff } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import { verifyPathFrom } from "@/lib/verifyLink";

export const SUPPORT_PHONE = "+255 736 766 726";
const SUPPORT_TEL = `tel:${SUPPORT_PHONE.replace(/\s/g, "")}`;
export const DOCUMENT_FONT = '"Trebuchet MS", "Lucida Grande", "Lucida Sans Unicode", Arial, sans-serif';
const BRAND = "#02665e";
/** A check never "pops": the answer shows after at least this long. */
const MIN_CHECK_MS = 900;

const EAT = "Africa/Dar_es_Salaam";
export function eatTime(value?: string | Date | null) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: EAT })} EAT`;
}
export function eatDate(value?: string | Date | null, fallback = "Not recorded") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: EAT });
}
export function eatDateTime(value?: string | Date | null, fallback = "Not recorded") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return `${new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: EAT }).format(date)} EAT`;
}

// ---------------------------------------------------------------------------
// The check itself
// ---------------------------------------------------------------------------

export type CheckOutcome<T> =
  | { kind: "valid"; data: T }
  /** Real record, but not something to rely on yet (draft, under review). */
  | { kind: "warning"; data?: T; title: string; message: string }
  | { kind: "rejected"; title?: string; message?: string };

export type CheckState<T> =
  | { status: "checking" }
  | { status: "missing" }
  | { status: "unavailable" }
  | ({ status: "done"; checkedAt: Date } & CheckOutcome<T>);

/** Reads `?t=` or `?token=` from the address bar. */
export function tokenFromQuery(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get("t") || params.get("token") || "").trim();
}

/**
 * Runs one public check. `token` undefined means "read it from the query";
 * an empty token means there is nothing to check. Network failures and server
 * errors are "unavailable" (retryable), never "not genuine".
 */
export function useVerification<T>(options: {
  token?: string | null;
  endpoint: (token: string) => string;
  interpret: (payload: any) => CheckOutcome<T>;
}) {
  const ref = useRef(options);
  const [state, setState] = useState<CheckState<T>>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);

  // Keep the latest callbacks without re-running the check on every render.
  // Declared before the check below, so it always runs first.
  useEffect(() => {
    ref.current = options;
  });

  useEffect(() => {
    const token = (ref.current.token === undefined ? tokenFromQuery() : ref.current.token || "").trim();
    if (!token) {
      setState({ status: "missing" });
      return;
    }
    let alive = true;
    setState({ status: "checking" });
    const started = Date.now();
    const settle = (next: CheckState<T>) => {
      const wait = Math.max(0, MIN_CHECK_MS - (Date.now() - started));
      window.setTimeout(() => alive && setState(next), wait);
    };
    fetch(ref.current.endpoint(token), { credentials: "omit", cache: "no-store" })
      .then(async (response) => {
        if (response.status >= 500 || response.status === 429) return settle({ status: "unavailable" });
        const payload = await response.json().catch(() => null);
        // An error page from the network in between is not an answer from NoLSAF.
        if (!payload) return settle({ status: "unavailable" });
        settle({ status: "done", checkedAt: new Date(), ...ref.current.interpret(payload) });
      })
      .catch(() => settle({ status: "unavailable" }));
    return () => {
      alive = false;
    };
  }, [attempt, options.token]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}

// ---------------------------------------------------------------------------
// Page frame
// ---------------------------------------------------------------------------

export function VerifyFrame({
  label,
  question,
  intro,
  children,
  wide = false,
}: {
  /** Short name of the check, shown in the bar: "Payslip check". */
  label: string;
  /** The one question the page answers: "Is this payslip genuine?" */
  question: string;
  intro?: string;
  children: ReactNode;
  /** Wider column for document-style results (itineraries). */
  wide?: boolean;
}) {
  const column = wide ? "max-w-2xl" : "max-w-xl";
  return (
    <main id="nolsaf-verify" className="flex min-h-screen flex-col bg-[#f3f6f5] text-slate-900" style={{ fontFamily: DOCUMENT_FONT }}>
      <style>{`
        #nolsaf-verify, #nolsaf-verify * { box-sizing: border-box; }
        @keyframes nvReveal { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        @keyframes nvPulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
        @keyframes nvSpin { to { transform: rotate(360deg); } }
        .nv-reveal { animation: nvReveal .35s ease-out both; }
        .nv-pulse { animation: nvPulse 1.4s ease-in-out infinite; }
        .nv-spin { animation: nvSpin .8s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .nv-reveal, .nv-pulse, .nv-spin { animation: none; } }
        @media print { .nv-no-print { display: none !important; } #nolsaf-verify { background: #fff; } }
      `}</style>

      <header className="nv-no-print border-0 border-b border-solid border-slate-200 bg-white">
        <div className={`mx-auto flex h-14 w-full ${column} items-center justify-between gap-3 px-4`}>
          <Link href="/" className="flex min-w-0 items-center gap-2.5 no-underline">
            <BrandMark size={22} />
            <span className="text-[15px] font-bold text-slate-900">NoLSAF</span>
            <span className="h-4 w-px shrink-0 bg-slate-200" aria-hidden />
            <span className="truncate text-[13px] text-slate-500">{label}</span>
          </Link>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Official check
          </span>
        </div>
      </header>

      <div className="nv-no-print bg-[#0b2420]">
        <div className={`mx-auto w-full ${column} px-4 pb-24 pt-7 text-white`}>
          <h1 className="m-0 text-[20px] font-bold leading-tight sm:text-[22px]">{question}</h1>
          <p className="m-0 mt-1.5 text-[13px] leading-5 text-white/65">{intro || "NoLSAF answers from its own records, live. Nothing you see here comes from the paper copy."}</p>
        </div>
      </div>

      <div className={`mx-auto -mt-[4.5rem] w-full ${column} flex-1 px-4 pb-10`}>
        {children}
        <TrustStrip />
      </div>
    </main>
  );
}

function TrustStrip() {
  return (
    <div className="nv-no-print">
      <ul className="m-0 mt-6 grid list-none gap-px overflow-hidden rounded-lg border border-solid border-slate-200 bg-slate-200 p-0 text-[12px] text-slate-600 sm:grid-cols-3">
        <li className="flex items-start gap-2.5 bg-white px-4 py-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
          <span><span className="block font-semibold text-slate-900">Checked live</span>Every visit asks NoLSAF directly.</span>
        </li>
        <li className="flex items-start gap-2.5 bg-white px-4 py-3">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
          <span><span className="block font-semibold text-slate-900">No sign-in</span>Private details stay hidden.</span>
        </li>
        <li className="flex items-start gap-2.5 bg-white px-4 py-3">
          <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
          <span><span className="block font-semibold text-slate-900">Report a fake</span><a href={SUPPORT_TEL} className="font-semibold text-[#02665e] no-underline">{SUPPORT_PHONE}</a></span>
        </li>
      </ul>
      <p className="m-0 mt-4 text-center text-[11px] text-slate-400">© {new Date().getFullYear()} NoLS Africa Co Ltd · nolsaf.com</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Answer card and its states
// ---------------------------------------------------------------------------

const CARD = "overflow-hidden rounded-xl border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-22px_rgba(2,36,32,0.55)]";

export function CheckCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`nv-reveal ${CARD} ${className}`}>{children}</section>;
}

type Tone = "genuine" | "warning" | "failed";
const TONES: Record<Tone, { band: string; Icon: typeof BadgeCheck }> = {
  genuine: { band: "bg-[#02665e]", Icon: BadgeCheck },
  warning: { band: "bg-amber-800", Icon: AlertTriangle },
  failed: { band: "bg-rose-700", Icon: ShieldAlert },
};

/** The answer, first thing in the card. */
export function Verdict({ tone, title, detail, checkedAt }: { tone: Tone; title: string; detail?: string; checkedAt?: Date | string }) {
  const { band, Icon } = TONES[tone];
  const checked = checkedAt ? (
    <>
      <span className="nv-pulse inline-block h-2 w-2 rounded-full bg-white" aria-hidden />
      Checked {eatTime(checkedAt)}
    </>
  ) : null;
  return (
    <div className={`flex items-center gap-3.5 px-5 py-4 text-white sm:px-6 ${band}`} role="status">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-white/15">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[17px] font-bold leading-tight sm:text-[18px]">{title}</p>
        {detail ? <p className="m-0 mt-0.5 text-[12.5px] leading-snug text-white/85">{detail}</p> : null}
        {checked ? <p className="m-0 mt-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-white/90 sm:hidden">{checked}</p> : null}
      </div>
      {checked ? <span className="hidden shrink-0 items-center gap-1.5 text-[11.5px] font-semibold text-white/90 sm:inline-flex">{checked}</span> : null}
    </div>
  );
}

const CHECK_STEPS = ["Reading the code", "Checking NoLSAF records", "Confirming the signature"];

export function Checking({ what }: { what: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setStep((n) => Math.min(n + 1, CHECK_STEPS.length - 1)), MIN_CHECK_MS / CHECK_STEPS.length);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <section className={CARD} role="status" aria-live="polite">
      <div className="flex items-center gap-2 bg-slate-900 px-5 py-3.5 text-white sm:px-6">
        <span className="nv-spin inline-block h-4 w-4 rounded-full border-2 border-solid border-emerald-300 border-t-transparent" aria-hidden />
        <p className="m-0 text-[15px] font-bold">Checking this {what}</p>
      </div>
      <ol className="m-0 list-none space-y-2.5 px-5 py-5 sm:px-6">
        {CHECK_STEPS.map((label, index) => (
          <li key={label} className={`flex items-center gap-2.5 text-[13.5px] ${index <= step ? "text-slate-800" : "text-slate-400"}`}>
            {index < step ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
            ) : index === step ? (
              <span className="nv-spin inline-block h-4 w-4 rounded-full border-2 border-solid border-emerald-500 border-t-transparent" aria-hidden />
            ) : (
              <span className="inline-block h-4 w-4 rounded-full border-2 border-solid border-slate-200" aria-hidden />
            )}
            {label}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Opened without a code: explain, and let them paste the printed link. */
export function MissingCode({ what, where = "on the document" }: { what: string; where?: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    // Only ever follow a NoLSAF check link, never an arbitrary address.
    const path = verifyPathFrom(value, window.location.origin);
    if (path) window.location.assign(path);
    else setError("That is not a NoLSAF check link. It starts with nolsaf.com/verify.");
  };
  const steps = [
    { Icon: QrCode, title: "Scan the QR code", text: `Printed ${where}.` },
    { Icon: Smartphone, title: "Open the link", text: "Your phone camera opens it." },
    { Icon: ShieldCheck, title: "See the answer", text: "Straight from NoLSAF." },
  ];
  return (
    <CheckCard>
      <div className="flex items-center gap-3.5 border-0 border-b border-solid border-slate-100 px-5 py-4 sm:px-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#02665e]/10 text-[#02665e]">
          <QrCode className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-[17px] font-bold leading-tight text-slate-900">Nothing to check yet</p>
          <p className="m-0 mt-0.5 text-[12.5px] leading-snug text-slate-500">This page needs the code from the {what}&apos;s QR link.</p>
        </div>
      </div>

      <ol className="m-0 grid list-none grid-cols-3 p-0">
        {steps.map(({ Icon, title, text }, index) => (
          <li key={title} className={`relative px-3 py-4 text-center sm:px-4 ${index > 0 ? "border-0 border-l border-solid border-slate-100" : ""}`}>
            <span className="mx-auto grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-[#02665e]">
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <p className="m-0 mt-2 text-[12.5px] font-bold text-slate-900">{title}</p>
            <p className="m-0 mt-0.5 text-[11.5px] leading-4 text-slate-500">{text}</p>
            {index < steps.length - 1 ? <ArrowRight className="absolute -right-2 top-7 z-10 hidden h-4 w-4 rounded-full bg-white text-slate-300 sm:block" aria-hidden /> : null}
          </li>
        ))}
      </ol>

      <form onSubmit={submit} className="border-0 border-t border-solid border-slate-100 bg-slate-50 px-5 py-4 sm:px-6">
        <label htmlFor="nv-link" className="block text-[12.5px] font-semibold text-slate-700">Or paste the link printed under the QR code</label>
        <div className="mt-2 flex gap-2">
          <input
            id="nv-link"
            value={value}
            onChange={(event) => { setValue(event.target.value); setError(""); }}
            placeholder="https://www.nolsaf.com/verify/..."
            spellCheck={false}
            autoCapitalize="off"
            className="h-11 min-w-0 flex-1 rounded-md border border-solid border-slate-300 bg-white px-3 font-mono text-[13px] text-slate-900 outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
          />
          <button type="submit" disabled={!value.trim()} className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-50">
            Check <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {error ? <p className="m-0 mt-2 text-[12px] font-semibold text-rose-700" role="alert">{error}</p> : null}
      </form>
    </CheckCard>
  );
}

/** Checked, and NoLSAF does not stand behind it. */
export function Rejected({ what, title, message, checkedAt }: { what: string; title?: string; message?: string; checkedAt?: Date }) {
  return (
    <CheckCard>
      <Verdict tone="failed" title={title || `Not a genuine NoLSAF ${what}`} detail={message || `NoLSAF has no ${what} matching this code, or the code was changed.`} checkedAt={checkedAt} />
      <div className="px-5 py-5 sm:px-6">
        <p className="m-0 text-[12.5px] font-bold text-slate-900">What to do</p>
        <ul className="m-0 mt-2.5 list-none space-y-2 p-0 text-[13.5px] text-slate-700">
          <li className="flex items-start gap-2.5"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600" aria-hidden />Do not rely on this {what} or pay against it.</li>
          <li className="flex items-start gap-2.5"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600" aria-hidden />Scan the QR code again. A blurred or cropped code can fail.</li>
          <li className="flex items-start gap-2.5"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600" aria-hidden />
            <span>Still failing? Tell NoLSAF on <a href={SUPPORT_TEL} className="font-semibold text-[#02665e] no-underline">{SUPPORT_PHONE}</a>.</span>
          </li>
        </ul>
      </div>
    </CheckCard>
  );
}

/** NoLSAF could not be reached: say so, and offer Retry. Never "not genuine". */
export function Unavailable({ onRetry, about = "the document" }: { onRetry: () => void; about?: string }) {
  return (
    <CheckCard>
      <div className="flex items-center gap-3.5 px-5 py-5 sm:px-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700">
          <WifiOff className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[16px] font-bold text-slate-900">Could not reach NoLSAF</p>
          <p className="m-0 mt-0.5 text-[12.5px] leading-snug text-slate-500">The check did not run, so this says nothing about {about}. Check your connection and try again.</p>
        </div>
      </div>
      <div className="border-0 border-t border-solid border-slate-100 bg-slate-50 px-5 py-3 sm:px-6">
        <button type="button" onClick={onRetry} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#014d47]">
          <RotateCw className="h-4 w-4" aria-hidden /> Try again
        </button>
      </div>
    </CheckCard>
  );
}

/** Renders the four non-answer states, so a page only writes its genuine view. */
export function CheckStates<T>({ state, retry, what, where, children }: {
  state: CheckState<T>;
  retry: () => void;
  what: string;
  where?: string;
  children: (data: T, checkedAt: Date, warning?: { title: string; message: string }) => ReactNode;
}) {
  if (state.status === "checking") return <Checking what={what} />;
  if (state.status === "missing") return <MissingCode what={what} where={where} />;
  if (state.status === "unavailable") return <Unavailable onRetry={retry} about={`this ${what}`} />;
  if (state.kind === "rejected") return <Rejected what={what} title={state.title} message={state.message} checkedAt={state.checkedAt} />;
  if (state.kind === "warning") {
    if (state.data === undefined) {
      return (
        <CheckCard>
          <Verdict tone="warning" title={state.title} detail={state.message} checkedAt={state.checkedAt} />
        </CheckCard>
      );
    }
    return <>{children(state.data, state.checkedAt, { title: state.title, message: state.message })}</>;
  }
  return <>{children(state.data, state.checkedAt)}</>;
}

// ---------------------------------------------------------------------------
// Building blocks for the genuine view
// ---------------------------------------------------------------------------

export type Fact = { label: string; value: ReactNode; mono?: boolean; wide?: boolean };

/** Key facts as a ruled two-column sheet, read top to bottom. */
export function Facts({ items }: { items: Fact[] }) {
  // Work out each cell's place so the rules between cells are exact.
  let column = 0;
  let row = 0;
  const placed = items.map((item) => {
    if (item.wide && column === 1) { column = 0; row += 1; }
    const place = { item, row, right: !item.wide && column === 1 };
    if (item.wide || column === 1) { column = 0; row += 1; } else { column = 1; }
    return place;
  });
  return (
    <dl className="m-0 grid grid-cols-2 overflow-hidden rounded-lg border border-solid border-slate-200">
      {placed.map(({ item, row: r, right }) => (
        <div
          key={item.label}
          className={`min-w-0 border-0 border-solid border-slate-200 px-3.5 py-3 ${item.wide ? "col-span-2" : ""} ${r > 0 ? "border-t" : ""} ${right ? "border-l" : ""}`}
        >
          <dt className="text-[11.5px] text-slate-500">{item.label}</dt>
          <dd className={`m-0 mt-0.5 break-words text-[13.5px] font-semibold text-slate-900 ${item.mono ? "font-mono text-[12.5px]" : ""}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The one number that matters, large. */
export function Figure({ label, value, parts }: { label: string; value: string; parts?: Array<{ label: string; value: string }> }) {
  return (
    <div className="rounded-lg bg-[#0b2420] px-5 py-5 text-white">
      <p className="m-0 text-[12px] font-semibold text-emerald-200/80">{label}</p>
      <p className="m-0 mt-1.5 text-[30px] font-bold leading-none tabular-nums">{value}</p>
      {parts?.length ? (
        <div className="mt-4 grid grid-cols-2 gap-3 border-0 border-t border-solid border-white/10 pt-3 text-[12px]">
          {parts.map((part) => (
            <div key={part.label}>
              <p className="m-0 text-white/55">{part.label}</p>
              <p className="m-0 mt-0.5 font-semibold tabular-nums">{part.value}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A short instruction for whoever holds the paper. */
export function Note({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "caution" }) {
  return (
    <p className={`m-0 rounded-lg px-4 py-3 text-[12.5px] leading-5 ${tone === "caution" ? "border border-solid border-amber-200 bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-600"}`}>
      {children}
    </p>
  );
}

export function CardBody({ children }: { children: ReactNode }) {
  return <div className="space-y-5 px-5 py-5 sm:px-6">{children}</div>;
}

export { BRAND as VERIFY_BRAND };
