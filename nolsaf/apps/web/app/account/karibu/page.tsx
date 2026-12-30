"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Award, CalendarHeart, Check, Coffee, Flag, Gift, Search, Star } from "lucide-react";
import api from "@/lib/apiClient";
import AccountCard, { Go } from "@/components/account/AccountCard";
import { Part, Way, Ways } from "@/components/account-security/parts";
import { when } from "@/components/account/rideStage";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import card from "@/components/account/account-card.module.css";
import PreferencesCard, { type KaribuPreferences } from "./PreferencesCard";
import { inkOf, NextStamp, Stamp } from "./Stamp";
import css from "./karibu.module.css";

type Feedback = { received: boolean; rating: number | null; note: string | null; at: string };
type Moment = {
  id: number; bookingReference: string; property: string; checkIn: string; drink: string;
  status: "ORDERED" | "SERVED"; issuedAt: string; servedAt: string | null; feedback: Feedback | null;
};
type Stay = { bookingReference: string; property: string; city: string | null; checkIn: string; checkOut: string; nights: number; welcomed: boolean };
type Journey = {
  completedStayCount: number;
  totals?: { nights: number; places: number };
  upcoming?: { bookingReference: string; property: string; city: string | null; checkIn: string; checkOut: string; inHouse: boolean } | null;
  recentStays?: Stay[];
  firstStay: { bookingReference: string; property: string; completedAt: string } | null;
  moments: Moment[];
};

const EAT = "Africa/Dar_es_Salaam";
const shortDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT });
const monthYear = (value: string) => new Date(value).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: EAT });
// "SHERATON HOTEL" reads as "Sheraton Hotel"; mixed-case names stay as written.
const tidy = (value: string | null | undefined) => {
  const text = String(value || "").trim();
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
};
const many = (count: number, one: string) => `${count.toLocaleString("en-US")} ${one}${count === 1 ? "" : "s"}`;
const stayHref = (reference: string) => `/account/bookings/${encodeURIComponent(reference)}`;

