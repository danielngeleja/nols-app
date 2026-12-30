"use client";

import type { ReactNode } from "react";
import {
  ArrowRight, Ban, Bath, BedDouble, BellRing, CalendarCheck, CalendarRange, CarFront, Check, ClipboardCheck, FileSignature, FileText, ImageIcon, KeyRound, LogOut, MapPin, Moon,
  PawPrint, Pencil, ShieldCheck, Sofa, Users, Wallet,
} from "lucide-react";
import Image from "next/image";
import { longStayDepositLabel } from "@nolsaf/shared";
import { FURNISHING_LABELS } from "@/lib/listingInventory";
import { AddPropertySection } from "./AddPropertySection";
import { LeaseBills, LeaseRoad, longStayTermsComplete, type LongStayTermsDraft } from "./LongStayTermsCard";
import { StepFooter } from "./StepFooter";
import { PropertyVisualizationPreview } from "./PropertyVisualizationPreview";
import { floorName, type FloorUses } from "./floorUses";
import css from "./ReviewStep.module.css";

type StepMeta = {
  index: number;
  title: string;
  completed: boolean;
};

interface ReviewData {
  title: string;
  type: string;
  location: {
    district?: string;
    regionName?: string;
    street?: string;
    city?: string;
  };
  rooms: Array<{
    roomType: string;
    bookingMode?: "ROOM" | "ENTIRE_UNIT";
    unitStyle?: "UNIT";
    floors?: number[];
    bedrooms?: Array<{ name: string; beds: object }>;
    roomImages?: string[];
    maxGuestsPerUnit?: number;
    includedGuests?: number;
    extraGuestFee?: number;
    roomsCount: number;
    pricePerNight: number;
    floorDistribution?: Record<number, number>;
  }>;
  buildingType: string;
  totalFloors: number | "";
  floorUses?: FloorUses;
  currency?: string | null;
  photos: string[];
  description?: string;
  bedrooms?: number | "";
  bathrooms?: number | "";
  maxGuests?: number | "";
  /** Long stay: the monthly terms replace the nightly rates in the review. */
  longStay?: {
    inventory?: React.ReactNode;
    /** Terms of the layout picked in the table */
    terms: LongStayTermsDraft;
    unitLabel?: string;
    /** Lowest rent on the listing: the one its public card shows */
    cardRent: number;
    severalRents: boolean;
    parking: string;
    rules: string[];
    onPreviewLease: () => void;
    onEditTerms: () => void;
  } | null;
}

type ReviewStepBaseProps = {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  goToPreviousStep: () => void;
  submitForReview: () => void | Promise<void>;
  submitDisabled: boolean;
};

type ReviewStepFullProps = ReviewStepBaseProps & {
  stepsMeta: readonly StepMeta[];
  completeEnough: boolean;
  onStepClick?: (stepIndex: number) => void;
  reviewData: ReviewData;
  children?: never;
};

type ReviewStepChildrenProps = ReviewStepBaseProps & {
  children: ReactNode;
  stepsMeta?: never;
  completeEnough?: never;
  onStepClick?: never;
  reviewData?: never;
};

type ReviewStepProps = ReviewStepFullProps | ReviewStepChildrenProps;

const money = (n: number, currency = "TZS") => `${currency} ${Math.round(n).toLocaleString("en-US")}`;

export function ReviewStep(props: ReviewStepProps) {
  const { isVisible, sectionRef, goToPreviousStep, submitForReview, submitDisabled } = props;
  const isChildrenMode = "children" in props;

  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible && (
        <div className="w-full">
          <div className="ap-step-ground">
            {isChildrenMode ? props.children : <ReviewBody {...(props as ReviewStepFullProps)} />}
          </div>
        </div>
      )}

      {isVisible && (
        <StepFooter
          onPrev={goToPreviousStep}
          onNext={submitForReview}
          prevDisabled={false}
          nextDisabled={submitDisabled}
          nextLabel="Submit for review"
        />
      )}
    </AddPropertySection>
  );
}

