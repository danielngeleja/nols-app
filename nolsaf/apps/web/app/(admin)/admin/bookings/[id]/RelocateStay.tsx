"use client";

import { useRef, useState } from "react";
import {
  MapPin,
  Hotel,
  UserRound,
  ChevronDown,
  Search,
  Check,
  CheckCheck,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  X,
  RotateCcw,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import css from "./relocate.module.css";

import ReplacementRooms, { type Option } from "./ReplacementRooms";
type Results = {
  options: Option[];
  more: boolean;
  paid: number;
  rooms: number;
  fromId: number;
  invoiceId: number;
  version: string;
};
type RecordOfMove = {
  createdAt: string;
  actorId: number;
  beforeJson: { title: string };
  afterJson: { title: string; reason: string };
};
type SavedOffer = {
  distanceKm?: string | null;
  id: number;
  title: string;
  roomCode: string | null;
  guests: number;
  children: number;
  listTotal: string;
  ownerNet: string;
  status: string;
  owner: { name: string; phone: string; email?: string };
  ownerNote?: string;
  guestNote?: string;
};
type Case = {
  id: number;
  revision: number;
  status: string;
  active: boolean | null;
  reason: string;
  resolution?: string;
  paid: string;
  fromTitle: string;
  createdAt: string;
  openedBy: number;
  offers: SavedOffer[];
  unjustifiedCount: number;
  refusal?: { finding: string; reviewNote?: string };
  settlement?: {
    difference: string;
    agreedTotal: string;
    estimatedOwnerNet: string;
    guestDue: string;
    compensation: string;
    recovery: string;
    reconciledAt?: string;
    reconciliationNote?: string;
  };
};
const words = (s: string) => s.toLowerCase().replaceAll("_", " ");
type Send = (input: Record<string, unknown>, row?: Case) => Promise<void>;
function FollowUp({ row, send, busy }: { row: Case; send: Send; busy: boolean }) {
  const [finding, setFinding] = useState("");
  const [review, setReview] = useState("");
  const [comp, setComp] = useState("0");
  const [recovery, setRecovery] = useState("0");
  const [reference, setReference] = useState("");
  const s = row.settlement;
  return (
    <>
      {row.refusal && (
        <details>
          <summary>
            Owner refusal · {words(row.refusal.finding)} · {row.unjustifiedCount} confirmed unjustified across this
            owner’s properties
          </summary>
          <p>{row.reason}</p>
          {row.refusal.finding === "REPORTED" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send({ action: "REVIEW", finding, note: review }, row);
              }}
            >
              <label>
                Review outcome
                <select value={finding} required onChange={(e) => setFinding(e.target.value)}>
                  <option value="">Select a finding</option>
                  <option value="JUSTIFIED">Justified</option>
                  <option value="UNJUSTIFIED">Unjustified</option>
                  <option value="DISMISSED">Dismissed</option>
                </select>
              </label>
              <label>
                Evidence and explanation
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                />
              </label>
              <button disabled={busy || !finding || review.trim().length < 5}>Record final finding</button>
            </form>
          ) : (
            <p>{row.refusal.reviewNote}</p>
          )}
        </details>
      )}
      {s && (
        <details open>
          <summary>Settlement · {s.reconciledAt ? "Reconciled" : "Awaiting reconciliation"}</summary>
          <p>
            Agreed total {money(+s.agreedTotal)} · Listed price minus paid amount {money(+s.difference)} · Estimated
            owner payout {money(+s.estimatedOwnerNet)} · Guest due {money(+s.guestDue)}
          </p>
          {s.reconciledAt ? (
            <p>
              Compensation {money(+s.compensation)} · Recovery {money(+s.recovery)} · {s.reconciliationNote}
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(
                  { action: "RECONCILE", compensation: Number(comp), recovery: Number(recovery), note: reference },
                  row,
                );
              }}
            >
              <small>
                Record verified amounts only. This entry does not issue funds or deduct an owner payout. Finance
                verification is required.
              </small>
              <fieldset disabled={busy}>
                <label>
                  Compensation (TZS)
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={comp}
                    onChange={(e) => setComp(e.target.value)}
                  />
                </label>
                <label>
                  Recovery (TZS)
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={recovery}
                    onChange={(e) => setRecovery(e.target.value)}
                  />
                </label>
              </fieldset>
              <label>
                Accounting reference or explanation
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <button disabled={busy || reference.trim().length < 5}>Finalize reconciliation</button>
            </form>
          )}
        </details>
      )}
    </>
  );
}

