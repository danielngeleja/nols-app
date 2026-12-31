"use client";

/** One request, opened: the card and its map on one side, the partner's own places to send for it on the other. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck2, Check, Handshake, House, HousePlus, Loader2, MessageSquareText, Search, Send, SendHorizontal, UserRound } from "lucide-react";
import HomeRequestCard from "@/components/near/HomeRequestCard";
import PointMap from "@/components/near/PointMap";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { readHomeRequest } from "@/lib/homeRequest";
import { fitWords, priceWords } from "@/lib/homeSearch";
import { MAX_OFFERED, whereWords, type OpenHome } from "@/lib/partnerHomes";
import css from "./home-requests.module.css";

const failure = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const when = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });

export default function HomeToFind({ homeRef, onClose, onAnswered }: { homeRef: string; onClose: () => void; onAnswered: () => void }) {
  const [home, setHome] = useState<OpenHome | null>(null), [chosen, setChosen] = useState<string[]>([]), [said, setSaid] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const url = `/api/sales/home-requests/${encodeURIComponent(homeRef)}`;
  useEffect(() => {
    let gone = false;
    apiClient.get<OpenHome>(url).then(({ data }) => { if (gone) return; setHome(data); setChosen(data.near.filter(({ offered }) => offered).map(({ ref }) => ref)); setSaid(data.said ?? ""); }).catch((cause) => { if (!gone) setError(failure(cause)); });
    return () => { gone = true; };
  }, [url]);
  const ask = home && readHomeRequest(home.text), where = ask && whereWords(ask, home.close), name = where?.name ?? "";
  const answer = async (stage: "LOOKING" | "FOUND" | "NONE") => {
    if (!home || busy) return;
    setBusy(stage); setError("");
    try {
      const word = said.trim() || null;
      await apiClient.post(`${url}/answer`, { stage, places: stage === "FOUND" ? chosen : [], said: word });
      setHome({ ...home, stage, said: word, at: new Date().toISOString(), near: home.near.map((place) => ({ ...place, offered: stage === "FOUND" && chosen.includes(place.ref) })) });
      onAnswered();
    } catch (cause) { setError(failure(cause)); } finally { setBusy(""); }
  };
  if (!home || !ask) return <Popup open title={error ? "This request cannot be opened" : "Opening the request"} onClose={onClose}>{error ? <p className={css.note}>{error}</p> : <p className={css.none} role="status"><Loader2 className={css.spin} aria-hidden /></p>}</Popup>;

  const { stage, ended, near, sharedAt, bookedAt } = home, offered = near.filter((place) => place.offered), answered = stage === "FOUND" || stage === "NONE", picked = near.filter(({ ref }) => chosen.includes(ref));
  const newWord = said.trim() !== (home.said ?? ""), changed = newWord || picked.length !== offered.length || picked.some((place) => !place.offered);
  const stops = [["With you", Handshake, home.givenAt], ["Looking", Search, stage === "GIVEN" ? null : home.at], [stage === "NONE" ? "Nothing there" : "Sent", Send, answered ? home.at : null], ["Visitor has it", UserRound, sharedAt], ["Booked", CalendarCheck2, bookedAt]] as const;
  const spin = <Loader2 className={css.spin} aria-hidden />, sent = stage === "FOUND" && !changed;
  return (
    <Popup open title={/^(Close to|[\d.]+ km from) /.test(name) ? `A home ${name[0].toLowerCase()}${name.slice(1)}` : `A home near ${name}`} busy={Boolean(busy)} onClose={onClose}
      aside={<div className={css.card}><div><PointMap at={ask.at} name={name} width={320} height={190} homes={near.flatMap(({ ref, at }) => (at ? [{ key: ref, at, chosen: chosen.includes(ref) }] : []))} /></div><HomeRequestCard ask={ask} onMap /></div>}
      foot={ended || sent ? undefined : picked.length ? (
        <>
          <span className={css.parcel} aria-hidden>{picked.map((place) => (place.image
            // eslint-disable-next-line @next/next/no-img-element -- A thumbnail already at its size.
            ? <img key={place.ref} src={place.image} alt="" /> : <i key={place.ref}><House /></i>))}</span>
          <button type="button" className={css.go} disabled={Boolean(busy)} onClick={() => void answer("FOUND")}>{busy ? spin : <SendHorizontal aria-hidden />}{stage === "FOUND" ? "Send the change" : `Send ${picked.length === 1 ? "it" : picked.length === 2 ? "both" : `all ${picked.length}`} to NoLSAF`}</button>
        </>
      ) : (
        <>
          <button type="button" className={css.quiet} disabled={Boolean(busy) || (stage === "NONE" && !newWord)} onClick={() => void answer("NONE")}>{busy === "NONE" ? spin : null}Nothing there</button>
          <button type="button" className={css.go} disabled={Boolean(busy) || (stage === "LOOKING" && !newWord)} onClick={() => void answer("LOOKING")}>{busy === "LOOKING" ? spin : <Search aria-hidden />}{stage !== "LOOKING" ? "I will look" : newWord ? "Send the word" : "Looking"}</button>
        </>
      )}>
      <div className={css.work}>
        <ol className={css.line} aria-label="Where this request stands">{stops.map(([label, Icon, at], i) => <li key={label} data-done={at ? "" : undefined} data-now={!at && !ended && stops[i - 1]?.[2] ? "" : undefined}><i aria-hidden><Icon /></i><b>{label}</b><span>{at ? when(at) : "Not yet"}</span></li>)}</ol>
        {ended || sent ? <p className={css.done} role="status"><i aria-hidden>{bookedAt ? <CalendarCheck2 /> : sharedAt ? <UserRound /> : <Check />}</i><span><b>{bookedAt ? "The visitor booked it" : sharedAt ? "NoLSAF sent it to the visitor" : ended ? "This search has ended" : "NoLSAF has it"}</b>{bookedAt ? "Well done. Thank you for finding it." : sharedAt && !ended ? "Keep the place ready." : ended ? "Thank you for looking." : "You are told when the visitor gets it."}</span></p> : null}
        {home.note && !ended ? <p className={css.note}><MessageSquareText aria-hidden /><span><b>NoLSAF adds</b>{home.note}</span></p> : null}
        <section>
          <h3>{near.length ? `Your places close to it${ended ? "" : `, choose up to ${MAX_OFFERED}`}` : "You have no place close to it yet"}</h3>
          <ul className={css.places}>
            {near.map((place) => { const on = chosen.includes(place.ref), full = place.misses.includes("dates"); return (
              <li key={place.ref}><label>
                <input type="checkbox" checked={on} disabled={ended || (!on && (full || chosen.length >= MAX_OFFERED))} onChange={() => setChosen(on ? chosen.filter((ref) => ref !== place.ref) : [...chosen, place.ref])} />
                {/* eslint-disable-next-line @next/next/no-img-element -- A thumbnail already at its size. */}
                <span aria-hidden>{place.image ? <img src={place.image} alt="" loading="lazy" /> : <House />}</span>
                <p><b>{place.title}</b><small>{[`${place.km} km`, priceWords(place, home.monthly)].filter(Boolean).join(", ")}</small><small data-fit={place.misses.length ? "no" : "yes"}>{fitWords(place.misses)}</small></p>
                <i aria-hidden><Check /></i>
              </label></li>
            ); })}
            {ended ? null : <li><Link href={`/sales/leads/new?home=${home.ref}`}><i aria-hidden><HousePlus /></i><p><b>Bring a new owner</b><small>We tell you when their place can be sent</small></p><ArrowRight aria-hidden /></Link></li>}
          </ul>
        </section>
        {ended ? null : <input className={css.said} aria-label="A word for NoLSAF" placeholder="Is the owner ready? Tell NoLSAF" maxLength={500} value={said} onChange={(e) => setSaid(e.target.value)} />}
        {error ? <p className={css.error} role="alert">{error}</p> : null}
      </div>
    </Popup>
  );
}