/** The review step itself is not something to complete, so it is not counted. */
const REVIEW_STEP = 7;
const isWebPhoto = (src: unknown): src is string => typeof src === "string" && /^https?:\/\//i.test(src);

function Photo({ src, sizes }: { src: string; sizes: string }) {
  return isWebPhoto(src)
    ? <Image src={src} alt="" fill sizes={sizes} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={src} alt="" />;
}

function Section({ no, title, sub, done, todo, children }: { no: number; title: string; sub: string; done?: ReactNode; todo?: string | null; children: ReactNode }) {
  return (
    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">{no}</span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{title}</h3>
          <p className="ap-card-sub">{sub}</p>
        </div>
        {todo ? <span className="ap-card-tag is-todo">{todo}</span> : done ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{done}</span> : null}
      </header>
      {children}
    </section>
  );
}

function ReviewBody({ stepsMeta, completeEnough, onStepClick, reviewData }: ReviewStepFullProps) {
  const currency = reviewData.currency || "TZS";
  const steps = stepsMeta.filter((s) => s.index !== REVIEW_STEP);
  const left = steps.filter((s) => !s.completed).length;
  const rooms = reviewData.rooms || [];
  // Separate units are whole places with a count; the entire place is exactly one.
  const whole = rooms.some((room) => room.bookingMode === "ENTIRE_UNIT");
  const ls = reviewData.longStay ?? null;
  const place = [reviewData.location.street, reviewData.location.city, reviewData.location.district, reviewData.location.regionName]
    .map((p) => (p || "").trim())
    .filter(Boolean)
    .filter((p, i, all) => all.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i)
    .join(", ");
  const prices = rooms.map((r) => Number(r.pricePerNight) || 0).filter((n) => n > 0);
  const price = ls ? ls.cardRent : prices.length ? Math.min(...prices) : 0;
  const from = ls ? ls.severalRents : new Set(prices).size > 1;
  const stats = [
    { Icon: BedDouble, value: Number(reviewData.bedrooms) || rooms.reduce((sum, r) => sum + (Number(r.roomsCount) || 0), 0), label: "bedrooms" },
    { Icon: Bath, value: Number(reviewData.bathrooms) || 0, label: "bathrooms" },
    { Icon: Users, value: Number(reviewData.maxGuests) || 0, label: ls ? "people" : "guests" },
  ].filter((s) => s.value > 0);
  const [cover, ...others] = reviewData.photos;
  const strip = others.slice(0, 4);
  const isMulti = reviewData.buildingType === "multi_storey" && Number(reviewData.totalFloors) >= 2;
  // Whole units have no floors to draw, so they get no building section.
  const building = rooms.length > 0 && !whole;

  return (
    <>
      <Section no={1} title="Your listing" sub={`As ${ls ? "tenants" : "guests"} will see it.`} done="Ready to submit"
        todo={left ? `${left} ${left === 1 ? "step" : "steps"} left` : completeEnough ? null : "Not ready"}>
        <div className={css.top}>
          <article className={css.listing}>
            <div className={css.photos}>
              <div className={css.cover}>{cover ? <Photo src={cover} sizes="(min-width: 1024px) 560px, 100vw" /> : <span><ImageIcon aria-hidden />No cover photo yet</span>}</div>
              {strip.length ? (
                <ul aria-label={`${reviewData.photos.length} photos`}>
                  {strip.map((src, i) => {
                    const more = i === 3 ? others.length - 4 : 0;
                    return <li key={`${src.slice(-24)}-${i}`}><Photo src={src} sizes="140px" />{more > 0 ? <b>+{more}</b> : null}</li>;
                  })}
                </ul>
              ) : null}
            </div>
            <div className={css.about}>
              {reviewData.type ? <span className={css.kind}>{reviewData.type}</span> : null}
              <h4>{reviewData.title || "Your property name"}</h4>
              <p className={css.where}><MapPin aria-hidden />{place || "Location not set"}</p>
              {stats.length ? <ul className={css.stats}>{stats.map(({ Icon, value, label }) => <li key={label}><Icon aria-hidden /><strong>{value}</strong><small>{label}</small></li>)}</ul> : null}
              {reviewData.description ? <p className={css.words}>{reviewData.description}</p> : null}
              <p className={css.price}>
                {price > 0 ? <>{from ? <small>From</small> : null}<strong>{money(price, ls ? ls.terms.currency : currency)}</strong><small>{ls ? `a month, ${ls.terms.minTermMonths} months or more` : "a night"}</small></> : <small data-need>{ls ? "No monthly rent yet" : "No rates yet"}</small>}
              </p>
            </div>
          </article>

          <aside className={css.side}>
            <p><strong>{steps.length - left}</strong> of {steps.length} steps ready</p>
            <ol>
              {steps.map((s) => (
                <li key={s.index} data-done={s.completed || undefined}>
                  <span aria-hidden>{s.completed ? <Check /> : null}</span><b>{s.title}</b>
                  {onStepClick ? <button type="button" onClick={() => onStepClick(s.index)} aria-label={`${s.completed ? "Edit" : "Fix"} ${s.title}`}>{s.completed ? "Edit" : "Fix"}<ArrowRight aria-hidden /></button> : null}
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </Section>

      {ls ? <MonthlyReview ls={ls} /> : <NightlyRooms rooms={rooms} whole={whole} floors={isMulti} currency={currency} onAdd={onStepClick ? () => onStepClick(2) : undefined} />}

      {building ? (
        <Section no={3} title="Building" sub={isMulti ? "Rooms and uses on every floor, top floor first." : "How the rooms are laid out."} done={isMulti ? `${Number(reviewData.totalFloors)} floors` : "One floor"}>
          <div className="ap-card-body">
            <PropertyVisualizationPreview
              showHeader={false}
              title={reviewData.title}
              buildingType={reviewData.buildingType}
              totalFloors={reviewData.totalFloors}
              floorUses={reviewData.floorUses}
              rooms={rooms.map((r) => ({ roomType: r.roomType, roomsCount: r.roomsCount, floorDistribution: r.floorDistribution }))}
            />
          </div>
        </Section>
      ) : null}

      <AfterSubmit no={building ? 4 : 3} onPreviewLease={ls?.onPreviewLease} />
    </>
  );
}

/** Nightly: what guests can book and at what rate, in the same table the monthly rents use. */
function NightlyRooms({ rooms, whole, floors, currency, onAdd }: { rooms: ReviewData["rooms"]; whole: boolean; floors: boolean; currency: string; onAdd?: () => void }) {
  const count = rooms.reduce((sum, r) => sum + (Number(r.roomsCount) || 0), 0);
  const night = rooms.reduce((sum, r) => sum + (Number(r.pricePerNight) || 0) * (Number(r.roomsCount) || 0), 0);
  const one = whole ? "unit" : "room";
  const counted = `${count} ${count === 1 ? one : `${one}s`}`;
  return (
    <Section no={2} title={whole ? "Units and rates" : "Rooms and rates"} sub="What guests can book, and the rate." done={counted} todo={rooms.length ? null : "None yet"}>
      {rooms.length ? <div className="ap-rental-card ap-rent">
        <div className="ap-rent-row is-head" aria-hidden><span>{whole ? "Unit" : "Room type"}</span><span>{whole ? "Units" : "Rooms"}</span><span>Rate, one {one}</span><span>All, one night</span></div>
        <ul>
          {rooms.map((r, i) => {
            const photo = r.roomImages?.find(isWebPhoto), rate = Number(r.pricePerNight) || 0, units = Number(r.roomsCount) || 0;
            const placed = Object.entries(r.floorDistribution || {}).filter(([, n]) => Number(n) > 0).map(([floor, n]) => `${floorName(Number(floor))}: ${n}`).join(", ");
            const about = [
              r.bookingMode === "ENTIRE_UNIT" && r.bedrooms?.length ? `${r.bedrooms.length} ${r.bedrooms.length === 1 ? "bedroom" : "bedrooms"}` : null,
              r.maxGuestsPerUnit ? `Sleeps ${r.maxGuestsPerUnit}` : null,
              Number(r.extraGuestFee) > 0 ? `${r.includedGuests} in the rate, then ${money(Number(r.extraGuestFee), currency)} a guest` : null,
              floors ? placed || (Number(r.floors?.length) > 1 ? "Whole building" : "Not placed on a floor") : null,
            ].filter(Boolean).join(" · ");
            return (
              <li key={i} className="ap-rent-row">
                <div className="ap-rent-id">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <span className="ap-rent-thumb" aria-hidden>{photo ? <img src={photo} alt="" loading="lazy" /> : <BedDouble />}</span>
                  <span className="ap-rent-name"><strong>{r.bookingMode === "ENTIRE_UNIT" && r.unitStyle !== "UNIT" ? `Entire ${r.roomType}` : r.roomType}</strong><small>{about}</small></span>
                </div>
                <div className="ap-rent-cell"><span className="ap-rent-label">{whole ? "Units" : "Rooms"}</span><strong className="ap-rent-fixed">{units}</strong></div>
                <div className="ap-rent-cell"><span className="ap-rent-label">Rate, one {one}</span><strong className="ap-rent-fixed">{rate ? money(rate, currency) : "Not set"}</strong></div>
                <div className="ap-rent-cell ap-rent-sum"><span className="ap-rent-label">All, one night</span><strong data-missing={!rate || undefined}>{rate ? money(rate * units, currency) : "Rate needed"}</strong></div>
              </li>
            );
          })}
        </ul>
        <div className="ap-rent-total"><p><strong>{counted}</strong><small>When every {one} is booked, before fees</small></p><b>{money(night, currency)}<small>a night</small></b></div>
      </div> : <p className={css.none}>{onAdd ? <button type="button" className="ap-btn" onClick={onAdd}><BedDouble className="h-4 w-4" aria-hidden />Add rooms and rates</button> : "Nothing saved yet"}</p>}
    </Section>
  );
}

/** Long stay: the rents, when the money moves, and what the lease says for the layout picked in the table. */
function MonthlyReview({ ls }: { ls: NonNullable<ReviewData["longStay"]> }) {
  const t = ls.terms;
  const rent = Number(t.monthlyRent) || 0;
  const discounts = [Number(t.discounts.m6) ? `${t.discounts.m6}% off for 6+ months` : null, Number(t.discounts.m12) ? `${t.discounts.m12}% off for 12+ months` : null].filter(Boolean).join(" · ");
  const facts: Array<{ Icon: typeof Check; label: string; value: string | null; no?: boolean }> = [
    { Icon: CalendarRange, label: "Lease", value: t.maxTermMonths ? `${t.minTermMonths} to ${t.maxTermMonths} months` : `${t.minTermMonths} months or more` },
    { Icon: CalendarCheck, label: "Available from", value: t.availableFrom ? new Date(`${t.availableFrom}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null },
    { Icon: Wallet, label: "Paid up front", value: `${t.upfrontMonths} ${t.upfrontMonths === 1 ? "month" : "months"}` },
    { Icon: ShieldCheck, label: "Deposit, held by you", value: t.securityDepositMonths == null ? null : t.securityDepositCustom ? money(Number(t.securityDepositAmount) || 0, t.currency) : t.securityDepositMonths ? longStayDepositLabel(t.securityDepositMonths) : "None" },
    { Icon: LogOut, label: "Notice to leave", value: t.noticePeriodDays == null ? null : `${t.noticePeriodDays} days` },
    { Icon: Sofa, label: "Furnishing", value: t.furnished ? FURNISHING_LABELS[t.furnished] : null },
    { Icon: Users, label: "People in one home", value: Number(t.maxOccupants) ? `Up to ${t.maxOccupants}` : null },
    { Icon: CarFront, label: "Parking", value: ls.parking },
    { Icon: PawPrint, label: "Pets", value: t.petsAllowed == null ? null : t.petsAllowed ? "Allowed" : "Not allowed", no: t.petsAllowed === false },
  ];

  return (
    <Section no={2} title="Rent and terms" sub="What the tenant pays and agrees to." done="Complete" todo={longStayTermsComplete(t) ? null : "Not finished"}>
      {ls.inventory}
      <div className={css.terms}>
        <div className={css.one}>
          <p><span>{ls.unitLabel ? `One ${ls.unitLabel}` : "The whole home"}</span><strong>{rent ? money(rent, t.currency) : "Rent not set"}</strong>{rent ? <small>a month{discounts ? ` · ${discounts}` : ""}</small> : null}</p>
          <div className="ap-lease-actions">
            <button type="button" onClick={ls.onPreviewLease} className="ap-btn"><FileText className="h-4 w-4" aria-hidden />Read the lease</button>
            <button type="button" onClick={ls.onEditTerms} className="ap-btn"><Pencil className="h-4 w-4" aria-hidden />Edit terms</button>
          </div>
        </div>
        {rent ? <div className={`ap-rental-card ap-terms ${css.road}`}><LeaseRoad value={t} /></div> : null}
        <dl className={css.facts}>
          {facts.map(({ Icon, label, value, no }) => <div key={label} data-no={no || undefined}><Icon aria-hidden /><dt>{label}</dt><dd data-need={value === null || undefined}>{value ?? "Not chosen"}</dd></div>)}
        </dl>
        <div className={css.lines}>
          <LeaseBills value={t} />
          {ls.rules.length ? (
            <div className={css.rules}>
              <span>Living rules</span>
              <ul>
                {ls.rules.map((rule) => {
                  const no = /^No /.test(rule), Icon = no ? Ban : /^Quiet hours/.test(rule) ? Moon : Check;
                  return <li key={rule} data-no={no || undefined}><Icon aria-hidden />{rule}</li>;
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/** What happens once the listing is sent, in order. */
function AfterSubmit({ no, onPreviewLease }: { no: number; onPreviewLease?: () => void }) {
  const steps: Array<{ Icon: typeof Check; title: string; text: string; lease?: boolean }> = onPreviewLease ? [
    { Icon: ClipboardCheck, title: "NoLSAF checks it", text: "A Sales Partner visits the home. It goes live once it passes." },
    { Icon: CalendarCheck, title: "A tenant reserves", text: "You confirm or decline within 24 hours in Long stays." },
    { Icon: FileSignature, title: "You both sign the lease", text: "Each of you reads and accepts the exact text.", lease: true },
    { Icon: Wallet, title: "First month is paid", text: "By card through NoLSAF, within 48 hours." },
    { Icon: KeyRound, title: "Move-in day", text: "You walk through, get the balance and hand over the keys. NoLSAF then pays you month 1, less commission." },
  ] : [
    { Icon: ClipboardCheck, title: "NoLSAF checks it", text: "Our team reviews every listing before it goes live." },
    { Icon: BellRing, title: "You hear from us", text: "We tell you when the review is complete." },
    { Icon: CalendarCheck, title: "Guests can book", text: "Once it is approved, your listing is live." },
  ];
  return (
    <Section no={no} title="After you submit" sub={onPreviewLease ? "From review to the tenant moving in." : "From review to the first booking."}>
      <ol className={css.after}>
        {steps.map(({ Icon, title, text, lease }) => (
          <li key={title}>
            <span aria-hidden><Icon /></span>
            <div><b>{title}</b><p>{text}</p>{lease ? <button type="button" onClick={onPreviewLease}>Read it now</button> : null}</div>
          </li>
        ))}
      </ol>
    </Section>
  );
}
