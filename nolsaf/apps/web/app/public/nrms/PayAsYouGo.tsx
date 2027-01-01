"use client";

// Pay as you go: the published price, a month that runs like a meter, and the owner's own
// numbers. The price comes from admin (API: public.nrmsPrice.ts); never write one here.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { BedDouble, CalendarClock, DoorClosed, Play, Printer, RotateCcw } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import { MONTH, nrmsMonth, nrmsYear, type NrmsPrice } from "@/lib/nrmsCost";
import EstimatePaper, { type Contact } from "./EstimatePaper";
import css from "./pay-as-you-go.module.css";

/** Stand until System Settings answers, the same as the site footer. */
const OURS: Contact = { phone: "+255 736 766 726", email: "support@nolsaf.com" };
const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const day = (at: string | Date) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });

/** One number: typed, or moved along its line. While typing, the box may stand empty. */
function Ask({ label, unit, value, max, slide, onChange }: { label: string; unit: string; value: number; max: number; slide: number; onChange: (n: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const at = Math.min(100, (value / slide) * 100);
  return (
    <div className={css.ask}>
      <label><span>{label}</span>
        <i><input inputMode="numeric" value={typing ?? count(value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => setTyping(null)} onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 9), n = Math.min(max, Number(digits));
          setTyping(digits ? count(n) : "");
          onChange(n);
        }} /><small>{unit}</small></i>
      </label>
      <input type="range" min={0} max={slide} step={slide > 1000 ? 5000 : 1} value={Math.min(slide, value)} aria-label={label} aria-valuetext={`${count(value)} ${unit}`} onChange={(e) => { setTyping(null); onChange(Number(e.target.value)); }} style={{ "--at": `${at}%` } as CSSProperties} />
    </div>
  );
}

