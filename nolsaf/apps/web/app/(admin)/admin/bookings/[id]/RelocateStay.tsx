"use client";

import { useRef, useState } from "react";
import {
  MapPin,
  ArrowRightLeft,
  Hotel,
  UserRound,
  Search,
  Check,
  CheckCheck,
  ArrowRight,
  ShieldCheck,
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
  return (
    <section className={css.summary} aria-label="Relocation details">
      <div className={css.route}>
        <div className={css.routePlace}>
          <span><MapPin size={15} aria-hidden /> Current stay</span>
          <strong>{row.fromTitle}</strong>
          <small>{rooms} {rooms === 1 ? "room" : "rooms"} · {guests} {guests === 1 ? "guest" : "guests"}</small>
        </div>
        <span className={css.routeArrow} aria-hidden><ArrowRight size={19} /></span>
        <div className={css.routePlace} data-chosen={place ? "" : undefined}>
          <span><Hotel size={15} aria-hidden /> Replacement stay</span>
          <strong>{place?.title || "Choose a property"}</strong>
          <small>{place ? [place.roomCode || ("room" in place ? place.room : "Entire property"), distance != null ? Number(distance).toFixed(1) + " km away" : null].filter(Boolean).join(" · ") : "Same dates and booking reference"}</small>
        </div>
      </div>
      <div className={css.summaryFacts}>
        <span><small>Guest paid</small><strong>{money(+row.paid)}</strong></span>
        <span><small>Extra due from guest</small><strong>TZS 0</strong></span>
        <span><small>Guests</small><strong>{adults} {adults === 1 ? "adult" : "adults"}{childrenCount > 0 ? ` · ${childrenCount} ${childrenCount === 1 ? "child" : "children"}` : ""}</strong></span>
      </div>
      {place ? (
        <div className={css.summaryFoot}>
          <span><UserRound size={15} aria-hidden /> Replacement owner: <strong>{place.owner.name || "Name unavailable"}</strong>{place.owner.phone ? ` · ${place.owner.phone}` : ""}</span>
          <span>Listed {+place.listTotal ? money(+place.listTotal) : "price unavailable"} · Estimated owner payout {money(+place.ownerNet)}</span>
        </div>
      ) : <div className={css.summaryFoot}><span><ShieldCheck size={15} aria-hidden /> Reason: {row.reason}</span></div>}
    </section>
  );
}

function ApprovalSteps({ offer }: { offer: SavedOffer }) {
  const done = offer.status === "ACCEPTED" ? 2 : offer.status === "OWNER_ACCEPTED" ? 1 : 0;
  return (
    <ol className={css.steps} aria-label="Relocation progress">
      {["Owner approval", "Guest approval", "Reconfirm"].map((label, i) => (
        <li key={label} aria-current={done === i ? "step" : undefined} data-complete={i < done || undefined}>
          <span>{i < done ? <Check size={15} aria-label="Completed" /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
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
        <header className={css.head}>
          <span className={css.headIcon}><ArrowRightLeft size={20} aria-hidden /></span>
          <div className={css.headCopy}>
            <span className={css.eyebrow}>BOOKING CARE {active ? `· CASE #${active.id}` : "· PAID STAY"}</span>
            <h2>Relocate this stay</h2>
            <p>{active ? "Move the guest only after the owner and guest agree." : "Keep the dates, booking reference and guest payment."}</p>
          </div>
          {active && <span className={css.caseStatus}>{words(active.status)}</span>}
          <button
            className={open ? css.hide : css.primary}
            disabled={busy}
            aria-expanded={open}
            onClick={() => {
              reset();
              setOpen(!open);
            }}
          >
            {open ? "Hide details" : active ? "Continue case" : "Start relocation"}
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
                <ApprovalSteps offer={offer} />
                <details className={css.notes}>
                  <summary>Reason and approval notes</summary>
                  <p>
                    <b>Reason</b> · {active.reason}
                  </p>
                  {offer.ownerNote && (
                    <p>
                      <b>Owner</b> · {offer.ownerNote}
                    </p>
                  )}
                  {offer.guestNote && (
                    <p>
                      <b>Guest</b> · {offer.guestNote}
                    </p>
                  )}
                </details>
                {party && (
                  <>
                    <label className={css.response}>
                      <b>{party === "OWNER" ? "Owner’s response" : "Guest’s response"}</b>
                      <span>
                        {party === "OWNER"
                          ? "Confirm the owner can host everyone for " + money(+active.paid) + " with no surcharge."
                          : "Verify the replacement is equal or better, then confirm the guest agrees to move."}
                      </span>
                      <textarea
                        rows={3}
                        disabled={busy}
                        maxLength={500}
                        minLength={5}
                        value={response}
                        onChange={(e) => setResponse(e.target.value)}
                        placeholder={
                          party === "OWNER"
                            ? "Record when you spoke to the owner and what they agreed to."
                            : "Record when you spoke to the guest and their decision."
                        }
                      />
                    </label>
                    <div className={css.hint}>
                      <span>
                        {response.trim().length < 5
                          ? "Enter at least 5 characters to record a decision."
                          : "Choose the response you received."}
                      </span>
                      <span>{response.length}/500</span>
                    </div>
                    <div className={css.actions}>
                      {[false, true].map((accepted) => (
                        <button
                          key={String(accepted)}
                          className={accepted ? css.primary : css.decline}
                          disabled={busy || response.trim().length < 5}
                          onClick={() =>
                            send({ action: "RESPOND", offerId: offer.id, party, accepted, note: response })
                          }
                        >
                          {accepted ? <Check size={16} /> : <X size={16} />}
                          {party === "OWNER" ? "Owner" : "Guest"} {accepted ? "accepted" : "declined"}
                        </button>
                      ))}
                    </div>
                  </>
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
              </div>
              <button
                className={css.withdraw}
                disabled={busy}
                onClick={() => send({ action: "WITHDRAW", offerId: offer.id })}
              >
                <RotateCcw size={14} />
                Withdraw offer and search again
              </button>
            </div>
          )}
          {active.status === "REFUND_REQUIRED" && (
            <p role="alert">
              Refund required · {active.resolution}. Use the cancellation and refund workflow to process funds.
            </p>
          )}
          <details className={css.closeCase}>
            <summary>Close case or request refund review</summary>
            <p>These actions withdraw any current offer. The booking and payment remain unchanged.</p>
            <label>
              Resolution or refund reference
              <textarea maxLength={500} value={resolution} onChange={(e) => setResolution(e.target.value)} />
            </label>
            <nav>
              {active.status !== "REFUND_REQUIRED" && (
                <button
                  disabled={busy || resolution.trim().length < 5}
                  onClick={() => send({ action: "REFUND", note: resolution })}
                >
                  Flag refund required
                </button>
              )}
              <button
                disabled={busy || resolution.trim().length < 5}
                onClick={() => send({ action: "CLOSE", note: resolution })}
              >
                Close without moving
              </button>
            </nav>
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
