"use client";

/** Under a home request on the team's desk: give it to a sales partner, see who has it, and take what they found into the reply. */
import { useEffect, useState } from "react";
import { CalendarCheck2, Check, House, Loader2, Plus, Search, Send, UserSearch } from "lucide-react";
import HomeRequestCard from "@/components/near/HomeRequestCard";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import type { HomeAsk } from "@/lib/homeRequest";
import { fitWords, inWords, priceWords, type HomeBooked, type HomePlace, type HomeTrip } from "@/lib/homeSearch";
import css from "./home-search.module.css";

type Partner = { ref: string; name: string; region: string | null; near: boolean; leads: boolean; places: number; busy: number };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("");
const when = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const failure = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
/** Why this partner stands where they stand in the list. */
const fit = (p: Partner) => [p.places ? `${p.places} ${p.places === 1 ? "place" : "places"} close to it` : p.leads ? `Leads ${p.region}` : p.region ?? "No region", p.busy ? `looking for ${p.busy} already` : null].filter(Boolean).join(", ");
/** Fewer than this are read faster than searched. */
const SEARCH_FROM = 7;

export default function HomeSearch({ ask, trip, booked, chatId, open, monthly, shared, onGiven, onUse }: { ask: HomeAsk; trip: HomeTrip | null; booked: HomeBooked | null; chatId: number; open: boolean; monthly: boolean; /** Places the visitor has been sent already. */ shared: string[]; onGiven: () => void; /** Puts a found place in the reply. */ onUse: (place: HomePlace) => void }) {
  const [choosing, setChoosing] = useState(false), told = Boolean(trip?.places.length) && trip!.places.every(({ slug }) => shared.includes(slug)), words = trip ? (booked ? { text: "Found a home for them", tone: "wait" } : told ? { text: "Found it, and the visitor has it", tone: "wait" } : inWords(trip)) : null, empty = !trip || trip.stage === "NONE";
  if (!trip && !open && !booked) return <HomeRequestCard ask={ask} onMap />;
  return (
    <HomeRequestCard ask={ask} onMap>
      <div className={css.search} data-tone={words?.tone}>
        {trip && words ? <div className={css.who}><i aria-hidden>{initials(trip.name)}</i><p><b>{trip.name}</b><span>{words.text}</span></p></div> : null}
        {trip?.places.length ? <ul>{trip.places.map((place) => <li key={place.slug}>
          {/* eslint-disable-next-line @next/next/no-img-element -- A thumbnail already at its size. */}
          <span aria-hidden>{place.image ? <img src={place.image} alt="" loading="lazy" /> : <House />}</span>
          <a href={`/public/properties/${place.slug}`} target="_blank" rel="noopener noreferrer">{place.title}<small>{[`${place.km} km`, priceWords(place, monthly)].filter(Boolean).join(", ")}</small>{place.misses.length ? <em>{fitWords(place.misses)}</em> : null}</a>
          {shared.includes(place.slug) ? <i title="The visitor has it" aria-label="The visitor has it" role="img"><Check aria-hidden /></i> : open ? <button type="button" aria-label={`Put ${place.title} in the reply`} title="Put it in the reply" onClick={() => onUse(place)}><Plus aria-hidden /></button> : null}
        </li>)}</ul> : null}
        {trip?.said ? <p className={css.said}>{trip.said}</p> : null}
        {booked ? <p className={css.won}><i aria-hidden><CalendarCheck2 /></i><span><b>They booked {booked.title}</b>{when(booked.at)}</span></p> : null}
        {open && !booked ? <button type="button" className={empty ? css.give : css.other} onClick={() => setChoosing(true)}><UserSearch aria-hidden />{trip ? "Choose another partner" : "Send to a sales partner"}</button> : null}
      </div>
      {choosing ? <Chooser ask={ask} chatId={chatId} had={trip?.name ?? null} onClose={() => setChoosing(false)} onGiven={() => { setChoosing(false); onGiven(); }} /> : null}
    </HomeRequestCard>
  );
}

function Chooser({ ask, chatId, had, onClose, onGiven }: { ask: HomeAsk; chatId: number; had: string | null; onClose: () => void; onGiven: () => void }) {
  const [partners, setPartners] = useState<Partner[] | null>(null), [chosen, setChosen] = useState(""), [find, setFind] = useState(""), [say, setSay] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    let gone = false;
    apiClient.get<{ partners: Partner[] }>(`/api/admin/chatbot/conversations/${chatId}/home-partners`).then(({ data }) => {
      if (gone) return;
      setPartners(data.partners);
      const [first] = data.partners;
      // Only a real fit is chosen beforehand.
      if (first && first.name !== had && (first.places || first.near)) setChosen(first.ref);
    }).catch((cause) => { if (!gone) { setPartners([]); setError(failure(cause)); } });
    return () => { gone = true; };
  }, [chatId, had]);
  const who = partners?.find(({ ref }) => ref === chosen), word = find.trim().toLowerCase(), shown = partners?.filter((p) => !word || `${p.name} ${p.region ?? ""}`.toLowerCase().includes(word)) ?? [];
  const give = async () => {
    if (!who || busy) return;
    setBusy(true); setError("");
    try { await apiClient.post(`/api/admin/chatbot/conversations/${chatId}/home-partner`, { partner: who.ref, ask: say.trim() || null }); onGiven(); } catch (cause) { setError(failure(cause)); setBusy(false); }
  };
  return (
    <Popup open title="Who should look for it?" note="They get this card, without the visitor's name or contacts." busy={busy} onClose={onClose}
      aside={<div className={css.card}><HomeRequestCard ask={ask} onMap /></div>}
      foot={<button type="button" className={css.send} disabled={!who || busy} onClick={() => void give()}>{busy ? <Loader2 className={css.spin} aria-hidden /> : <Send aria-hidden />}{who ? `Send to ${who.name.split(/\s+/)[0]}` : "Choose a partner"}</button>}>
      <div className={css.choose}>
        {partners && partners.length >= SEARCH_FROM ? <label className={css.find}><Search aria-hidden /><input aria-label="Find a partner" placeholder="Find a partner by name or region" value={find} onChange={(e) => setFind(e.target.value)} /></label> : null}
        {!partners ? <p className={css.wait} role="status"><Loader2 className={css.spin} aria-hidden />Finding who is near</p>
          : !shown.length ? (error ? null : <p className={css.wait}>{word ? "Nobody by that name" : "No active partner can take this one yet"}</p>)
            : <div role="radiogroup" aria-label="Who should look for it?" className={css.people}>{shown.map((p) => (
              <label key={p.ref}><input type="radio" name="home-partner" checked={chosen === p.ref} onChange={() => { setChosen(p.ref); setError(""); }} />
                <i aria-hidden><span>{initials(p.name)}</span><Check /></i><p><b>{p.name}</b><span>{fit(p)}</span></p>{p === partners[0] && (p.places || p.near) ? <em>Best placed</em> : null}</label>
            ))}</div>}
        {partners?.length ? <input className={css.say} aria-label="Anything to add" placeholder="Anything to add? For example, ask near the ferry too" maxLength={300} value={say} onChange={(e) => setSay(e.target.value)} /> : null}
        {error ? <p className={css.error} role="alert">{error}</p> : null}
      </div>
    </Popup>
  );
}
