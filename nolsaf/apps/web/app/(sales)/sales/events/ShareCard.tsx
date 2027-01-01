"use client";

import { useState } from "react";
import { Check, Copy, Download, ExternalLink, MessageCircle, Share2 } from "lucide-react";
import QRCode from "@/components/QRCode";
import { eventDays, type EventBasics, type ProgrammeShort } from "@/lib/eventStays";
import { downloadPoster } from "@/lib/eventPoster";
import { linkFor, shareWords, type Tongue } from "@/lib/partnerEvent";
import css from "./partner-events.module.css";

type City = { slug: string; region: string };

/** The partner's own link with a message ready to send: pick a city, pick a language, send. */
export default function ShareCard({ who, event, programme, url, cities, city, onCity, off }: { programme?: ProgrammeShort | null; who: "guests" | "owners"; event: EventBasics; url: string; cities: City[]; city: string; onCity: (slug: string) => void; off: boolean }) {
  const [tongue, setTongue] = useState<Tongue>("sw");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const guests = who === "guests", region = cities.find((c) => c.slug === city)?.region ?? null;
  // Only a guest's link is counted by where it was shared.
  const link = (channel: string) => linkFor(url, city, guests ? channel : undefined);
  const words = shareWords(who, tongue, event, region ?? (cities.length === 1 ? cities[0].region : null), programme);
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${words}: ${link("copy")}`); setCopied(true); setTimeout(() => setCopied(false), 2200); } catch { setError("It was not copied. Open the page and copy its address."); }
  };
  const share = async () => { try { await navigator.share({ text: words, url: link("other") }); } catch { /* Closed. */ } };
  const poster = () => downloadPoster({ event: event.name, days: eventDays(event), region: region ?? "", link: link("qr"), guests, programme }).catch(() => setError("The poster was not made. Try again."));
  return (
    <section className={css.share} aria-label={guests ? "Your link for guests" : "Your link for owners"} data-off={off || undefined}>
      <button type="button" className={css.qr} disabled={off} onClick={() => void poster()} aria-label="Download a poster with this code"><QRCode value={link("qr")} size={208} /><span><Download aria-hidden />Poster</span></button>
      <div>
        <header>
          {cities.length > 1 ? <div className={css.cities} role="group" aria-label="My link opens">{guests ? <button type="button" aria-pressed={!city} onClick={() => onCity("")}>All cities</button> : null}{cities.map((c) => <button key={c.slug} type="button" aria-pressed={city === c.slug} onClick={() => onCity(c.slug)}>{c.region}</button>)}</div> : <b>{guests ? "Your link for guests" : "Your link for owners"}</b>}
          <div className={css.tongue} role="group" aria-label="Language of the message">{([["sw", "Kiswahili"], ["en", "English"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={tongue === key} onClick={() => setTongue(key)}>{label}</button>)}</div>
        </header>
        <p className={css.words} lang={tongue}>{words}</p>
        <div className={css.send}>
          {off ? <span className={css.whatsapp} aria-disabled="true"><MessageCircle aria-hidden />WhatsApp</span> : <a className={css.whatsapp} href={`https://wa.me/?text=${encodeURIComponent(`${words}: ${link("whatsapp")}`)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />WhatsApp</a>}
          <button type="button" disabled={off} onClick={() => void copy()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button>
          {typeof navigator !== "undefined" && "share" in navigator ? <button type="button" disabled={off} onClick={() => void share()}><Share2 aria-hidden /><span>More</span></button> : null}
          <a href={link("copy")} target="_blank" rel="noopener noreferrer" aria-label="Open the page" title="Open the page"><ExternalLink aria-hidden /></a>
        </div>
        {error ? <p role="alert" className={css.error}>{error}</p> : null}
      </div>
    </section>
  );
}
