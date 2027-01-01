"use client";

// One traveller and the hotel's live menu, from home to the last bill.
// What is true today (see public.nrmsMenu.ts and nrmsCheckInWelcome.ts in the API): before
// booking the menu can only be read; ordering opens with the code in the room or at the table,
// and only the guest's own stay link may add to the room bill. The menu is not translated by us:
// it is understood by its photo, the hotel's own description and the price. Do not claim more.
import { useState, type CSSProperties } from "react";
import { BedDouble, CalendarCheck, Check, ChefHat, CircleCheck, Clock3, Eye, LogOut, MapPin, MessageSquareText, Minus, Pause, Play, Plus, QrCode, ReceiptText, Soup, Sparkles, UtensilsCrossed, Wine, type LucideIcon } from "lucide-react";
import useGentleTurn from "@/components/home/useGentleTurn";
import useSwipe from "./useSwipe";
import css from "./live-menu.module.css";

const STEPS: Array<{ Icon: LucideIcon; when: string; does: string; HotelIcon: LucideIcon; hotel: string; gets: string; way: "in" | "out" }> = [
  { Icon: Eye, when: "Before booking", does: "Sees each dish, what is in it and the price", HotelIcon: UtensilsCrossed, hotel: "You write it once", gets: "A dish that is finished says so by itself", way: "out" },
  { Icon: CalendarCheck, when: "Books the room", does: "Already knows what dinner will cost", HotelIcon: BedDouble, hotel: "Room reserved", gets: "The night is closed everywhere", way: "in" },
  { Icon: MessageSquareText, when: "Arrives", does: "Gets a private link, and a code is in the room", HotelIcon: QrCode, hotel: "Guest checked in", gets: "The menu now takes orders", way: "out" },
  { Icon: Soup, when: "Orders from the room", does: "Chooses by the photo. Nothing to explain", HotelIcon: ChefHat, hotel: "Room 204, one fish", gets: "The kitchen has it, already written", way: "in" },
  { Icon: LogOut, when: "Leaves", does: "Every plate is already on the bill", HotelIcon: ReceiptText, hotel: "Nothing forgotten", gets: "Room and food are paid together", way: "in" },
];
const DISHES = [
  { name: "Samaki wa nazi", inside: "Fish, coconut, tomato, rice", price: "18,000" },
  { name: "Pilau ya kuku", inside: "Spiced rice, chicken, salad", price: "14,000" },
  { name: "Kuku wa kupaka", inside: "Chicken, coconut, rice", price: "16,000" },
];

const DRINKS = [
  { name: "Juisi ya embe", inside: "Fresh mango, no sugar", price: "5,000", kind: 2 },
  { name: "Kahawa", inside: "Black coffee, ginger", price: "4,000", kind: 3 },
  { name: "Maji ya dafu", inside: "Young coconut water", price: "3,000", kind: 4 },
];
const TRACK: Array<{ Icon: LucideIcon; name: string; at: string }> = [
  { Icon: Clock3, name: "Order received", at: "19:02" },
  { Icon: CircleCheck, name: "Accepted", at: "19:03" },
  { Icon: ChefHat, name: "Preparing your order", at: "19:05" },
  { Icon: UtensilsCrossed, name: "Served", at: "19:31" },
  { Icon: ReceiptText, name: "Added to room bill", at: "19:31" },
];
/** Our cup, seen from above: mango, coffee, coconut. */
const CUP: Record<number, [string, string]> = { 2: ["#f6a723", "#ffd37d"], 3: ["#5a3420", "#a8754f"], 4: ["#b9d8a4", "#eef7e6"] };

