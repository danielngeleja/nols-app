/**
 * The pictures and plain-language explanations of the listing setup step.
 * Kept in one place so a card, its "i" card and the live panel say the same thing.
 */
import type { ReactNode } from "react";
import { Banknote, CalendarRange, ClipboardCheck, House, KeyRound, Moon, PartyPopper, Users, Wallet } from "lucide-react";
import type { PropertyBookingMode } from "@/lib/propertyBookingMode";
import { InfoTip } from "./InfoTip";

/** One building, cut open: the solid part is what a single booking (or lease) takes, the white parts stay open. */
export function PlaceArt({ mode }: { mode: PropertyBookingMode }) {
  const flats = [[9, 7], [28, 7], [47, 7], [9, 26], [28, 26], [47, 26]];
  const rooms = [[15, 18], [37, 18], [15, 32], [37, 32]];
  return (
    <svg viewBox="0 0 72 48" className="ap-place-art" aria-hidden focusable="false">
      <path className="is-ground" d="M2 46.5H70" />
      {mode === "UNITS" ? (
        <>
          <rect className="is-shell" x="5" y="3" width="62" height="43" rx="2" />
          {flats.map(([x, y], i) => (
            <g key={i} className={i === 1 ? "is-taken" : "is-open"}>
              <rect className="is-part" x={x} y={y} width="16" height="16" rx="1.5" />
              <path className="is-detail" d={`M${x + 9} ${y + 16}v-8h4v8M${x + 3} ${y + 5}h3.5v4H${x + 3}Z`} />
            </g>
          ))}
        </>
      ) : (
        <>
          <path className={mode === "ENTIRE_UNIT" ? "is-shell is-whole" : "is-shell"} d="M36 2 66 16H62V46H10V16H6Z" />
          {rooms.map(([x, y], i) => (
            <g key={i} className={mode === "ENTIRE_UNIT" ? "is-inside" : i === 0 ? "is-taken" : "is-open"}>
              <rect className="is-part" x={x} y={y} width="20" height="12" rx="1.5" />
              <path className="is-detail" d={`M${x + 4} ${y + 3}v6.5M${x + 4} ${y + 7.5}h12v2M${x + 6.5} ${y + 5.2}h3`} />
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

export function styleCopy(mode: PropertyBookingMode, monthly: boolean) {
  return {
    ENTIRE_UNIT: {
      label: monthly ? "Entire home" : "Entire place",
      detail: monthly ? "One tenant takes it all" : "One group takes it all",
      takes: "the whole place", rest: "Nothing else can be booked",
    },
    UNITS: {
      label: monthly ? "Separate apartments" : "Separate units",
      detail: "Each with its own door",
      takes: monthly ? "one apartment" : "one unit", rest: "The others stay open",
    },
    ROOM: {
      label: "Individual rooms",
      detail: "One room at a time",
      takes: "one room", rest: "The other rooms stay open",
    },
  }[mode];
}

/** What happens after each choice, in order: who comes, what they pay, when the owner is paid. */
export function journeyOf(mode: PropertyBookingMode, monthly: boolean) {
  const { takes } = styleCopy(mode, monthly);
  return monthly
    ? [
      { Icon: Users, title: `A tenant reserves ${takes}`, text: "You confirm within 24 hours, then both sign the lease" },
      { Icon: Banknote, title: "They pay the first month by card", text: "Any other upfront months come straight to you at move-in" },
      { Icon: Wallet, title: "NoLSAF pays you the first month", text: "After move-in is confirmed, less commission" },
    ]
    : [
      { Icon: Users, title: `A guest books ${takes}`, text: "For the nights they choose" },
      { Icon: Banknote, title: "They pay through NoLSAF", text: "At your price per night" },
      { Icon: Wallet, title: "Your payout gets ready", text: "Once their check-in code is confirmed and checks pass" },
    ];
}

type Row = { Icon: typeof House; title: string; text: string };
function Tip({ label, title, rows, children }: { label: string; title: string; rows: Row[]; children?: ReactNode }) {
  return (
    <InfoTip label={label} title={title}>
      <div className="it-rows">
        {rows.map(({ Icon, title: head, text }) => (
          <div className="it-row" key={head}><span className="it-ico"><Icon className="h-4 w-4" aria-hidden /></span><div><strong>{head}</strong><span>{text}</span></div></div>
        ))}
      </div>
      {children}
    </InfoTip>
  );
}

/** Explains the chosen rental mode. */
export function ModeTip({ monthly }: { monthly: boolean }) {
  return monthly ? (
    <Tip label="What does monthly rental mean?" title="Monthly rental" rows={[
      { Icon: CalendarRange, title: "A lease, not a visit", text: "One tenant stays for a shortest lease of 3, 6 or 12 months. You choose it later." },
      { Icon: Banknote, title: "One rent for every month", text: "Set in TZS, with your rules on deposit and bills." },
      { Icon: ClipboardCheck, title: "NoLSAF visits first", text: "The home needs a current inspection before tenants can reserve." },
    ]}><p className="it-pick">Best for a home you want let to one tenant for months.</p></Tip>
  ) : (
    <Tip label="What do nightly stays mean?" title="Nightly stays" rows={[
      { Icon: Moon, title: "Short visits", text: "Guests book one night or more and leave." },
      { Icon: Banknote, title: "A price per night", text: "You set it for each room, unit or the whole place." },
      { Icon: KeyRound, title: "A code at check-in", text: "The guest shows it to you. Confirming it starts your payout." },
    ]}><p className="it-pick">Best for travellers, holidays and business trips.</p></Tip>
  );
}

/** Explains the chosen booking style, with a worked example. */
export function StyleTip({ mode, monthly }: { mode: PropertyBookingMode; monthly: boolean }) {
  const copy = styleCopy(mode, monthly);
  const one = monthly ? "lease" : "booking";
  const people = monthly ? "tenant" : "guest";
  const example = {
    ENTIRE_UNIT: { chip: "3-bedroom house", count: 1, sum: `= 1 ${one} at a time` },
    UNITS: { chip: "2-bedroom apartment", count: 3, sum: `= up to 3 ${one}s at once` },
    ROOM: { chip: "Double room", count: 5, sum: `= up to 5 ${one}s at once` },
  }[mode];
  const when = {
    ENTIRE_UNIT: "You have one home and do not split it.",
    UNITS: "You have several homes at one address, each with its own rooms inside.",
    ROOM: "People sleep in their own room and the rest of the building is shared or rented to others.",
  }[mode];
  return (
    <Tip label={`What does "${copy.label}" mean?`} title={copy.label} rows={[
      { Icon: KeyRound, title: `One ${one} takes ${copy.takes}`, text: `${copy.rest}.` },
      { Icon: House, title: "Choose it when", text: when },
      { Icon: Banknote, title: "Price", text: `One ${monthly ? "rent" : "nightly price"} for ${mode === "ENTIRE_UNIT" ? "the whole place" : mode === "UNITS" ? "each type of unit" : "each type of room"}, whichever ${people} takes it.` },
    ]}>
      <div className="it-example"><span className="it-chip">{example.chip} <b>×{example.count}</b></span><span className="it-sum">{example.sum}</span></div>
    </Tip>
  );
}

export function EventTip({ included, monthly }: { included: boolean; monthly: boolean }) {
  return (
    <Tip label="What does event hire mean?" title="Event hire" rows={monthly ? [
      { Icon: PartyPopper, title: "Hiring out a space", text: "A hall, garden or terrace for weddings, meetings or parties." },
      { Icon: Moon, title: "Nightly places only", text: "A monthly home belongs to its tenant during the lease, so it cannot host events." },
    ] : [
      { Icon: PartyPopper, title: "Hiring out a space", text: "A hall, garden or terrace for weddings, meetings or parties." },
      { Icon: ClipboardCheck, title: "Reviewed on its own", text: "It never delays approval of your rooms." },
      included
        ? { Icon: CalendarRange, title: "One extra step", text: "You add the space, its capacity, prices and photos." }
        : { Icon: CalendarRange, title: "Nothing to do now", text: "You can add it after your property is approved." },
    ]} />
  );
}