export default function PayAsYouGo() {
  const [price, setPrice] = useState<NrmsPrice | null>(null), [failed, setFailed] = useState(false);
  const [rooms, setRooms] = useState(20), [full, setFull] = useState(60), [ours, setOurs] = useState(40), [earns, setEarns] = useState(80_000);
  const [name, setName] = useState(""), [paper, setPaper] = useState(false), [contact, setContact] = useState(OURS), [qr, setQr] = useState<string | null>(null);
  const [upTo, setUpTo] = useState(MONTH), started = useRef(false), card = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    setFailed(false);
    fetch("/api/public/nrms/price").then((res) => res.ok ? res.json() : Promise.reject(new Error(String(res.status)))).then((got: NrmsPrice) => setPrice(got)).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const month = useMemo(() => nrmsMonth({ rooms, full, ours }, price ?? { roomNight: 0, billAt: 0 }), [rooms, full, ours, price]);
  const shown = month.days.slice(0, upTo), sum = (key: "cost" | "ours" | "paid" | "empty") => shown.reduce((a, one) => a + one[key], 0);
  const running = upTo < MONTH;

  // The month runs once when it comes into view, and again only when asked.
  const run = useCallback(() => { if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setUpTo(0); }, []);
  useEffect(() => {
    if (!price || !card.current || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !started.current) { started.current = true; run(); } }, { threshold: .35 });
    watcher.observe(card.current);
    return () => watcher.disconnect();
  }, [price, run]);
  useEffect(() => {
    if (upTo >= MONTH) return;
    const timer = window.setTimeout(() => setUpTo((n) => n + 1), 170);
    return () => window.clearTimeout(timer);
  }, [upTo]);
  const change = (set: (n: number) => void) => (n: number) => { started.current = true; setUpTo(MONTH); set(n); };

  // What the paper needs, ready before anyone asks for it: our contacts and the code to scan.
  useEffect(() => {
    fetch("/api/public/support").then((res) => res.ok ? res.json() : null).then((got) => {
      const d = got?.data ?? got, said = (value: unknown, ours: string) => (typeof value === "string" && value.trim()) || ours;
      if (d) setContact({ phone: said(d.supportPhone, OURS.phone), email: said(d.supportEmail, OURS.email) });
    }).catch(() => undefined);
    import("qrcode").then((got) => {
      const { modules } = (got.default ?? got).create("https://www.nolsaf.com/public/nrms", { errorCorrectionLevel: "M" });
      let path = "";
      for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
      setQr(`${modules.size},${path}`);
    }).catch(() => undefined);
  }, []);

  // Drawn and printed inside the same touch, because phones refuse a print that comes later. The paper
  // stays until the next touch: some phones say "printed" before they have read the page.
  const print = () => { flushSync(() => setPaper(true)); window.print(); };
  useEffect(() => {
    if (!paper) return;
    const away = () => setPaper(false);
    const timer = window.setTimeout(() => { window.addEventListener("pointerdown", away); window.addEventListener("keydown", away); }, 600);
    return () => { window.clearTimeout(timer); window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", away); };
  }, [paper]);

  const cash = (n: number) => price ? `${price.currency} ${count(n)}` : "...";
  const earned = month.sold * earns, part = earned > 0 ? (month.cost / earned) * 100 : 0;
  const partSays = part > 0 && part < .01 ? "less than 0.01" : part.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const firstYear = nrmsYear(month.cost, price?.freeDays);
  const bars = (data: typeof month.days, till: number) => data.map((one, i) => (
    <i key={i} data-on={i < till} data-bill={one.bill}><u style={{ flexGrow: one.empty }} /><u data-kind="paid" style={{ flexGrow: one.paid }} /><u data-kind="ours" style={{ flexGrow: one.ours }} /></i>
  ));

  if (failed) return <div className={css.missing} role="status"><p>The price could not be loaded.</p><button type="button" onClick={load}><RotateCcw size={16} aria-hidden />Try again</button></div>;

  return (
    <div className={css.pay}>
      <ul className={css.rule}>
        <li data-pay><span><BedDouble size={22} aria-hidden /></span><div><b>{cash(price?.roomNight ?? 0)}</b><small>one room slept in, one night</small></div></li>
        <li><span><BrandMark size={22} /></span><div><b>0</b><small>when the guest comes from NoLSAF</small></div></li>
        <li><span><DoorClosed size={22} aria-hidden /></span><div><b>0</b><small>when the room is empty</small></div></li>
        {price && !price.freeDays ? null : <li><span><CalendarClock size={22} aria-hidden /></span><div><b>{price ? `${price.freeDays} days` : "..."}</b><small>free, to try it first</small></div></li>}
      </ul>

      <div ref={card} className={css.work}>
        <div className={css.asks}>
          <h3>Your hotel</h3>
          <Ask label="Rooms" unit="rooms" value={rooms} max={500} slide={100} onChange={change(setRooms)} />
          <Ask label="Slept in, on a usual night" unit="%" value={full} max={100} slide={100} onChange={change(setFull)} />
          <Ask label="Guests who come from NoLSAF" unit="%" value={ours} max={100} slide={100} onChange={change(setOurs)} />
          <Ask label="What you charge for a room" unit={price?.currency ?? "TZS"} value={earns} max={50_000_000} slide={500_000} onChange={change(setEarns)} />
        </div>

        <div className={css.meter}>
          <div className={css.total}>
            <p><small>{running ? `Day ${upTo} of ${MONTH}` : `NRMS in ${MONTH} days`}</small><b>{cash(sum("cost"))}</b></p>
            <button type="button" onClick={run} disabled={running || !price}><Play size={15} aria-hidden />Run the month</button>
          </div>
          <div className={css.bars} role="img" aria-label={`${MONTH} days: ${count(month.ours)} room nights from NoLSAF, ${count(month.paid)} from elsewhere, ${count(month.empty)} empty`}>{bars(month.days, upTo)}</div>
          <ul className={css.parts}>
            <li data-kind="paid"><b>{count(sum("paid"))}</b><span>nights from elsewhere</span><em>{cash(sum("cost"))}</em></li>
            <li data-kind="ours"><b>{count(sum("ours"))}</b><span>nights from NoLSAF</span><em>{cash(0)}</em></li>
            <li><b>{count(sum("empty"))}</b><span>empty nights</span><em>{cash(0)}</em></li>
          </ul>
        </div>
      </div>

      <div className={css.means}>
        <p><b>{partSays}%</b><span>of what your rooms earn</span></p>
        <p><b>{cash(firstYear)}</b><span>your first year{price?.freeDays ? `, ${price.freeDays} days free` : ""}</span></p>
        <p><b>{month.bills === 0 ? "No bill yet" : `${month.bills} small ${month.bills === 1 ? "bill" : "bills"}`}</b><span>{month.bills === 0 ? `in the month, it opens at ${cash(price?.billAt ?? 0)}` : `one each time you reach ${cash(price?.billAt ?? 0)}`}</span></p>
      </div>

      <div className={css.take}>
        <label><span>Your hotel&apos;s name, for the paper</span><input value={name} maxLength={80} autoComplete="organization" placeholder="You can leave it empty" onChange={(e) => setName(e.target.value)} /></label>
        <button type="button" disabled={!price} onClick={print}><Printer size={18} aria-hidden />Print the result</button>
      </div>
      <p className={css.note}>{price ? `Price approved by NoLSAF, in use since ${day(price.since)}. ` : ""}An estimate, not a bill. NoLSAF bookings keep their normal commission, which is not counted here.</p>

      {paper && price ? createPortal(<EstimatePaper {...{ name: name.trim(), price, rooms, full, ours, earns, month, contact, qr }} share={partSays} />, document.body) : null}
    </div>
  );
}
