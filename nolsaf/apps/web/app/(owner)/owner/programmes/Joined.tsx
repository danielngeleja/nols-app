"use client";

import { useState } from "react";
import { CalendarClock, FileText, Loader2 } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { dayWords, type HostPlace, type Joined as In, type OwnerProgramme } from "@/lib/programmes";
import Hosted from "./Hosted";
import pass from "./hosted.module.css";
import css from "./programmes.module.css";
import look from "./join.module.css";

type Agreement = { heading: string; lines: string[]; acceptedAt: string };

/** A place that is in: what the owner gave, where it is paid and until when. */
export default function Joined({ programme, place, joined, onChange, onLeft }: { programme: OwnerProgramme; place: HostPlace; joined: In; onChange?: () => void; onLeft: () => Promise<void> }) {
  const [popup, setPopup] = useState<"terms" | "leave" | null>(null), [text, setText] = useState<Agreement | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const url = `/api/owner/programmes/${programme.key}/places/${place.ref}`;
  const read = async () => {
    setPopup("terms"); setError("");
    if (!text) try { setText((await apiClient.get<Agreement>(`${url}/agreement`)).data); } catch (cause: any) { setError(cause?.response?.data?.error || "The terms did not open. Try again."); }
  };
  const leave = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(`${url}/leave`); setPopup(null); await onLeft(); } catch (cause: any) { setError(cause?.response?.data?.error || "That did not work. Try again."); } finally { setBusy(false); }
  };
  return (
    <>
      <Hosted place={place} state="In the event" sure rooms={joined.rooms} percent={joined.percent} trail={[
        { title: "You accepted", note: "This place is in", at: "done" },
        { title: "Guests come", note: programme.dates, at: "now" },
        { title: `Paid through ${joined.sponsor ?? "the sponsor"}`, note: `until ${dayWords(joined.until)}`, at: "next" },
      ]}>
      {joined.oldDates ? <p className={`${look.moved} ${css.above}`} role="alert"><CalendarClock aria-hidden /><span><b>The event has new dates.</b> {onChange ? "Read the new terms and accept them again, or leave." : "NoLSAF will write to you about the new dates."}</span></p> : null}
      <div className={css.act}>
        {joined.oldDates && onChange ? <button type="button" className={pay.go} onClick={onChange}><FileText aria-hidden />Read the new terms</button> : null}
        <button type="button" className={pass.link} onClick={() => void read()}>What I accepted</button>
        {onChange && !joined.oldDates ? <button type="button" className={pass.link} onClick={onChange}>Change</button> : null}
        <button type="button" className={pass.link} data-off="" onClick={() => { setError(""); setPopup("leave"); }}>Leave the event</button>
      </div>
      </Hosted>
      <Popup wide open={popup === "terms"} onClose={() => setPopup(null)} title={text?.heading ?? "What you accepted"} note={text ? `Accepted on ${new Date(text.acceptedAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} EAT` : undefined}>
        {error ? <p role="alert" className={css.bad}>{error}</p> : text ? <ol className={look.lines}>{text.lines.map((line) => <li key={line}>{line}</li>)}</ol> : <p role="status">Opening the terms</p>}
      </Popup>
      <Popup open={popup === "leave"} busy={busy} onClose={() => setPopup(null)} title={`Take ${place.title} out?`} note={programme.title} foot={<><button type="button" className={pay.ghost} disabled={busy} onClick={() => setPopup(null)}>Stay in</button><button type="button" className={look.stop} disabled={busy} onClick={() => void leave()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}Leave the event</button></>}>
        <p className={look.say}>This place will not be sold for the event, and it is paid to your usual account again.{programme.joinBy ? ` You can join again until ${dayWords(programme.joinBy)}.` : " Joining is closed, so you cannot come back."}</p>
        {error ? <p role="alert" className={css.bad}>{error}</p> : null}
      </Popup>
    </>
  );
}
