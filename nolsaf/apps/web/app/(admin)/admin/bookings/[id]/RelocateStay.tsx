"use client";

import { useState } from "react";
import { MapPin, ArrowRightLeft } from "lucide-react";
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
type Booking = {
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

export default function RelocateStay({ booking: b, reload }: { booking: Booking; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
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
  const [guest, setGuest] = useState(false);
  const [owner, setOwner] = useState(false);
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
    setGuest(false);
    setOwner(false);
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
  async function submit() {
    if (!choice || !results || !guest || !owner || busy) return;
    const { fromId, version, invoiceId, paid } = results;
    const { propertyId, ownerId, roomCode, listTotal, ownerNet } = choice;
    setBusy(true);
    setError("");
    try {
      const { data } = await apiClient.post(url, {
        ...params,
        fromId,
        version,
        invoiceId,
        paid,
        propertyId,
        ownerId,
        roomCode,
        listTotal,
        ownerNet,
        reason,
        guestAccepted: guest,
        ownerAccepted: owner,
      });
      reset();
      setOpen(false);
      setReason("");
      setNotice(
        "Confirmed at " +
          choice.title +
          ". No new charge. " +
          (data.sent ? "New code sent." : "Code delivery was not confirmed. Contact the guest with the new code."),
      );
      await reload();
    } catch (e) {
      reset();
      setError(problem(e));
      await reload();
    } finally {
      setBusy(false);
    }
  }
  if (!eligible && !b.relocations?.length && !notice && !error) return null;
  return (
    <section className={css.panel} aria-label="Booking relocation">
      {eligible && (
        <header>
          <div>
            <b>
              <ArrowRightLeft size={16} /> Relocate paid booking
            </b>
            <p>Keep the same dates, booking reference and payment.</p>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-expanded={open}
            onClick={() => {
              reset();
              setOpen(!open);
            }}
          >
            {open ? "Close" : "Find nearby properties"}
          </button>
        </header>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {open && eligible && (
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
              Confirm guest counts before searching. Properties without GPS are matched by city or district and may fall
              outside the radius.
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
                    setGuest(false);
                    setOwner(false);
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
                <form
                  className={css.review}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                  }}
                >
                  <b>
                    {b.property.title} → {choice.title} · {choice.roomCode || choice.room}
                  </b>
                  <p>
                    {choice.owner.name || "Replacement owner"} · {choice.owner.phone || "Phone unavailable"}
                  </p>
                  <p>
                    The agreed total stays at {money(results.paid)} regardless of the listed rate. This replaces the old
                    check-in code and transfers the stay to the new owner.
                  </p>
                  <label>
                    Reason and approval details
                    <textarea
                      required
                      minLength={5}
                      maxLength={500}
                      value={reason}
                      disabled={busy}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Record why the stay is moving and how both parties agreed."
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      required
                      checked={owner}
                      disabled={busy}
                      onChange={(e) => setOwner(e.target.checked)}
                    />{" "}
                    The new owner accepts all guests at the existing paid total with no surcharge.
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      required
                      checked={guest}
                      disabled={busy}
                      onChange={(e) => setGuest(e.target.checked)}
                    />{" "}
                    I verified equivalent or better accommodation and the guest agreed to this move.
                  </label>
                  <button disabled={busy || !guest || !owner || reason.trim().length < 5}>
                    {busy ? "Reconfirming…" : "Relocate and reconfirm"}
                  </button>
                </form>
              )}
            </>
          )}
        </>
      )}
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
