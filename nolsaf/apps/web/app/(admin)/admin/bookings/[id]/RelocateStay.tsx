"use client";

import { useState } from "react";
import {
  MapPin,
  ArrowRightLeft,
  Building2,
  Hotel,
  BedDouble,
  Users,
  Check,
  CheckCheck,
  ArrowRight,
  Phone,
  ShieldCheck,
  X,
  RotateCcw,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import css from "./relocate.module.css";

type Option = {
  propertyId: number;
  title: string;
  ownerId: number;
  type: string;
  hotelStar?: string;
  owner: { name?: string; phone?: string };
  area: string;
  km: number | null;
  room: string;
  roomCode: string | null;
  free: number;
  listTotal: number;
  ownerNet: number;
};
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
  owner: { name: string; phone: string };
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
}: {
  row: Case;
  place: Option | SavedOffer;
  guests: number;
  childrenCount: number;
}) {
  const phone = place.owner.phone?.trim();
  const distance = "km" in place ? place.km : place.distanceKm;
  const room = place.roomCode || ("room" in place ? place.room : "Entire property");
  const name = place.owner.name || "Replacement owner";
  return (
    <>
      <div className={css.route}>
        <div className={css.stop}>
          <span className={css.eyebrow}>
            <Building2 size={15} /> Current property
          </span>
          <strong>{row.fromTitle}</strong>
          <span className={css.detail}>
            <Users size={15} />
            {guests - childrenCount} {guests - childrenCount === 1 ? "adult" : "adults"}
            {childrenCount > 0 ? " · " + childrenCount + (childrenCount === 1 ? " child" : " children") : ""} · Same
            dates
          </span>
        </div>
        <span className={css.direction}>
          <ArrowRight size={19} aria-label="to" />
        </span>
        <div className={css.stop}>
          <span className={css.eyebrow}>
            <Hotel size={15} /> New property{" "}
            {distance != null && <span className={css.distance}>{Number(distance).toFixed(1)} km</span>}
          </span>
          <strong>{place.title}</strong>
          <span className={css.detail}>
            <BedDouble size={16} />
            {room}
          </span>
        </div>
      </div>
      <div className={css.contact}>
        <span className={css.avatar} aria-hidden>
          {name
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => word[0])
            .join("")
            .toUpperCase()}
        </span>
        <div>
          <small>Replacement owner</small>
          <b>{name}</b>
        </div>
        {phone ? (
          <a href={"tel:" + phone.replace(/[^+0-9]/g, "")}>
            <Phone size={14} />
            {phone}
          </a>
        ) : (
          <span>Phone unavailable</span>
        )}
      </div>
      <div className={css.amounts}>
        <div>
          <span>Original payment</span>
          <strong>{money(+row.paid)}</strong>
        </div>
        <div>
          <span>Listed price</span>
          <strong>{+place.listTotal ? money(+place.listTotal) : "Unavailable"}</strong>
        </div>
        <div>
          <span>Est. owner payout</span>
          <strong>{money(+place.ownerNet)}</strong>
        </div>
        <div>
          <span>
            <ShieldCheck size={15} />
            Guest owes
          </span>
          <strong>TZS 0</strong>
        </div>
      </div>
    </>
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

export default function RelocateStay({ booking: b, reload }: { booking: Booking; reload: () => Promise<void> }) {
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
            (data.sent ? "New code sent." : "Code delivery was not confirmed. Contact the guest with the new code."),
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
    <section className={css.panel} aria-label="Booking relocation">
      {(eligible || active) && (
        <header className={css.head}>
          <div>
            <b>
              <ArrowRightLeft size={16} /> Relocate paid booking
            </b>
            <p>
              {active
                ? "Case #" + active.id + " · " + words(active.status)
                : "Keep the same dates, booking reference and payment."}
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
            {open ? "Hide" : active ? "Resume case" : "Open relocation"}
          </button>
        </header>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {open && !active && eligible && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send({ action: "OPEN", reason, refusal, version: b.updatedAt });
          }}
        >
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
          <button disabled={busy || reason.trim().length < 5}>Open case for investigation</button>
        </form>
      )}
      {open && active && (
        <>
          {!offer && (
            <>
              <p>
                <b>{active.fromTitle}</b> · {money(+active.paid)} paid · Guest balance TZS 0
              </p>
              <p>{active.reason}</p>
            </>
          )}
          {active.status === "INVESTIGATING" && (
            <button disabled={busy} onClick={() => send({ action: "SEARCH" })}>
              Find nearby properties
            </button>
          )}
          {active.status === "SEARCHING" && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(0);
                }}
              >
                <fieldset disabled={busy} onChange={reset}>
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
                  <button disabled={busy}>{busy ? "Checking…" : "Search"}</button>
                </fieldset>
                <small>
                  Confirm guest counts before searching. Properties without GPS are matched by city or district and may
                  fall outside the radius.
                </small>
              </form>
              {results && (
                <>
                  <strong>
                    {results.rooms} room(s) · {money(results.paid)} paid · Guest balance TZS 0
                  </strong>
                  {!results.options.length && <p>No available rooms on this page. Try another page, name or radius.</p>}
                  {results.options.map((o, i) => (
                    <button
                      type="button"
                      className={css.row}
                      disabled={busy}
                      key={i}
                      aria-pressed={choice === o}
                      onClick={() => {
                        choose(o);
                      }}
                    >
                      <span>
                        <b>
                          {o.title} · {o.roomCode || o.room}
                        </b>
                        <span>
                          <MapPin size={13} /> {o.km === null ? "Distance unknown" : o.km.toFixed(1) + " km"} · {o.area}
                        </span>
                        <span>{[o.type, o.hotelStar, o.free + " available"].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span>
                        <b>{o.listTotal ? "Listed " + money(o.listTotal) : "Rate unavailable"}</b>
                        <span>Estimated owner payout {money(o.ownerNet)}</span>
                      </span>
                    </button>
                  ))}
                  {(results.more || page > 0) && (
                    <nav>
                      <button disabled={!page || busy} onClick={() => search(page - 1)}>
                        Previous
                      </button>{" "}
                      Page {page + 1}{" "}
                      <button disabled={!results.more || busy} onClick={() => search(page + 1)}>
                        Next
                      </button>
                    </nav>
                  )}
                  {choice && (
                    <div className={css.review}>
                      <TransferSummary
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
              <TransferSummary row={active} place={offer} guests={offer.guests} childrenCount={offer.children} />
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
          <details>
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
      {cases.map((row) => (
        <article key={row.id}>
          <details open={!!row.active}>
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
        <details>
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