/** The pictures on the menu, seen from above. */
function Dish({ kind }: { kind: number }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="30" fill="#fff" stroke="#d5e5df" strokeWidth="1.5" />
      {kind === 0 ? <>
        <circle cx="32" cy="32" r="23" fill="#f0b558" />
        <path d="M14 27c5-9 17-12 27-7-3 9-15 14-27 7Z" fill="#fffaf0" />
        <path d="M17 39c7-9 20-10 28-3l6-5v14l-6-4c-8 7-21 7-28-2Z" fill="#c9713c" /><path d="M28 34c2 3 2 7 0 10m7-10c2 3 2 7 0 9" fill="none" stroke="#a2562a" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="22.5" cy="38" r="1.4" fill="#4b2712" /><path d="M43 23c4-1 6 1 6 4-4 1-6-1-6-4Z" fill="#3f8f4f" />
      </> : kind === 1 ? <>
        <circle cx="32" cy="32" r="22" fill="#b9793f" />
        {[[22, 24], [29, 19], [38, 22], [20, 34], [28, 29], [35, 31], [25, 42], [33, 40], [18, 29], [43, 29]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x} ${y}l4 2`} stroke="#f0cf9b" strokeWidth="2.2" strokeLinecap="round" />)}
        <path d="M34 40c1-7 9-10 13-5 3 5-3 11-9 10l-5 4c-2 1-4-1-3-3Z" fill="#7d4420" /><path d="M18 44c3-3 8-2 9 2-3 2-7 2-9-2Z" fill="#4c9a55" /><circle cx="26" cy="48" r="2.6" fill="#d5483b" />
      </> : <>
        <circle cx="32" cy="32" r="22" fill="#e8f3ef" /><circle cx="32" cy="32" r="16" fill={CUP[kind][0]} /><circle cx="32" cy="32" r="16" fill="none" stroke="#fff" strokeWidth="2.5" />
        <path d="M24 27c3-5 9-6 13-4" fill="none" stroke={CUP[kind][1]} strokeWidth="2.6" strokeLinecap="round" />{kind === 3 ? null : <path d="m38 36 11-15" stroke="#02665e" strokeWidth="3" strokeLinecap="round" />}
      </>}
    </svg>
  );
}

/**
 * The guest's phone, drawn as the real page (app/menu/[token]/page.tsx): same header, tabs,
 * dish cards, bar shelf, order sheet and tracking. Change one, change the other. The page
 * stays open through all five moments, so only what is new moves.
 */
function GuestPhone({ step }: { step: number }) {
  const bar = step === 1, inRoom = step >= 2;
  return (
    <div className={css.page}>
      <header>
        <p><span><Sparkles size={14} />Guest dining</span><em><MapPin size={12} />{inRoom ? "Room 204" : "Menu preview"}</em></p>
        <small>Your hotel</small>
        <b>A menu made for your stay</b>
        <ul><li>Live availability</li><li>Live tracking</li></ul>
      </header>
      <div className={css.tabs} data-bar={bar}><span><UtensilsCrossed size={14} />Restaurant</span><span><Wine size={14} />Bar</span></div>

      <div className={css.outlet} data-on={!bar}>
        <div className={css.head}><div><small>Now serving</small><b>Restaurant</b></div><em>Live menu · TZS</em></div>
        {DISHES.map(({ name, inside, price }, i) => (
          <article key={name}>
            <div><b>{name}</b><small>{inside}</small><p><strong>TZS {price}</strong><span data-open={inRoom}><Plus size={13} />Add</span></p></div>
            <i><Dish kind={Math.min(i, 1)} /></i>
          </article>
        ))}
      </div>

      <div className={css.outlet} data-on={bar}>
        <div className={css.head}><div><small>Live bar shelf</small><b>Bar</b></div><em>Shelf is live · TZS</em></div>
        <section className={css.shelf}>
          <p><i><Wine size={18} /></i><span><small>Shelf register</small><b>Bar</b></span><em>{DRINKS.length} available</em></p>
          {DRINKS.map(({ name, inside, price, kind }) => <div key={name}><i><Dish kind={kind} /></i><span><b>{name}</b><small>{inside}</small></span><span><strong>TZS {price}</strong><em>On shelf</em></span></div>)}
        </section>
      </div>

      {/* What the phone itself says: the booking, then the hotel's SMS on arrival. */}
      <div className={css.news} data-on={step === 1}><i><Check size={20} /></i><span><b>Room booked</b><small>3 nights, Deluxe room</small></span></div>
      <div className={css.news} data-on={step === 2}><i><MessageSquareText size={19} /></i><span><b>Welcome to Your hotel!</b><small>Tap to order from your room</small></span></div>

      <div className={css.dim} data-on={step === 3} />
      <div className={css.sheet} data-on={step === 3}>
        <div className={css.sheetHead}><i><UtensilsCrossed size={19} /></i><span><small>Room 204</small><b>Your order</b></span></div>
        <div className={css.line}><i><Dish kind={0} /></i><span><b>{DISHES[0].name}</b><strong>TZS {DISHES[0].price}</strong></span><em><Minus size={14} />1<Plus size={14} /></em></div>
        <p>How would you like to pay?</p>
        <div className={css.ways}><span>Pay Now</span><span data-on>Add to my bill</span></div>
        <div className={css.sum}><b>Total</b><strong>TZS {DISHES[0].price}</strong></div>
        <div className={css.send}><CircleCheck size={17} />Place order</div>
      </div>

      <div className={css.track} data-on={step === 4}>
        <header>
          <p><small>Your hotel</small><em><u />Order complete</em></p>
          <div><i><UtensilsCrossed size={20} /></i><span><small>Guest order tracking</small><b>Your order is complete</b><em><MapPin size={13} />Room 204</em></span></div>
        </header>
        <ol>{TRACK.map(({ Icon, name, at }) => <li key={name}><i><Icon size={16} /></i><b>{name}</b><time>{at}</time></li>)}</ol>
      </div>
    </div>
  );
}

export default function LiveMenu() {
  const [stopped, setStopped] = useState(false);
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(stopped ? 1 : STEPS.length, 6000);
  const swipe = useSwipe((by) => { setStep((i) => (i + by + STEPS.length) % STEPS.length); setStopped(true); });
  const now = STEPS[step];

  return (
    <div ref={root} {...swipe} className={css.live} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <div className={css.scene}>
        <ol className={css.road} style={{ "--at": step } as CSSProperties}>
          {STEPS.map(({ Icon, when, does }, i) => (
            <li key={when}>
              <button type="button" aria-current={i === step ? "step" : undefined} data-past={i < step} onClick={() => { setStep(i); setStopped(true); }}>
                <span><Icon size={20} aria-hidden /></span><div><b>{when}</b><small>{does}</small></div>
              </button>
            </li>
          ))}
        </ol>
        <p key={`now${step}`} className={css.now} aria-hidden><b>{now.when}</b><small>{now.does}</small></p>

        <div className={css.phone} aria-hidden>
          <GuestPhone step={step} />
        </div>

        <div key={`wire${step}`} className={css.wire} data-way={now.way} aria-hidden><i /></div>

        <div className={css.hotel} aria-live={stopped ? "polite" : "off"}>
          <small>At your hotel</small>
          <div key={step}><span><now.HotelIcon size={28} aria-hidden /></span><b>{now.hotel}</b><p>{now.gets}</p></div>
        </div>
      </div>

      <div className={css.foot}>
        <small>An example guest<span> · Slide to move</span></small>
        <button type="button" onClick={() => setStopped((on) => !on)}>{stopped ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{stopped ? "Play" : "Stop"}</button>
      </div>
    </div>
  );
}
