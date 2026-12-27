import type { ReactNode } from "react";
import { ArrowRight, BedDouble, Building2, Check, ChevronLeft, House, ListChecks, Lock, Moon, PartyPopper, Wallet } from "lucide-react";
import { bookingModesForPropertyType, isRoomOnlyPropertyType, type PropertyBookingMode } from "@/lib/propertyBookingMode";
import { AddPropertySection } from "./AddPropertySection";

export function NightlyOffering() {
  return <div className="ap-setup-booking-choice is-selected is-static" aria-label="Nightly stays, priced per night">
    <Moon className="ap-setup-booking-icon" aria-hidden />
    <span className="ap-setup-copy"><strong>Nightly stays</strong><small>Priced per night</small></span>
    <span className="ap-setup-radio" aria-hidden><Check /></span>
  </div>;
}

export function ListingSetupStep({ isVisible, sectionRef, rentalModeSlot, eventModeSlot, eventHire, monthly, propertyType, bookingMode, savedCount, onBookingModeChange, onPrev, onNext }: {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  rentalModeSlot: ReactNode;
  eventModeSlot?: ReactNode;
  /** Whether event hire is included; undefined when this listing has no event hire option. */
  eventHire?: boolean;
  monthly: boolean;
  propertyType: string;
  bookingMode: PropertyBookingMode;
  savedCount: number;
  onBookingModeChange: (mode: PropertyBookingMode) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const allowed = bookingModesForPropertyType(propertyType);
  const modes = allowed.includes(bookingMode) ? allowed : [...allowed, bookingMode];
  const roomOnly = isRoomOnlyPropertyType(propertyType);
  const labels = {
    ENTIRE_UNIT: { label: "Entire place", detail: "One booking reserves the whole home", Icon: House },
    UNITS: { label: "Separate units", detail: "Each self-contained unit is booked on its own", Icon: Building2 },
    ROOM: { label: "Individual rooms", detail: "Guests pick a room, each with its own price", Icon: BedDouble },
  };
  const Fixed = labels[bookingMode].Icon;
  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible ? <div className="ap-setup ap-setup-v2">
        <header className="ap-setup-head">
          <h2>How guests book this place</h2>
          <p>Three quick choices. They shape the next steps.</p>
        </header>
        <div className="ap-setup-body">
        <div className="ap-setup-grid">
          <div className="ap-setup-row">
            <div className="ap-setup-heading"><h2>Rental mode</h2><p>How long guests stay</p></div>
            <div className="ap-setup-control"><div className="ap-setup-offerings">{rentalModeSlot || <NightlyOffering />}</div></div>
          </div>
          <div className="ap-setup-row ap-setup-booking">
            <div className="ap-setup-heading"><h2>Booking style</h2><p>What one booking reserves</p></div>
            <div className="ap-setup-control">
              {monthly ? (
                <div className="ap-setup-booking-options">
                  <div className="ap-setup-booking-choice is-selected is-static">
                    <House className="ap-setup-booking-icon" aria-hidden />
                    <span className="ap-setup-copy"><strong>Entire home</strong><small>One tenant, one monthly rental</small></span>
                    <span className="ap-setup-radio" aria-hidden><Check /></span>
                  </div>
                </div>
              ) : modes.length === 1 ? (
                <div className="ap-setup-booking-options">
                  <div className="ap-setup-booking-choice is-selected is-static">
                    <Fixed className="ap-setup-booking-icon" aria-hidden />
                    <span className="ap-setup-copy"><strong>{labels[bookingMode].label}</strong><small>{roomOnly ? "Set by this property type" : labels[bookingMode].detail}</small></span>
                    <span className="ap-setup-radio" aria-hidden><Check /></span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="ap-setup-booking-options" role="radiogroup" aria-label="What guests book">
                    {modes.map((mode) => {
                      const { label, detail, Icon } = labels[mode];
                      const on = bookingMode === mode;
                      return <button key={mode} type="button" role="radio" aria-checked={on} disabled={savedCount > 0 && !on} className={`ap-setup-booking-choice${on ? " is-selected" : ""}`} onClick={() => onBookingModeChange(mode)}>
                        <Icon className="ap-setup-booking-icon" aria-hidden />
                        <span className="ap-setup-copy"><strong>{label}</strong><small>{detail}</small></span>
                        <span className="ap-setup-radio" aria-hidden>{on ? <Check /> : null}</span>
                      </button>;
                    })}
                  </div>
                  {savedCount > 0 ? <p className="ap-setup-note"><Lock aria-hidden />Locked while rooms or units are saved. You can remove them in the next step.</p> : null}
                </>
              )}
            </div>
          </div>
          {eventModeSlot}
        </div>
        <aside className="ap-setup-aside" aria-label="What this sets up">
          <p className="ap-setup-aside-title">What this sets up</p>
          <ul className="ap-setup-facts">
            <li><Wallet aria-hidden /><span>Pricing</span><strong>{monthly ? "Monthly rent" : "Per night"}</strong></li>
            <li>{monthly ? <House aria-hidden /> : <Fixed aria-hidden />}<span>One booking</span><strong>{monthly ? "The whole home" : bookingMode === "ENTIRE_UNIT" ? "The whole place" : bookingMode === "UNITS" ? "One unit" : "One room"}</strong></li>
            {eventHire !== undefined ? <li><PartyPopper aria-hidden /><span>Event hire</span><strong>{eventHire ? "Included" : "Off for now"}</strong></li> : null}
          </ul>
          <div className="ap-setup-next-box">
            <p><ListChecks aria-hidden />Next step</p>
            <span>{monthly
              ? "Describe the home, then set the monthly rent, deposit and lease terms."
              : bookingMode === "ENTIRE_UNIT"
                ? "Add the bedrooms, beds and bathrooms, then one nightly price for the whole place."
                : bookingMode === "UNITS"
                  ? "Add each unit with its beds, bathroom, price and photos."
                  : "Add each room type with its beds, price and how many you have."}
              {eventHire ? " Event hire details come after that." : ""}</span>
          </div>
          <p className="ap-setup-aside-note"><Lock aria-hidden />{savedCount > 0 ? "Booking style is locked while rooms or units are saved." : "You can change these until rooms are saved."}</p>
        </aside>
        </div>
        <footer className="ap-setup-footer">
          <p className="ap-setup-summary"><span className="ap-setup-summary-mark"><Check aria-hidden /></span><span>{monthly ? "Monthly rental · Entire home" : `Nightly stays · ${labels[bookingMode].label}`}</span></p>
          <nav className="ap-setup-navigation" aria-label="Listing setup navigation">
            <button type="button" className="ap-setup-back" onClick={onPrev} aria-label="Back to basic details"><ChevronLeft aria-hidden />Back</button>
            <button type="button" className="ap-setup-next" onClick={onNext} aria-label="Continue to room and bathroom details">Continue<ArrowRight aria-hidden /></button>
          </nav>
        </footer>
      </div> : null}
    </AddPropertySection>
  );
}
