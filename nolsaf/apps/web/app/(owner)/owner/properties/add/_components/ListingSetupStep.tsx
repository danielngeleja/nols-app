import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft, Clock, Lock, Moon, PartyPopper } from "lucide-react";
import { FURNISHING_LABELS, type Furnishing } from "@/lib/listingInventory";
import { bookingModesForPropertyType, isRoomOnlyPropertyType, type PropertyBookingMode } from "@/lib/propertyBookingMode";
import { AddPropertySection } from "./AddPropertySection";
import { EventTip, journeyOf, ModeTip, PlaceArt, StyleTip, styleCopy } from "./SetupGuide";

export function NightlyOffering() {
  return <div className="ap-setup-booking-choice is-selected is-static" aria-label="Nightly stays, priced per night">
    <Moon className="ap-setup-booking-icon" aria-hidden />
    <span className="ap-setup-copy"><strong>Nightly stays</strong><small>Priced per night</small></span>
    <span className="ap-setup-radio" aria-hidden><Check /></span>
  </div>;
}

const FURNISHING_CHOICES: Array<[Furnishing, string]> = [
  ["FURNISHED", "Beds and furniture are supplied."],
  ["SEMI", "List the furniture and appliances you supply. Tenants bring the rest."],
  ["UNFURNISHED", "Tenants bring their furniture and beds. List any fixed fittings."],
];

