"use client";

import { useRef, type ReactNode } from "react";
import { ArrowRight, Bath, BedDouble, Check, Cigarette, CigaretteOff, FileText, Gauge, Home, Minus, MoonStar, PawPrint, Plus, Tag, UserCheck, Users, UserX, X, Zap, ZapOff } from "lucide-react";
import { leaseRulesPayload, livingRuleLines } from "@/components/longStay/LeasePreviewDialog";
import { electricityEstimate, electricityHeadline, readElectricityRule, type ElectricityMode, type ElectricityRule } from "@/lib/electricityRule";
import { AddPropertySection } from "./AddPropertySection";
import { AskRow, Choices, Columns } from "./ServicesStep";
import { StepFooter } from "./StepFooter";
import row from "./ServicesStep.module.css";
import css from "./TotalsStep.module.css";

type Icon = typeof Zap;
type NumSetter = (v: number | "") => void;
const digits = (text: string, most = 4) => text.replace(/[^0-9]/g, "").slice(0, most);

/** Less, the number, more. The number can also be typed. */
function Counter({ id, label, value, min = 0, max = 9999, unit, onChange }: { id: string; label: string; value: number | ""; min?: number; max?: number; unit?: string; onChange: NumSetter }) {
  const now = Number(value) || 0;
  return (
    <div className={css.counter} data-set={now > 0 || undefined}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={now <= min} onClick={() => onChange(Math.max(min, now - 1))}><Minus aria-hidden /></button>
      <input id={id} data-field-focus="" type="text" inputMode="numeric" aria-label={`Number of ${label}`} value={value === "" ? "" : String(value)} placeholder="0"
        onFocus={(e) => e.target.select()} onChange={(e) => { const raw = digits(e.target.value); onChange(raw === "" ? "" : Math.min(max, Number(raw))); }} />
      {unit ? <span>{unit}</span> : null}
      <button type="button" aria-label={`More ${label}`} disabled={now >= max} onClick={() => onChange(Math.min(max, now + 1))}><Plus aria-hidden /></button>
    </div>
  );
}

function Figure({ Icon, name, note, children }: { Icon: Icon; name: string; note: string; children: ReactNode }) {
  return (
    <div className={css.figure}>
      <span className={css.round} aria-hidden><Icon /></span>
      <div><h4>{name}</h4><div className={css.amount}>{children}</div><p>{note}</p></div>
    </div>
  );
}

