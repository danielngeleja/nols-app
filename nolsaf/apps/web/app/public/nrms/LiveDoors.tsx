"use client";

// Every way a room is sold, joined at reception. The channels are the ones NRMS counts
// (API: lib/nrmsSalesChannels.ts) and the inbox is owner/nrms/inquiries. Meta means Instagram
// and WhatsApp only: no Facebook Messenger yet, so do not draw it. Phone and email are written in by reception.
// Booking.com (new partners paused) and Expedia (certification) have no live link yet, see
// docs/NRMS_MARKET_READINESS_PRIVATE.md: reception writes those stays in. Drop `byHand` when a link is live.
import { useState, type CSSProperties, type ReactNode } from "react";
import { BriefcaseBusiness, CalendarDays, Check, Globe, Inbox, Instagram, Link2, Mail, MessageCircle, Pause, Phone, Play } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import useGentleTurn from "@/components/home/useGentleTurn";
import useSwipe from "./useSwipe";
import css from "./live-doors.module.css";

type Talk = { key: string; name: string; color: string; icon: ReactNode; who: string; asks: string; reply: string; from: number; nights: number };
type Sell = { key: string; name: string; color: string; icon: ReactNode; title: string; says: string; from: number; nights: number; byHand?: true };
const TALK: Talk[] = [
  { key: "instagram", name: "Instagram", color: "#c02672", icon: <Instagram size={20} />, who: "Neema", asks: "I saw your photo. A room for two this Friday?", reply: "Yes, a Deluxe room is free. TZS 120,000 a night.", from: 4, nights: 2 },
  { key: "whatsapp", name: "WhatsApp", color: "#15803d", icon: <MessageCircle size={20} />, who: "Joseph", asks: "Do you have a family room from Monday?", reply: "We do, for 4 people. Shall I keep it for you?", from: 7, nights: 3 },
  { key: "web", name: "Your web page", color: "#02665e", icon: <Globe size={20} />, who: "Claire", asks: "Is breakfast part of the price?", reply: "Yes, for everyone in the room.", from: 1, nights: 3 },
  { key: "phone", name: "Phone", color: "#2563a8", icon: <Phone size={19} />, who: "Hassan", asks: "Called: one room, tomorrow, one night.", reply: "Told them the price. They agreed.", from: 2, nights: 1 },
  { key: "email", name: "Email", color: "#a86a14", icon: <Mail size={19} />, who: "Grace", asks: "Three rooms for our office, please.", reply: "Price sent, good until Thursday.", from: 9, nights: 4 },
];
const SELL: Sell[] = [
  { key: "nolsaf", name: "NoLSAF", color: "#02665e", icon: <BrandMark size={20} />, title: "Booked and paid on NoLSAF", says: "Travellers, groups and event guests", from: 3, nights: 3 },
  { key: "agent", name: "Tour and travel agents", color: "#7c4a1e", icon: <BriefcaseBusiness size={19} />, title: "Kili Tours reserved 8 rooms", says: "At the price you agreed with them", from: 6, nights: 4 },
  { key: "link", name: "Your own link", color: "#0e7c86", icon: <Link2 size={20} />, title: "Room held from your own link", says: "From your QR code, no commission", from: 0, nights: 2 },
  { key: "booking", name: "Booking.com", color: "#2b62a8", icon: <b>B</b>, title: "A stay from Booking.com", says: "Reception writes it in once, today by hand", from: 8, nights: 3, byHand: true },
  { key: "expedia", name: "Expedia", color: "#9a6b00", icon: <b>E</b>, title: "A stay from Expedia", says: "Reception writes it in once, today by hand", from: 10, nights: 2, byHand: true },
  { key: "airbnb", name: "Airbnb", color: "#b8485a", icon: <b>A</b>, title: "New stay from Airbnb", says: "The two calendars stay the same", from: 5, nights: 2 },
];
/** One that writes, then one that books by itself. */
const TURN = ["instagram", "agent", "whatsapp", "booking", "web", "nolsaf", "phone", "expedia", "email", "airbnb", "link"];
const DAYS = 14;

export default function LiveDoors() {
  const [stopped, setStopped] = useState(false);
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(stopped ? 1 : TURN.length, 6000);
  const swipe = useSwipe((by) => { setStep((i) => (i + by + TURN.length) % TURN.length); setStopped(true); });
  const key = TURN[step], talk = TALK.find((one) => one.key === key), sell = SELL.find((one) => one.key === key);
  const now = (talk ?? sell)!;
  const door = (one: Talk | Sell) => (
    <li key={one.key}>
      <button type="button" aria-pressed={one.key === key} style={{ "--who": one.color } as CSSProperties} onClick={() => { setStep(TURN.indexOf(one.key)); setStopped(true); }}>
        <i aria-hidden>{one.icon}</i><span>{one.name}{"byHand" in one ? <small>By hand</small> : null}</span>
      </button>
    </li>
  );

  return (
    <div ref={root} {...swipe} className={css.doors} style={{ "--now": now.color } as CSSProperties} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <div className={css.plan}>
        <div className={css.side} data-side="talk" data-on={Boolean(talk)}><h3>They write to you</h3><ul>{TALK.map(door)}</ul></div>

        <div className={css.inbox}>
          <div className={css.bar}><Inbox size={20} aria-hidden /><b>Reception inquiries</b><em>Live</em></div>
          <div className={css.room}>
            <ul className={css.list} aria-hidden>
              {TALK.map((one) => <li key={one.key} data-on={one.key === key} style={{ "--who": one.color } as CSSProperties}><i>{one.icon}</i><div><b>{one.who}</b><small>{one.asks}</small></div></li>)}
            </ul>
            <div key={key} className={css.chat} aria-live={stopped ? "polite" : "off"}>
              {talk ? <>
                <p className={css.who}><b>{talk.who}</b><em style={{ "--who": talk.color } as CSSProperties}>{talk.name}</em></p>
                <p className={css.asks}>{talk.asks}</p>
                <p className={css.reply}>{talk.reply}</p>
                <p className={css.held}><Check size={16} aria-hidden />Room held for 1 hour</p>
              </> : sell ? <div className={css.self} style={{ "--who": sell.color } as CSSProperties}><i aria-hidden>{sell.icon}</i><b>{sell.title}</b><small>{sell.says}</small><p><Check size={16} aria-hidden />{sell.byHand ? "Connected channels close" : "Nobody had to answer"}</p></div> : null}
            </div>
          </div>
        </div>

        <div className={css.side} data-side="sell" data-on={Boolean(sell)}><h3>They book a room</h3><ul>{SELL.map(door)}</ul></div>

        <div key={`down${key}`} className={css.down} data-from={talk ? "talk" : "sell"} aria-hidden><i /></div>
        <div className={css.calendar}>
          <p><CalendarDays size={22} aria-hidden /><b>One room calendar</b></p>
          <div className={css.days} style={{ "--days": DAYS } as CSSProperties} aria-hidden>
            {Array.from({ length: DAYS }, (_, i) => <i key={i} />)}
            <span key={key} data-late={Boolean(talk)} style={{ left: `calc(100% / ${DAYS} * ${now.from})`, width: `calc(100% / ${DAYS} * ${now.nights})` }} />
          </div>
          <small>Connected channels close together</small>
        </div>
      </div>

      <div className={css.foot}>
        <small>NRMS counts each channel, so you see which one brings money<span> · Slide to move</span></small>
        <button type="button" onClick={() => setStopped((on) => !on)}>{stopped ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{stopped ? "Play" : "Stop"}</button>
      </div>
    </div>
  );
}