export function ListingSetupStep({ isVisible, sectionRef, rentalModeSlot, eventHire, onEventHireChange, monthly, furnishing, onFurnishingChange, propertyType, bookingMode, savedCount, onBookingModeChange, onPrev, onNext }: {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  rentalModeSlot: ReactNode;
  /** Whether event hire is included; undefined when this listing has no event hire option. */
  eventHire?: boolean;
  onEventHireChange?: (included: boolean) => void;
  monthly: boolean;
  furnishing: Furnishing | null;
  onFurnishingChange: (value: Furnishing) => void;
  propertyType: string;
  bookingMode: PropertyBookingMode;
  savedCount: number;
  onBookingModeChange: (mode: PropertyBookingMode) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const allowed: PropertyBookingMode[] = monthly ? ["ENTIRE_UNIT", "UNITS", "ROOM"] : bookingModesForPropertyType(propertyType);
  const modes = allowed.includes(bookingMode) ? allowed : [...allowed, bookingMode];
  const roomOnly = isRoomOnlyPropertyType(propertyType);
  const chosen = styleCopy(bookingMode, monthly);
  const locked = savedCount > 0;
  const person = monthly ? "lease" : "booking";
  const next = bookingMode === "ENTIRE_UNIT"
    ? monthly ? "Describe the home, then its rent and lease terms" : "Add bedrooms, bathrooms and one nightly price"
    : bookingMode === "UNITS" ? `Add each type of unit, how many, and its ${monthly ? "rent" : "price"}` : `Add each type of room, how many, and its ${monthly ? "rent" : "price"}`;
  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible ? <div className="ap-setup ap-setup-v2">
        <header className="ap-setup-head">
          <h2>How you rent this place</h2>
          <p>Tap <span className="ap-setup-i" aria-hidden>i</span> to see what your choice means.</p>
        </header>
        <div className="ap-setup-body">
        <div className="ap-setup-grid">
          <div className="ap-setup-row">
            <div className="ap-setup-heading"><h2>How long do people stay?</h2><ModeTip monthly={monthly} /></div>
            <div className="ap-setup-control"><div className="ap-setup-offerings">{rentalModeSlot || <NightlyOffering />}</div></div>
          </div>
          {monthly ? (
            <div className="ap-setup-row">
              <div className="ap-setup-heading"><h2 id="listing-furnishing">Furnishing</h2></div>
              <div className="ap-setup-control">
                <p id="listing-furnishing-hint" className="mb-2 mt-0 text-sm text-white/75">Choose what comes with the rental. This appears on the listing and in the lease.</p>
                <div className="ap-setup-booking-options" role="radiogroup" aria-labelledby="listing-furnishing" aria-describedby="listing-furnishing-hint" aria-required="true">
                  {FURNISHING_CHOICES.map(([choice, detail]) => {
                    const selected = furnishing === choice;
                    return (
                      <label key={choice} className={`ap-setup-booking-choice focus-within:outline focus-within:outline-2 focus-within:outline-teal-300${selected ? " is-selected" : ""}`}>
                        <input type="radio" name="monthly-furnishing" value={choice} checked={selected} onChange={() => onFurnishingChange(choice)} className="sr-only" />
                        <span className="ap-setup-copy"><strong>{FURNISHING_LABELS[choice]}</strong><small>{detail}</small></span>
                        <span className="ap-setup-radio" aria-hidden>{selected ? <Check /> : null}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
          <div className="ap-setup-row ap-setup-booking">
            <div className="ap-setup-heading"><h2>What does one {person} take?</h2><StyleTip mode={bookingMode} monthly={monthly} /></div>
            <div className="ap-setup-control">
              {modes.length === 1 ? (
                <div className="ap-setup-booking-options">
                  <div className="ap-setup-booking-choice is-selected is-static">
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
                      return <button key={mode} type="button" role="radio" aria-checked={on} disabled={locked && !on} className={`ap-setup-booking-choice${on ? " is-selected" : ""}`} onClick={() => onBookingModeChange(mode)}>
                        <PlaceArt mode={mode} />
                        <span className="ap-setup-copy"><strong>{label}</strong><small>{detail}</small></span>
                        <span className="ap-setup-radio" aria-hidden>{on ? <Check /> : locked ? <Lock /> : null}</span>
                      </button>;
                    })}
                  </div>
                  {locked ? <p className="ap-setup-note"><Lock aria-hidden /><span>You saved {savedCount} {bookingMode === "ROOM" ? "room" : "unit"} {savedCount === 1 ? "type" : "types"}. To switch, <button type="button" className="ap-setup-link" onClick={onNext}>remove {savedCount === 1 ? "it" : "them"} in the next step</button>.</span></p> : null}
                </>
              )}
            </div>
          </div>
          {eventHire !== undefined ? (
            <div className="ap-setup-row ap-setup-booking">
              <div className="ap-setup-heading"><h2>Hire it out for events too?</h2><EventTip included={eventHire} monthly={monthly} /><span className="ap-setup-optional">Optional</span></div>
              <div className="ap-setup-control">
                {monthly ? <p className="ap-setup-off"><PartyPopper aria-hidden />Not for monthly homes. It comes with nightly stays.</p> : (
                  <div className="ap-setup-booking-options" role="radiogroup" aria-label="Include event hire">
                    {([[false, "Not now", "No venue, or add it after approval", Clock], [true, "Include event hire", "For weddings, meetings or parties", PartyPopper]] as const).map(([value, label, detail, Icon]) => (
                      <button key={label} type="button" role="radio" aria-checked={eventHire === value} className={`ap-setup-booking-choice${eventHire === value ? " is-selected" : ""}`} onClick={() => onEventHireChange?.(value)}>
                        <Icon className="ap-setup-booking-icon" aria-hidden />
                        <span className="ap-setup-copy"><strong>{label}</strong><small>{detail}</small></span>
                        <span className="ap-setup-radio" aria-hidden>{eventHire === value ? <Check /> : null}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
        <aside className="ap-setup-aside" aria-label="How it will work" aria-live="polite">
          <div className="ap-setup-scene">
            <PlaceArt mode={bookingMode} className="is-large" />
            <p><strong>One {person} = {chosen.takes}</strong><span>{chosen.rest}</span></p>
          </div>
          <ol className="ap-setup-flow">
            {journeyOf(bookingMode, monthly).map(({ Icon, title, text }) => (
              <li key={title}><span className="ap-setup-flow-icon"><Icon aria-hidden /></span><span className="ap-setup-flow-copy"><strong>{title}</strong><small>{text}</small></span></li>
            ))}
          </ol>
        </aside>
        </div>
        <footer className="ap-setup-footer">
          <p className="ap-setup-summary"><span className="ap-setup-summary-mark"><Check aria-hidden /></span><span>{monthly ? "Monthly rental" : "Nightly stays"} · {chosen.label}{eventHire ? " · Event hire" : ""}<small>Next: {next}</small></span></p>
          <nav className="ap-setup-navigation" aria-label="Listing setup navigation">
            <button type="button" className="ap-setup-back" onClick={onPrev} aria-label="Back to basic details"><ChevronLeft aria-hidden />Back</button>
            <button type="button" className="ap-setup-next" onClick={onNext} aria-label="Continue to room and bathroom details">Continue<ArrowRight aria-hidden /></button>
          </nav>
        </footer>
      </div> : null}
    </AddPropertySection>
  );
}
