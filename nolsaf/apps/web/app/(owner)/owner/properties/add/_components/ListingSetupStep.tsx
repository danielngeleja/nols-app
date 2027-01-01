import type { ReactNode } from "react";
import { AlertCircle, BedDouble, Check, ClipboardCheck, Clock, CookingPot, FileSignature, ListChecks, Lock, Moon, PartyPopper, Route, ShowerHead, Sofa } from "lucide-react";
import { FURNISHING_LABELS, type Furnishing } from "@/lib/listingInventory";
import { bookingModesForPropertyType, isRoomOnlyPropertyType, type PropertyBookingMode } from "@/lib/propertyBookingMode";
import { AddPropertySection } from "./AddPropertySection";
import { StepFooter } from "./StepFooter";
import { EventTip, journeyOf, ModeTip, PlaceArt, StyleTip, styleCopy } from "./SetupGuide";

export function NightlyOffering() {
  return <div className="ap-setup-booking-choice is-selected is-static" aria-label="Nightly stays, priced per night">
    <Moon className="ap-setup-booking-icon" aria-hidden />
    <span className="ap-setup-copy"><strong>Nightly stays</strong><small>Priced per night</small></span>
    <span className="ap-setup-radio" aria-hidden><Check /></span>
  </div>;
}

/** What each level puts in the home: "yes" supplied, "some" up to the owner, "no" the tenant brings it. */
type Supply = "yes" | "some" | "no";
const FURNISHING_CHOICES: Array<{ value: Furnishing; detail: string; supply: [Supply, Supply, Supply]; list: string }> = [
  { value: "FURNISHED", detail: "Ready to live in", supply: ["yes", "yes", "yes"], list: "A bed in every bedroom, seating, and a stove if there is a kitchen" },
  { value: "SEMI", detail: "Some stays, the tenant brings the rest", supply: ["some", "some", "some"], list: "For each main item: it stays, or the tenant brings it" },
  { value: "UNFURNISHED", detail: "The tenant brings the rest", supply: ["no", "no", "no"], list: "Fixed fittings only, such as built-in wardrobes" },
];
const ROOM_LIST: Partial<Record<Furnishing, string>> = { FURNISHED: "A bed in every room" };

/** Bed, seating, cooking, and the fixed fittings that stay at every level. */
function SupplyArt({ supply }: { supply: [Supply, Supply, Supply] }) {
  return <span className="ap-supply" aria-hidden>
    {[BedDouble, Sofa, CookingPot].map((Icon, i) => <i key={i} className={`is-${supply[i]}`}><Icon /></i>)}
    <i className="is-yes"><ShowerHead /></i>
  </span>;
}

function Head({ no, title, sub, tip, tag, todo }: { no: ReactNode; title: string; sub: string; tip?: ReactNode; tag?: string | null; todo?: string }) {
  return <header className="ap-card-head">
    <span className="ap-card-head-no">{no}</span>
    <div className="ap-card-copy ap-card-head-copy">
      <h3 className="ap-card-title">{title}{tip}</h3>
      <p className="ap-card-sub">{sub}</p>
    </div>
    {tag ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{tag}</span> : todo ? <span className="ap-card-tag is-todo">{todo}</span> : null}
  </header>;
}

