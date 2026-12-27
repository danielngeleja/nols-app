"use client";

// One booking: the door story on top, then the facts, each on its own line.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, DoorClosed, KeyRound, Loader2, MapPin, MessageSquare, Send, Star, StickyNote, User, UserRound, type LucideIcon } from "lucide-react";
import Door, { Reach, type DoorPerson } from "@/components/bookings/Door";
import PageProblem from "@/components/ui/PageProblem";
import { useNameThisRecord } from "@/lib/adminRecordName";
import apiClient from "@/lib/apiClient";
import { clock, dayWords, doorInWords, nightsOf } from "@/lib/bookingDoor";
import css from "./record.module.css";
import RelocateStay from "./RelocateStay";

type CodeRequest = { id: number; status: string; channel: string | null; destinationMasked: string | null; reason: string | null; adminNote: string | null; resolvedBy: string | null; createdAt: string; owner: { name: string } | null };
const REQUESTS: Record<string, string> = { SENT: "Sent automatically", RESOLVED: "Resent by admin", NEEDS_REVIEW: "Needs checking", UNREACHABLE: "Guest unreachable", REJECTED: "Closed" };
const CODES: Record<string, string> = { ACTIVE: "Ready to use", USED: "Used", VOID: "Closed" };
const NOBODY: DoorPerson = { name: null, phone: null, email: null };

