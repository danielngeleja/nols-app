"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { AtSign, Building2, Check, ChevronDown, Copy, ExternalLink, FileCheck2, Globe, Mail, Phone, Shield, ShieldAlert, ShieldCheck, ShieldX, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import PublicFooter from "@/components/PublicFooter";
import PublicHeader from "@/components/PublicHeader";
import PageProblem from "@/components/ui/PageProblem";
import { eatDate } from "@/components/verify/VerifyFrame";
import { atOurDomain, contactFault, contactKind, copiesOurName, tidyContact, type ContactKind } from "@/lib/officialContact";
import css from "./is-it-us.module.css";

type VerificationRecord = {
  key: string;
  category: string;
  displayName: string;
  authorityName: string | null;
  jurisdiction: string | null;
  registrationNumber: string | null;
  publicSummary: string | null;
  status: string;
  externalVerificationUrl: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  lastCheckedAt: string | null;
};
type Channel = { channelType: string; label: string; value: string };
type Payload = { records: VerificationRecord[]; channelTypes: string[]; primaryWebsite: Channel | null };

/** `near`: our own domain but not on the list. `cannot`: nothing was checked, so nothing is claimed. */
type Answer =
  | { is: "yes"; channel: Channel }
  | { is: "no" | "near" | "cannot"; value: string; kind: ContactKind };
type Door = "company" | "records";

const SUPPORT = "support@nolsaf.com";
/** The light needs this long to reach the answer; a check never shows one sooner. */
const TRAVEL_MS = 1100;

const KINDS: { kind: ContactKind; name: string; Icon: LucideIcon; wide: string; tall: string }[] = [
  { kind: "PHONE", name: "Phone", Icon: Phone, wide: "M126 24 C220 24 200 84 280 84", tall: "M46 58 C46 100 100 126 134 126" },
  { kind: "EMAIL", name: "Email", Icon: Mail, wide: "M126 64 C200 64 210 84 280 84", tall: "M122 58 C122 76 146 78 152 92" },
  { kind: "WEBSITE", name: "Website", Icon: Globe, wide: "M126 104 C200 104 210 84 280 84", tall: "M198 58 C198 76 174 78 168 92" },
  { kind: "SOCIAL", name: "Social", Icon: AtSign, wide: "M126 144 C220 144 200 84 280 84", tall: "M274 58 C274 100 220 126 186 126" },
];

const running = (record: VerificationRecord) =>
  !(record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) && ["ACTIVE", "VERIFIED"].includes(String(record.status || "").toUpperCase());