export function ListingSetupStep({ isVisible, sectionRef, rentalModeSlot, eventHire, onEventHireChange, monthly, furnishing, onFurnishingChange, furnishingIssues = [], setAsideItems = 0, propertyType, bookingMode, savedNames, onBookingModeChange, onPrev, onNext }: {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  rentalModeSlot: ReactNode;
  /** Whether event hire is included; undefined when this listing has no event hire option. */
  eventHire?: boolean;
  onEventHireChange?: (included: boolean) => void;
  monthly: boolean;
  furnishing: Furnishing | null;
  onFurnishingChange: (value: Furnishing) => void;
  /** Saved layouts that do not yet hold what the chosen level promises. */
  furnishingIssues?: Array<{ name: string; needs: string }>;
  /** Beds and items saved earlier that an unfurnished listing leaves out. */
  setAsideItems?: number;
  propertyType: string;
  bookingMode: PropertyBookingMode;
  /** Room or unit types already saved; they fix the choice until removed. */
  savedNames: string[];
  onBookingModeChange: (mode: PropertyBookingMode) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const allowed: PropertyBookingMode[] = monthly ? ["ENTIRE_UNIT", "UNITS", "ROOM"] : bookingModesForPropertyType(propertyType);
  const modes = allowed.includes(bookingMode) ? allowed : [...allowed, bookingMode];
  const roomOnly = isRoomOnlyPropertyType(propertyType);
  const chosen = styleCopy(bookingMode, monthly);
  const savedCount = savedNames.length;
  const locked = savedCount > 0;
  const person = monthly ? "lease" : "booking";
  const level = FURNISHING_CHOICES.find(({ value }) => value === furnishing);
  const styleNo = monthly ? 3 : 2;
  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible ? <div className="w-full"><div className="ap-step-ground ap-setup-v2 ap-setup-sheet">
        <section className="ap-card">
          <Head no={1} title="How long do people stay?" sub="Sets how you price it." tip={<ModeTip monthly={monthly} />} tag={monthly ? "Monthly rental" : "Nightly stays"} />
          <div className="ap-card-body"><div className="ap-setup-offerings">{rentalModeSlot || <NightlyOffering />}</div></div>
        </section>

        {monthly ? (
          <section className="ap-card">
            <Head no={2} title="Furnishing" sub="What the tenant finds inside." tag={furnishing ? FURNISHING_LABELS[furnishing] : null} todo="Required" />
            <div className="ap-card-body">
              <div className="ap-setup-booking-options" role="radiogroup" aria-label="Furnishing" aria-required="true">
                {FURNISHING_CHOICES.map(({ value, detail, supply }) => {
                  const selected = furnishing === value;
                  return (
                    <label key={value} className={`ap-setup-booking-choice ap-supply-choice${selected ? " is-selected" : ""}`}>
                      <input type="radio" name="monthly-furnishing" value={value} checked={selected} onChange={() => onFurnishingChange(value)} className="sr-only" />
                      <span className="ap-setup-copy"><strong>{FURNISHING_LABELS[value]}</strong><small>{detail}</small></span>
                      <span className="ap-setup-radio" aria-hidden>{selected ? <Check /> : null}</span>
                      <SupplyArt supply={supply} />
                    </label>
                  );
                })}
              </div>
              {level ? (
                <ol className="ap-setup-path" aria-live="polite">
                  <li><span><ListChecks aria-hidden /></span><p><strong>You list it in Rooms</strong><small>{(bookingMode === "ROOM" && ROOM_LIST[level.value]) || level.list}</small></p></li>
                  <li><span><ClipboardCheck aria-hidden /></span><p><strong>NoLSAF checks it</strong><small>The inspection compares the home with your list</small></p></li>
                  <li><span><FileSignature aria-hidden /></span><p><strong>It goes in the lease</strong><small>{level.value === "UNFURNISHED" ? "The lease says the tenant brings the rest" : level.value === "SEMI" ? "What stays, and what the tenant brings" : "Each supplied bed and item is named"}</small></p></li>
                </ol>
              ) : null}
              {furnishingIssues.length ? (
                <div className="ap-setup-gap" role="status">
                  <AlertCircle aria-hidden />
                  <ul>{furnishingIssues.map(({ name, needs }, i) => <li key={`${name}-${i}`}><strong>{name}</strong> needs {needs}</li>)}</ul>
                  <button type="button" className="ap-btn" onClick={onNext}>Fix in Rooms</button>
                </div>
              ) : null}
              {setAsideItems ? <p className="ap-setup-note"><BedDouble aria-hidden /><span>{setAsideItems === 1 ? "1 bed or item you listed is" : `${setAsideItems} beds and items you listed are`} left out while this is unfurnished. Switch back and {setAsideItems === 1 ? "it returns" : "they return"}.</span></p> : null}
            </div>
          </section>
        ) : null}

        <section className="ap-card">
          <Head no={styleNo} title={`What does one ${person} take?`} sub="The rest stays open to others." tip={<StyleTip mode={bookingMode} monthly={monthly} />} tag={chosen.label} />
          <div className="ap-card-body">
            {modes.length === 1 ? (
              <div className="ap-setup-booking-options">
                <div className="ap-setup-booking-choice ap-place-choice is-selected is-static">
                  <PlaceArt mode={bookingMode} />
                  <span className="ap-setup-copy"><strong>{chosen.label}</strong><small>{roomOnly ? "Set by this property type" : chosen.detail}</small></span>
                  <span className="ap-setup-radio" aria-hidden><Check /></span>
                </div>
              </div>
            ) : (
              <>
                <div className="ap-setup-booking-options" role="radiogroup" aria-label={`What one ${person} takes`}>
                  {modes.map((mode) => {
                    const { label, detail } = styleCopy(mode, monthly);
                    const on = bookingMode === mode;
                    return <button key={mode} type="button" role="radio" aria-checked={on} disabled={locked && !on} className={`ap-setup-booking-choice ap-place-choice${on ? " is-selected" : ""}`} onClick={() => onBookingModeChange(mode)}>
                      <PlaceArt mode={mode} />
                      <span className="ap-setup-copy"><strong>{label}</strong><small>{detail}</small></span>
                      <span className="ap-setup-radio" aria-hidden>{on ? <Check /> : locked ? <Lock /> : null}</span>
                    </button>;
                  })}
                </div>
                <p className="ap-place-key" aria-hidden><i className="is-taken" />One {person}<i />Still open to others</p>
                {locked ? (
                  <div className="ap-place-held">
                    <Lock aria-hidden />
                    <p><strong>Fixed by what you saved</strong><small>Remove {savedCount === 1 ? "it" : "them"} in Rooms to choose another</small></p>
                    <ul>{savedNames.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}</ul>
                    <button type="button" className="ap-btn" onClick={onNext}>Open Rooms</button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        {/* A monthly home belongs to its tenant during the lease, so event hire is only asked for nightly places. */}
        {eventHire !== undefined && !monthly ? (
          <section className="ap-card">
            <Head no={3} title="Hire it out for events too?" sub="Optional" tip={<EventTip included={eventHire} monthly={monthly} />} tag={eventHire ? "Event hire" : "Not now"} />
            <div className="ap-card-body">
            <div className="ap-setup-booking-options" role="radiogroup" aria-label="Include event hire">
              {([[false, "Not now", "No venue, or add it after approval", Clock], [true, "Include event hire", "For weddings, meetings or parties", PartyPopper]] as const).map(([value, label, detail, Icon]) => (
                <button key={label} type="button" role="radio" aria-checked={eventHire === value} className={`ap-setup-booking-choice${eventHire === value ? " is-selected" : ""}`} onClick={() => onEventHireChange?.(value)}>
                  <Icon className="ap-setup-booking-icon" aria-hidden />
                  <span className="ap-setup-copy"><strong>{label}</strong><small>{detail}</small></span>
                  <span className="ap-setup-radio" aria-hidden>{eventHire === value ? <Check /> : null}</span>
                </button>
              ))}
            </div>
            </div>
          </section>
        ) : null}

        <section className="ap-card">
          <Head no={<Route className="h-3.5 w-3.5" aria-hidden />} title="How it will work" sub="" tag={`One ${person} = ${chosen.takes}`} />
          <div className="ap-card-body">
            <ol className="ap-setup-path" aria-live="polite">
              {journeyOf(bookingMode, monthly).map(({ Icon, title, text }) => (
                <li key={title}><span><Icon aria-hidden /></span><p><strong>{title}</strong><small>{text}</small></p></li>
              ))}
            </ol>
          </div>
        </section>
        </div>
        <StepFooter onPrev={onPrev} onNext={onNext} />
      </div> : null}
    </AddPropertySection>
  );
}