type Booking = {
  roomsQty?: number;
  relocationCases?: Case[];
  reference: string;
  status: string;
  property: { id: number; title: string };
  updatedAt: string;
  relocations?: RecordOfMove[];
  code?: { status: string };
  invoices: { status: string }[];
  nrmsReservation?: { adults: number; children: number };
};
const money = (n: number) => "TZS " + n.toLocaleString("en-TZ");
const problem = (e: unknown) => {
  const message = (e as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof message === "string" ? message : "Could not verify the result. Refresh the booking before retrying.";
};

function TransferSummary({
  row,
  place,
  guests,
  childrenCount,
  rooms,
}: {
  row: Case;
  place?: Option | SavedOffer;
  guests: number;
  childrenCount: number;
  rooms: number;
}) {
  const distance = place && ("km" in place ? place.km : place.distanceKm);
  const adults = guests - childrenCount;
  const proposalState = row.status === "AWAITING_OWNER" ? "Awaiting replacement owner"
    : row.status === "AWAITING_GUEST" ? "Owner agreed · awaiting guest"
    : row.status === "READY" ? "Both agreed · ready to reconfirm"
    : place ? "Selected for review" : "Find a replacement to continue";
  const hasOffer = row.status === "AWAITING_OWNER" || row.status === "AWAITING_GUEST" || row.status === "READY";
  return (
    <section className={css.summary} aria-label="Relocation route">
      <p className={css.routeIntro}>
        <strong>{place ? "One booking. Two stays." : "Relocation in progress."}</strong>
        <span>{row.status === "READY" ? "Both agreed. Reconfirm to move the guest." : row.status === "AWAITING_GUEST" ? "Guest agreement is next." : row.status === "AWAITING_OWNER" ? "Owner agreement is next." : place ? "Save the offer to request an owner response." : "Find a replacement while the original stay remains active."}</span>
      </p>
      <ol className={css.route} data-stage={place ? (hasOffer ? "offered" : "selected") : "searching"}>
        <li className={css.routePlace}>
          <span className={css.routeTag}>Current</span>
          <span className={css.routeMarker}><MapPin size={17} aria-hidden /></span>
          <strong>{row.fromTitle}</strong>
          <small>Original stay remains active · {rooms} {rooms === 1 ? "room" : "rooms"}, {guests} {guests === 1 ? "guest" : "guests"}</small>
        </li>
        <li className={css.routePlace}>
          <span className={css.routeTag}>{hasOffer ? "Proposed" : place ? "Selected" : "Next"}</span>
          <span className={css.routeMarker}><Hotel size={17} aria-hidden /></span>
          <strong>{place?.title || "Choose a replacement"}</strong>
          <small>{place ? [place.roomCode || ("room" in place ? place.room : "Entire property"), distance != null ? Number(distance).toFixed(1) + " km away" : null].filter(Boolean).join(" · ") : "No property offered yet"}</small>
        </li>
        <li className={css.routePlace}>
          <span className={css.routeTag} data-pending={row.status === "READY" ? undefined : true}>{row.status === "READY" ? "Ready" : row.status === "AWAITING_GUEST" ? "Needs guest" : "Needs both"}</span>
          <span className={css.routeMarker}><Check size={17} aria-hidden /></span>
          <strong>Move confirmed</strong>
          <small>Only after owner and guest agree</small>
        </li>
      </ol>
      <div className={css.routeFacts}>
        <strong data-ready={row.status === "READY" || undefined}>{proposalState}</strong>
        <span>Guest extra <b>TZS 0</b></span>
        <span>Already paid <b>{money(+row.paid)}</b></span>
        <span>Dates and booking reference stay the same</span>
      </div>
      <p className={css.routeDetail}>
        {place ? <><UserRound size={14} aria-hidden /> Replacement owner: <b>{place.owner.name || "Name unavailable"}</b>{place.owner.phone ? ` · ${place.owner.phone}` : ""} · Listed {+place.listTotal ? money(+place.listTotal) : "price unavailable"} · Estimated owner payout {money(+place.ownerNet)}</>
          : <><ShieldCheck size={14} aria-hidden /> {adults} {adults === 1 ? "adult" : "adults"}{childrenCount > 0 ? ` · ${childrenCount} ${childrenCount === 1 ? "child" : "children"}` : ""} · Reason: {row.reason}</>}
      </p>
    </section>
  );
}

export default function RelocateStay({
  booking: b,
  reload,
}: {
  booking: Booking;
  reload: () => Promise<void>;
}) {
  const [open, setOpen] = useState(() => !!b.relocationCases?.some((row) => row.active));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState({
    q: "",
    radius: "10",
    adults: String(b.nrmsReservation?.adults || 1),
    children: String(b.nrmsReservation?.children || 0),
  });
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<Results>();
  const [choice, choose] = useState<Option>();
  const selectedRoom = useRef<HTMLDivElement>(null);
  function selectRoom(room?: Option) {
    choose(room);
    if (room)
      requestAnimationFrame(() => {
        selectedRoom.current?.focus({ preventScroll: true });
        selectedRoom.current?.scrollIntoView({ block: "nearest" });
      });
  }
  const [reason, setReason] = useState("");
  const [refusal, setRefusal] = useState(false);
  const [response, setResponse] = useState("");
  const [resolution, setResolution] = useState("");
  const cases = b.relocationCases ?? [];
  const active = cases.find((c) => c.active);
  const offer = active?.offers.find((o) => ["PENDING", "OWNER_ACCEPTED", "ACCEPTED"].includes(o.status));
  const party = active?.status === "AWAITING_OWNER" ? "OWNER" : active?.status === "AWAITING_GUEST" ? "GUEST" : null;
  const headState = !active ? "No relocation started"
    : active.status === "AWAITING_OWNER" ? "Owner response pending"
    : active.status === "AWAITING_GUEST" ? "Guest response pending"
    : active.status === "READY" ? "Both agreed · ready to reconfirm"
    : active.status === "REFUND_REQUIRED" ? "Refund review required"
    : active.status === "SEARCHING" ? "Finding a replacement"
    : "Reviewing the stay";
  const headTone = party ? "pending" : active?.status === "REFUND_REQUIRED" ? "warning" : active?.status === "READY" ? "ready" : "neutral";
  const eligible =
    ["CONFIRMED", "PENDING_CHECKIN", "NEW"].includes(b.status) &&
    (!b.code || b.code.status === "ACTIVE") &&
    b.invoices?.some((i) => ["PAID", "CUSTOMER_PAID"].includes(i.status));
  const url = "/api/admin/bookings/" + encodeURIComponent(b.reference) + "/relocation";
  const params = {
    q: query.q,
    radius: Number(query.radius),
    guests: Number(query.adults) + Number(query.children),
    children: Number(query.children),
  };
  function reset() {
    setResults(undefined);
    choose(undefined);
    setError("");
    setNotice("");
  }
  async function search(pageNumber: number) {
    reset();
    setBusy(true);
    try {
      const { data } = await apiClient.get<Results>(url, { params: { ...params, page: pageNumber } });
      if (data.fromId !== b.property.id || data.version !== b.updatedAt) {
        await reload();
        setError("This booking changed. Check the new details and search again.");
        return;
      }
      setResults(data);
      setPage(pageNumber);
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  const send: Send = async (input, row = active) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post(url, {
        ...input,
        ...(row ? { caseId: row.id, revision: row.revision } : {}),
      });
      reset();
      setReason("");
      setRefusal(false);
      setResponse("");
      setResolution("");
      if (input.action === "CONFIRM") {
        setOpen(false);
        setNotice(
          "Relocated to " +
            offer?.title +
            ". No new charge. " +
            [
              data.sent && "The SMS provider accepted the new code for delivery.",
              data.inbox && "The traveller has an inbox notice and can view the code in My Bookings.",
              data.emailSent && "The relocation email was sent.",
              data.needsReview && "SMS delivery needs review. Open the guest code request.",
            ]
              .filter(Boolean)
              .join(" "),
        );
      } else
        setNotice(
          input.action === "REFUND" ? "Flagged for refund review. Complete the refund separately." : "Case updated.",
        );
      await reload();
    } catch (e) {
      if ((e as { response?: { data?: { require2fa?: boolean } } })?.response?.data?.require2fa) {
        window.dispatchEvent(new CustomEvent("finance-grant-required"));
        setError("Verify finance access, then submit the reconciliation again.");
      } else {
        setError(problem(e));
        await reload();
      }
    } finally {
      setBusy(false);
    }
  };
  if (!eligible && !cases.length && !b.relocations?.length && !notice && !error) return null;
  return (
    <section className={`${css.panel} ${css.workspace}`} aria-label="Booking relocation">
      {(eligible || active) && (
        <header className={css.head} data-open={open}>
          <div className={css.headCopy}>
            <h2>Relocation</h2>
            {!open && <div className={css.headRoute} aria-label="Current stay and proposed replacement">
              <strong className={css.routeName} title={active?.fromTitle || b.property?.title || "Current property"}>{active?.fromTitle || b.property?.title || "Current property"}</strong>
              <span className={css.headConnector} data-flow={offer && party ? "waiting" : offer ? "offered" : "idle"} aria-hidden><span className={css.travelDot} /></span>
              <strong className={css.routeName} title={offer?.title || choice?.title || "Replacement pending"}>{offer?.title || choice?.title || "Choose a replacement"}</strong>
            </div>}
            <p className={css.headStatus} data-tone={headTone}>
              <span className={css.statusDot} aria-hidden />
              <span>{headState}</span>
              <span className={css.statusDetail}>· {active?.status === "READY" ? "The move has not been reconfirmed" : "Original stay remains active"}</span>
            </p>
          </div>
          <button
            className={open ? css.hide : css.primary}
            disabled={busy}
            aria-expanded={open}
            onClick={() => {
              reset();
              setOpen(!open);
            }}
          >
            {open ? "Hide details" : active ? "View case" : "Start"}<ChevronDown className={open ? css.collapse : undefined} size={15} aria-hidden />
          </button>
        </header>
      )}
      {notice && <p className={css.notice} role="status">{notice}</p>}
      {error && <p className={css.error} role="alert">{error}</p>}
      {open && !active && eligible && (
        <form
          className={css.intake}
          onSubmit={(e) => {
            e.preventDefault();
            void send({ action: "OPEN", reason, refusal, version: b.updatedAt });
          }}
        >
          <div className={css.sectionIntro}>
            <span className={css.sectionNumber}>01</span>
            <div><h3>Record why the guest must move</h3><p>This opens a case for investigation. The booking and payment stay in place.</p></div>
          </div>
          <label>
            Reason for relocation
            <textarea
              required
              minLength={5}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Describe what happened, including any evidence."
            />
          </label>
          <label>
            <input type="checkbox" checked={refusal} onChange={(e) => setRefusal(e.target.checked)} /> Report an owner
            refusal for review
          </label>
          <div className={css.actions}><button className={css.primary} disabled={busy || reason.trim().length < 5}>Open case for investigation <ArrowRight size={16} aria-hidden /></button></div>
        </form>
      )}
      {open && active && (
        <>
          {!offer && !choice && (
            <TransferSummary
              row={active}
              guests={params.guests}
              childrenCount={params.children}
              rooms={b.roomsQty || 1}
            />
          )}
          {active.status === "INVESTIGATING" && (
            <div className={css.nextAction}>
              <div><b>Ready to find a replacement?</b><p>Search available stays that can host the same guests and dates.</p></div>
              <button className={css.primary} disabled={busy} onClick={() => send({ action: "SEARCH" })}>Find nearby properties <ArrowRight size={16} aria-hidden /></button>
            </div>
          )}
          {active.status === "SEARCHING" && (
            <>
              <form
                className={css.searchForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(0);
                }}
              >
                <div className={css.sectionIntro}>
                  <span className={css.sectionNumber}>02</span>
                  <div><h3>Find a suitable stay</h3><p>Confirm the guest count, then compare available rooms and prices.</p></div>
                </div>
                <fieldset className={css.filters} disabled={busy} onChange={reset}>
                  <label>
                    Property name
                    <input
                      type="search"
                      maxLength={100}
                      placeholder="Any nearby property"
                      value={query.q}
                      onChange={(e) => setQuery({ ...query, q: e.target.value })}
                    />
                  </label>
                  <label>
                    Radius
                    <select value={query.radius} onChange={(e) => setQuery({ ...query, radius: e.target.value })}>
                      {[1, 5, 10, 25, 50, 100].map((n) => (
                        <option key={n} value={n}>
                          {n} km
                        </option>
                      ))}
                    </select>
                  </label>
                  {(["adults", "children"] as const).map((k) => (
                    <label key={k}>
                      {k === "adults" ? "Adults" : "Children"}
                      <input
                        type="number"
                        required
                        min={k === "adults" ? 1 : 0}
                        max={250}
                        value={query[k]}
                        onChange={(e) => setQuery({ ...query, [k]: e.target.value })}
                      />
                    </label>
                  ))}
                  <button disabled={busy}>
                    <Search size={16} aria-hidden /> {busy ? "Checking…" : "Search"}
                  </button>
                </fieldset>
                <small>
                  Confirm guest counts before searching. Properties without GPS are matched by city or district and may
                  fall outside the radius.
                </small>
              </form>
              {results && (
                <>
                  <div className={css.results}>
                    <ReplacementRooms
                      url={url}
                      params={params}
                      version={results.version}
                      options={results.options}
                      paid={results.paid}
                      required={results.rooms}
                      busy={busy}
                      choice={choice}
                      choose={selectRoom}
                      page={page}
                      more={results.more}
                      search={search}
                    />
                  </div>
                  {choice && (
                    <div ref={selectedRoom} tabIndex={-1} className={css.review}>
                      <TransferSummary
                        rooms={b.roomsQty || 1}
                        row={active}
                        place={choice}
                        guests={params.guests}
                        childrenCount={params.children}
                      />
                      <div className={css.decision}>
                        <p>
                          Contact the owner to agree on the original payment. Saving an offer does not send a message or
                          reserve a room.
                        </p>
                        <div className={css.actions}>
                          <button
                            className={css.primary}
                            disabled={busy}
                            onClick={() =>
                              send({
                                action: "OFFER",
                                propertyId: choice.propertyId,
                                ownerId: choice.ownerId,
                                roomCode: choice.roomCode,
                                guests: params.guests,
                                children: params.children,
                                radius: params.radius,
                                listTotal: choice.listTotal,
                                ownerNet: choice.ownerNet,
                              })
                            }
                          >
                            Save offer for owner response <ArrowRight size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {offer && (
            <div className={css.review}>
              <TransferSummary
                rooms={b.roomsQty || 1}
                row={active}
                place={offer}
                guests={offer.guests}
                childrenCount={offer.children}
              />
              <div className={css.decision} key={offer.id + offer.status}>
                {party && (
                  <section className={css.responseCard} aria-label={party === "OWNER" ? "Owner decision" : "Guest decision"}>
                    <div className={css.responseContext}>
                      <span className={css.responseStep}>{party === "OWNER" ? "01 · OWNER DECISION" : "02 · GUEST DECISION"}</span>
                      <h3>{party === "OWNER" ? `Can ${offer.owner.name || "the replacement owner"} host this stay?` : `Does the guest agree to move to ${offer.title}?`}</h3>
                      <p>{party === "OWNER"
                        ? `Confirm ${offer.guests} ${offer.guests === 1 ? "guest" : "guests"} in ${offer.roomCode || "the selected room"} for the original ${money(+active.paid)} payment, with no surcharge.`
                        : "Check that the replacement is equal or better, then record the guest’s answer."}</p>
                      {party === "OWNER" && offer.owner.phone && <span className={css.responseContact}><UserRound size={14} aria-hidden /> {offer.owner.name || "Replacement owner"} · {offer.owner.phone}</span>}
                    </div>
                    <div className={css.responseWork}>
                      <label className={css.response}>
                        <b>Conversation record</b>
                        <textarea
                          rows={3}
                          disabled={busy}
                          maxLength={500}
                          minLength={5}
                          value={response}
                          onChange={(e) => setResponse(e.target.value)}
                          placeholder={party === "OWNER" ? "When you spoke, what the owner confirmed, and any conditions" : "When you spoke, what the guest agreed to, and any concerns"}
                        />
                      </label>
                      <div className={css.hint}>
                        <span>{response.trim().length < 5 ? "Record at least 5 characters before saving the answer." : "Save the answer you received."}</span>
                        <span>{response.length}/500</span>
                      </div>
                      <div className={css.responseActions}>
                        {[false, true].map((accepted) => (
                          <button
                            key={String(accepted)}
                            type="button"
                            className={accepted ? css.decisionAccept : css.decisionReject}
                            disabled={busy || response.trim().length < 5}
                            onClick={() => send({ action: "RESPOND", offerId: offer.id, party, accepted, note: response })}
                          >
                            {accepted ? <Check size={16} aria-hidden /> : <X size={16} aria-hidden />}
                            {party === "OWNER" ? "Owner" : "Guest"} {accepted ? "agreed" : "declined"}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                )}
                {active.status === "READY" && (
                  <>
                    <div className={css.ready}>
                      <ShieldCheck size={24} />
                      <div>
                        <b>Both approvals recorded</b>
                        <p>
                          Reconfirming releases the original room and sends a new check-in code. The guest keeps the
                          same payment and booking reference.
                        </p>
                      </div>
                    </div>
                    <div className={css.actions}>
                      <button
                        className={css.primary}
                        disabled={busy}
                        onClick={() => send({ action: "CONFIRM", offerId: offer.id })}
                      >
                        <CheckCheck size={18} />
                        {busy ? "Reconfirming…" : "Relocate and reconfirm"}
                      </button>
                    </div>
                  </>
                )}
                <details className={css.notes}>
                  <summary>Case reason and recorded answers</summary>
                  <p><b>Reason</b> · {active.reason}</p>
                  {offer.ownerNote && <p><b>Owner</b> · {offer.ownerNote}</p>}
                  {offer.guestNote && <p><b>Guest</b> · {offer.guestNote}</p>}
                </details>
                <button
                  type="button"
                  className={css.withdraw}
                  disabled={busy}
                  onClick={() => send({ action: "WITHDRAW", offerId: offer.id })}
                >
                  <RotateCcw size={14} aria-hidden />
                  Withdraw this proposal and search again
                </button>
              </div>
            </div>
          )}
          {active.status === "REFUND_REQUIRED" && (
            <p role="alert">
              Refund required · {active.resolution}. Use the cancellation and refund workflow to process funds.
            </p>
          )}
          <details className={css.closeCase}>
            <summary>
              <span className={css.exceptionIcon}><AlertTriangle size={17} aria-hidden /></span>
              <span className={css.exceptionTitle}><b>Move cannot continue?</b><small>Close this case or send it for refund review</small></span>
              <ChevronDown size={16} className={css.exceptionChevron} aria-hidden />
            </summary>
            <div className={css.exceptionBody}>
              <p>These actions withdraw the current offer. The booking and payment stay unchanged until the separate refund process is completed.</p>
              <label>
                Reason or refund reference
                <textarea rows={3} maxLength={500} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Record what happened and the reference your team will use" />
              </label>
              <div className={css.exceptionHint}>{resolution.trim().length < 5 ? "Write at least 5 characters to record the decision." : "Ready to record a resolution."} <span>{resolution.length}/500</span></div>
              <div className={css.exceptionChoices}>
                {active.status !== "REFUND_REQUIRED" && (
                  <div className={css.exceptionChoice}>
                    <b>Refund review</b>
                    <p>Flag this stay for a separate finance decision. No refund is issued here.</p>
                    <button type="button" className={css.refundAction} disabled={busy || resolution.trim().length < 5} onClick={() => send({ action: "REFUND", note: resolution })}>Request refund review</button>
                  </div>
                )}
                <div className={css.exceptionChoice}>
                  <b>Close without moving</b>
                  <p>End the relocation case. The original booking remains in place.</p>
                  <button type="button" className={css.closeAction} disabled={busy || resolution.trim().length < 5} onClick={() => send({ action: "CLOSE", note: resolution })}>Close case</button>
                </div>
              </div>
            </div>
          </details>
        </>
      )}
      {cases.filter((row) => !row.active).map((row) => (
        <article className={css.archive} key={row.id}>
          <details>
            <summary>
              Case #{row.id} · {words(row.status)} · {row.fromTitle}
            </summary>
            <p>
              {new Date(row.createdAt).toLocaleString()} · Admin #{row.openedBy} · {row.reason}
            </p>
            {row.resolution && <p>{row.resolution}</p>}
            {row.offers.map((o) => (
              <p key={o.id}>
                <b>
                  {o.title} · {words(o.status)}
                </b>{" "}
                · {money(+o.listTotal)} listed
                {o.ownerNote && (
                  <>
                    <br />
                    Owner · {o.ownerNote}
                  </>
                )}
                {o.guestNote && (
                  <>
                    <br />
                    Guest · {o.guestNote}
                  </>
                )}
              </p>
            ))}
          </details>
          <FollowUp row={row} send={send} busy={busy} />
        </article>
      ))}
      {!!b.relocations?.length && (
        <details className={css.archive}>
          <summary>Relocation history ({b.relocations.length})</summary>
          {b.relocations.map((r, i) => (
            <p key={i}>
              <b>
                {r.beforeJson.title} → {r.afterJson.title}
              </b>{" "}
              · {new Date(r.createdAt).toLocaleString()} · Admin #{r.actorId}
              <br />
              {r.afterJson.reason}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
