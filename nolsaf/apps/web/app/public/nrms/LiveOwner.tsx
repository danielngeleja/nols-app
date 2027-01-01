"use client";

// One evening and one morning for an owner who is not at the hotel. Nothing here is invented:
// the phone repeats the real owner screens (the front desk's Tonight, Finance > Cashier variance,
// Night Audit, the stock digest in the inbox, Finance > Profit and loss). What is true today: the
// stock message comes after 07:00 EAT only if the owner turned it on; nothing else is pushed, the
// owner opens it. A day can be closed only after every cashier is signed off. Do not claim more.
import { useState, type CSSProperties } from "react";
import { AlertTriangle, BedDouble, BellRing, BookOpen, Check, CheckCircle2, CircleAlert, LockKeyhole, MoonStar, PackageSearch, Pause, Play, Scale, Sunrise, TrendingUp, WalletCards, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import useGentleTurn from "@/components/home/useGentleTurn";
import useSwipe from "./useSwipe";
import css from "./live-owner.module.css";

const STEPS: Array<{ Icon: LucideIcon; at: string; name: string; says: string; tag: string; x: number }> = [
  { Icon: BedDouble, at: "18:30", name: "Who sleeps here tonight", says: "Every room, without calling reception", tag: "16 rooms taken", x: 260 },
  { Icon: WalletCards, at: "20:10", name: "The bar's cash", says: "TZS 4,000 is missing, and the reason is written", tag: "The bar", x: 142 },
  { Icon: MoonStar, at: "20:20", name: "The day is closed", says: "After that, nobody can change it", tag: "Day locked", x: 260 },
  { Icon: Sunrise, at: "07:05", name: "News from the store", says: "A morning message: what is running low", tag: "The store", x: 378 },
  { Icon: TrendingUp, at: "07:10", name: "What yesterday earned", says: "Money in, money out, and what is left", tag: "A new day", x: 260 },
];
/** The four rooms nobody took. */
const FREE = new Set([3, 9, 12, 18]);
const RING = [{ n: 10, color: "#5eead4" }, { n: 6, color: "#38bdf8" }, { n: 2, color: "#fbbf24" }, { n: 2, color: "rgba(255,255,255,.16)" }];

function Hotel({ step }: { step: number }) {
  const { tag, x } = STEPS[step], wide = tag.length * 9.5 + 34;
  const low = step === 1 || step === 3;
  return (
    <svg viewBox="0 0 520 400" className={css.picture} data-step={step} aria-hidden>
      <defs>
        <linearGradient id="lo-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bfdcdd" /><stop offset=".62" stopColor="#fbe3c4" /><stop offset="1" stopColor="#f8cfa0" /></linearGradient>
        <linearGradient id="lo-night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fa6b3" /><stop offset="1" stopColor="#c9dde0" /></linearGradient>
        <linearGradient id="lo-day" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#cfe9ee" /><stop offset="1" stopColor="#fdf3dd" /></linearGradient>
      </defs>
      <rect width="520" height="400" fill="url(#lo-dusk)" />
      <rect width="520" height="400" fill="url(#lo-night)" className={css.night} />
      <rect width="520" height="400" fill="url(#lo-day)" className={css.day} />
      <g className={css.night} fill="#fff"><circle cx="60" cy="60" r="2" /><circle cx="118" cy="34" r="1.6" /><circle cx="196" cy="58" r="1.8" /><circle cx="348" cy="30" r="1.6" /><circle cx="482" cy="104" r="2" /><path transform="translate(28 -12)" d="M446 40a25 25 0 1 0 19 41 21 21 0 0 1-19-41Z" fill="#fffbe9" /></g>
      <circle cx="74" cy="92" r="26" fill="#f9b64b" className={css.sun} />

      <path d="M0 300c70-44 130-46 190-22 78 30 160-36 330-6v128H0Z" fill="#9cc4ae" />
      <path d="M0 342h520v58H0Z" fill="#7fae95" /><path d="M222 400l20-50h36l20 50Z" fill="#e8dcc4" />

      {/* The hotel: twenty rooms over the bar, the reception and the store. */}
      <path d="M92 84h336v266H92z" fill="#0f5b51" /><path d="M82 74h356v13H82z" fill="#0a463e" />
      <path d="M190 40h140v34H190z" fill="#0a463e" /><text x="260" y="63" textAnchor="middle" fill="#fff" fontSize="17" fontWeight="700">Your hotel</text>
      {Array.from({ length: 20 }, (_, i) => {
        const left = 112 + (i % 5) * 62, top = 100 + Math.floor(i / 5) * 42;
        return <g key={i}><rect x={left} y={top} width="48" height="29" rx="3" fill="#2f776d" />{FREE.has(i) ? null : <g className={css.lit} style={{ transitionDelay: `${(i * 7) % 20 * 45}ms` }}><rect x={left} y={top} width="48" height="29" rx="3" fill="#ffd98a" /><path d={`M${left} ${top}h9v29h-9zM${left + 39} ${top}h9v29h-9z`} fill="#f2b755" /></g>}</g>;
      })}
      <path d="M92 272h336v6H92z" fill="#0a463e" />
      <g className={css.place} data-now={step === 1}><path d="M104 286h76v64h-76z" fill="#ffe7b6" /><path d="M104 286h76v13l-9.5-5-9.5 5-9.5-5-9.5 5-9.5-5-9.5 5-9.5-5-9.5 5z" fill="#d9772b" /><path d="M110 330h64v20h-64z" fill="#a8560c" /><path d="M120 313h5v17h-5zM131 317h6v13h-6zM154 313h5v17h-5z" fill="#02665e" /></g>
      <g><path d="M206 284h108v66H206z" fill="#d6ece5" /><path d="M234 298h25v52h-25zM261 298h25v52h-25z" fill="#02665e" /><circle cx="254" cy="325" r="2" fill="#fff" /><circle cx="266" cy="325" r="2" fill="#fff" /></g>
      <g className={css.place} data-now={step === 3}><path d="M340 286h76v64h-76z" fill="#efe3cd" /><path d="M346 306h64M346 328h64" stroke="#9a7a4c" strokeWidth="3" /><path d="M352 294h14v11h-14zM372 297h12v8h-12zM352 314h12v13h-12zM369 317h15v10h-15zM390 313h12v14h-12zM352 334h17v16h-17z" fill="#c9893f" /><path d="M375 336h13v14h-13z" fill="#02665e" /></g>

      <g key={step} className={css.tag} transform={`translate(${x} ${low ? 254 : step === 0 ? 180 : 262})`}>
        <path d="M-8 15h16L0 27z" fill="#fff" /><rect x={-wide / 2} y="-18" width={wide} height="35" rx="9" fill="#fff" /><text y="6" textAnchor="middle" fill="#10221f" fontSize="17" fontWeight="700">{tag}</text>
      </g>
    </svg>
  );
}

function Ring() {
  let before = 0;
  return <svg viewBox="0 0 92 92" aria-hidden>{RING.map(({ n, color }) => { const at = before; before += n; return <circle key={color} cx="46" cy="46" r="40" pathLength="20" fill="none" stroke={color} strokeWidth="9" strokeDasharray={`${n - .35} 20`} strokeDashoffset={-at} transform="rotate(-90 46 46)" />; })}<text x="46" y="52" textAnchor="middle" fill="#fff" fontSize="21" fontWeight="700">80%</text></svg>;
}

function OwnerPhone({ step }: { step: number }) {
  return (
    <div className={css.page}>
      <div className={css.bar}><BrandMark size={26} /><span><b>Your hotel</b><small>NRMS</small></span><i data-new={step === 3}><BellRing size={18} /></i></div>

      <div className={css.screen} data-on={step === 0}>
        <div className={css.tonight}>
          <p><b>Tonight</b><em><Check size={12} />All clear</em></p>
          <div><Ring /><dl><div><dt>12</dt><dd>In house</dd></div><div data-tone="out"><dt>−2</dt><dd>Leaving</dd></div><div data-tone="in"><dt>+6</dt><dd>Arriving</dd></div><div data-tone="end"><dt>16</dt><dd>Tonight of 20</dd></div></dl></div>
        </div>
        <h4>Arrivals <span>6</span></h4>
        <ul className={css.list}><li><i><BedDouble size={17} /></i><span><b>Room 204</b><small>2 nights, NoLSAF</small></span><em>Paid</em></li><li><i><BedDouble size={17} /></i><span><b>Room 301</b><small>1 night, walk-in</small></span><em>Paid</em></li><li><i><BedDouble size={17} /></i><span><b>Room 105</b><small>3 nights, phone</small></span><em>Paid</em></li></ul>
      </div>

      <div className={css.screen} data-on={step === 1}>
        <h3>Cashier variance</h3>
        <div className={css.card}>
          <p className={css.who}><i><WalletCards size={19} /></i><span><b>Bar service</b><small>Main bar, closed 20:04</small></span><em>CLOSED</em></p>
          <dl><div><dt>Expected cash</dt><dd>TZS 412,000</dd></div><div><dt>Physical count</dt><dd>TZS 408,000</dd></div><div data-bad><dt>Variance</dt><dd>−TZS 4,000</dd></div></dl>
          <p className={css.why}><CircleAlert size={17} /><span><small>Variance reason</small><b>Wrong change given to a guest</b></span></p>
          <p className={css.sign}><span>Acknowledge and sign off</span><span><CheckCircle2 size={18} />Signed off by you, 20:10</span></p>
        </div>
      </div>

      <div className={css.screen} data-on={step === 2}>
        <h3>Night Audit</h3>
        <div className={css.card}>
          <p className={css.lock}><i><LockKeyhole size={21} /></i><span><b>Completed and locked</b><small>Closed 20:20</small></span></p>
          <ol>{["Day opened", "Cutoff 20:00 EAT", "Closing controls", "Audit and lock"].map((name, i) => <li key={name} style={{ "--i": i } as CSSProperties}><i><Check size={14} /></i>{name}</li>)}</ol>
        </div>
        <ul className={css.list}><li><i><WalletCards size={17} /></i><span><b>3/3 signed off</b><small>Cashier shifts</small></span><CheckCircle2 size={18} /></li><li><i><Scale size={17} /></i><span><b>−TZS 4,000</b><small>Cash variance, explained</small></span><AlertTriangle size={18} /></li><li><i><BookOpen size={17} /></i><span><b>Balanced</b><small>Ledger</small></span><CheckCircle2 size={18} /></li></ul>
      </div>

      <div className={css.screen} data-on={step === 3}>
        <h3>Inbox</h3>
        <div className={css.card}>
          <p className={css.who}><i data-news><PackageSearch size={19} /></i><span><b>Stock daily digest</b><small>Today, 07:05</small></span></p>
          <p className={css.need}>2 things need your attention in stock.</p>
          <p className={css.item}><i><PackageSearch size={17} /></i>Low with nothing on order: Fresh fish, Rice.</p>
          <p className={css.item} data-warn><i><TrendingUp size={17} /></i>Cooking oil went up 12%.</p>
        </div>
      </div>

      <div className={css.screen} data-on={step === 4}>
        <h3>Profit and loss</h3>
        <div className={css.sums}>
          <div><small>Revenue</small><b>TZS 2,140,000</b><u style={{ width: "100%" }} /></div>
          <div data-out><small>Expenses</small><b>TZS 612,000</b><u style={{ width: "28.6%" }} /></div>
          <div data-net><small>Net</small><b>TZS 1,528,000</b><em>Profit for the range</em></div>
        </div>
      </div>
    </div>
  );
}

export default function LiveOwner() {
  const [stopped, setStopped] = useState(false);
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(stopped ? 1 : STEPS.length, 6000);
  const swipe = useSwipe((by) => { setStep((i) => (i + by + STEPS.length) % STEPS.length); setStopped(true); });
  const now = STEPS[step];

  return (
    <div ref={root} {...swipe} className={css.live} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <ol className={css.hours} style={{ "--at": step } as CSSProperties}>
        {STEPS.map(({ Icon, at, name, says }, i) => (
          <li key={at}>
            <button type="button" aria-current={i === step ? "step" : undefined} data-past={i < step} onClick={() => { setStep(i); setStopped(true); }}>
              <time>{at}</time><span><Icon size={20} aria-hidden /></span><div><b>{name}</b><small>{says}</small></div>
            </button>
          </li>
        ))}
      </ol>
      <p key={`now${step}`} className={css.now} aria-hidden><b>{now.name}</b><small>{now.says}</small></p>

      <div className={css.scene} aria-hidden>
        <div className={css.hotel}><Hotel step={step} /><small>At your hotel</small></div>
        <div key={step} className={css.wire}><i /></div>
        <div className={css.hand}><div className={css.phone}><OwnerPhone step={step} /></div><small>In your hand, anywhere with internet</small></div>
      </div>

      <div className={css.foot}>
        <small>An example day, times in EAT<span> · Slide to move</span></small>
        <button type="button" onClick={() => setStopped((on) => !on)}>{stopped ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{stopped ? "Play" : "Stop"}</button>
      </div>
    </div>
  );
}
