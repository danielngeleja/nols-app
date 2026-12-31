"use client";

import { useState } from "react";
import { Banknote, BedDouble, CalendarDays, Check, Copy, HandHeart, Hotel, MapPin, Megaphone, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { eventNightsOf, meetingWords, n, places, roomsIn, totals, tsh, type Programme } from "./model";
import base from "./programmes.module.css";
import css from "./meeting.module.css";

/** What NoLSAF brings to a sponsor's table: the strength on one line, where it is, and the words to send. */
export default function Meeting({ data }: { data: Programme }) {
  const [copied, setCopied] = useState(false), [all, setAll] = useState(false), lowest = data.programme.settings.levels[0];
  const t = totals(data.owners, lowest), words = meetingWords(data), nights = eventNightsOf(data), most = Math.max(1, ...t.areas.map((a) => a.rooms)), shown = all ? t.areas : t.areas.slice(0, 6);
  const copy = async () => { try { await navigator.clipboard.writeText(words); setCopied(true); setTimeout(() => setCopied(false), 2200); } catch { /* The words can still be selected. */ } };
  if (!t.hosts) return <div className={base.none}><i aria-hidden><Megaphone size={20} /></i><b>Nothing to show a sponsor yet</b><span>This fills itself as owners say yes.</span></div>;
  const chain: Array<[LucideIcon, string, string]> = [
    [Hotel, places(t.hosts), t.joined ? `${n(t.joined)} accepted the terms` : "want to host"],
    [BedDouble, roomsIn(t.rooms), "kept for guests"],
    ...(t.night ? [[Banknote, tsh(t.night), "a night when full"], ...(nights ? [[CalendarDays, tsh(t.night * nights), `for ${nights} event nights`]] : []), [HandHeart, tsh(t.given * (nights ?? 1)), nights ? "owners would give" : "owners would give a night"]] as Array<[LucideIcon, string, string]> : []),
  ];
  const notes = [t.undecided && t.night ? `${places(t.undecided)} not decided yet ${t.undecided === 1 ? "is" : "are"} counted at ${lowest}%.` : "", t.unpriced ? `${places(t.unpriced)} without a price in shillings ${t.unpriced === 1 ? "is" : "are"} left out of the money.` : ""].filter(Boolean);
  return (
    <div className={css.sheet}>
      <ol className={css.chain}>{chain.map(([Icon, big, small]) => <li key={small}><i aria-hidden><Icon /></i><p><b>{big}</b>{small}</p></li>)}</ol>
      {notes.length ? <p className={css.notes}>{notes.join(" ")}</p> : null}
      <div className={css.two}>
        <section>
          <h2>Where the rooms are</h2>
          <ol className={css.areas}>{shown.map((a) => <li key={a.area}><i aria-hidden><MapPin /></i><div><p><b>{a.area}</b><span>{places(a.places)}</span><strong>{roomsIn(a.rooms)}</strong></p><u aria-hidden><s style={{ width: `${(a.rooms / most) * 100}%` }} /></u></div></li>)}</ol>
          {t.areas.length > shown.length ? <button type="button" className={css.more} onClick={() => setAll(true)}>{n(t.areas.length - shown.length)} more</button> : null}
        </section>
        <section className={css.letter}>
          <header><h2>Message for the sponsor</h2><button type="button" className={pay.go} onClick={() => void copy()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? "Copied" : "Copy"}</button></header>
          <div>{words.split("\n").map((line, i) => <p key={line} data-first={!i || undefined}>{line}</p>)}</div>
          <small>No owner and no property is named.</small>
        </section>
      </div>
    </div>
  );
}