export default function KaribuJourneyPage() {
  const router = useRouter();
  const [journey, setJourney] = useState<Journey | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [received, setReceived] = useState<boolean | null>(null);
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  // null until loaded, or when the preference table is not migrated yet (part hidden).
  const [preferences, setPreferences] = useState<KaribuPreferences | null>(null);

  const load = useCallback(async () => { setJourney((await api.get<Journey>("/api/customer/karibu")).data); }, []);
  const open = useCallback(async () => {
    setFailed(null);
    try {
      await load();
    } catch (cause: any) {
      if (cause?.response?.status === 401) router.replace("/account/login?next=%2Faccount%2Fkaribu");
      else setFailed(cause);
    }
  }, [load, router]);
  useEffect(() => {
    void api.get<{ available: boolean; preferences: KaribuPreferences }>("/api/customer/karibu/preferences")
      .then((r) => { if (r.data.available) setPreferences(r.data.preferences); })
      .catch(() => { /* preferences are optional; the story still loads */ });
    void open();
  }, [open]);
  // Other pages link straight to the preferences, which are drawn only once both answers are in.
  const ready = Boolean(journey && preferences);
  useEffect(() => { if (ready && window.location.hash === "#preferences") document.getElementById("preferences")?.scrollIntoView(); }, [ready]);

  const startFeedback = (id: number) => { setReviewing(id); setReceived(null); setRating(0); setNote(""); setError(""); };
  async function sendFeedback() {
    if (!reviewing || received == null || (received && rating === 0)) return;
    setSending(true);
    setError("");
    try {
      await api.post(`/api/customer/karibu/${reviewing}/feedback`, { received, rating: received ? rating : null, note: note.trim() || null });
      await load();
      setReviewing(null);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Your feedback could not be saved. Try again.");
    } finally {
      setSending(false);
    }
  }

  const says = <p>Karibu by NoLSAF. Every stay you complete, in one place.</p>;
  if (!journey) {
    return (
      <AccountCard title="Your travel story" says={says}>
        {failed ? <PageProblem what="page" title="Your story did not open" cause={failed} onRetry={open} compact /> : <div className={pay.wait} role="status" aria-label="Loading your story"><i /><i /><i /></div>}
      </AccountCard>
    );
  }

  const stays = journey.completedStayCount, nights = journey.totals?.nights ?? 0, places = journey.totals?.places ?? 0;
  const recent = journey.recentStays ?? [], upcoming = journey.upcoming ?? null, first = journey.firstStay;
  const cityOf = (stay: { city: string | null }) => tidy(stay.city) || "Tanzania";
  // Oldest place first, so a place keeps its ink as the story grows.
  const cities = [...new Set([...recent].reverse().map(cityOf))];
  const year = first ? new Date(first.completedAt) : null;
  year?.setUTCFullYear(year.getUTCFullYear() + 1);
  // Only what was reached. A target would read as a promised reward (docs/KARIBU_BY_NOLSAF.md section 14.1).
  const reached = [
    first && { Icon: Flag, name: "First stay", text: shortDate(first.completedAt) },
    stays >= 3 && { Icon: Award, name: "Third stay", text: "Three stays with NoLSAF" },
    year && year.getTime() <= Date.now() && { Icon: CalendarHeart, name: "One year", text: `Since ${shortDate(first!.completedAt)}` },
  ].filter((one) => !!one);

  return (
    <AccountCard title="Your travel story" says={says}>
      <div className={css.book}>
        <section className={css.holder} aria-label="Your travels so far">
          <p className={css.since}>{first ? `Travelling since ${monthYear(first.completedAt)}` : "Your travel passport"}</p>
          <p className={css.nights}>{stays ? <><strong>{nights.toLocaleString("en-US")}</strong> {nights === 1 ? "night" : "nights"} away</> : <>Waiting for its <br />first stamp</>}</p>
          <p className={css.sum}>{stays ? `${many(stays, "stay")}${places ? ` in ${many(places, "place")}` : ""}` : "Complete a stay with NoLSAF and it is stamped here."}</p>
          {reached.length ? <ul className={css.seals} aria-label="Reached so far">{reached.map(({ Icon, name, text }) => <li key={name}><i aria-hidden><Icon /></i><b>{name}</b><span>{text}</span></li>)}</ul> : null}
          <div className={css.go}>{upcoming ? <Go href={stayHref(upcoming.bookingReference)} main>Open my stay</Go> : <Go href="/public/properties" main><Search aria-hidden />Find a stay</Go>}</div>
        </section>
        <section className={css.pages} aria-label="Where you have stayed">
          <header><h2>Stamps</h2>{stays ? <Link href="/account/bookings">{stays > recent.length ? `All ${stays} stays` : "All stays"}<ArrowRight aria-hidden /></Link> : null}</header>
          <ul>
            {recent.map((stay, i) => {
              const drink = journey.moments.find((m) => m.bookingReference === stay.bookingReference)?.drink, city = cityOf(stay), [day, month, yearOf] = shortDate(stay.checkOut).split(" ");
              return (
                <Stamp key={stay.bookingReference} href={stayHref(stay.bookingReference)} place={city} day={day} month={month} year={yearOf} nights={many(stay.nights, "night")} name={tidy(stay.property)} ink={inkOf(city, cities)} turn={i}
                  extra={stay.welcomed || drink ? <span className={css.gift}><Gift aria-hidden />{drink || "Welcome"}</span> : null} />
              );
            })}
            {upcoming
              ? <NextStamp href={stayHref(upcoming.bookingReference)} big={upcoming.inHouse ? "Here now" : when(upcoming.checkIn)} small={tidy(upcoming.city) || "Tanzania"} name={tidy(upcoming.property)} />
              : <NextStamp href="/public/properties" big="Where next?" small="Find a stay" name={stays ? "Your next stamp" : "Your first stamp"} />}
          </ul>
        </section>
      </div>
      {error ? <p role="alert" className={css.wrong}>{error}</p> : null}

      {/* Shown only when there is a welcome, never as an empty promise. */}
      {journey.moments.length ? (
        <Part title="Welcomes prepared for you" side="A small thank you from NoLSAF. You are never charged for it.">
          <Ways>
            {journey.moments.map((moment) => {
              const served = moment.status === "SERVED", asking = reviewing === moment.id && !moment.feedback;
              return (
                <Way key={moment.id} Icon={Coffee} name={`${moment.drink} at ${tidy(moment.property)}`} on={served}
                  text={<>{served ? `Served ${shortDate(moment.servedAt || moment.issuedAt)}` : "The property is preparing it now"}{moment.feedback ? `. Thanks for telling us ${moment.feedback.received ? `how it was, ${moment.feedback.rating} of 5` : "it did not arrive"}.` : ""}</>}
                  side={served && !moment.feedback && !asking ? <button type="button" className={card.act} onClick={() => startFeedback(moment.id)}>Did it reach you?</button> : null}>
                  {asking ? (
                    <div className={css.ask}>
                      <p>Did your welcome reach you?</p>
                      <div className={css.chips}>{([true, false] as const).map((value) => <button type="button" key={String(value)} aria-pressed={received === value} onClick={() => { setReceived(value); setRating(0); }}>{value ? "Yes, I received it" : "No, it did not arrive"}</button>)}</div>
                      {received ? <div className={css.stars} role="group" aria-label="How was it?">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" onClick={() => setRating(value)} aria-label={`${value} of 5 stars`} aria-pressed={rating === value} data-on={value <= rating || undefined}><Star aria-hidden /></button>)}</div> : null}
                      <label>Anything we should know? Optional<textarea data-field-focus maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={received === false ? "What happened" : "A note about your welcome"} /></label>
                      <div className={css.acts}>
                        <button type="button" className={pay.go} disabled={sending || received == null || (received && !rating)} onClick={() => void sendFeedback()}><Check aria-hidden />{sending ? "Sending" : "Send"}</button>
                        <button type="button" className={pay.ghost} onClick={() => setReviewing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : null}
                </Way>
              );
            })}
          </Ways>
        </Part>
      ) : null}

      {preferences ? <PreferencesCard initial={preferences} onChange={setPreferences} /> : null}
    </AccountCard>
  );
}
