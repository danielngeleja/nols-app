"use client";

// Write one newsletter for the people who confirmed their address. It can start
// from an update already on the website; the email beside the form is what lands
// in their inbox. Sending rules live in apps/api/src/workers/newsletter.ts.

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarClock, Check, Fingerprint, Loader2, MailCheck, MousePointerClick, PenLine, Send } from "lucide-react";
import DateTimeField from "@/components/ui/DateTimeField";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { whatWentWrong } from "../../../disbursements/_components/payoutWords";
import css from "../../broadcasts/broadcasts.module.css";
import Letter from "../Letter";
import { BUTTONS, daysToSend, readers, type Button, type Issues } from "../issueWords";
import own from "../newsletter.module.css";

type Update = { id: string; title: string; content: string; images: string[] };
type Proof = { reference: string; readers: number; passkey: unknown; code: boolean };
const DAY = 86_400_000;
const eatNow = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 16);
const when = (time: string) => `${new Date(`${time}:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${time.slice(11)} EAT`;

export default function NewNewsletterPage() {
  const router = useRouter();
  const [about, setAbout] = useState<Issues | null>(null), [aboutWrong, setAboutWrong] = useState(""), [updates, setUpdates] = useState<Update[]>([]);
  const [from, setFrom] = useState(""), [photo, setPhoto] = useState<number | null>(null);
  const [subject, setSubject] = useState(""), [body, setBody] = useState(""), [button, setButton] = useState<Button | "">("UPDATES");
  const [later, setLater] = useState(false), [time, setTime] = useState("");
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [tested, setTested] = useState("");
  const [proof, setProof] = useState<Proof | null>(null), [code, setCode] = useState(""), [sureWrong, setSureWrong] = useState(""), [sent, setSent] = useState(false);

  useEffect(() => {
    apiClient.get<Issues>("/api/admin/newsletter/issues").then(({ data }) => setAbout(data), (cause) => setAboutWrong(whatWentWrong(cause, "The list could not be read.")));
    // Without the updates a newsletter can still be written by hand.
    apiClient.get<{ items: Update[] }>("/api/admin/updates", { params: { limit: 12 } }).then(({ data }) => setUpdates(data.items ?? []), () => undefined);
  }, []);

  const update = updates.find(({ id }) => id === from), photos = (update?.images ?? []).map((src, index) => ({ src, index })).filter(({ src }) => src.startsWith("https://"));
  const start = (id: string) => {
    const found = updates.find((one) => one.id === id);
    setFrom(id); setTested("");
    if (!found) { setPhoto(null); return; }
    const first = found.images.findIndex((src) => src.startsWith("https://"));
    setSubject(found.title); setBody(found.content.slice(0, 10_000)); setPhoto(first < 0 ? null : first); setButton("UPDATES");
  };
  const content = { subject: subject.trim(), body: body.trim(), photo: update && photo !== null ? { update: update.id, index: photo } : null, button: button || null };
  const photoUrl = update && photo !== null ? update.images[photo] ?? null : null;
  const written = content.subject.length >= 3 && content.body.length >= 20, whenDone = !later || Boolean(time) && time > eatNow(), count = about?.readers ?? 0;
  const missing = about && !count ? "Nobody is on the list yet" : content.subject.length < 3 ? "Write a subject" : !written ? "Write the newsletter" : !whenDone ? "Choose a later time" : "";
  const last = about?.items.find(({ state }) => state === "SENT" || state === "SENDING"), ago = last ? Math.floor((Date.now() - new Date(last.sendAt).getTime()) / DAY) : null;
  const line = [
    { id: "what", name: "What", Icon: PenLine, done: written, says: written ? "Written" : "" },
    { id: "button", name: "Button", Icon: MousePointerClick, done: true, says: button ? BUTTONS[button].page : "None" },
    { id: "when", name: "When", Icon: CalendarClock, done: whenDone, says: !later ? "Now" : time ? when(time).replace(/ \d{4}| EAT|^\w+, /g, "") : "" },
  ];

  const test = async () => {
    setBusy(true); setWrong(""); setTested("");
    try { const { data } = await apiClient.post<{ to: string }>("/api/admin/newsletter/issues/test", content); setTested(`Sent to ${data.to}.`); }
    catch (cause) { setWrong(whatWentWrong(cause, "The test was not sent.")); } finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setWrong("");
    try { const { data } = await apiClient.post<Proof>("/api/admin/newsletter/issues", { ...content, sendAt: later ? time : null }); setProof(data); setCode(""); setSureWrong(""); }
    catch (cause) { setWrong(whatWentWrong(cause, "The newsletter could not be saved.")); } finally { setBusy(false); }
  };
  const confirm = async (way: "passkey" | "code") => {
    if (!proof) return;
    setBusy(true); setSureWrong("");
    try {
      await apiClient.post(`/api/admin/newsletter/issues/${proof.reference}/confirm`, way === "passkey" ? { passkey: await signWithPasskey(proof.passkey) } : { code });
      setSent(true);
      setTimeout(() => router.push("/admin/management/newsletter"), 1600);
    } catch (cause: any) {
      const said = passkeyErrorMessage(cause) ?? whatWentWrong(cause, cause?.response ? "The newsletter was not sent." : cause?.message || "The newsletter was not sent.");
      if (cause?.response?.data?.code === "ASK_AGAIN") { setProof(null); setWrong(said); } else setSureWrong(said);
    } finally { setBusy(false); }
  };

  return (
    <div className={css.page}>
      <div className={css.work}>
        <header className={css.top}>
          <div><Link href="/admin/management/newsletter" aria-label="Back to the newsletter"><ArrowLeft aria-hidden /></Link><h1>New newsletter</h1></div>
          <nav aria-label="Parts of the newsletter">{line.map(({ id, name, Icon, done, says }) => <a key={id} href={`#${id}`} data-done={done || undefined}><i><Icon aria-hidden /></i><span><b>{name}</b><small>{says || "Not yet"}</small></span></a>)}</nav>
          <p role="status" data-busy={!about || undefined} data-on={count ? "" : undefined}><b>{count.toLocaleString("en-US")}</b>{count === 1 ? "reader" : "readers"}</p>
        </header>
        <ol className={css.stops}>
          <li id="what">
            <h2>What it says</h2>
            {updates.length ? <div className={css.narrow}><select aria-label="Start from an update" value={from} onChange={(event) => start(event.target.value)}><option value="">Write it from nothing</option>{updates.map(({ id, title }) => <option key={id} value={id}>From the update: {title}</option>)}</select></div> : null}
            <label className={css.field}><span>Subject<em>{subject.length} of 120</em></span><input value={subject} maxLength={120} onChange={(event) => setSubject(event.target.value)} /></label>
            <label className={css.field}><span>Newsletter</span><textarea rows={11} value={body} maxLength={10_000} onChange={(event) => setBody(event.target.value)} /></label>
            <p className={css.hint}>Leave an empty line to start a new paragraph.</p>
            {photos.length ? <div className={own.photos} role="group" aria-label="Photo at the top">{photos.map(({ src, index }) => <button key={index} type="button" aria-label={`Photo ${index + 1}`} aria-pressed={photo === index} onClick={() => setPhoto(photo === index ? null : index)}><Image src={src} alt="" width={120} height={84} unoptimized />{photo === index ? <Check aria-hidden /> : null}</button>)}</div>
              : <p className={css.hint}>To add a photo, start from an update that has one.</p>}
          </li>
          <li id="button">
            <h2>Button at the end</h2>
            <fieldset className={css.rows}><legend>Page the button opens</legend>
              {(Object.keys(BUTTONS) as Button[]).map((one) => <label key={one}><input type="radio" name="button" checked={button === one} onChange={() => setButton(one)} /><span><b>{BUTTONS[one].label}</b><small>Opens {BUTTONS[one].page}</small></span></label>)}
              <label><input type="radio" name="button" checked={!button} onChange={() => setButton("")} /><span><b>No button</b></span></label>
            </fieldset>
          </li>
          <li id="when">
            <h2>When it goes</h2>
            <fieldset className={css.rows}><legend>Time</legend>
              <label><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} /><span><b>Now</b></span></label>
              <label><input type="radio" name="when" checked={later} onChange={() => setLater(true)} /><span><b>At a set time</b></span></label>
            </fieldset>
            {later ? <div className={css.when}><DateTimeField label="Time to send, EAT" value={time} onChangeAction={setTime} /></div> : null}
            {later && time && !whenDone ? <p className={css.hint} data-need>That time has passed.</p> : null}
            {ago !== null && ago < 21 ? <p className={css.hint} data-need>The last one went {ago < 1 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}. People were told about one a month.</p> : null}
            {about && count > about.daily ? <p className={css.hint}>At most {about.daily} leave in a day, so this takes about {daysToSend(count, about.daily)} days.</p> : null}
          </li>
        </ol>
        <aside className={css.side}>
          <div className={css.stick}>
            <div className={own.inbox}><Letter subject={content.subject} body={body} photoUrl={photoUrl} button={button || null} /></div>
            {about && !about.mailReady ? <p className={css.hint} data-need>No email service is set on this server, so nothing leaves from here.</p> : null}
            {aboutWrong || wrong ? <p className={css.wrong} role="alert">{wrong || aboutWrong}</p> : null}
            {tested ? <p className={css.hint} role="status">{tested}</p> : null}
            <button type="button" className={css.plain} disabled={busy || !written} onClick={() => void test()}><Send aria-hidden />Send a test to my email</button>
            <button type="button" className={css.send} disabled={busy || !about || Boolean(missing)} onClick={() => void check()}>{busy && !proof ? <Loader2 className={css.turn} aria-hidden /> : null}{missing || "Check and send"}{missing ? null : <ArrowRight aria-hidden />}</button>
          </div>
        </aside>
      </div>

      <Popup open={Boolean(proof)} busy={busy || sent} onClose={() => setProof(null)} title={!proof ? "" : sent ? "On its way" : `Send to ${readers(proof.readers)}?`}
        foot={proof ? <div className={css.go} data-sent={sent || undefined}>
          {proof.code && !sent ? <label><span>Code from your authenticator app</span><input className={css.code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} disabled={busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} /></label> : null}
          {sureWrong ? <p className={css.wrong} role="alert">{sureWrong}</p> : null}
          {sent ? <p role="status"><Check aria-hidden />{later ? `It goes out ${when(time)}` : "Sending has started"}</p>
            : proof.passkey && code.length !== 6 ? <button type="button" className={css.send} disabled={busy} onClick={() => void confirm("passkey")}>{busy ? <Loader2 className={css.turn} aria-hidden /> : <Fingerprint aria-hidden />}Confirm with passkey</button>
            : <button type="button" className={css.send} disabled={busy || code.length !== 6} onClick={() => void confirm("code")}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Confirm with the code</button>}
        </div> : null}>
        {proof ? <div className={css.road} data-sent={sent || undefined}>
          <Letter subject={content.subject} body={body} photoUrl={photoUrl} button={button || null} />
          <ul className={css.tree}><li><b>{proof.readers.toLocaleString("en-US")}</b><span>who confirmed their address</span></li></ul>
          <p className={css.facts}><span><CalendarClock aria-hidden />{later ? when(time) : "Now"}</span><span><MailCheck aria-hidden />By email</span></p>
        </div> : null}
      </Popup>
    </div>
  );
}
