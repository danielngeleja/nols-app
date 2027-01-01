"use client";

/** "Find one for me": the visitor's need, filled in from what they already told us, sent to our team through their Twiga chat. */
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeftRight, ArrowRight, BedDouble, CalendarDays, CalendarRange, ChevronDown, House, LoaderCircle, MapPin, Minus, Moon, PenLine, Plus, Sofa, Wallet, X, type LucideIcon } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import Popup from "@/components/ui/Popup";
import { LONGEST, NOTE_MAX, needBody, needFrom, openTwiga, placeName, type HomeNeed } from "@/lib/homeRequest";
import { ANY_SIZE, bedrooms, type NearAsk } from "@/lib/nearPlace";
import { todayInTanzania, type StayTrip } from "@/lib/stayTrip";
import HomeDrawing from "./HomeDrawing";
import css from "./find-home.module.css";

const KINDS = [{ key: "APARTMENT", name: "Apartment" }, { key: "HOUSE", name: "House" }, { key: "HOTEL", name: "Hotel" }] as const;
const SIZES = [{ key: ANY_SIZE, name: "Any" }, { key: "1", name: "1" }, { key: "2", name: "2" }, { key: "3", name: "3+" }];
const FURNITURE = [{ key: "FURNISHED", name: "Furnished", full: "Furnished" }, { key: "SEMI", name: "Semi", full: "Semi-furnished" }, { key: "UNFURNISHED", name: "Empty", full: "Unfurnished" }] as const;
const dayWords = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** "An unfurnished house with 2 bedrooms": what they are asking for, said back. */
const homeWords = ({ kind, bedrooms: size, furnishing, per }: HomeNeed) => {
  const words = [furnishing && { FURNISHED: "furnished", SEMI: "semi-furnished", UNFURNISHED: "unfurnished" }[furnishing], kind ? { APARTMENT: "apartment", HOUSE: "house", HOTEL: "hotel room" }[kind] : per === "month" ? "home" : "place to stay", size && `with ${bedrooms(size)}`].filter(Boolean).join(" ");
  return `${/^[au]/.test(words) ? "An" : "A"} ${words}`;
};

/** The calendar opens low in the form: bring all of it into sight. */
const showWhole = (calendar: HTMLDivElement | null) => calendar?.scrollIntoView({ block: "nearest" });