/** A booking address: the opaque reference, or an old number that is swapped for one. */
const isRef = (value: string) => /^bk_[A-Za-z0-9_-]{22}$/.test(value) || /^BKG-/i.test(value) || /^\d+$/.test(value);
const toast = (type: "success" | "error", title: string, message?: string) => window.dispatchEvent(new CustomEvent("nols:toast", { detail: { type, title, message, duration: 5000 } }));
const reasonOf = (cause: any, fallback: string) => String(cause?.response?.data?.error || cause?.message || fallback);
const when = (iso: string) => `${dayWords(iso)} ${new Date(iso).toLocaleDateString("en-GB", { year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}, ${clock(iso)} EAT`;
const tsh = (value: unknown) => `TSh ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
/** "DAR-ES-SALAAM" and "HOTEL" are how they are stored, not how they read. */
const tidy = (value?: string | null) => { const text = String(value ?? "").trim(); return text && text === text.toUpperCase() ? text.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()) : text; };

function CopyIt({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); } catch { toast("error", "Copy failed", "Your browser blocked the clipboard."); } };
  return <button type="button" className={css.copy} onClick={() => void copy()} aria-label={done ? "Copied" : `Copy ${what}`} title={done ? "Copied" : `Copy ${what}`}>{done ? <Check aria-hidden /> : <Copy aria-hidden />}</button>;
}

const Line = ({ Icon, name, children, act }: { Icon: LucideIcon; name: string; children: ReactNode; act?: ReactNode }) => (
  <li><i aria-hidden><Icon /></i><h2>{name}</h2><div>{children}</div>{act ? <div className={css.act}>{act}</div> : null}</li>
);

/** A deleted account keeps a stand-in address that nobody reads. */
const reachable = (who: DoorPerson): DoorPerson => (/\.invalid$/i.test(who.email ?? "") ? { ...who, email: null } : who);

const Person = ({ Icon, name, who, side = "guest", children }: { Icon: LucideIcon; name: string; who: DoorPerson; side?: "guest" | "owner"; children?: ReactNode }) => (
  <div className={css.person} data-side={side}>
    <i aria-hidden><Icon /></i>
    <div><h2>{name}</h2><b>{who.name ?? "Not on record"}</b>{who.phone || who.email ? <>{who.phone ? <span>{who.phone}</span> : null}{who.email ? <span>{who.email}</span> : null}</> : <span>No phone or email saved</span>}{children}</div>
    {who.phone || who.email ? <Reach who={who} label="Call" quiet /> : null}
  </div>
);

/** Every time the owner asked for the code to go to the guest again. The code itself is never part of it. */
function CodeRequests({ bookingId }: { bookingId: number }) {
  const [rows, setRows] = useState<CodeRequest[]>([]);
  useEffect(() => {
    let alive = true;
    apiClient.get("/api/admin/guest-code-requests", { params: { status: "ALL", bookingId, pageSize: 20 } }).then((r) => { if (alive) setRows(r.data?.requests ?? []); }).catch(() => {});
    return () => { alive = false; };
  }, [bookingId]);
  if (!rows.length) return null;
  const waiting = rows.some((row) => row.status === "NEEDS_REVIEW" || row.status === "UNREACHABLE");
  return (
    <Line Icon={Send} name="Code sent again" act={waiting ? <Link className={css.warm} href="/admin/payment-cases">Needs action</Link> : null}>
      <ul className={css.asks}>
        {rows.map((row) => (
          <li key={row.id}>
            <b>{REQUESTS[row.status] ?? row.status}</b> <span>{when(row.createdAt)}, asked by {row.owner?.name ?? "the owner"}{row.channel ? `, ${row.channel === "SMS" ? "SMS" : "inbox"}${row.destinationMasked ? ` ${row.destinationMasked}` : ""}` : ""}{row.resolvedBy ? `, ${row.resolvedBy}` : ""}</span>
            {row.reason ? <em>{row.reason}</em> : null}{row.adminNote ? <span>Note: {row.adminNote}</span> : null}
          </li>
        ))}
      </ul>
    </Line>
  );
}

export default function AdminBookingRecord() {
  const params = useParams<{ id?: string | string[] }>();
  const ref = String((Array.isArray(params?.id) ? params.id[0] : params?.id) ?? "").trim();
  const router = useRouter();
  const [b, setB] = useState<any>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState<"" | "room" | "code">("");
  const [room, setRoom] = useState("");
  const [closing, setClosing] = useState(false);
  useNameThisRecord(b ? b.guestName || b.user?.name : null);

  const load = useCallback(async () => {
    if (!isRef(ref)) { setFailed({ response: { status: 404 } }); return; }
    try {
      const { data } = await apiClient.get(`/api/admin/bookings/${encodeURIComponent(ref)}`);
      setB(data); setRoom(data.roomCode ?? ""); setFailed(null);
      if (/^\d+$/.test(ref) && data?.reference) router.replace(`/admin/bookings/${data.reference}`);
    } catch (cause) { setFailed(cause); }
  }, [ref, router]);
  useEffect(() => { void load(); }, [load]);

  const changeRoom = async (event: FormEvent) => {
    event.preventDefault();
    const roomCode = room.trim().replace(/[<>]/g, "");
    if (!roomCode) return toast("error", "Room needed", "Write the room code first.");
    setBusy("room");
    try { await apiClient.post(`/api/admin/bookings/${encodeURIComponent(b.reference)}/reassign-room`, { roomCode }); await load(); toast("success", "Room changed", `The guest is now in ${roomCode}.`); }
    catch (cause) { toast("error", "The room did not change", reasonOf(cause, "Please try again.")); }
    finally { setBusy(""); }
  };
  const closeCode = async () => {
    setBusy("code");
    try { await apiClient.post(`/api/admin/bookings/codes/${b.code.id}/void`, { reason: "Voided from admin detail" }); setClosing(false); await load(); toast("success", "Code closed", "The guest can no longer use it."); }
    catch (cause) { toast("error", "The code did not close", reasonOf(cause, "Please try again.")); }
    finally { setBusy(""); }
  };

  if (failed && !b) return <PageProblem what="booking" cause={failed} onRetry={load} back={{ href: "/admin/bookings", label: "Bookings" }} />;
  if (!b) return <p className={css.loading} role="status"><Loader2 aria-hidden />Opening the booking</p>;

  const guest = reachable({ name: b.guestName || b.user?.name || null, phone: b.guestPhone || b.user?.phone || null, email: b.user?.email || null });
  const owner = reachable(b.property?.owner ?? NOBODY), stay = tidy(b.property?.title) || "Property removed";
  const nights = nightsOf(b), total = Number(b.totalAmount) || 0, review = b.reviews?.[0], habit = b.codeHabit;
  const place = [...new Set([b.property?.ward, b.property?.district, b.property?.city, b.property?.regionName, b.property?.country].map(tidy).filter(Boolean))].join(", ");
  const calm = !b.door?.need;

  return (
    <div className={css.page}>
      <Link href="/admin/bookings" className={css.back}><ArrowLeft aria-hidden />Bookings</Link>

      <section className={css.top}>
        <header>
          <div><h1>{guest.name ?? "Guest not named"}</h1><p>{stay}, {dayWords(b.checkIn)} to {dayWords(b.checkOut)}</p></div>
          <div><b data-need={calm ? undefined : ""}>{doorInWords(b)}</b><p>{tsh(total)}{nights > 1 ? `, ${tsh(total / nights)} a night` : ""}</p></div>
        </header>
        <Door stay={b} guest={guest} owner={owner} place={stay} />
        <footer>
          <span>{nights} {nights === 1 ? "night" : "nights"}</span>
          {b.createdAt ? <span>Booked {when(b.createdAt)}</span> : null}
          <span>Booking {b.id}<CopyIt text={String(b.id)} what="booking number" /></span>
        </footer>
      </section>

      <RelocateStay key={b.reference} booking={b} reload={load} />
      <section className={css.meet} aria-label="Who, where and the code">
        <Person Icon={User} name="Guest" who={guest} />
        <Person Icon={UserRound} name="Owner" who={owner} side="owner">{habit && (habit.right || habit.wrong) ? <span>Last {habit.days} days: {habit.right} right {habit.right === 1 ? "code" : "codes"}, {habit.wrong} wrong</span> : null}</Person>
        <div className={css.place}><h2><MapPin aria-hidden />Place</h2><b>{stay}</b><span>{[tidy(b.property?.type), place].filter(Boolean).join(", ") || "No address saved"}</span></div>
        <div className={css.key} data-code={b.code?.codeVisible ? b.code.status : undefined}>
          <i aria-hidden><KeyRound /></i><h2>Check-in code</h2>
          {b.code?.codeVisible ? <><b className={css.code}>{b.code.codeVisible}<CopyIt text={b.code.codeVisible} what="check-in code" /></b><span>{CODES[b.code.status] ?? tidy(b.code.status)}{b.code.usedAt ? ` ${when(b.code.usedAt)}` : b.code.generatedAt ? `, made ${when(b.code.generatedAt)}` : ""}</span></>
            : <span>{String(b.status).toUpperCase() === "NEW" ? "Made by itself once the booking is paid." : "No code on this booking."}</span>}
          {b.code?.status === "ACTIVE" ? <div className={css.act}>{closing
            ? <><span role="alert">The guest can never use it again.</span><button type="button" className={css.warm} disabled={busy === "code"} onClick={() => void closeCode()}>{busy === "code" ? <Loader2 className={css.spin} aria-hidden /> : null}Yes, close it</button><button type="button" className={css.plain} onClick={() => setClosing(false)}>Keep it</button></>
            : <button type="button" className={css.plain} onClick={() => setClosing(true)}>Close this code</button>}</div> : null}
        </div>
        <div className={css.room}>
          <h2><DoorClosed aria-hidden />Room</h2>
          <form onSubmit={(event) => void changeRoom(event)}>
            <input value={room} maxLength={50} disabled={busy === "room"} onChange={(event) => setRoom(event.target.value)} placeholder="For example A-101" aria-label="Room code" />
            <button type="submit" className={css.plain} disabled={busy === "room" || !room.trim() || room.trim() === (b.roomCode ?? "")}>{busy === "room" ? <Loader2 className={css.spin} aria-hidden /> : null}{b.roomCode ? "Change" : "Set room"}</button>
          </form>
        </div>
      </section>

      <ul className={css.facts}>
        <CodeRequests bookingId={Number(b.id)} />
        {b.cancelReason ? <Line Icon={MessageSquare} name="Cancelled"><b>{b.cancelReason}</b>{b.canceledAt ? <span>{when(b.canceledAt)}</span> : null}</Line> : null}
        {b.notes ? <Line Icon={StickyNote} name="Notes"><p>{b.notes}</p></Line> : null}
        {review ? (
          <Line Icon={Star} name="Review">
            <b className={css.stars} role="img" aria-label={`${review.rating} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} data-on={n <= review.rating ? "" : undefined} aria-hidden />)}</b>
            {review.title ? <b>{review.title}</b> : null}{review.comment ? <p>{review.comment}</p> : null}<span>{when(review.createdAt)}</span>
            {review.ownerResponse ? <blockquote><b>The owner answered</b><p>{review.ownerResponse}</p>{review.ownerResponseAt ? <span>{when(review.ownerResponseAt)}</span> : null}</blockquote> : null}
          </Line>
        ) : String(b.status).toUpperCase() === "CHECKED_OUT" ? <Line Icon={Star} name="Review"><span>No review yet</span></Line> : null}
      </ul>
    </div>
  );
}
