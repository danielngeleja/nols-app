"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Clock3, KeyRound, ScanLine, Send, UserRound, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import GuestCodeRequestDialog from "@/components/owner-bookings/GuestCodeRequestDialog";
import useConnection from "@/components/useConnection";
import CodeScanner from "@/components/owner/CodeScanner";
import { cannotBeCode, cleanCode, CODE_LENGTH, codeFrom, kindOf, passWords, safeReturn, type Eligibility, type Pass } from "@/components/owner/checkIn";
import { progress, shortDay, type OwnerBooking } from "@/components/owner/bookingRow";
import { easyName, plural, tzs } from "@/components/owner/lineDays";
import css from "@/components/owner/check-in.module.css";

const EAT = "Africa/Dar_es_Salaam";
const FULL_LIST = 4;
/** Wrong codes in a row before the wait, as the server counts them. */
const TRIES = 3;

type Room = { roomAssignmentRequired: boolean; reservationReference: string | null } | null;
type Handoff = { guestName: string; propertyName: string; checkIn: string };

type State =
  | { at: "waiting" }
  | { at: "checking" }
  /** `note` is set when the code could not be right, so it was never sent. */
  | { at: "wrong"; note?: string; said?: string; left?: number | null }
  | { at: "offline"; note: string }
  | { at: "locked"; until: number }
  | { at: "pass"; pass: Pass; eligibility: Eligibility | null; room: string | null }
  | { at: "in"; pass: Pass; time: string; opens: string | null; invoice?: boolean };

const clock = (at: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: EAT }).format(at);

