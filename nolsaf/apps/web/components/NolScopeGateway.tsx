"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Compass, Pin, Trees, Waves, Mountain, Minus, Plus } from "lucide-react";
import { fmtUSD, seasonFit, type ReportDestination } from "@/lib/nolscopeEstimateReport";

import styles from "./NolScopeGateway.module.css";

function Stage({ number, title }: { number: string; title: string }) {
  return <h2 className={styles.stage}>
    <span>{number}</span>{title}
    <svg aria-hidden viewBox="0 0 160 36" preserveAspectRatio="none" fill="none">
      {[-14, -8, 0, 8, 14].map(y => <path key={y} stroke="currentColor" opacity={y ? .35 : .75}
        d={`M0 ${18+y} C55 ${18+y} 54 18 105 18 H159`} />)}
      <path className={styles.flow} stroke="currentColor" strokeWidth="3" d="M0 18 H158"/>
    </svg>
  </h2>;
}

const ideas = [
  { label: "Safari", Icon: Trees, codes: ["ARUSHA", "SERENGETI"], nights: 3 },
  { label: "Island", Icon: Waves, codes: ["DAR_ES_SALAAM", "ZANZIBAR"], nights: 4 },
  { label: "Crater", Icon: Mountain, codes: ["ARUSHA", "NGORONGORO"], nights: 2 },
];

type Trip = {
  nationality: string;
  adults: number;
  startDate: string;
  tier: string;
  destinations: { code: string; days: number }[];
};

type Preview = {
  dataFreshness?: { lastUpdatedAt?: string };
  totalAvg: number;
  totalMin: number;
  totalMax: number;
  breakdown: Record<string, { total: number; detail?: { status?: string }[] }>;
};

function usePreview(body: string) {
  const [response, setResponse] = useState<{ key: string; data: Preview | null }>();
  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/public/nolscope/preview", {
          method: "POST", body, signal: controller.signal, headers: { "Content-Type": "application/json" },
        });
        if (!res.ok) throw new Error();
        const data: Preview = await res.json();
        if (!Number.isFinite(data.totalAvg) || !data.breakdown?.transport) throw new Error();
        if (!controller.signal.aborted) setResponse({ key: body, data });
      } catch {
        if (!controller.signal.aborted) setResponse({ key: body, data: null });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [body]);
  return response?.key === body ? response.data : undefined;
}

function Budget({ price, adults }: { price: Preview; adults: number }) {
  const b = price.breakdown;
  const missing = b.transport.detail?.some(leg => leg.status === "no-data");
  const groups = [
    { label: "Stays", amount: b.accommodation.total, color: "#87eac3" },
    { label: "Park entry", amount: b.parkFees.total, color: "#6ac9ed" },
    { label: "Transfers", amount: b.transport.total, color: "#edaa44" },
    { label: "Visa, tips, insurance & fees", amount: b.visa.total + b.tips.total + b.travelInsurance.total + b.serviceCharge.total, color: "#c8b9fa" },
  ].filter(g => g.amount > 0);
  return <>
    <div className={styles.total}>
      <strong>{fmtUSD(price.totalAvg)}</strong>
      <span>{fmtUSD(price.totalAvg / adults)} per adult</span>
    </div>
    <div>Range {fmtUSD(price.totalMin)} – {fmtUSD(price.totalMax)} USD</div>
    <div aria-hidden className={styles.bar}>
      {groups.map(g => <span key={g.label} style={{ flexGrow: g.amount, backgroundColor: g.color }} />)}
    </div>
    {groups.map(g => <div key={g.label} className={styles.line}>
      <i style={{ backgroundColor: g.color }} />{g.label}<strong>{fmtUSD(g.amount)}</strong>
    </div>)}
    {missing && <p>Transfer fare unavailable and excluded.</p>}
  </>;
}