export default function FindHome({ ask, trip, onClose, onSent }: { ask: NearAsk; trip: StayTrip; onClose: () => void; onSent: () => void }) {
  const [need, setNeed] = useState<HomeNeed>(() => needFrom(ask, trip));
  const [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [sorry, setSorry] = useState("");
  const month = need.per === "month";
  const put = (more: Partial<HomeNeed>) => { setNeed((now) => ({ ...now, ...more })); setSorry(""); };
  const kinds = month ? KINDS.filter(({ key }) => key !== "HOTEL") : KINDS;
  useEffect(() => { if (!picking) return; const stop = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setPicking(false); } }; document.addEventListener("keydown", stop, true); return () => document.removeEventListener("keydown", stop, true); }, [picking]);

  const send = async () => {
    setBusy(true); setSorry("");
    try {
      let language = "en";
      try { language = localStorage.getItem("chatbot_language") || "en"; } catch { /* A private window: English. */ }
      const response = await fetch("/api/chatbot/find-home", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000), body: JSON.stringify(needBody(ask, need, language)) });
      const answer = await response.json().catch(() => null);
      if (!response.ok || !answer?.success) { setSorry(response.status < 500 && typeof answer?.error === "string" ? answer.error : "Your request could not be sent. Try again in a moment."); return; }
      onSent();
      openTwiga();
    } catch { setSorry("Your request could not be sent. Check your connection and try again."); }
    finally { setBusy(false); }
  };

  return (
    <Popup open onClose={onClose} busy={busy} title="Find one for me" note="Our team answers you in the chat."
      aside={(
        <div className={css.asked}>
          <div className={css.place}><i aria-hidden><MapPin /></i><span><b>{placeName(ask)}</b>{ask.place.area ? <span>{ask.place.area}</span> : null}</span></div>
          <div className={css.scene}><HomeDrawing need={need} /></div>
          <div className={css.told}><b>{homeWords(need)}</b><span>near {placeName(ask)}</span><span>{need.length} {need.per}{need.length === 1 ? "" : "s"}{need.from ? ` from ${dayWords(need.from)}` : ""}</span>{need.budget ? <span>Up to {need.currency === "TZS" ? "TSh" : "US$"} {Number(need.budget).toLocaleString("en-US")} a {need.per}</span> : null}</div>
        </div>
      )}
      foot={<button type="button" className={css.go} disabled={busy} onClick={() => void send()}>{busy ? <><LoaderCircle className={css.spin} aria-hidden />Sending</> : <>Send to NoLSAF<ArrowRight aria-hidden /></>}</button>}>
      <div className={css.sheet}>
        <Row name="Kind" Icon={House}><div role="group" aria-label="What kind of place" className={css.picks}>{kinds.map(({ key, name }) => <button key={key} type="button" aria-pressed={need.kind === key} onClick={() => put({ kind: need.kind === key ? "" : key })}>{name}</button>)}</div></Row>
        <Row name="Bedrooms" Icon={BedDouble}><div role="group" aria-label="Bedrooms" className={css.picks}>{SIZES.map(({ key, name }) => <button key={name} type="button" aria-pressed={need.bedrooms === key} aria-label={key === ANY_SIZE ? "Any number of bedrooms" : key === "3" ? "3 or more bedrooms" : `${key} bedroom${key === "1" ? "" : "s"}`} onClick={() => put({ bedrooms: key })}>{name}</button>)}</div></Row>
        <Row name="Pay by" Icon={month ? CalendarRange : Moon}><div role="group" aria-label="Pay by" className={css.picks}>
          <button type="button" aria-pressed={!month} onClick={() => month && put({ per: "night", length: 3, furnishing: "", budget: "" })}>The night</button>
          <button type="button" aria-pressed={month} onClick={() => !month && put({ per: "month", length: 6, budget: "", kind: need.kind === "HOTEL" ? "" : need.kind })}>The month</button>
        </div></Row>
        {month ? <Row name="Furniture" Icon={Sofa}><div role="group" aria-label="Furniture" className={css.picks}>{FURNITURE.map(({ key, name, full }) => <button key={key} type="button" aria-pressed={need.furnishing === key} aria-label={full} onClick={() => put({ furnishing: need.furnishing === key ? "" : key })}>{name}</button>)}</div></Row> : null}
        <Row name="Stay" Icon={CalendarDays}><div className={css.when}>
          <div className={css.count}>
            <button type="button" aria-label={`One ${need.per} less`} disabled={need.length <= 1} onClick={() => put({ length: need.length - 1 })}><Minus aria-hidden /></button>
            <span aria-live="polite"><b>{need.length}</b> {need.per}{need.length === 1 ? "" : "s"}</span>
            <button type="button" aria-label={`One ${need.per} more`} disabled={need.length >= LONGEST[need.per]} onClick={() => put({ length: need.length + 1 })}><Plus aria-hidden /></button>
          </div>
          <div className={css.day}>
            <button type="button" aria-expanded={picking} aria-label={need.from ? `From ${dayWords(need.from)}. Change` : undefined} onClick={() => setPicking(!picking)}>{need.from ? dayWords(need.from) : <>From when?<ChevronDown aria-hidden /></>}</button>
            {need.from ? <button type="button" className={css.clear} aria-label="Clear the date" onClick={() => put({ from: "" })}><X aria-hidden /></button> : null}
          </div>
        </div></Row>
        {picking ? <div className={css.calendar} ref={showWhole}><DatePicker selected={need.from || undefined} allowRange={false} minDate={todayInTanzania()} onSelectAction={(day) => { put({ from: Array.isArray(day) ? day[0] ?? "" : day }); setPicking(false); }} /></div> : null}
        <Row name="Budget" Icon={Wallet}><div className={css.line}>
          <button type="button" aria-label={`Money in ${need.currency === "TZS" ? "shillings" : "US dollars"}. Change`} onClick={() => put({ currency: need.currency === "TZS" ? "USD" : "TZS", budget: "" })}>{need.currency === "TZS" ? "TSh" : "US$"}<ArrowLeftRight aria-hidden /></button>
          <input aria-label={`The most you can pay a ${need.per}`} inputMode="numeric" autoComplete="off" placeholder={`The most a ${need.per}`} value={need.budget ? Number(need.budget).toLocaleString("en-US") : ""} onChange={(e) => put({ budget: e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9) })} />
        </div></Row>
        <Row name="Also" Icon={PenLine}><div className={css.line}><input aria-label="Anything else?" autoComplete="off" maxLength={NOTE_MAX} placeholder="Parking, near a school" value={need.note} onChange={(e) => put({ note: e.target.value })} /></div></Row>
      </div>
      {sorry ? <p className={css.sorry} role="alert">{sorry}</p> : null}
    </Popup>
  );
}

function Row({ name, Icon, children }: { name: string; Icon: LucideIcon; children: ReactNode }) {
  return <div className={css.row}><div className={css.name}><Icon aria-hidden /><span>{name}</span></div>{children}</div>;
}
