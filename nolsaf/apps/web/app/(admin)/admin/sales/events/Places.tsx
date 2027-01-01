"use client";

import { useState } from "react";
import { ArrowRight, Check, Clock3, Copy, Download, ExternalLink, Loader2, MessageCircle, Minus, Plus } from "lucide-react";
import QRCode from "@/components/QRCode";
import SalesDialog from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { eventDays } from "@/lib/eventStays";
import type { AdminEvent, PlacesWanted } from "./model";
import { downloadPoster } from "@/lib/eventPoster";
import css from "./needs.module.css";

const STEP = 5, MOST = 200, DRAWN = 40;

/** Every city of an event as a row of places filling up, each with its own page to send to owners. */
export default function Places({ event, places, first, onClose, onChanged }: { event: AdminEvent; places: Record<string, PlacesWanted>; first: string | null; onClose: () => void; onChanged: () => void }) {
  const cities = event.places.filter((p) => places[p.slug]);
  const [goals, setGoals] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(first ?? (cities.length === 1 ? cities[0].slug : null));
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const linkOf = (slug: string) => `${event.url}/owners?city=${slug}`;

  const aim = async (slug: string, now: number, change: number) => {
    const wanted = Math.min(MOST, Math.max(1, change > 0 && now < STEP ? STEP : now + change));
    setBusy(slug); setError("");
    try { await apiClient.put(`/api/admin/sales/events/${event.key}/places/${encodeURIComponent(slug)}/wanted`, { wanted }); setGoals((g) => ({ ...g, [slug]: wanted })); onChanged(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "The number was not saved. Try again."); } finally { setBusy(""); }
  };
  const poster = (p: { slug: string; region: string }) => downloadPoster({ event: event.name, days: eventDays(event), region: p.region, link: linkOf(p.slug), programme: event.programme }).catch(() => setError("The poster was not made. Try again."));
  const copy = async (slug: string) => {
    try { await navigator.clipboard.writeText(linkOf(slug)); setCopied(slug); setTimeout(() => setCopied((now) => (now === slug ? "" : now)), 2500); } catch { setError("The link was not copied. Select it and copy it yourself."); }
  };

  return (
    <SalesDialog title={`Places for ${event.name}`} note="Fill the circle around each venue" onClose={onClose}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      <ul className={css.places}>
        {cities.map((p) => {
          const { ready, coming } = places[p.slug], wanted = goals[p.slug] ?? places[p.slug].wanted, total = Math.max(wanted, 1);
          const says = `${p.region} needs places to sleep for ${event.name}, ${eventDays(event)}. See how near your place is and list it on NoLSAF: ${linkOf(p.slug)}`;
          return (
            <li key={p.slug}>
              <div className={css.placeTop}>
                <p><b>{p.region}</b><small>{ready} ready{coming ? `, ${coming} on the way` : ""}</small></p>
                <span className={css.goal}><button type="button" aria-label={`Fewer places in ${p.region}`} disabled={busy === p.slug || wanted <= 1} onClick={() => void aim(p.slug, wanted, -STEP)}><Minus /></button><b aria-live="polite">{busy === p.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : wanted}</b><button type="button" aria-label={`More places in ${p.region}`} disabled={busy === p.slug || wanted >= MOST} onClick={() => void aim(p.slug, wanted, STEP)}><Plus /></button></span>
              </div>
              {wanted <= DRAWN ? <div className={css.beds} aria-hidden>{Array.from({ length: wanted }, (_, i) => <i key={i} data-is={i < ready ? "ready" : i < ready + coming ? "coming" : undefined} style={{ animationDelay: `${i * 14}ms` }}>{i < ready ? <Check /> : i < ready + coming ? <Clock3 /> : null}</i>)}</div>
                : <div className={css.bar} aria-hidden><i style={{ width: `${Math.min(100, (ready / total) * 100)}%` }} /><i data-coming style={{ width: `${Math.min(100 - Math.min(100, (ready / total) * 100), (coming / total) * 100)}%` }} /></div>}
              {open === p.slug ? (
                <div className={css.share}>
                  <button type="button" className={css.qr} onClick={() => void poster(p)} aria-label={`Download the poster for ${p.region}`}><QRCode value={linkOf(p.slug)} size={184} /><span><Download aria-hidden />Poster</span></button>
                  <div>
                    <div className={css.link}>
                      <a href={linkOf(p.slug)} target="_blank" rel="noopener noreferrer"><b>Owner page<ExternalLink aria-hidden /></b><small>{linkOf(p.slug).replace(/^https?:\/\/(www\.)?/, "")}</small></a>
                      <button type="button" data-done={copied === p.slug || undefined} aria-label={`Copy the link for ${p.region}`} onClick={() => void copy(p.slug)}>{copied === p.slug ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied === p.slug ? "Copied" : "Copy"}</span></button>
                    </div>
                    <a className={css.whatsapp} href={`https://wa.me/?text=${encodeURIComponent(says)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />Send on WhatsApp</a>
                  </div>
                </div>
              ) : <button type="button" className={css.inviteLink} onClick={() => setOpen(p.slug)}>Invite owners<ArrowRight aria-hidden /></button>}
            </li>
          );
        })}
      </ul>
    </SalesDialog>
  );
}