export default function NolScopeGateway({ passports, places, loading, onStart }: {
  passports: Array<{ code: string; label: string }>; places: ReportDestination[]; loading: boolean; onStart: (trip: Trip) => void;
}) {
  const [choice, setChoice] = useState("");
  const [adults, setAdults] = useState(2);
  const [extra, setExtra] = useState(0);
  const [nationality, setNationality] = useState("");
  const [tier, setTier] = useState("standard");
  const [dates, setDates] = useState<string[]>([]);
  const [month, setMonth] = useState(0);
  const [baseline, setBaseline] = useState<{ label: string; total: number } | null>(null);
  useEffect(() => {
    const now = new Date();
    setDates(Array.from({ length: 12 }, (_, i) =>
      new Date(Date.UTC(now.getFullYear(), now.getMonth() + i + 1, 1)).toISOString().slice(0, 10)));
  }, []);
  const routes = ideas.filter(i => i.codes.every(code => places.some(p => p.code === code)));
  const route = routes.find(i => i.label === choice) ?? routes[0];
  const stop = places.find(p => p.code === route?.codes[1]);
  const startDate = dates[month] ?? "";
  const fit = stop && seasonFit(stop, Number(startDate.slice(5, 7)));
  const nights = (route?.nights ?? 0) + extra;
  const destinations = route?.codes.map((code, i) => ({ code, days: i ? nights : 1 })) ?? [];
  const trip = { nationality, tier, startDate, destinations, adults };
  const price = usePreview(route && startDate && nationality ? JSON.stringify({
    nationality, tier, startDate, destinations, travelers: { adults, children: 0 },
  }) : "");
  const difference = price && baseline ? Math.round(price.totalAvg) - Math.round(baseline.total) : 0;
  const updated = price?.dataFreshness?.lastUpdatedAt;
  const field = styles.field;
  return (
    <section className={styles.gateway} aria-label="NoLScope trip cost estimator">
      <div className={styles.heading}>
        <div><Compass size={21} /> NoLScope</div>
        <h1>Estimate your Tanzania trip</h1>
        <span>Free estimate · No booking or sign-up required</span>
      </div>
      <div className={styles.engine}>
        <div className={styles.module}>
          <Stage number="01" title="Route" />
          {route ? <>
            <div className={styles.routes}>
              {routes.map(({ label, Icon }) => <button key={label} type="button" aria-pressed={route.label === label}
                onClick={() => { setChoice(label); setExtra(0); }}>
                <Icon size={16}/>{label}
              </button>)}
            </div>
            <div className={styles.stops}>
              {destinations.map(({ code, days }, i) => <div key={code}>
                <div><strong>{places.find(p => p.code === code)?.name}</strong>
                  <span>{days} {days === 1 ? "night" : "nights"}</span>
                </div>
                {i === 1 && <div className={styles.counter}>
                  {[-1, 1].map(n => <button key={n} type="button" aria-label={n < 0 ? "Remove a night" : "Add a night"}
                    disabled={n < 0 ? nights <= 1 : nights >= 30} onClick={() => setExtra(extra + n)}>
                    {n < 0 ? <Minus size={15}/> : <Plus size={15}/>}
                  </button>)}
                </div>}
              </div>)}
            </div>
            <button type="button" className={styles.custom} onClick={() => onStart({ ...trip, destinations: [] })}>
              Estimate a different route <ArrowRight size={15}/>
            </button>
          </> : <p>{loading ? "Finding routes…" : "Choose your own destinations in the full planner."}</p>}
        </div>
        <div className={styles.module}>
          <Stage number="02" title="Trip details" />
          <div className={styles.fields}>
              <label>Departure<select className={field} value={month} onChange={e => setMonth(Number(e.target.value))}>
                {dates.map((d, i) => <option key={d} value={i}>{new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", year: "numeric", day: "numeric" })}</option>)}
              </select></label>
              <label>Passport country *<select required className={field} value={nationality} onChange={e => setNationality(e.target.value)}>
                <option value="" disabled>Select country</option>
                {passports.map(n => <option key={n.code} value={n.code}>{n.label}</option>)}
              </select></label>
              <label>Travellers<select className={field} value={adults} onChange={e => setAdults(Number(e.target.value))}>
                {Array.from({length: 10}, (_, i) => <option key={i} value={i+1}>{i+1} {i ? "adults" : "adult"}</option>)}
              </select></label>
              <label>Stay style<select className={field} value={tier} onChange={e => setTier(e.target.value)}>
                <option value="budget">Budget</option><option value="standard">Standard</option><option value="luxury">Luxury</option>
              </select></label>
          </div>
          {fit && <div className={styles.season}><strong>{fit.label}</strong> · {fit.text}</div>}
        </div>
        <div className={styles.output} id="trip-budget">
          <Stage number="03" title={route ? `Budget · ${nights+1} nights` : "Budget"} />
          <div aria-live="polite" aria-atomic="true" className={styles.receipt}>
            {!nationality ? <p>Select your passport country to see your estimate, including visa and park fees.</p>
              : price ? <Budget price={price} adults={adults}/> : <p>{price === null || (!route && !loading) ? "Preview unavailable. You can still use the full planner." : "Checking NoLSAF rates…"}</p>}
            {price && baseline && <div className={styles.delta}>
              <strong>{difference === 0 ? "Same total" : `${fmtUSD(Math.abs(difference))} ${difference > 0 ? "more" : "less"}`}</strong>
              {" "}vs {baseline.label} · {fmtUSD(baseline.total)}
            </div>}
          </div>
          <div className={styles.actions}>
            <button type="button" onClick={() => onStart(trip)}>
              {route ? "Customise estimate" : "Start an estimate"} <ArrowRight size={16}/>
            </button>
            {route && <button type="button" disabled={!price && !baseline} aria-pressed={!!baseline}
              title="Pin this budget to compare changes"
              onClick={() => setBaseline(baseline || !price ? null : {
                label: `${route.label} · ${startDate} · ${nights + 1} nights · ${adults} × ${nationality} · ${tier}`,
                total: price.totalAvg,
              })}>
              <Pin size={14}/>{baseline ? "Unpin" : "Compare"}
            </button>}
          </div>
        </div>
      </div>
      <div className={styles.note}>
        <span>Base estimate excludes international flights. Add children, activities and exact dates in the planner.</span>
        {updated && <span>Rates updated {new Date(updated).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</span>}
      </div>
    </section>
  );
}
