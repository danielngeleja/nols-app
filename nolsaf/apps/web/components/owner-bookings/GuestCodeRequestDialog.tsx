"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Clock3, DoorOpen, KeyRound, Loader2, Minus, RotateCw, Search, Smartphone, UserRound } from "lucide-react";
import apiClient from "@/lib/apiClient";
import Popup from "@/components/ui/Popup";
import css from "./guest-code.module.css";

/**
 * "Guest lost their code?" The owner picks an arriving guest and NoLSAF sends
 * the check-in code to the guest's booking contact. The owner never sees the
 * code. When NoLSAF has to check first (contacts overlap, guest unreachable)
 * the request goes to NoLSAF's team and shows here until it is handled.
 */

type Arrival = { bookingReference: string; guestName?: string | null; property: string; checkIn: string; checkOut: string; status: string };
type Preset = { bookingReference: string; guestName?: string | null; property?: string | null; checkIn?: string | null };
type Result = { status: "SENT" | "NEEDS_REVIEW" | "UNREACHABLE"; message: string; destinationMasked?: string | null };
type RequestRow = {
  id: number;
  status: string;
  channel: string | null;
  destinationMasked: string | null;
  adminNote: string | null;
  createdAt: string;
  booking: { reference: string; guestName: string | null; propertyTitle: string | null; checkIn: string };
};

const TZ = "Africa/Dar_es_Salaam";
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
/** Tanzania calendar day, the same rule the server uses to accept a code. */
const eatDay = (value: string | number) => new Date(value).toLocaleDateString("en-CA", { timeZone: TZ });
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/** done: with the guest. wait: with NoLSAF. closed: nothing more will happen. */
const REQUEST_STATE: Record<string, { label: string; tone: "done" | "wait" | "closed" }> = {
  SENT: { label: "Sent to guest", tone: "done" },
  RESOLVED: { label: "Resent by NoLSAF", tone: "done" },
  NEEDS_REVIEW: { label: "NoLSAF is checking", tone: "wait" },
  UNREACHABLE: { label: "NoLSAF is contacting", tone: "wait" },
  REJECTED: { label: "Closed by NoLSAF", tone: "closed" },
};

