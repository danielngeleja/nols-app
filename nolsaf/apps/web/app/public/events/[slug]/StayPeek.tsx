"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Bandage, Bath, BedDouble, Beer, Bus, Car, Check, ChefHat, ChevronLeft, ChevronRight, CigaretteOff, Cigarette, CircleCheck, Circle, Coffee, ConciergeBell, Dumbbell, FireExtinguisher, Fuel, Gamepad2, Gift, Hospital, Hotel, House, ListChecks, LogIn, LogOut, MapPin, Moon, Palmtree, PartyPopper, Pause, PawPrint, Plane, Play, Plus, Quote, RotateCcw, Shield, ShoppingBag, Sparkles, Star, Store, Thermometer, Ticket, Trophy, Users, UtensilsCrossed, WashingMachine, Waves, Wifi, X, Zap, type LucideIcon } from "lucide-react";
import { BATHROOM_ICONS, HOME_AMENITIES_ICONS, OTHER_AMENITIES_ICONS } from "@/lib/amenityIcons";
import { electricityEstimate, electricityHeadline, guestPaysElectricity, type ElectricityRule } from "@/lib/electricityRule";
import { nightsOf, shortDay, type EventStay, type Nights } from "@/lib/eventStays";
import { normalizeHouseRules, parseHouseRulesValue } from "@/lib/houseRules";
import { cleanPublicText, normalizeOwnerDeclaredServices } from "@/lib/ownerServices";
import { isPhotoArea, photoAreaLabel } from "@/lib/photoAreas";
import { readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import { stayServices } from "@/lib/stayOffer";
import { bedsLine, bookingHref, gallery, nearbyPlaces, offerRows, ruleItems, type OfferRow, type PeekRoom, type RuleItem, type StayPeek as Peek } from "@/lib/stayPeek";
import Wire, { lit, wired } from "./Wire";
import css from "./stay-peek.module.css";

const OFFER: Record<string, LucideIcon> = {
  breakfast: Coffee, restaurant: UtensilsCrossed, bar: Beer, "room-service": ConciergeBell, chef: ChefHat, pool: Waves, sauna: Thermometer, gym: Dumbbell, sports: Gamepad2, hall: PartyPopper,
  parking: Car, wifi: Wifi, laundry: WashingMachine, shop: ShoppingBag, mall: Store, security: Shield, "first-aid": Bandage, fire: FireExtinguisher,
};
const KIND: Record<string, LucideIcon> = { price: Gift, food: UtensilsCrossed, leisure: Palmtree, practical: Sparkles, safety: Shield };
const RULE: Record<RuleItem["key"], LucideIcon> = { in: LogIn, out: LogOut, smoke: Cigarette, "no-smoke": CigaretteOff, pets: PawPrint, "no-pets": PawPrint, quiet: Moon, power: Zap, more: Plus };
const IN_ROOM = { ...HOME_AMENITIES_ICONS, ...OTHER_AMENITIES_ICONS, ...BATHROOM_ICONS };
const AROUND: Array<[RegExp, LucideIcon]> = [[/stadium|arena|sport/i, Trophy], [/hospital|clinic|pharmacy/i, Hospital], [/airport/i, Plane], [/bus|station/i, Bus], [/petrol|fuel/i, Fuel], [/mall|market|shop/i, ShoppingBag]];
const FEW = 8, LONG = 190, REST = 4500;
type Part = "place" | "rooms" | "included" | "rules";

type Props = {
  stay: EventStay; kind: string; area: string; far: string; venue: string; event: string; city: string | null; nights: Nights; fullHref: string;
  price: (total: number) => string; charged: (total: number) => string | null; onClose: () => void;
};

const some = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Owner's words, cut short until asked for. */
function Words({ text, most = LONG }: { text: string; most?: number }) {
  const [all, setAll] = useState(false);
  const cut = !all && text.length > most;
  return <p className={css.words}>{cut ? `${text.slice(0, most).replace(/\s+\S*$/, "")}... ` : text}{cut ? <button type="button" onClick={() => setAll(true)}>Read all</button> : null}</p>;
}

/** A day as a calendar leaf. */
function Leaf({ word, day }: { word: string; day: string }) {
  const [date, month] = shortDay(day).split(" ");
  return <p className={css.leaf}><span aria-hidden><small>{month}</small><b>{date}</b></span><em>{word}<span className="sr-only select-none"> {date} {month}</span></em></p>;
}

/** One slim bar: the kind in hand is open and names itself, the others wait as icons with how many they hold. */
function Offers({ rows }: { rows: OfferRow[] }) {
  const [open, setOpen] = useState(0);
  return (
    <div className={css.offers}>
      <div className={css.kinds} role="group" aria-label="What the place offers">
        {rows.map((row, n) => { const Kind = KIND[row.key] ?? Check; return (
          <button key={row.key} type="button" aria-pressed={n === open} aria-label={`${row.title}, ${row.items.length}`} onClick={() => setOpen(n)} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(n); }}>
            <Kind aria-hidden /><b>{row.title}</b><small>{row.items.length}</small>
          </button>
        ); })}
      </div>
      <div className={css.held} aria-live="polite">
        {rows.map((row, n) => <p key={row.key} data-open={n === open || undefined} aria-hidden={n !== open}>{row.items.map(({ key, label, note }) => { const Icon = OFFER[key] ?? Check; return <span key={key}><Icon aria-hidden />{label}{note ? <small>{note}</small> : null}</span>; })}</p>)}
      </div>
    </div>
  );
}

