"use client";

// Write one message to whole groups of users: who, what, how and when stand on
// one line at the top, which fills in with the answers and ends at the number of
// people. The phone beside the form shows what they will see. The rules for
// who may get what live in apps/api/src/lib/userMessages.ts.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BellRing, CalendarClock, Check, Fingerprint, Loader2, MapPin, MessageSquareText, PenLine, Send, Smartphone, Users } from "lucide-react";
import DateTimeField from "@/components/ui/DateTimeField";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { REGIONS } from "@/lib/tzRegions";
import { whatWentWrong } from "../../../disbursements/_components/payoutWords";
import { dayName, inLanguage, readyTexts, type Language } from "../readyTexts";
import { GROUPS, KINDS, number, placeName, smsParts, smsShown, type Count, type Group, type Kind } from "../words";
import css from "../broadcasts.module.css";

const SMS_MAX = 320;
type Proof = { reference: string; count: Count; parts: number; passkey: unknown; code: boolean };
const eatNow = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 16);
/** SMS leave between 08:00 and 20:00 EAT. */
const atNight = (time: string) => { const hour = Number(time.slice(11, 13)); return hour < 8 || hour >= 20; };
const when = (time: string) => `${new Date(`${time}:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${time.slice(11)} EAT`;

export default function NewMessagePage() {
  const router = useRouter();
  const [groups, setGroups] = useState<Group[]>([]), [region, setRegion] = useState(""), [active, setActive] = useState(0);
  const [kind, setKind] = useState<Kind>("GREETING"), [language, setLanguage] = useState<Language>("sw"), [ready, setReady] = useState("");
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [smsText, setSmsText] = useState("");
  const [inApp, setInApp] = useState(true), [sms, setSms] = useState(false), [later, setLater] = useState(false), [time, setTime] = useState("");
  const [count, setCount] = useState<Count | null>(null), [counting, setCounting] = useState(false), [countWrong, setCountWrong] = useState("");
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [tested, setTested] = useState("");
  const [proof, setProof] = useState<Proof | null>(null), [code, setCode] = useState(""), [sureWrong, setSureWrong] = useState(""), [sent, setSent] = useState(false);
  const [again, setAgain] = useState(0), turn = useRef(0);
  const [days] = useState(() => readyTexts()), [allDays, setAllDays] = useState(false);

  const audience = { kind, groups, region: region || null, activeDays: active || null, inApp, sms }, asked = JSON.stringify(audience);
  const canCount = groups.length > 0 && (inApp || sms);
  useEffect(() => {
    const mine = ++turn.current;
    setCountWrong("");
    if (!canCount) { setCount(null); setCounting(false); return; }
    setCounting(true);
    const wait = setTimeout(async () => {
      try { const { data } = await apiClient.post<Count>("/api/admin/user-messages/count", JSON.parse(asked)); if (mine === turn.current) setCount(data); }
      catch (cause) { if (mine === turn.current) { setCount(null); setCountWrong(whatWentWrong(cause, "The people could not be counted.")); } }
      finally { if (mine === turn.current) setCounting(false); }
    }, 350);
    return () => clearTimeout(wait);
  }, [asked, canCount, again]);

  const fill = (key: string, tongue: Language) => {
    const found = days.find((text) => text.key === key);
    if (!found) return;
    const text = inLanguage(found, tongue);
    setReady(key); setKind("GREETING"); setTitle(text.title); setBody(text.body); setSmsText(text.sms);
  };
  const shownSms = smsShown(smsText.trim(), kind), parts = smsParts(shownSms);
  const whoDone = groups.length > 0, whatDone = title.trim().length >= 3 && body.trim().length >= 5, howDone = inApp && !sms || sms && smsText.trim().length >= 5, whenDone = !later || Boolean(time) && time > eatNow();
  const night = sms && atNight(later && time ? time : eatNow());
  const missing = !whoDone ? "Choose who gets it" : !whatDone ? "Write the message" : !inApp && !sms ? "Choose the app, SMS or both" : !howDone ? "Write the SMS" : !whenDone ? "Choose a later time" : count && !count.people ? "Nobody would get this" : "";

  const line = [
    { id: "who", name: "Who", Icon: Users, done: whoDone, says: !whoDone ? "" : groups.length === 1 ? GROUPS[groups[0]] : groups.length === 5 ? "All groups" : `${groups.length} groups` },
    { id: "what", name: "What", Icon: PenLine, done: whatDone, says: whatDone ? KINDS[kind].name : "" },
    { id: "how", name: "How", Icon: Smartphone, done: howDone, says: inApp && sms ? "App, SMS" : inApp ? "In the app" : sms ? "SMS" : "" },
    { id: "when", name: "When", Icon: CalendarClock, done: whenDone, says: !later ? "Now" : time ? when(time).replace(/ \d{4}| EAT|^\w+, /g, "") : "" },
  ];

  const reached = proof ? (Object.entries(proof.count.groups) as Array<[Group, number]>).filter(([, people]) => people > 0) : [];

  const test = async () => {
    setBusy(true); setWrong(""); setTested("");
    try { const { data } = await apiClient.post<{ to: string }>("/api/admin/user-messages/test", { kind, smsText }); setTested(`Sent to your phone ending ${data.to}.`); }
    catch (cause) { setWrong(whatWentWrong(cause, "The test was not sent.")); } finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setWrong("");
    try {
      const { data } = await apiClient.post<Proof>("/api/admin/user-messages", { ...audience, title, body, smsText: sms ? smsText : "", sendAt: later ? time : null });
      setProof(data); setCode(""); setSureWrong("");
    } catch (cause) { setWrong(whatWentWrong(cause, "The message could not be saved.")); } finally { setBusy(false); }
  };
  const confirm = async (way: "passkey" | "code") => {
    if (!proof) return;
    setBusy(true); setSureWrong("");
    try {
      await apiClient.post(`/api/admin/user-messages/${proof.reference}/confirm`, way === "passkey" ? { passkey: await signWithPasskey(proof.passkey) } : { code });
      // Long enough to see it leave, then the list shows how it goes.
      setSent(true); setBusy(false);
      setTimeout(() => router.push("/admin/management/broadcasts"), 1600);
    } catch (cause: any) {
      const said = passkeyErrorMessage(cause) ?? whatWentWrong(cause, cause?.response ? "The message was not sent." : cause?.message || "The message was not sent.");
      if (cause?.response?.data?.code === "ASK_AGAIN") { setProof(null); setWrong(said); } else setSureWrong(said);
      setBusy(false);
    }
  };

  return (
    <div className={css.page}>
      <div className={css.work}>
        <header className={css.top}>
          <div><Link href="/admin/management/broadcasts" aria-label="Back to all messages"><ArrowLeft aria-hidden /></Link><h1>New message</h1></div>
          <nav aria-label="Parts of the message">
            {line.map(({ id, name, Icon, done, says }) => <a key={id} href={`#${id}`} data-done={done || undefined}><i><Icon aria-hidden /></i><span><b>{name}</b><small>{says || "Not yet"}</small></span></a>)}
          </nav>
          <p role="status" data-busy={counting || undefined} data-on={count?.people ? "" : undefined}><b>{number(count?.people ?? 0)}</b>{count?.people === 1 ? "person" : "people"}</p>
        </header>
        <ol className={css.stops}>
          <li id="who">
            <h2>Who gets it</h2>
            <fieldset className={css.rows}><legend>Groups</legend>
              {(Object.keys(GROUPS) as Group[]).map((group) => (
                <label key={group}><input type="checkbox" checked={groups.includes(group)} onChange={(event) => setGroups((now) => event.target.checked ? (Object.keys(GROUPS) as Group[]).filter((one) => one === group || now.includes(one)) : now.filter((one) => one !== group))} /><span><b>{GROUPS[group]}</b></span>{groups.includes(group) && count && !counting ? <em>{number(count.groups[group])}</em> : null}</label>
              ))}
            </fieldset>
            <div className={css.narrow}>
              <select aria-label="Region" value={region} onChange={(event) => setRegion(event.target.value)}><option value="">All regions</option>{REGIONS.map((one) => <option key={one.id} value={one.name}>{placeName(one.name)}</option>)}</select>
              <select aria-label="How recently they used NoLSAF" value={active} onChange={(event) => setActive(Number(event.target.value))}><option value={0}>Everyone, active or not</option><option value={30}>Active in the last 30 days</option><option value={90}>Active in the last 90 days</option><option value={365}>Active in the last year</option></select>
            </div>
          </li>

          <li id="what">
            <h2>What it says</h2>
            <fieldset className={css.rows}><legend>Kind of message</legend>
              {(Object.keys(KINDS) as Kind[]).map((one) => <label key={one}><input type="radio" name="kind" checked={kind === one} onChange={() => setKind(one)} /><span><b>{KINDS[one].name}</b><small>{KINDS[one].note}</small></span></label>)}
            </fieldset>
            {kind === "GREETING" ? <div className={css.ready}>
              <p><b>Ready texts</b><select aria-label="Language of the ready text" value={language} onChange={(event) => { const next = event.target.value as Language; setLanguage(next); if (ready) fill(ready, next); }}><option value="sw">Kiswahili</option><option value="en">English</option><option value="both">Both languages</option></select></p>
              <div className={css.days}>{(allDays ? days : days.slice(0, 5)).map((day) => <button key={day.key} type="button" aria-pressed={ready === day.key} onClick={() => fill(day.key, language)}><i aria-hidden /><b>{day.name}</b><small>{dayName(day)}</small></button>)}</div>
              <button type="button" className={css.plain} aria-expanded={allDays} onClick={() => setAllDays(!allDays)}>{allDays ? "Show the nearest only" : `Show all ${days.length} days`}</button>
            </div> : null}
            <label className={css.field}><span>Title<em>{title.length} of 120</em></span><input value={title} maxLength={120} onChange={(event) => { setTitle(event.target.value); setReady(""); }} /></label>
            <label className={css.field}><span>Message<em>{body.length} of 1,000</em></span><textarea rows={5} value={body} maxLength={1000} onChange={(event) => { setBody(event.target.value); setReady(""); }} /></label>
          </li>

          <li id="how">
            <h2>How it arrives</h2>
            <fieldset className={css.rows}><legend>Ways to send</legend>
              <label><input type="checkbox" checked={inApp} onChange={(event) => setInApp(event.target.checked)} /><span><b>In the app</b><small>In their inbox, free</small></span>{count && inApp && !counting ? <em>{number(count.inApp)}</em> : null}</label>
              <label><input type="checkbox" checked={sms} onChange={(event) => setSms(event.target.checked)} /><span><b>By SMS</b><small>Paid, from 08:00 to 20:00 EAT</small></span>{count && sms && !counting ? <em>{number(count.sms)}</em> : null}</label>
            </fieldset>
            {sms ? <>
              <label className={css.field}><span>SMS text<em data-more={parts.parts > 1 || undefined}>{parts.parts > 1 ? `Charged as ${parts.parts} SMS each` : "1 SMS each"}</em></span><textarea rows={3} value={smsText} maxLength={SMS_MAX} onChange={(event) => { setSmsText(event.target.value); setReady(""); }} /></label>
              {!parts.plain ? <p className={css.hint} data-need>An emoji or a special sign makes each SMS much shorter, so it costs more.</p> : null}
              <button type="button" className={css.plain} disabled={busy || smsText.trim().length < 5} onClick={() => void test()}><Send aria-hidden />Send a test to my phone</button>
              {tested ? <p className={css.hint} role="status">{tested}</p> : null}
            </> : null}
          </li>

          <li id="when">
            <h2>When it goes</h2>
            <fieldset className={css.rows}><legend>Time</legend>
              <label><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} /><span><b>Now</b></span></label>
              <label><input type="radio" name="when" checked={later} onChange={() => setLater(true)} /><span><b>At a set time</b></span></label>
            </fieldset>
            {later ? <div className={css.when}><DateTimeField label="Time to send, EAT" value={time} onChangeAction={setTime} /></div> : null}
            {later && time && !whenDone ? <p className={css.hint} data-need>That time has passed.</p> : night ? <p className={css.hint}>The app gets it on time. The SMS start at 08:00 EAT.</p> : null}
          </li>
        </ol>

        <aside className={css.side}>
          <div className={css.stick}>
            <div className={css.phone}>
              <p aria-hidden><span>{later && time ? time.slice(11) : eatNow().slice(11)}</span><span>NoLSAF</span></p>
              <div>
                {inApp ? <><h3>In the app</h3><div className={css.note}><BellRing aria-hidden /><p style={{ margin: 0 }} className={title || body ? undefined : css.blank}><b>{title || "Your title"}</b><span>{body || "Your message"}</span></p></div></> : null}
                {sms ? <><h3>SMS</h3><p className={`${css.sms} ${smsText ? "" : css.blank}`}>{shownSms || "Your SMS"}</p></> : null}
              </div>
            </div>
            {count && whoDone ? (
              <ul className={css.left}>
                {sms ? <li>SMS to be paid<b>{number(count.sms * Math.max(1, parts.parts))}</b></li> : null}
                {sms && count.left.NOT_AGREED ? <li data-out>No SMS: did not say yes to news<b>{number(count.left.NOT_AGREED)}</b></li> : null}
                {sms && count.left.STOPPED ? <li data-out>No SMS: asked us to stop<b>{number(count.left.STOPPED)}</b></li> : null}
                {sms && count.left.NO_PHONE ? <li data-out>No SMS: no phone number<b>{number(count.left.NO_PHONE)}</b></li> : null}
              </ul>
            ) : null}
            {countWrong ? <p className={css.wrong} role="alert">{countWrong} <button type="button" className={css.again} onClick={() => setAgain((n) => n + 1)}>Count again</button></p> : null}
            {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
            <button type="button" className={css.send} disabled={busy || counting || Boolean(missing) || !count} onClick={() => void check()}>{busy && !proof ? <Loader2 className={css.turn} aria-hidden /> : null}{missing || "Check and send"}{missing ? null : <ArrowRight aria-hidden />}</button>
          </div>
        </aside>
      </div>

      <Popup open={Boolean(proof)} busy={busy || sent} onClose={() => setProof(null)} title={!proof ? "" : sent ? "On its way" : `Send to ${number(proof.count.people)} ${proof.count.people === 1 ? "person" : "people"}?`}
        foot={proof ? <div className={css.go} data-sent={sent || undefined}>
          {proof.code && !sent ? <label><span>Code from your authenticator app</span><input className={css.code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} disabled={busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} /></label> : null}
          {sureWrong ? <p className={css.wrong} role="alert">{sureWrong}</p> : null}
          {sent ? <p role="status"><Check aria-hidden />{later ? `It goes out ${when(time)}` : "Sending has started"}</p>
            : proof.passkey && code.length !== 6 ? <button type="button" className={css.send} disabled={busy} onClick={() => void confirm("passkey")}>{busy ? <Loader2 className={css.turn} aria-hidden /> : <Fingerprint aria-hidden />}Confirm with passkey</button>
            : <button type="button" className={css.send} disabled={busy || code.length !== 6} onClick={() => void confirm("code")}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Confirm with the code</button>}
        </div> : null}>
        {proof ? (
          <div className={css.road} data-sent={sent || undefined}>
            <div className={css.parcel}>
              {inApp ? <div className={css.note}><BellRing aria-hidden /><p><b>{title}</b><span>{body}</span></p></div> : null}
              {sms ? <p className={css.sms}>{shownSms}</p> : null}
            </div>
            <ul className={css.tree}>{reached.map(([group, people]) => <li key={group}><b>{number(people)}</b><span>{GROUPS[group]}</span></li>)}</ul>
            <p className={css.facts}>
              <span><CalendarClock aria-hidden />{later ? when(time) : "Now"}</span>
              {inApp ? <span><BellRing aria-hidden />In the app</span> : null}
              {sms ? <span><MessageSquareText aria-hidden /><b>{number(proof.count.sms * proof.parts)}</b>SMS to be paid</span> : null}
              {region ? <span><MapPin aria-hidden />{placeName(region)}</span> : null}
            </p>
            {night ? <p className={css.hint}>The SMS start at 08:00 EAT.</p> : null}
          </div>
        ) : null}
      </Popup>
    </div>
  );
}