const initials = (name?: string | null) => (name || "G").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export default function GuestCodeRequestDialog({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: Preset | null }) {
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [history, setHistory] = useState<RequestRow[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Preset | null>(preset ?? null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [tries, setTries] = useState(0);
  // The booking page hands over a new preset object on every redraw; only another booking starts this over.
  const presetReference = preset?.bookingReference ?? null;

  useEffect(() => {
    if (!open) return;
    setPicked(preset ?? null);
    setResult(null);
    setError(null);
    setQuery("");
    setListFailed(false);
    setArrivals(null);
    let alive = true;
    apiClient.get<{ requests: RequestRow[] }>("/api/owner/bookings/code-requests")
      .then((r) => { if (alive) setHistory(r.data?.requests ?? []); })
      .catch(() => { if (alive) setHistory([]); });
    if (!preset) {
      // Look back far enough for a long stay whose guest is days late; the
      // check-out filter below keeps only codes that still work.
      const from = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
      const to = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      apiClient.get("/api/owner/reports/bookings", { params: { from, to } })
        .then((r) => {
          if (!alive) return;
          // A code is accepted from the check-in day up to and including the
          // check-out day (Tanzania time), so a guest who missed their first
          // night still appears here until their stay ends.
          const today = eatDay(Date.now());
          const rows: Arrival[] = (r.data?.table ?? []).filter((b: Arrival) => ["CONFIRMED", "PENDING_CHECKIN"].includes(String(b.status).toUpperCase()) && eatDay(b.checkOut) >= today);
          rows.sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime());
          setArrivals(rows);
        })
        .catch(() => { if (alive) setListFailed(true); });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, presetReference, tries]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = arrivals ?? [];
    return q ? rows.filter((b) => `${b.guestName ?? ""} ${b.property}`.toLowerCase().includes(q)) : rows;
  }, [arrivals, query]);

  const send = async () => {
    if (!picked) return;
    setSending(true);
    setError(null);
    try {
      const r = await apiClient.post(`/api/owner/bookings/${encodeURIComponent(picked.bookingReference)}/request-code`);
      setResult({ status: r.data?.status ?? "SENT", message: r.data?.message ?? "Sent to the guest.", destinationMasked: r.data?.destinationMasked ?? null });
    } catch (e: any) {
      setError(e?.response?.data?.error || "The request could not be sent. Try again in a moment.");
    } finally {
      setSending(false);
    }
  };

  const withNolsaf = history.filter((row) => ["NEEDS_REVIEW", "UNREACHABLE"].includes(row.status)).length;
  const sent = result?.status === "SENT";
  const today = eatDay(Date.now());
  const empty = !picked && arrivals !== null && arrivals.length === 0;
  const stops = [
    { Icon: UserRound, label: "You pick the guest", state: picked ? "done" : empty || listFailed ? "ahead" : "here" },
    { Icon: Smartphone, label: "NoLSAF sends the code", state: sent ? "done" : result ? "wait" : picked ? "here" : "ahead" },
    { Icon: DoorOpen, label: "They show it to you", state: sent ? "here" : "ahead" },
  ];

  return (
    <Popup
      open={open}
      onClose={onClose}
      busy={sending}
      title="Guest lost their code?"
      note="NoLSAF sends it to their booking phone. You never see it."
      foot={result ? <button type="button" className={css.go} onClick={onClose}>Done</button>
        : picked ? (
          <>
            {!preset && <button type="button" className={css.ghost} disabled={sending} onClick={() => { setPicked(null); setError(null); }}>Change guest</button>}
            <button type="button" className={css.go} disabled={sending} onClick={() => void send()}>{sending ? <Loader2 className={css.turn} aria-hidden /> : <KeyRound aria-hidden />}{sending ? "Sending" : "Send the code"}</button>
          </>
        ) : empty ? <Link href="/owner/bookings?tab=waiting" onClick={onClose} className={css.go}>See awaiting arrivals <ArrowRight aria-hidden /></Link>
        : null}
    >
      <ol className={css.line} aria-label="How it works">
        {stops.map(({ Icon, label, state }) => <li key={label} data-state={state} aria-current={state === "here" || state === "wait" ? "step" : undefined}><i>{state === "done" ? <Check aria-hidden /> : state === "wait" ? <Clock3 aria-hidden /> : <Icon aria-hidden />}</i><span>{label}</span></li>)}
      </ol>

      {result ? (
        <div className={css.answer} data-tone={sent ? "done" : "wait"} role="status">
          <b>{sent ? "Code sent to the guest" : result.status === "NEEDS_REVIEW" ? "Sent to NoLSAF for checking" : "NoLSAF will contact the guest"}</b>
          <p>{result.message}</p>
        </div>
      ) : picked ? (
        <>
          <div className={css.guest}>
            <span className={css.face} aria-hidden>{initials(picked.guestName)}</span>
            <span><b>{picked.guestName || "Guest"}</b><small>{[picked.property, picked.checkIn ? `${eatDay(picked.checkIn) < today ? "was due" : "arrives"} ${fmtDay(picked.checkIn)}` : null].filter(Boolean).join(", ")}</small></span>
          </div>
          <p className={css.hint}>The guest gets an SMS and a notice in their NoLSAF account. If anything looks unusual, NoLSAF checks with them first and tells you.</p>
          {error && <p role="alert" className={css.error}>{error}</p>}
        </>
      ) : listFailed ? (
        <div className={css.failed} role="alert">
          <span>Your arriving guests could not be loaded.</span>
          <button type="button" className={css.ghost} onClick={() => setTries((n) => n + 1)}><RotateCw aria-hidden />Try again</button>
        </div>
      ) : arrivals === null ? (
        <div className={css.wait} role="status" aria-label="Loading arriving guests"><i /><i /><i /></div>
      ) : empty ? (
        <div className={css.none}>
          <b>No guest is waiting for a code</b>
          <ul>
            <li data-yes><Check aria-hidden />Paid NoLSAF bookings not checked in yet appear here</li>
            <li data-yes><Check aria-hidden />Late guests too, until their check-out day</li>
            <li><Minus aria-hidden />NRMS walk-ins and guests in the house need no code</li>
          </ul>
        </div>
      ) : (
        <>
          {arrivals.length > 4 && (
            <label className={css.search}>
              <Search aria-hidden />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search guest or property" aria-label="Find the guest" />
            </label>
          )}
          {shown.length === 0 ? <p className={css.hint}>No arriving guest matches that.</p> : (
            <ul className={css.rows}>
              {shown.map((b) => {
                const late = eatDay(b.checkIn) < today;
                return (
                  <li key={b.bookingReference}>
                    <button type="button" onClick={() => setPicked({ bookingReference: b.bookingReference, guestName: b.guestName, property: b.property, checkIn: b.checkIn })}>
                      <span className={css.face} aria-hidden>{initials(b.guestName)}</span>
                      <span><b>{b.guestName || "Guest"}</b><small>{b.property}</small></span>
                      <em data-late={late || undefined}>{late ? <>Late<small>due {fmtDay(b.checkIn)}</small></> : eatDay(b.checkIn) === today ? "Today" : fmtDay(b.checkIn)}</em>
                      <ChevronRight aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {history.length > 0 && !result && !picked && (
        <section className={css.past}>
          <h3>Recent requests{withNolsaf ? <span>{withNolsaf} with NoLSAF</span> : null}</h3>
          <ul>
            {history.slice(0, 5).map((row) => {
              const state = REQUEST_STATE[row.status] ?? { label: row.status.toLowerCase(), tone: "closed" };
              return (
                <li key={row.id}>
                  <b>{row.booking.guestName || "Guest"}</b><time>{fmtWhen(row.createdAt)}</time><em data-tone={state.tone}>{state.label}</em>
                  {row.adminNote ? <p>NoLSAF: {row.adminNote}</p> : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Popup>
  );
}