/** Who pays for electricity, as two parts: what the price covers, then what the guest adds, like a phone on low charge. */
function Power({ rule }: { rule: ElectricityRule }) {
  const units = rule.mode === "LIMITED" ? rule.freeUnitsPerDay : null, guide = electricityEstimate(rule);
  return (
    <div className={css.power} role="group" aria-label={electricityHeadline(rule)}>
      <p>
        <i aria-hidden><Zap /></i>
        <span><b>{rule.mode === "LIMITED" ? (units ? `${units} units a day` : "Some units a day") : "Your room"}</b><small>{rule.mode === "LIMITED" ? "electricity included" : "price is without electricity"}</small>
          {units ? <u aria-hidden>{Array.from({ length: Math.min(units, 12) }, (_, n) => <i key={n} />)}</u> : null}</span>
      </p>
      <p data-extra><s aria-hidden><i /><Zap /></s><span><b>{rule.mode === "LIMITED" ? "Need more?" : "Buy LUKU tokens"}</b><small>{rule.mode === "LIMITED" ? "Buy LUKU tokens" : guide ?? "for what you use"}</small>{rule.mode === "LIMITED" && guide ? <small>{guide}</small> : null}</span></p>
    </div>
  );
}

/** The beds as they stand in the room, seen from above: a king is the widest, a twin takes one pillow. */
function Beds({ beds }: { beds: PeekRoom["beds"] }) {
  return <span className={css.beds} aria-hidden>{beds.flatMap(({ kind, count }, at) => Array.from({ length: Math.min(count, 6) }, (_, n) => <s key={`${at}-${n}`} data-kind={kind}><i />{kind === "twin" ? null : <i />}</s>))}</span>;
}

/** The chosen room, in full. */
function RoomDetails({ room, price }: { room: PeekRoom; price: Props["price"] }) {
  const [all, setAll] = useState(false);
  const has = [...(room.bath == null ? [] : [{ name: room.bath ? "Private bathroom" : "Shared bathroom", Icon: Bath }]), ...room.has.map((name) => ({ name, Icon: IN_ROOM[name] ?? Check }))];
  return (
    <div className={css.inside}>
      {room.bedrooms.length > 1 ? <ul className={css.plan}>{room.bedrooms.map((bedroom, n) => <li key={n}><b>{bedroom.name}</b><Beds beds={bedroom.beds} /><small>{bedroom.beds.map(({ kind, count }) => `${count} ${kind}`).join(", ")}</small></li>)}</ul> : null}
      {room.about ? <Words text={cleanPublicText(room.about)} /> : null}
      {has.length ? <ul className={css.has}>{(all ? has : has.slice(0, FEW)).map(({ name, Icon }) => <li key={name}><Icon aria-hidden />{name}</li>)}{!all && has.length > FEW ? <li><button type="button" onClick={() => setAll(true)}>{has.length - FEW} more</button></li> : null}</ul> : null}
      {room.extraGuest ? <p className={css.extra}><Users aria-hidden />{room.priceFor ? `Price is for ${some(room.priceFor, "guest")}. ` : ""}Each extra guest pays {price(room.extraGuest)} a night.</p> : null}
    </div>
  );
}