/** Only a real web address may become a link. */
const webLink = (url: string | null) => (url && /^https:\/\//i.test(url) ? url : null);

function Page({ children }: { children: ReactNode }) {
  return (
    <div className={css.page}>
      <PublicHeader />
      <main className="public-container pb-6 pt-4 sm:pt-6">{children}</main>
      <PublicFooter />
    </div>
  );
}

export default function CorporateVerificationView() {
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [value, setValue] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [door, setDoor] = useState<Door | null>(null);
  const asked = useRef(0);

  async function load() {
    try {
      const response = await fetch("/api/public/verify", { headers: { Accept: "application/json" }, cache: "no-store" });
      const payload = response.ok ? await response.json() : null;
      // A failed read arrives as an empty list marked `degraded`. Shown as it is, it
      // would read as "NoLSAF claims nothing", so the page says it could not load.
      if (!payload?.data || payload.data.degraded) throw new Error("unavailable");
      setData(payload.data);
      setFailed(null);
    } catch (cause) {
      setFailed(cause);
    }
  }
  useEffect(() => {
    void load();
    return () => { asked.current += 1; };
  }, []);

  const company = useMemo(() => {
    const records = data?.records ?? [];
    const named = records.find((r) => r.category === "IDENTITY");
    const registered = records.find((r) => r.category === "REGISTRATION" && r.registrationNumber) ?? records.find((r) => r.registrationNumber);
    const looked = records.map((r) => new Date(r.lastCheckedAt || r.issuedAt || "").getTime()).filter(Number.isFinite);
    const name = named?.displayName ?? registered?.displayName ?? null;
    const facts = [
      ["Number", registered?.registrationNumber],
      ["Country", registered?.jurisdiction ?? named?.jurisdiction],
      ["Official website", data?.primaryWebsite?.value],
      ["Last checked", looked.length ? eatDate(new Date(Math.max(...looked))) : null],
    ].filter((fact): fact is [string, string] => Boolean(fact[1]));
    const source = registered ?? named;
    return source ? { name, facts, ok: running(source) } : null;
  }, [data]);
  const papers = (data?.records ?? []).filter((r) => r.category !== "IDENTITY");

  const kind = contactKind(value);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy || !data) return;
    const said = tidyContact(value), fault = contactFault(kind, value);
    setAnswer(null);
    setError(fault);
    if (fault || !kind) return;
    if (!data.channelTypes.includes(kind)) {
      setAnswer({ is: "cannot", value: said, kind });
      return;
    }
    const turn = ++asked.current;
    setBusy(true);
    try {
      const [response] = await Promise.all([
        fetch("/api/public/verify/channel", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ channelType: kind, value: said }),
        }),
        new Promise((done) => window.setTimeout(done, TRAVEL_MS)),
      ]);
      const payload = await response.json().catch(() => null);
      if (asked.current !== turn) return;
      if (response.status === 429) throw new Error("Too many checks at once. Wait a minute, then try again.");
      // Only a clear answer from the list may become a yes or a no.
      if (!response.ok || typeof payload?.data?.matched !== "boolean") throw new Error("");
      if (payload.data.matched && payload.data.channel) setAnswer({ is: "yes", channel: payload.data.channel });
      else setAnswer({ is: kind === "EMAIL" && atOurDomain(said, data.primaryWebsite?.value) ? "near" : "no", value: said, kind });
    } catch (cause) {
      if (asked.current !== turn) return;
      const words = cause instanceof Error && cause.message.startsWith("Too many") ? cause.message : null;
      setError(words ?? "We could not check this just now. Do not pay or reply until you have checked again.");
    } finally {
      if (asked.current === turn) setBusy(false);
    }
  }

  if (failed && !data) {
    return (
      <Page>
        <PageProblem what="official list" title="We cannot check right now" kind="offline" note="Do not pay or reply to a message that says it is from NoLSAF until you can check it here." onRetry={load} />
      </Page>
    );
  }
  if (!data) {
    return <Page><div className={css.opening} role="status"><BrandMark size={44} light="on" /><span className="sr-only">Opening the check</span></div></Page>;
  }

  const Mark = answer ? { yes: ShieldCheck, no: ShieldX, near: ShieldAlert, cannot: Shield }[answer.is] : Shield;
  const doors = [
    company && { id: "company" as const, Icon: Building2, name: "The registered company" },
    papers.length > 0 && { id: "records" as const, Icon: FileCheck2, name: "Registrations and licences" },
  ].filter((d): d is { id: Door; Icon: LucideIcon; name: string } => Boolean(d));

  /** The same picture twice: across on a laptop, downwards on a phone. */
  const scene = (tall: boolean) => {
    const [x, y] = tall ? [160, 126] : [320, 84];
    const at = (n: number) => (tall ? [46 + n * 76, 40] : [110, 24 + n * 40]);
    const size = tall ? 28 : 38;
    const out = tall ? "M160 154 V186" : "M358 84 H470";
    const lit = KINDS.find((k) => k.kind === kind);
    return (
      <svg className={`${css.scene} ${tall ? css.tall : css.wide}`} viewBox={tall ? "0 0 320 188" : "30 0 442 168"} aria-hidden>
        {KINDS.map((k, n) => {
          const [cx, cy] = at(n);
          return (
            <g key={k.kind} className={css.kind} data-on={k.kind === kind || undefined}>
              <path d={tall ? k.tall : k.wide} />
              <circle cx={cx} cy={cy} r={tall ? 17 : 15} />
              <k.Icon x={cx - 8} y={cy - 8} width={16} height={16} />
              <text x={tall ? cx : 88} y={tall ? 14 : cy + 4} textAnchor={tall ? "middle" : "end"}>{k.name}</text>
            </g>
          );
        })}
        <path className={css.out} d={out} />
        <circle className={css.halo} cx={x} cy={y} r={size + 10} />
        <circle className={css.shield} cx={x} cy={y} r={size} />
        <Mark className={css.mark} x={x - size / 2} y={y - size / 2} width={size} height={size} strokeWidth={1.6} />
        {busy && lit && <>
          <circle className={css.light} r={4.5} style={{ offsetPath: `path("${tall ? lit.tall : lit.wide}")` } as CSSProperties} />
          <circle className={`${css.light} ${css.later}`} r={4.5} style={{ offsetPath: `path("${out}")` } as CSSProperties} />
        </>}
      </svg>
    );
  };

  return (
    <Page>
      <section className={css.card} data-is={answer?.is} aria-labelledby="is-it-us">
        <header className={css.ask}>
          <h1 id="is-it-us">Is it really NoLSAF?</h1>
          <p>Paste the number, email, link or account that contacted you.</p>
          <form className={css.field} onSubmit={check} noValidate>
            <label htmlFor="contacted-by" className="sr-only">What contacted you</label>
            <input
              id="contacted-by"
              value={value}
              onChange={(e) => { asked.current += 1; setBusy(false); setValue(e.target.value); setAnswer(null); setError(null); }}
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={500}
              placeholder="Number, email, link or @name"
              aria-describedby="contacted-by-note"
              aria-invalid={error ? true : undefined}
            />
            <button type="submit" disabled={busy}>{busy ? "Checking" : "Check"}</button>
          </form>
          <p id="contacted-by-note" className={error ? css.error : css.note} role={error ? "alert" : undefined}>{error ?? "We do not keep what you paste."}</p>
        </header>

        <div className={css.road}>
          {scene(false)}
          {scene(true)}
          <div className={css.answer} role="status" aria-live="polite" aria-atomic="true">
            {busy ? <strong>Checking our official list</strong> : <Said answer={answer} />}
          </div>
        </div>

        {doors.length > 0 && (
          <div className={css.doors}>
            {doors.map((d) => (
              <button key={d.id} type="button" aria-expanded={door === d.id} aria-controls="company-papers" onClick={() => setDoor(door === d.id ? null : d.id)}>
                <d.Icon size={18} aria-hidden /><span>{d.name}</span><ChevronDown size={16} aria-hidden />
              </button>
            ))}
          </div>
        )}
        <div id="company-papers">
          {door === "company" && company && (
            <Paper
              Icon={Building2}
              title={company.name ?? "NoLSAF"}
              facts={company.facts}
              ok={company.ok}
              end={<img className={css.qr} src="/api/public/verify/qr.svg" alt="QR code that opens this page" width={84} height={84} />} // eslint-disable-line @next/next/no-img-element -- the API returns a sharp SVG
            />
          )}
          {door === "records" && papers.map((r) => {
            const link = webLink(r.externalVerificationUrl), ok = running(r), ended = !!r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now();
            const facts = [
              ["Given by", r.authorityName ?? r.jurisdiction],
              ["Number", r.registrationNumber],
              ["Since", r.issuedAt && eatDate(r.issuedAt)],
              [ended ? "Ended" : "Valid until", r.expiresAt && eatDate(r.expiresAt)],
              ["Last checked", r.lastCheckedAt && eatDate(r.lastCheckedAt)],
            ].filter((fact): fact is [string, string] => Boolean(fact[1]));
            return (
              <Paper
                key={r.key}
                Icon={ok ? ShieldCheck : ShieldAlert}
                title={r.displayName}
                note={r.publicSummary}
                facts={facts}
                ok={ok}
                end={link && <a className={css.there} href={link} target="_blank" rel="noopener noreferrer" aria-label={`Check ${r.displayName} with ${r.authorityName ?? "the authority"}`}>Check it there <ExternalLink size={14} aria-hidden /></a>}
              />
            );
          })}
        </div>
      </section>
    </Page>
  );
}