export default function CheckInPage() {
  const router = useRouter();
  const connection = useConnection();
  const input = useRef<HTMLInputElement>(null);
  const turn = useRef(0);
  const busy = useRef(false);
  const [code, setCode] = useState("");
  const [state, setState] = useState<State>({ at: "waiting" });
  const [now, setNow] = useState(() => Date.now());
  const [scanning, setScanning] = useState(false);
  const [lost, setLost] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [expected, setExpected] = useState<{ items: OwnerBooking[]; count: number } | null>(null);
  const [phone, setPhone] = useState("");
  const [back, setBack] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);

  // NRMS passes an opaque reference; the signed-in API turns it into names, so
  // no guest's name is ever in the address.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setBack(safeReturn(query.get("return")));
    const reference = query.get("handoff")?.trim();
    if (!reference) return;
    let here = true;
    apiClient.get<Handoff>(`/api/owner/bookings/handoff/${encodeURIComponent(reference)}`)
      .then(({ data }) => { if (here) setHandoff(data); })
      .catch(() => { if (here) setError("This arrival did not load from the front desk. The guest's code still works here."); });
    return () => { here = false; };
  }, []);

  const loadExpected = useCallback(async () => {
    try {
      const { data } = await apiClient.get<{ items: OwnerBooking[]; today: { arriving: number; missed: number } }>("/api/owner/bookings/list", { params: { stage: "waiting" } });
      setExpected({ items: data.items.filter((b) => b.group === "arriving" || b.group === "missed").slice(0, FULL_LIST), count: data.today.arriving + data.today.missed });
    } catch { /* Checking a code works without this list. */ }
  }, []);
  useEffect(() => { void loadExpected(); }, [loadExpected]);

  useEffect(() => {
    let here = true;
    fetch("/api/public/support").then((r) => (r.ok ? r.json() : null)).then((d) => { if (here && d?.supportPhone) setPhone(String(d.supportPhone)); }).catch(() => {});
    return () => { here = false; };
  }, []);

  const roomLink = useCallback((reference: string | null | undefined) =>
    reference ? `/owner/nrms/reservations?reservation=${encodeURIComponent(reference)}&assign=1` : back ?? "/owner/nrms/reservations", [back]);

  const refused = useCallback((err: any) => {
    const status = Number(err?.response?.status);
    const data = err?.response?.data ?? {};
    if (!err?.response) return setState({ at: "offline", note: "Your phone or computer could not reach NoLSAF." });
    if (status === 429) return setState({ at: "locked", until: Number(data.lockedUntil) || Date.now() + (Number(data.retryAfterSeconds) || 60) * 1000 });
    if (status !== 400) return setState({ at: "offline", note: "NoLSAF could not check the code just now." });
    setState({ at: "wrong", said: typeof data.error === "string" ? data.error : undefined, left: typeof data.remainingAttempts === "number" ? data.remainingAttempts : null });
  }, []);

  const check = useCallback(async (value: string) => {
    if (cannotBeCode(value)) return setState({ at: "wrong", note: "A NoLSAF code never has a 0 or a 1. Look at it again." });
    const mine = ++turn.current;
    setState({ at: "checking" });
    setError(null);
    setAgreed(false);
    try {
      const { data } = await apiClient.post<{ details: Pass | null; eligibility?: Eligibility; nrms?: Room }>("/api/owner/bookings/validate", { code: value });
      if (mine !== turn.current) return;
      if (!data?.details) return setState({ at: "offline", note: "NoLSAF could not check the code just now." });
      setNow(Date.now());
      setState({ at: "pass", pass: data.details, eligibility: data.eligibility ?? null, room: data.nrms?.roomAssignmentRequired ? roomLink(data.nrms.reservationReference) : null });
    } catch (err) {
      if (mine === turn.current) refused(err);
    }
  }, [refused, roomLink]);

  // Sent only when all eight are there, after a short breath to see them.
  useEffect(() => {
    if (state.at !== "waiting" || code.length !== CODE_LENGTH) return;
    const wait = window.setTimeout(() => void check(code), 350);
    return () => window.clearTimeout(wait);
  }, [code, state.at, check]);

  const again = () => {
    turn.current += 1;
    setCode("");
    setState({ at: "waiting" });
    setError(null);
    setAgreed(false);
    window.setTimeout(() => input.current?.focus(), 0);
  };

  // The wait after too many wrong codes.
  const until = state.at === "locked" ? state.until : 0;
  useEffect(() => {
    if (!until) return;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= until) { setCode(""); setState({ at: "waiting" }); }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [until]);

  // A room given in the other tab is noticed when the owner comes back here.
  const needsRoom = state.at === "pass" && Boolean(state.room);
  const lookForRoom = useCallback(async () => {
    try {
      const { data } = await apiClient.post<{ nrms?: Room }>("/api/owner/bookings/validate", { code });
      setState((old) => (old.at === "pass" ? { ...old, room: data?.nrms?.roomAssignmentRequired ? roomLink(data.nrms.reservationReference) : null } : old));
    } catch { /* The server checks the room again on confirm. */ }
  }, [code, roomLink]);
  useEffect(() => {
    if (!needsRoom) return;
    const seen = () => { if (document.visibilityState === "visible") void lookForRoom(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [needsRoom, lookForRoom]);

  const confirm = async () => {
    if (state.at !== "pass" || busy.current) return;
    if (!agreed) return setError("Tick the Disbursement Policy first.");
    const { pass } = state;
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      await apiClient.post("/api/owner/bookings/confirm-checkin", {
        bookingId: pass.bookingId,
        code,
        consent: {
          accepted: true,
          method: "checkbox",
          termsVersion: process.env.NEXT_PUBLIC_TERMS_VERSION ?? "v1",
          disbursementVersion: process.env.NEXT_PUBLIC_DISBURSEMENT_POLICY_VERSION ?? "v1",
        },
        clientSnapshot: {
          fullName: pass.personal.fullName,
          phone: pass.personal.phone,
          property: pass.property.title,
          roomType: pass.booking.roomType,
          nights: pass.booking.nights,
          amountPaid: pass.booking.ownerBaseAmount ?? pass.booking.totalAmount,
          nationality: pass.personal.nationality,
        },
      });
      window.dispatchEvent(new Event("nols:checkedin-changed"));
      // Started at the NRMS front desk: the arrival goes on there.
      if (back) return router.push(back);
      const time = clock(Date.now());
      setState({ at: "in", pass, time, opens: null });
      void loadExpected();
      // When its money opens, if that is already decided.
      const { data } = await apiClient.get("/api/owner/payouts/releases").catch(() => ({ data: null }));
      if (data && data.enabled === false) setState((old) => (old.at === "in" && old.pass === pass ? { ...old, invoice: true } : old));
      const release = data?.releases?.find((r: any) => r.bookingReference === pass.bookingReference);
      if (release?.stage === "UNLOCKING" && release.releaseAt) {
        const at = new Date(release.releaseAt).getTime();
        setState((old) => (old.at === "in" && old.pass === pass ? { ...old, opens: `${shortDay(release.releaseAt, Date.now())}, ${clock(at)} EAT` } : old));
      }
    } catch (err: any) {
      const data = err?.response?.data ?? {};
      if (data.code === "ROOM_ASSIGNMENT_REQUIRED") setState({ ...state, room: roomLink(data.reservationReference) });
      else if (Number(err?.response?.status) === 429) refused(err);
      else setError(!err?.response ? "The internet dropped. Press the button again, a guest is never checked in twice." : data.error ?? "The check-in was not saved. Try again.");
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  const pass = state.at === "pass" || state.at === "in" ? state.pass : null;
  const words = pass ? passWords(pass, now) : null;
  const kind = state.at === "pass" ? kindOf(state.pass, state.eligibility) : null;
  const offline = connection === "off";
  const look = state.at === "pass" ? (kind === "go" ? (state.room ? "room" : "go_") : kind!) : state.at;
  const typing = state.at === "waiting";

  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const line: ReactNode = {
    waiting: offline ? "No internet" : code ? `${CODE_LENGTH - code.length} to go` : "Type or scan the code",
    checking: "Checking the code",
    wrong: <b>This code does not match</b>,
    offline: <b>Not checked</b>,
    locked: <b>Wait {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</b>,
    in: <b>Checked in at {state.at === "in" ? state.time : ""} EAT</b>,
    pass: <b>{{ go: "The code matches", early: "Right code, not today", ended: "This stay has ended", inside: "Already checked in", closed: "This code cannot be used" }[kind ?? "go"]}</b>,
  }[state.at];

  const help = phone && <span className={css.soft}>Guest here and stuck? Call NoLSAF <a className={css.link} href={`tel:${phone.replace(/[^+\d]/g, "")}`}>{phone}</a></span>;
  const details = words && pass && (
    <div className={css.pass}>
      <div>
        <p className={css.who}>{words.name}</p>
        {(words.phone || words.from) && <p className={css.soft}>{words.phone && <a href={`tel:${words.phone.replace(/[^+\d]/g, "")}`}>{words.phone}</a>}{words.phone && words.from ? ", " : ""}{words.from}</p>}
        {kind === "go" && <p className={css.ask}>Is this the person in front of you?</p>}
      </div>
      <div>
        <div className={css.dates}><span>{words.starts}</span><span>{words.ends}</span></div>
        <div className={css.stay} aria-hidden><u /><u /></div>
        <p className={css.soft}>{words.nights} at {words.home}{pass.booking.includeTransport ? ", coming with a NoLSAF ride" : ""}</p>
      </div>
      {words.share > 0 ? <div className={css.share}><span className={css.soft}>Your share</span><b>{tzs(words.share)}</b></div> : <span />}
    </div>
  );

  return (
    <div className="w-full pb-6">
      <section className={`${css.card} ${css[look] ?? ""}`} aria-label="Check in a guest">
        <header className={css.top}>
          <div>
            {back && <Link href={back} className={css.back}><ArrowLeft aria-hidden /> Front desk</Link>}
            <h1>{handoff ? `Check in ${easyName(handoff.guestName)}` : "Check in a guest"}</h1>
            <p className={css.soft}>{handoff ? `${easyName(handoff.propertyName)}, ${shortDay(handoff.checkIn, now)}. ` : ""}Ask the guest for the 8 characters of their booking code.</p>
          </div>
          <button type="button" className={css.ghost} disabled={state.at === "locked" || sending} onClick={() => setScanning(true)}><ScanLine aria-hidden /> Scan instead</button>
        </header>

        <div className={css.stage}>
          <div className={css.scene}>
            <div className={css.face} aria-hidden>{words ? words.initials : <UserRound />}</div>
            <div className={css.middle}>
              <div className={css.wire} aria-hidden><i /></div>
              <div className={css.slots}>
                {Array.from({ length: CODE_LENGTH }, (_, i) => <span key={i} aria-hidden className={typing && i === code.length ? css.at : undefined}>{code[i] ?? ""}</span>)}
                <input
                  ref={input}
                  data-field-focus
                  value={code}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={CODE_LENGTH}
                  aria-label="Guest's booking code, 8 characters"
                  readOnly={!typing && state.at !== "wrong"}
                  disabled={state.at === "locked"}
                  onChange={(e) => {
                    if (state.at === "wrong") setState({ at: "waiting" });
                    setCode(cleanCode(e.target.value));
                  }}
                  onPaste={(e) => {
                    const found = codeFrom(e.clipboardData.getData("text"));
                    if (!found || (!typing && state.at !== "wrong")) return;
                    e.preventDefault();
                    setCode(found);
                    setState({ at: "waiting" });
                  }}
                />
              </div>
            </div>
            <Door />
          </div>
          <div className={css.names}>
            <span>{words?.first ?? (handoff ? easyName(handoff.guestName).split(" ")[0] : "Guest")}</span>
            <span role="status">{line}</span>
            <span>{state.at === "in" ? "Welcome" : kind === "early" ? `Opens ${words!.starts}` : words?.room || "Your home"}</span>
          </div>
        </div>

        <div className={css.below}>
          {(state.at === "waiting" || state.at === "checking") && (
            <div>
              {expected && expected.items.length > 0 ? (
                <>
                  <p className={css.title}>Expected now</p>
                  <ul className={css.chips}>
                    {expected.items.map((b) => (
                      <li key={b.bookingReference} className={b.group === "missed" ? css.late : undefined}>
                        <b>{easyName(b.guestName)}</b>
                        <span>{progress(b, now).words.replace(", no code yet", "")}{b.rooms > 1 ? `, ${plural(b.rooms, "room", "rooms")}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : expected ? <p className={css.title}>Nobody else is expected today</p> : null}
              {error && <p className={css.error} role="alert">{error}</p>}
              <div className={css.end}>
                <span className={css.soft}>Guest lost the code? <button type="button" className={css.link} onClick={() => setLost(true)}>Send it to them again</button></span>
                {expected && expected.count > expected.items.length && <Link href="/owner/bookings?tab=waiting" className={css.link}>See all {expected.count}</Link>}
              </div>
            </div>
          )}

          {state.at === "wrong" && (
            <div className={css.fade}>
              <p className={`${css.title} ${css.warn}`}>{state.note ?? "No booking of yours has this code. Nobody was checked in."}</p>
              {state.said && !/invalid|not found|expired/i.test(state.said) && <p className={css.soft}>{state.said}</p>}
              <ul className={css.chips}>
                <li><b>S or 5, B or 8, Z or 2</b><span>are easy to mix up</span></li>
                <li><b>Another home</b><span>a code opens only its own home</span></li>
                <li><b>An old booking</b><span>ask for the newest receipt</span></li>
              </ul>
              <div className={css.end}>
                {state.note ? <span className={css.soft}>No try was used.</span> : typeof state.left === "number" ? (
                  <div className={css.tries}>
                    <span aria-hidden>{Array.from({ length: Math.max(TRIES, state.left) }, (_, i) => <i key={i} data-used={i >= (state.left ?? 0) || undefined}>{i >= (state.left ?? 0) ? <X /> : <KeyRound />}</i>)}</span>
                    <p><b>{plural(state.left, "try", "tries")} left</b><small>then a 5 minute wait</small></p>
                  </div>
                ) : <span />}
                <div className={css.buttons}>
                  <button type="button" className={css.ghost} onClick={() => setLost(true)}><Send aria-hidden /> Send the guest their code</button>
                  <button type="button" className={css.go} onClick={again}>Type it again</button>
                </div>
              </div>
            </div>
          )}

          {state.at === "offline" && (
            <div className={css.fade}>
              <p className={`${css.title} ${css.warn}`}>{state.note}</p>
              <p className={css.soft}>Nobody was checked in. Your code is still here.</p>
              <div className={css.end}>{help || <span />}<button type="button" className={css.go} onClick={() => void check(code)}>Try again</button></div>
            </div>
          )}

          {state.at === "locked" && (
            <div className={css.fade}>
              <p className={`${css.title} ${css.warn}`}>Too many wrong codes, so the door rests for a few minutes</p>
              <p className={css.soft}>This protects your guests from somebody guessing. It opens again by itself.</p>
              <div className={css.end}>{help}<button type="button" className={css.ghost} onClick={() => setLost(true)}><KeyRound aria-hidden /> Send the code to the guest</button></div>
            </div>
          )}

          {state.at === "pass" && kind === "go" && (
            <div className={css.fade}>
              {details}
              {state.room ? (
                <div className={css.need}>
                  <div><p className={`${css.title} ${css.warn}`}>Give {words!.first} a room first</p><p className={css.soft}>This home runs on NRMS. The code stays unused until a room is chosen.</p></div>
                  <div className={css.buttons}>
                    <button type="button" className={css.ghost} onClick={again}>Another code</button>
                    <a href={state.room} target="_blank" rel="noreferrer" className={css.go}>Choose the room</a>
                  </div>
                </div>
              ) : (
                <>
                  <div className={css.end}>
                    <label className={css.agree}>
                      <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(null); }} />
                      <i aria-hidden><Check strokeWidth={3.5} /></i>
                      <span>I agree to the <a href={process.env.NEXT_PUBLIC_DISBURSEMENT_POLICY_URL ?? "/owner/property-owner-disbursement-policy"} target="_blank" rel="noreferrer">Disbursement Policy</a></span>
                    </label>
                    <div className={css.buttons}>
                      <button type="button" className={css.ghost} disabled={sending} onClick={again}>No, another code</button>
                      <button type="button" className={css.go} disabled={sending} onClick={() => void confirm()}>{sending ? "Opening the door" : `Yes, check in ${words!.first}`}</button>
                    </div>
                  </div>
                  <p className={css.error} role="alert">{error}</p>
                </>
              )}
            </div>
          )}

          {state.at === "pass" && kind !== "go" && (
            <div className={css.fade}>
              {details}
              <div className={css.end}>
                <span className={css.soft}>
                  {kind === "early" ? "The code is good. Check it again on the day of arrival."
                    : kind === "inside" ? `${words!.first} is already in the house.`
                    : state.eligibility?.reason ?? "This booking cannot be checked in."}
                  {(kind === "ended" || kind === "closed") && <><br />{help}</>}
                </span>
                <div className={css.buttons}>
                  {kind === "inside" && <Link href={`/owner/bookings/checked-in/${encodeURIComponent(state.pass.bookingReference)}`} className={css.ghost}>Open the stay</Link>}
                  <button type="button" className={css.go} onClick={again}>Another guest</button>
                </div>
              </div>
            </div>
          )}

          {state.at === "in" && (
            <div className={`${css.fade} ${css.welcome}`}>
              <p className={css.who}>{words!.first} is in. Karibu!</p>
              <p className={css.soft}>{state.opens ? <><Clock3 size={14} style={{ verticalAlign: -2 }} aria-hidden /> {tzs(words!.share)} opens for withdrawal {state.opens}</> : `${words!.nights} at ${words!.home}, until ${words!.ends}`}</p>
              <div className={css.buttons}>
                {state.invoice
                  ? <Link href={`/owner/invoices/new?booking=${encodeURIComponent(state.pass.bookingReference)}`} className={css.ghost}>Create the invoice</Link>
                  : <Link href="/owner/bookings/checked-in" className={css.ghost}>Guests in the house</Link>}
                <button type="button" className={css.go} onClick={again}>Check in the next guest</button>
              </div>
            </div>
          )}
        </div>
      </section>

      {scanning && <CodeScanner onClose={() => { setScanning(false); window.setTimeout(() => input.current?.focus(), 0); }} onCode={(found) => { setScanning(false); setCode(found); void check(found); }} />}
      <GuestCodeRequestDialog open={lost} onClose={() => setLost(false)} />
    </div>
  );
}

function Door() {
  return (
    <svg className={css.door} viewBox="0 0 100 114" aria-hidden>
      <rect x="25" y="6" width="58" height="102" rx="3" fill="#a9dcca" />
      <path d="M54 42l12 10v18H42V52z" fill="#fff" />
      <g className={css.leaf}>
        <rect x="30" y="11" width="48" height="97" rx="2" fill="#02665e" />
        <rect x="37" y="19" width="34" height="30" rx="2" fill="#2f8573" />
        <rect x="37" y="59" width="34" height="40" rx="2" fill="#2f8573" />
        <circle cx="72.5" cy="54" r="2.8" fill="#dff2ec" />
      </g>
      <rect x="25" y="6" width="58" height="102" rx="3" fill="none" stroke="#02544d" strokeWidth="3" />
      <path d="M14 109h80" stroke="#02544d" strokeWidth="3" />
    </svg>
  );
}