const TIMES: string[] = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** From one time to another, as one joined box */
function TimeRange({ name, from, to, onFrom, onTo }: { name: string; from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  const pick = (value: string, empty: string, onChange: (v: string) => void) => (
    <select data-field-focus="" aria-label={`${name}, ${empty.toLowerCase()}`} data-set={value || undefined} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {(value && !TIMES.includes(value) ? [...TIMES, value].sort() : TIMES).map((time) => <option key={time} value={time}>{time}</option>)}
    </select>
  );
  return <div className={css.range}>{pick(from, "From", onFrom)}<ArrowRight aria-hidden />{pick(to, "Until", onTo)}</div>;
}

/** The night from noon to noon, with the quiet part filled in */
function NightBar({ from, to }: { from: string; to: string }) {
  const at = (time: string) => { const [h, m] = time.split(":").map(Number); return (((h + (m || 0) / 60 + 12) % 24) / 24) * 100; };
  const start = at(from), end = at(to);
  const parts = start === end ? [] : start < end ? [[start, end]] : [[start, 100], [0, end]];
  return (
    <div className={css.night} aria-hidden>
      <div>{parts.map(([a, b]) => <i key={a} style={{ left: `${a}%`, width: `${b - a}%` }} />)}</div>
      <p><span>12:00</span><span>18:00</span><span>00:00</span><span>06:00</span><span>12:00</span></p>
    </div>
  );
}

/** Nightly stays: who pays for electricity, and what the guest is told before paying. */
function Electricity({ rule, onChange }: { rule: ElectricityRule; onChange: (next: ElectricityRule) => void }) {
  const set = (patch: Partial<ElectricityRule>) => onChange({ ...rule, ...patch });
  const paying = rule.mode !== "INCLUDED", estimate = electricityEstimate(rule);
  return (
    <div className={row.split} data-line>
      <div>
        <AskRow name="Who pays for electricity">
          <Choices<ElectricityMode> label="Who pays for electricity" value={rule.mode} onChange={(mode) => set({ mode, ...(mode === "LIMITED" && !rule.freeUnitsPerDay ? { freeUnitsPerDay: 10 } : {}) })}
            options={[{ v: "INCLUDED", label: "In the price", Icon: Zap }, { v: "LIMITED", label: "Up to a limit", Icon: Gauge }, { v: "GUEST_PAYS", label: "Guest buys LUKU", Icon: ZapOff }]} />
        </AskRow>
        {paying ? <div className={css.extra} data-two={rule.mode === "LIMITED" || undefined}>
        {rule.mode === "LIMITED" ? (
          <AskRow name="Free units a day" note="Included in the price"><Counter id="free-units" label="free units" min={1} max={1000} value={rule.freeUnitsPerDay ?? ""} onChange={(v) => set({ freeUnitsPerDay: Number(v) || null })} /></AskRow>
        ) : null}
          <AskRow name={rule.mode === "LIMITED" ? "Usual top-up a day" : "Usual cost a day"} note="Optional">
            <label className={css.money}><span>TZS</span><input data-field-focus="" inputMode="numeric" aria-label="Usual cost a day in shillings" placeholder="3,000" value={rule.perDayTzs ? rule.perDayTzs.toLocaleString("en-US") : ""} onChange={(e) => set({ perDayTzs: Number(digits(e.target.value, 7)) || null })} /></label>
          </AskRow>
        </div> : null}
      </div>
      <div className={css.told}>
        <h4>Guests read</h4>
        <p data-pays={paying || undefined}>{paying ? <ZapOff aria-hidden /> : <Zap aria-hidden />}<b>{electricityHeadline(rule)}</b></p>
        {estimate ? <p><Tag aria-hidden />{estimate}</p> : null}
        {paying ? <p><Check aria-hidden />They tick that they saw it before paying</p> : null}
      </div>
    </div>
  );
}

/** What a good description says. Each ticks itself once the text mentions it. */
const PROMPTS = [
  { key: "where", label: "Where it is", test: /\b(located|location|near|close to|minutes?|km|walk|street|road|area|town|city|beach|centre|center)\b/i },
  { key: "special", label: "What stands out", test: /\b(view|views|garden|pool|rooftop|terrace|balcony|quiet|spacious|modern|cosy|cozy|unique|special|best)\b/i },
  { key: "nearby", label: "What is nearby", test: /\b(restaurant|shop|shops|mall|market|airport|bus|park|museum|attraction|attractions|hospital|pharmacy|school|nearby)\b/i },
  { key: "suits", label: "Who it suits", test: /\b(famil(y|ies)|business|couples?|travell?ers?|groups?|students?|workers?|professionals?|kids|children)\b/i },
] as const;

/** The clauses every lease already carries, so owners do not repeat them. */
const LEASE_BASICS = ["No subletting or nightly letting", "Visits with 24 hours notice", "Repairs are shared out", "No changes without your OK", "Only for living in", "Respect for neighbours"];

export function TotalsStep({
  isVisible,
  sectionRef,
  totalBedrooms,
  totalBathrooms,
  setTotalBathrooms,
  maxGuests,
  setMaxGuests,
  declaredInventoryGuests,
  privateBathrooms = 0,
  area = "",
  nearby = [],
  desc,
  setDesc,
  acceptGroupBooking,
  setAcceptGroupBooking,
  houseRules,
  setHouseRules,
  goToPreviousStep,
  goToNextStep,
  currentStep,
  monthly = false,
  onPreviewLease,
}: {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  totalBedrooms: number | "";
  totalBathrooms: number | "";
  setTotalBathrooms: NumSetter;
  maxGuests: number | "";
  setMaxGuests: NumSetter;
  declaredInventoryGuests: number | null;
  /** Private bathrooms the saved rooms already declare */
  privateBathrooms?: number;
  /** "Mburahati, Ubungo", and the names of the saved nearby places: for the description starters */
  area?: string;
  nearby?: string[];
  desc: string;
  setDesc: (v: string) => void;
  acceptGroupBooking: boolean;
  setAcceptGroupBooking: (v: boolean) => void;
  houseRules: {
    checkInFrom: string;
    checkInTo: string;
    checkOutFrom: string;
    checkOutTo: string;
    petsAllowed: boolean | null;
    petsNote: string;
    smokingNotAllowed: boolean | null;
    other: string;
    smokingPolicy?: "" | "outside" | "none" | "allowed";
    overnightGuests?: "" | "allowed" | "limited" | "none";
    overnightNights?: number;
    quietFrom?: string;
    quietTo?: string;
    electricity?: ElectricityRule;
  };
  setHouseRules: (updater: (prev: any) => any) => void;
  goToPreviousStep: () => void;
  goToNextStep: () => void;
  currentStep: number;
  /** Long stay: a few living rules here; the full rules are in the lease. */
  monthly?: boolean;
  onPreviewLease?: () => void;
}) {
  const baths = Number(totalBathrooms) || 0;
  const guests = declaredInventoryGuests ?? (Number(maxGuests) || 0);
  const people = monthly ? "tenants" : "guests";
  const box = useRef<HTMLTextAreaElement>(null);

  // Starters use only what is already known; the rest is left open for the owner to finish.
  const starters: Record<(typeof PROMPTS)[number]["key"], string> = {
    where: area ? `Located in ${area}.` : "Located in ",
    special: "It stands out for its ",
    nearby: nearby.length ? `Nearby: ${new Intl.ListFormat("en-GB").format(nearby.slice(0, 3))}.` : "Nearby you will find ",
    suits: "It suits ",
  };
  // An opened sentence that nobody has finished says nothing yet.
  const open = Object.values(starters).find((text) => !text.endsWith(".") && desc.trimEnd().endsWith(text.trim()));
  const said = open ? desc.trimEnd().slice(0, -open.trim().length) : desc;
  const length = said.trim().length;
  const level = length >= 300 ? 3 : length >= 80 ? 2 : length > 0 ? 1 : 0;
  const levelWord = ["Not started", "Too short", "Good", "Great"][level];
  const begin = (text: string) => {
    const next = desc.trim() ? `${desc.trimEnd()} ${text}` : text;
    setDesc(next);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(next.length, next.length); });
  };

  const setRule = (patch: Record<string, unknown>) => setHouseRules((prev: any) => ({ ...prev, ...patch }));
  const rulesSet = [houseRules.checkInFrom || houseRules.checkInTo, houseRules.checkOutFrom || houseRules.checkOutTo, houseRules.petsAllowed !== null, houseRules.smokingNotAllowed !== null, houseRules.other.trim()].filter(Boolean).length;
  const living = [houseRules.smokingPolicy, houseRules.overnightGuests].filter(Boolean).length;
  const nights = houseRules.overnightNights || 7;
  const leaseLines = monthly ? livingRuleLines(leaseRulesPayload(houseRules)) : [];

  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible && (
        <div className="w-full">
          <div className="ap-step-ground">
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">1</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Capacity</h3>
                  <p className="ap-card-sub">What the whole property holds.</p>
                </div>
                {baths > 0 && guests > 0 ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />Set</span> : <span className="ap-card-tag is-todo">{baths > 0 ? `Add the ${people}` : "Add the bathrooms"}</span>}
              </header>
              <div className={css.figures}>
                <Figure Icon={BedDouble} name="Bedrooms" note="Counted from your rooms"><b>{Number(totalBedrooms) || 0}</b></Figure>
                <Figure Icon={Bath} name="Bathrooms" note={privateBathrooms > baths ? `${privateBathrooms} private in your rooms, plus any shared` : "Private and shared together"}>
                  <Counter id="total-bathrooms" label="bathrooms" value={totalBathrooms} onChange={setTotalBathrooms} />
                  {privateBathrooms > baths ? <button type="button" className={css.use} onClick={() => setTotalBathrooms(privateBathrooms)}>Use {privateBathrooms}</button> : null}
                </Figure>
                <Figure Icon={Users} name={monthly ? "Most people" : "Most guests"} note={declaredInventoryGuests !== null ? "Added up from your rooms" : "Everyone who can sleep here at once"}>
                  {declaredInventoryGuests !== null ? <b>{declaredInventoryGuests}</b> : <Counter id="max-guests" label={people} min={1} value={maxGuests} onChange={setMaxGuests} />}
                </Figure>
              </div>
            </section>

            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">2</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Description</h3>
                  <p className="ap-card-sub">The first thing {people} read after the photos.</p>
                </div>
                <span className={`ap-card-tag${level >= 2 ? "" : " is-todo"}`}>{level >= 2 ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}{levelWord}</span>
              </header>
              <div className={css.write}>
                <div className={css.paper}>
                  <textarea ref={box} id="property-description" data-field-focus="" aria-label="Property description" value={desc} onChange={(e) => setDesc(e.target.value)}
                    placeholder={monthly ? "e.g. A quiet two bedroom home five minutes from the main road, with its own water tank and a guard at night. Close to shops and the bus stand." : "e.g. A calm guest house five minutes from the beach, with a rooftop terrace and garden. Close to shops and the bus stand."} />
                  <div className={css.meter} data-level={level}>
                    <span aria-hidden><i style={{ width: `${Math.min(100, (length / 300) * 100)}%` }} /></span>
                    <b>{levelWord}</b>
                    <small>{length < 80 ? `${80 - length} more letters` : length < 300 ? `${300 - length} more to make it great` : null}</small>
                  </div>
                </div>
                <ol className={css.stops} aria-label="A good description says">
                  {PROMPTS.map((prompt) => {
                    const done = prompt.test.test(said);
                    return (
                      <li key={prompt.key} data-done={done || undefined}>
                        <span aria-hidden>{done ? <Check /> : null}</span>
                        <b>{prompt.label}</b>
                        {done ? <small>Said</small> : <button type="button" aria-label={`Write: ${prompt.label}`} onClick={() => begin(starters[prompt.key])}><Plus aria-hidden />Write it</button>}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </section>

            {monthly ? (
              <section className="ap-card">
                <header className="ap-card-head">
                  <span className="ap-card-head-no">3</span>
                  <div className="ap-card-head-copy">
                    <h3 className="ap-card-title">Living rules</h3>
                    <p className="ap-card-sub">Your answers go into the lease.</p>
                  </div>
                  {living === 2 ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />Set</span> : <span className="ap-card-tag is-todo">{2 - living} to answer</span>}
                </header>
                <div className={row.rows}>
                  <div className={row.split}>
                    <div>
                      <AskRow name="Smoking">
                        <Choices label="Smoking" value={houseRules.smokingPolicy || ""} onChange={(v) => setRule({ smokingPolicy: v, smokingNotAllowed: v !== "allowed" })}
                          options={[{ v: "outside", label: "Outside only", Icon: Home }, { v: "none", label: "Not at all", Icon: CigaretteOff, no: true }, { v: "allowed", label: "Allowed", Icon: Cigarette }]} />
                      </AskRow>
                      <AskRow name="Overnight visitors">
                        <Choices label="Overnight visitors" value={houseRules.overnightGuests || ""} onChange={(v) => setRule({ overnightGuests: v })}
                          options={[{ v: "allowed", label: "Welcome", Icon: UserCheck }, { v: "limited", label: "Some nights", Icon: MoonStar }, { v: "none", label: "Not allowed", Icon: UserX, no: true }]} />
                        {houseRules.overnightGuests === "limited" ? <div className={css.nights}>Up to<Counter id="visitor-nights" label="nights" min={1} max={30} value={nights} onChange={(v) => setRule({ overnightNights: Number(v) || 1 })} />nights a month</div> : null}
                      </AskRow>
                      <AskRow name="Quiet hours" note="Optional">
                        <div className={css.quiet}>
                          <TimeRange name="Quiet hours" from={String(houseRules.quietFrom || "")} to={String(houseRules.quietTo || "")} onFrom={(quietFrom) => setRule({ quietFrom })} onTo={(quietTo) => setRule({ quietTo })} />
                          {houseRules.quietFrom || houseRules.quietTo
                            ? <button type="button" className={css.use} onClick={() => setRule({ quietFrom: "", quietTo: "" })}><X aria-hidden />Clear</button>
                            : <button type="button" className={css.use} onClick={() => setRule({ quietFrom: "22:00", quietTo: "06:00" })}>22:00 to 06:00</button>}
                        </div>
                        {houseRules.quietFrom && houseRules.quietTo ? <NightBar from={houseRules.quietFrom} to={houseRules.quietTo} /> : null}
                      </AskRow>
                      <AskRow name="Anything else" note="Optional">
                        <input className={css.line} data-field-focus="" aria-label="Another rule, in your words" value={houseRules.other} maxLength={300} onChange={(e) => setRule({ other: e.target.value })} placeholder="e.g. The gate closes at 22:00" />
                      </AskRow>
                    </div>
                    <div className={css.lease}>
                      <div><h4><FileText aria-hidden />What goes in the lease</h4>{onPreviewLease ? <button type="button" className={css.use} onClick={onPreviewLease}>Read it all</button> : null}</div>
                      <ul aria-live="polite">
                        {leaseLines.length ? leaseLines.map((line) => <li key={line}><Check aria-hidden />{line}</li>) : <li data-empty>Your answers appear here.</li>}
                      </ul>
                      <h5>Already in every lease</h5>
                      <ul className={css.basics}>{LEASE_BASICS.map((item) => <li key={item}><Check aria-hidden />{item}</li>)}</ul>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section className="ap-card">
                <header className="ap-card-head">
                  <span className="ap-card-head-no">3</span>
                  <div className="ap-card-head-copy">
                    <h3 className="ap-card-title">House rules</h3>
                    <p className="ap-card-sub">Guests see them before they book.</p>
                  </div>
                  {rulesSet > 0 ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{rulesSet} of 5 set</span> : <span className="ap-card-tag is-todo">Optional</span>}
                </header>
                <div className={row.rows}>
                  <Columns count={4}>
                    <AskRow name="Check-in"><TimeRange name="Check-in" from={houseRules.checkInFrom} to={houseRules.checkInTo} onFrom={(checkInFrom) => setRule({ checkInFrom })} onTo={(checkInTo) => setRule({ checkInTo })} /></AskRow>
                    <AskRow name="Check-out"><TimeRange name="Check-out" from={houseRules.checkOutFrom} to={houseRules.checkOutTo} onFrom={(checkOutFrom) => setRule({ checkOutFrom })} onTo={(checkOutTo) => setRule({ checkOutTo })} /></AskRow>
                    <AskRow name="Pets">
                      <Choices label="Pets" value={houseRules.petsAllowed === null ? "" : houseRules.petsAllowed ? "yes" : "no"} onChange={(v) => setRule({ petsAllowed: v === "yes" })} options={[{ v: "yes", label: "Allowed", Icon: PawPrint }, { v: "no", label: "No pets", Icon: X, no: true }]} />
                      {houseRules.petsAllowed ? <input className={css.line} data-gap data-field-focus="" aria-label="Conditions for pets, optional" value={houseRules.petsNote} maxLength={200} onChange={(e) => setRule({ petsNote: e.target.value })} placeholder="e.g. Small pets only" /> : null}
                    </AskRow>
                    <AskRow name="Smoking">
                      <Choices label="Smoking" value={houseRules.smokingNotAllowed === null ? "" : houseRules.smokingNotAllowed ? "no" : "yes"} onChange={(v) => setRule({ smokingNotAllowed: v === "no" })} options={[{ v: "yes", label: "Allowed", Icon: Cigarette }, { v: "no", label: "No", Icon: CigaretteOff, no: true }]} />
                    </AskRow>
                  </Columns>
                  <Electricity rule={readElectricityRule(houseRules.electricity)} onChange={(electricity) => setRule({ electricity })} />
                  <AskRow name="Other rules" note="Optional">
                    <input className={css.line} data-field-focus="" aria-label="Other rules, in your words" value={houseRules.other} onChange={(e) => setRule({ other: e.target.value })} placeholder="e.g. Quiet hours after 22:00, no outside visitors" />
                  </AskRow>
                </div>
              </section>
            )}

            {monthly ? null : <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">4</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Group bookings</h3>
                  <p className="ap-card-sub">Let one guest book several rooms for a group.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={acceptGroupBooking}
                  aria-label="Accept group bookings"
                  onClick={() => setAcceptGroupBooking(!acceptGroupBooking)}
                  className={`ap-switch${acceptGroupBooking ? " is-on" : ""}`}
                >
                  <span className="ap-switch-text">{acceptGroupBooking ? "On" : "Off"}</span>
                  <span className="ap-switch-track" aria-hidden>
                    <span className="ap-switch-knob" />
                  </span>
                </button>
              </header>
              <div className="ap-card-body">
                {acceptGroupBooking ? (
                  <ul className="ap-points">
                    <li><BedDouble className="h-4 w-4" aria-hidden />Several rooms in one booking</li>
                    <li><Users className="h-4 w-4" aria-hidden />Weddings, teams, tours and families</li>
                    <li><Tag className="h-4 w-4" aria-hidden />Shown as a Group stay in search</li>
                  </ul>
                ) : (
                  <p className="ap-points-off">Turn on to welcome weddings, teams, tours and families who need several rooms at once.</p>
                )}
              </div>
            </section>}
          </div>
        </div>
      )}

      {isVisible && <StepFooter onPrev={goToPreviousStep} onNext={goToNextStep} prevDisabled={currentStep <= 0} nextDisabled={currentStep >= 6} />}
    </AddPropertySection>
  );
}