function Said({ answer }: { answer: Answer | null }) {
  if (!answer) return <><strong>Your answer</strong><p>Yes or no, from our official list.</p></>;
  if (answer.is === "yes") {
    return <><strong>Yes, this is ours</strong><b>{answer.channel.value}</b><p>{answer.channel.label}. Even here, never share a password or sign-in code.</p></>;
  }
  const words = {
    no: ["Not one of ours", `${answer.kind !== "PHONE" && copiesOurName(answer.value) ? "It copies our name. " : ""}Do not pay, reply or share a code.`],
    near: ["Ask us first", "It uses our name, but it is not on our official list."],
    cannot: ["We cannot check this here yet", "Do not pay or reply. Ask us first."],
  }[answer.is];
  const report = `mailto:${SUPPORT}?subject=${encodeURIComponent("Is this from NoLSAF?")}&body=${encodeURIComponent(`I was contacted by: ${answer.value}\n\nWhat it said:\n`)}`;
  return <><strong>{words[0]}</strong><b>{answer.value}</b><p>{words[1]}</p><a href={report}><Mail size={14} aria-hidden /> {answer.is === "no" ? "Report it" : "Ask NoLSAF"}</a></>;
}

/** One company paper: its seal, then each fact as a stop on the line, then where to check it. */
function Paper({ Icon, title, note, facts, ok, end }: { Icon: LucideIcon; title: string; note?: string | null; facts: [string, string][]; ok: boolean; end?: ReactNode }) {
  return (
    <article className={css.paper} data-ok={ok}>
      <span className={css.seal} aria-hidden><Icon size={24} strokeWidth={1.7} /></span>
      <div className={css.body}>
        <h2>{title}<em>{ok ? "Active" : "Not active"}</em></h2>
        {note && <p>{note}</p>}
        <dl>
          {facts.map(([name, fact]) => (
            <div key={name}><dt>{name}</dt><dd>{fact}{name === "Number" && <CopyNumber value={fact} />}</dd></div>
          ))}
        </dl>
      </div>
      {end && <div className={css.end}>{end}</div>}
    </article>
  );
}

/** People take the number to the authority's own page, so it copies in one touch. */
function CopyNumber({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 1800);
    return () => window.clearTimeout(timer);
  }, [done]);
  const copy = () => navigator.clipboard?.writeText(value).then(() => setDone(true), () => undefined);
  return <button type="button" className={css.copy} onClick={() => void copy()} aria-label={done ? "Number copied" : "Copy the number"} title={done ? "Copied" : "Copy"}>{done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}</button>;
}