/** Each kind of room keeps one colour, from the first down. */
const TONES = ["#02665e", "#c27d0e", "#235fa4", "#b4493c", "#6a4c9c"];
const toneOf = (n: number) => TONES[n % TONES.length];

/** How far each corner of the bolt swings, uneven as a real one is. */
const BOLT = [16, 6, 18, 9, 21, 4, 14, 7];
/** A jagged run between two circles, drawn the way the current goes. */
function jag(length: number, up: boolean): string {
  const steps = Math.max(3, Math.round(length / 11)), points = Array.from({ length: steps + 1 }, (_, n) => [n === 0 || n === steps ? 12 : BOLT[n % BOLT.length], (n * length) / steps]);
  return `M${(up ? points.reverse() : points).map((point) => point.join(" ")).join("L")}`;
}

/** The rooms on one line that flows from colour to colour. Changing room sends a short shock to the one chosen. */
function Rooms({ rooms, at, count, price, onPick }: { rooms: PeekRoom[]; at: number; count: number; price: Props["price"]; onPick: (n: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [shock, setShock] = useState<{ id: number; from: number; to: number; top: number; length: number } | null>(null);
  const choose = (to: number) => {
    onPick(to);
    if (to === at) return;
    // Measured once the chosen room has opened, because opening it moves the circles.
    requestAnimationFrame(() => {
      const top = list.current?.getBoundingClientRect().top ?? 0;
      const [a, b] = [at, to].map((n) => { const spot = list.current?.querySelector(`[data-room="${n}"] > button > svg`)?.getBoundingClientRect(); return spot ? spot.top + spot.height / 2 - top - 1 : 0; });
      setShock((last) => ({ id: (last?.id ?? 0) + 1, from: at, to, top: Math.min(a, b), length: Math.abs(b - a) }));
    });
  };
  const up = shock ? shock.to < shock.from : false;
  return (
    <div ref={list} className={css.rooms}>
      {rooms.map((r, n) => { const on = n === at, detail = [bedsLine(r.beds), r.guests ? `sleeps ${r.guests}` : ""].filter(Boolean).join(", "); return (
        <div key={`${r.code}${r.index}`} data-room={n} data-end={n === rooms.length - 1 || undefined} data-on={on || undefined} style={{ "--a": toneOf(n), "--b": toneOf(n + 1) } as CSSProperties}>
          <button type="button" aria-pressed={on} onClick={() => choose(n)}>
            {on ? <CircleCheck key={shock?.to === n ? shock.id : "on"} data-hit={shock?.to === n || undefined} aria-hidden /> : <Circle aria-hidden />}
            <span><b>{r.name}</b>{detail ? <small>{detail}</small> : null}{r.discount || (r.left && r.left <= 3 && !r.whole) ? <em>{[r.discount ? `${r.discount}% off` : "", r.left && r.left <= 3 && !r.whole ? `only ${r.left} left` : ""].filter(Boolean).join(", ")}</em> : null}</span>
            <strong>{r.was ? <s>{price(r.was)}</s> : null}{price(r.total)}<small>{count > 1 ? `${price(r.total / count)} a night` : "1 night"}</small></strong>
          </button>
          {on ? <RoomDetails room={r} price={price} /> : null}
        </div>
      ); })}
      {shock && shock.length > 0 ? (
        <svg key={shock.id} className={css.shock} style={{ top: shock.top }} width="24" height={shock.length} viewBox={`0 0 24 ${shock.length}`} aria-hidden>
          <defs><linearGradient id="room-shock" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={up ? shock.length : 0} y2={up ? 0 : shock.length}><stop stopColor={toneOf(shock.from)} /><stop offset="1" stopColor={toneOf(shock.to)} /></linearGradient></defs>
          <path d={jag(shock.length, up)} pathLength={100} stroke="url(#room-shock)" /><path d={jag(shock.length, up)} pathLength={100} stroke="url(#room-shock)" />
        </svg>
      ) : null}
    </div>
  );
}

/** A stay to read over without leaving the event: photos on one side, everything about it on the other, the price always in view. */
export default function StayPeek({ stay, kind, area, far, venue, event, city, nights, fullHref, price, charged, onClose }: Props) {
  const [peek, setPeek] = useState<Peek | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [part, setPart] = useState<Part>("place");
  const [roomAt, setRoomAt] = useState(0);
  const [shot, setShot] = useState({ url: "", from: "", back: false });
  const [sliding, setSliding] = useState(false);
  const [held, setHeld] = useState(false);
  const [broken, setBroken] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), read = useRef<HTMLDivElement>(null), nav = useRef<HTMLElement>(null), strip = useRef<HTMLDivElement>(null);
  const jumping = useRef(0), touch = useRef<number | null>(null);
  const count = nightsOf(nights);

  useEffect(() => {
    const stop = new AbortController();
    setFailed(false);
    fetch(`/api/public/event-stays/${encodeURIComponent(event)}/stays/${encodeURIComponent(stay.slug)}?${new URLSearchParams({ ...nights, ...(city ? { city } : {}) })}`, { signal: stop.signal })
      .then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then((found: Peek) => { setPeek(found); setSliding(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); })
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [attempt, city, event, nights, stay.slug]);

  // Looking here counts for the partner as opening the stay's own page does.
  useEffect(() => {
    const token = readSalesPortfolioToken();
    if (token) void fetch("/api/public/sales-portfolios/property-open", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, slug: stay.slug }) }).catch(() => undefined);
  }, [stay.slug]);

  useEffect(() => {
    const before = document.body.style.overflow, from = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = before; from?.focus({ preventScroll: true }); };
  }, []);
  const onKey = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key !== "Tab" || !box.current) return;
    const stops = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)")];
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === edge || (document.activeElement === box.current && e.shiftKey)) { e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus(); }
  }, [onClose]);
  useEffect(() => { window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onKey]);

  const { offers, rules, power, around } = useMemo(() => {
    const raw: any = peek?.services ?? {}, list = Array.isArray(raw) ? raw.map(String) : [], object = Array.isArray(raw) ? {} : raw;
    const services = normalizeOwnerDeclaredServices(object, list, false);
    const said = normalizeHouseRules(parseHouseRulesValue(object.houseRules));
    const power: ElectricityRule | null = said?.electricity && guestPaysElectricity(said.electricity) ? said.electricity : null;
    return { offers: offerRows(stayServices(services), services.included), power, rules: ruleItems(said, power && electricityHeadline(power)), around: nearbyPlaces(object).slice(0, 3) };
  }, [peek]);
  const rooms = peek?.rooms ?? [], room = rooms[roomAt], total = room?.total ?? stay.total;
  const whole = rooms.length === 1 && rooms[0].whole;
  const parts: Array<[Part, string, LucideIcon]> = [["place", "Place", MapPin], ["rooms", whole ? "Inside" : "Rooms", BedDouble], ...(offers.length ? [["included", "Included", Gift] as [Part, string, LucideIcon]] : []), ...(rules.length ? [["rules", "Rules", ListChecks] as [Part, string, LucideIcon]] : [])];

  const shots = useMemo(() => (peek ? gallery(peek.photos, peek.rooms) : stay.image ? [{ url: stay.image, area: null, room: null }] : []).filter((p) => !broken.includes(p.url)), [peek, stay.image, broken]);
  const at = Math.max(0, shots.findIndex((p) => p.url === shot.url)), photo = shots[at];
  const caption = photo?.room ?? (photo?.area && isPhotoArea(photo.area) && photo.area !== "OTHER" ? photoAreaLabel(photo.area) : null);
  /** Bring a photo in from the side it comes from; the one on screen leaves by the other. */
  const look = useCallback((n: number, back = false) => { const to = shots[(n + shots.length) % shots.length]?.url; if (to && to !== photo?.url) setShot({ url: to, from: photo?.url ?? "", back }); }, [shots, photo?.url]);
  const pick = (n: number, back = n < at) => { setSliding(false); look(n, back); };
  // The next photo is loaded before its turn, so it never slides in empty.
  const layers = photo ? [...new Set([shot.from, photo.url, shots[(at + 1) % shots.length].url])].filter((url) => url && !broken.includes(url)) : [];
  useEffect(() => {
    if (!sliding || held || shots.length < 2) return;
    const timer = setTimeout(() => { if (!document.hidden) look(at + 1); else setShot((s) => ({ ...s })); }, REST);
    return () => clearTimeout(timer);
  }, [sliding, held, shots.length, at, look, shot]);
  useEffect(() => { const row = strip.current, on = row?.children[at] as HTMLElement | undefined; if (row && on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.clientWidth) / 2, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [at]);

  // One long read. The joined tabs say where the guest is and jump; on a phone the whole popup scrolls, on a laptop the reading side does.
  const scroller = () => (read.current && getComputedStyle(read.current).overflowY === "auto" ? read.current : body.current);
  const go = (to: Part) => {
    const area = scroller(), target = box.current?.querySelector(`[data-part="${to}"]`);
    if (!area || !target) return;
    setPart(to); jumping.current = Date.now() + 1100;
    area.scrollBy({ top: target.getBoundingClientRect().top - area.getBoundingClientRect().top - (nav.current?.offsetHeight ?? 0) - 16, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const onScroll = () => {
    if (Date.now() < jumping.current || !nav.current) return;
    const area = scroller(), line = nav.current.getBoundingClientRect().bottom + 40;
    const seen = [...(box.current?.querySelectorAll<HTMLElement>("[data-part]") ?? [])].filter((el) => el.getBoundingClientRect().top <= line).pop();
    const end = area && area.scrollTop > 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
    setPart(end ? parts[parts.length - 1][0] : ((seen?.dataset.part as Part) ?? "place"));
  };
  /** The heading wears the colour and icon of its tab. */
  const title = (key: Part, text: string): ReactNode => { const Icon = parts.find(([name]) => name === key)?.[2] ?? MapPin; return <h3 data-part={key} data-tone={key}><i aria-hidden><Icon /></i>{text}</h3>; };
  const reached = parts.findIndex(([key]) => key === part);
  const facts = peek ? ([[Users, peek.facts.guests, "guest"], [BedDouble, peek.facts.bedrooms, "bedroom"], [Bath, peek.facts.bathrooms, "bathroom"]] as Array<[LucideIcon, number | null, string]>).filter(([, amount]) => amount) : [];
  const about = peek ? cleanPublicText(peek.about) : "";
  const inOut = rules.filter((r) => r.key === "in" || r.key === "out"), otherRules = rules.filter((r) => !["in", "out", "power"].includes(r.key));

  return createPortal(
    <div className={css.back} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className={css.pop} role="dialog" aria-modal="true" aria-label={stay.title} tabIndex={-1}>
        <header className={css.head}>
          <button type="button" className={css.home} aria-label="Back to the event" onClick={onClose}><ChevronLeft aria-hidden /><span>Event</span></button>
          <div className={css.who}><i aria-hidden>{/hotel|lodge|motel|resort|hostel/i.test(kind) ? <Hotel /> : <House />}</i><div><h2 title={stay.title}>{stay.title}</h2><p>{kind}{area ? <span><MapPin aria-hidden />{area}</span> : null}</p></div></div>
          {peek?.rating ? <p className={css.rating} aria-label={`Rated ${peek.rating.average} out of 5 by ${some(peek.rating.count, "guest")}`}><b><Star aria-hidden />{peek.rating.average}</b><span>{some(peek.rating.count, "guest")}</span></p> : null}
          <Link href={fullHref} className={css.full} aria-label="Full page"><span>Full page</span><ArrowUpRight aria-hidden /></Link>
          <button type="button" className={css.shut} aria-label="Close" onClick={onClose}><X aria-hidden /></button>
        </header>
        <div ref={body} className={css.body} onScroll={onScroll}>
          <div className={css.look}>
            <div className={css.photo} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)} onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
              onTouchEnd={(e) => { const moved = touch.current == null ? 0 : e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(moved) > 40 && shots.length > 1) pick(at + (moved < 0 ? 1 : -1), moved > 0); }}>
              {photo ? layers.map((url) => { const now = url === photo.url, gone = !now && url === shot.from; return (
                <span key={url} className={css.slide} data-back={shot.back || undefined} data-now={now ? (shot.from ? "in" : "still") : undefined} data-gone={gone || undefined} aria-hidden={!now || undefined}>
                  <Image src={url} alt={now ? caption ?? "" : ""} fill loading="eager" sizes="(min-width: 860px) 460px, 100vw" unoptimized={!url.includes("res.cloudinary.com")} onError={() => setBroken((list) => [...list, url])} />
                </span>
              ); }) : <BedDouble className={css.none} aria-hidden />}
              {photo && (caption || shots.length > 1) ? <span className={css.caption}>{caption ? <b>{caption}</b> : null}{shots.length > 1 ? <span>{at + 1} of {shots.length}</span> : null}</span> : null}
              {shots.length > 1 ? <div className={css.turn}><button type="button" aria-label="Previous photo" onClick={() => pick(at - 1, true)}><ChevronLeft aria-hidden /></button><button type="button" aria-label={sliding ? "Stop the photos" : "Play the photos"} onClick={() => { setSliding(!sliding); setHeld(false); }}>{sliding ? <Pause aria-hidden /> : <Play aria-hidden />}</button><button type="button" aria-label="Next photo" onClick={() => pick(at + 1, false)}><ChevronRight aria-hidden /></button></div> : null}
            </div>
            {shots.length > 1 ? <div ref={strip} className={css.strip}>{shots.map((p, n) => <button key={p.url} type="button" aria-label={`Photo ${n + 1}`} aria-pressed={n === at} onClick={() => pick(n)}><Image src={p.url} alt="" fill sizes="96px" unoptimized={!p.url.includes("res.cloudinary.com")} onError={() => setBroken((list) => [...list, p.url])} /></button>)}</div> : null}
            <div className={css.way}>
              <span><i><Ticket aria-hidden /></i><b>{venue}</b></span>
              <span className={css.road}>{far}</span>
              <span><i><BedDouble aria-hidden /></i><b>Your bed</b></span>
            </div>
          </div>
          <div ref={read} className={css.read} onScroll={onScroll}>
            <nav ref={nav} className={css.tabs} aria-label="Parts of this stay" style={{ gridTemplateColumns: `repeat(${parts.length}, 1fr)` }}>
              {parts.map(([key, label, Icon], n) => <button key={key} type="button" data-tone={key} data-reached={n <= reached || undefined} aria-current={key === part || undefined} disabled={!peek} onClick={() => go(key)}><i aria-hidden><Icon /></i>{label}</button>)}
            </nav>
            {failed ? <div className={css.sorry}><p>The details did not load.</p><button type="button" onClick={() => setAttempt((n) => n + 1)}><RotateCcw aria-hidden />Try again</button></div>
              : !peek ? <div className={css.wait} role="status" aria-label="Loading">{[0, 1, 2, 3].map((n) => <i key={n} className="nls-skeleton" />)}</div>
              : <>
                <section>
                  {title("place", "The place")}
                  {facts.length || rooms.length ? <div className={css.line}>
                    {facts.length ? <ul>{facts.map(([Icon, amount, label]) => <li key={label}><Icon aria-hidden /><b>{amount}</b><span>{label}{amount === 1 ? "" : "s"}</span></li>)}</ul> : null}
                    {rooms.length ? <button type="button" onClick={() => go("rooms")}>{whole ? "See inside" : `${some(rooms.length, "room type")} free`}<ChevronRight aria-hidden /></button> : null}
                  </div> : null}
                  {about ? <Words text={about} most={120} /> : null}
                  {around.length ? <ol className={css.around} style={{ "--stops": around.length } as CSSProperties} aria-label="Places nearby, nearest first">
                    <li aria-hidden><i><BedDouble /></i></li>
                    {around.map((p) => { const Icon = AROUND.find(([match]) => match.test(`${p.type} ${p.name}`))?.[1] ?? MapPin; return <li key={p.name}><i aria-hidden><Icon /></i>{p.km == null ? null : <b>{p.km < 1 ? `${Math.max(50, Math.round(p.km * 20) * 50)} m` : `${Math.round(p.km * 10) / 10} km`}</b>}<span title={p.name}>{p.name}</span></li>; })}
                  </ol> : null}
                  {stay.approximate ? <p className={css.quiet}>The exact place shows after you book.</p> : null}
                  {peek.said ? <blockquote className={css.said}><Quote aria-hidden /><div><p>{cleanPublicText(peek.said.comment)}</p><footer>A guest who stayed, {peek.said.rating} of 5</footer></div></blockquote> : null}
                </section>
                <section>
                  {title("rooms", whole ? "Inside" : "Choose your room")}
                  {rooms.length ? <Rooms rooms={rooms} at={roomAt} count={count} price={price} onPick={(n) => { setRoomAt(n); const to = shots.findIndex((p) => p.url === rooms[n].photos[0]); if (to >= 0) pick(to); }} /> : <p className={css.quiet}>These nights were just taken. Try other nights or another stay.</p>}
                </section>
                {offers.length ? <section>{title("included", "What the place offers")}<Offers rows={offers} /></section> : null}
                {rules.length ? <section>
                  {title("rules", "Good to know")}
                  {inOut.length ? <div className={css.times}>{inOut.map(({ key, label, note }) => { const Icon = RULE[key]; return <p key={key}><Icon aria-hidden /><span><small>{label}</small><b>{note}</b></span></p>; })}</div> : null}
                  {power ? <Power rule={power} /> : null}
                  {otherRules.length ? <ul className={css.cells}>{otherRules.map(({ key, label, note }) => { const Icon = RULE[key]; return <li key={key} data-no={key.startsWith("no-") || undefined}><Icon aria-hidden /><span>{key === "more" ? <Link href={fullHref}>{label}</Link> : <b>{label}</b>}{note ? <small>{note}</small> : null}</span></li>; })}</ul> : null}
                </section> : null}
              </>}
          </div>
        </div>
        <footer className={`${css.foot} ${wired}`}>
          <div className={css.nights}>
            <Leaf word="Arrive" day={nights.checkIn} />
            <p><i aria-hidden><Moon /></i><b>{some(count, "night")}</b></p>
            <Leaf word="Leave" day={nights.checkOut} />
          </div>
          <p className={css.sum} aria-live="polite">
            {room ? <span>{room.name}</span> : null}
            <b key={total}>{peek && !rooms.length ? "Not free" : `${room ? "" : "From "}${price(total)}`}</b>
            <small>{charged(total) ?? (count > 1 ? `${price(total / count)} x ${count} nights` : "1 night")}</small>
          </p>
          <Wire className={css.wire} />
          {peek && !rooms.length ? <button type="button" onClick={onClose}>Other stays</button>
            : <Link href={room ? bookingHref(stay.slug, nights, room) : fullHref} className={lit}>{room?.whole ? "Book this place" : room ? "Book this room" : "Book this stay"}<ArrowRight aria-hidden /></Link>}
        </footer>
      </div>
    </div>, document.body);
}
