"use client";

/**
 * Owner "Request a NoLSAF visit" (docs/SALES_VISIT_REQUESTS.md): three short
 * steps on a page of its own. No partner is listed here: NoLSAF routes the
 * request to a verified Sales Partner, who calls the owner. The `website`
 * field is a hidden bot trap.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { noteAct } from "@/lib/visitSteps";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BadgeCheck, BedDouble, Building2, CalendarCheck, Check, CircleHelp, Home, Hotel, Layers, Loader2, Minus, Palmtree, PhoneCall, Plus, Tent, Trees, UserRound } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { visitGaps, type VisitGaps } from "@/lib/visitRequest";
import PhoneCode from "./PhoneCode";
import css from "./visit.module.css";

type Region = { code: string; name: string };
type EventAt = { by: string; slug: string; name: string; city: string; region: string };

const TYPES = [["Hotel", Hotel], ["Lodge", Trees], ["Guest house", BedDouble], ["Apartment", Building2], ["Villa", Palmtree], ["Home", Home], ["Camp", Tent], ["Other", Layers]] as const;
const INTERESTS = [
  ["MARKETPLACE", CalendarCheck, "Bookings on NoLSAF", "Guests find, book and pay online"],
  ["NRMS", Building2, "Run it with NRMS", "Rooms, front desk and reports"],
  ["NRMS_AND_MARKETPLACE", Layers, "Both", "Bookings, and NRMS to run it"],
  ["NOT_SURE", CircleHelp, "Not sure yet", "Explain it to me"],
] as const;
const STEPS = [["Your place", Home], ["Your need", Layers], ["Your phone", PhoneCall]] as const;
const AFTER = [["We call you", "Usually within two working days", PhoneCall], ["You check the ID card", "Scan its QR code before you share anything", BadgeCheck], ["We help you start", "The visit is free", UserRound]] as const;
/** More regions than this read better as a list. */
const REGION_CHIPS = 10;
const ELSEWHERE = "OTHER";
const ASK = ["Where is your place?", "What would help you most?", "Where can we call you?"];

export default function VisitRequestForm() {
  const [regions, setRegions] = useState<Region[]>([]);
  const [event, setEvent] = useState<EventAt | null>(null);
  const [form, setForm] = useState({ contactName: "", contactPhone: "", contactEmail: "", propertyName: "", propertyType: "", estimatedRooms: "", regionCode: "", location: "", interest: "NOT_SURE", message: "", owns: false, consent: false, website: "" });
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** A code is on its way to this phone; the request is saved once it is read back. */
  const [asked, setAsked] = useState<{ phone: string; minutes: number; sentAt: number } | null>(null);
  const waiting = asked !== null;
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ ref: string; repeat: boolean } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    apiClient.get<{ regions?: Region[] }>("/api/public/visit-requests/regions").then((res) => res.data?.regions ?? []).catch(() => [] as Region[]).then((list) => {
      setRegions(list);
      if (!list.length) setForm((now) => ({ ...now, regionCode: ELSEWHERE }));
    });
  }, []);

  // An owner sent here by an event keeps it: the partner who calls then knows what the visit is about.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search), slug = query.get("event") ?? "", city = query.get("city") ?? "", by = query.get("by") ?? "";
    if (!/^[a-z0-9-]{1,90}$/.test(slug) || !/^[a-z0-9-]{0,60}$/.test(city)) return;
    apiClient.get<{ event: { name: string; places: Array<{ slug: string; region: string }> }; city: string }>(`/api/public/event-stays/${slug}/owners`, { params: { city } }).then(({ data }) => {
      const region = data.event.places.find((p) => p.slug === data.city)?.region ?? "";
      setEvent({ by: /^[a-f0-9]{20}$/.test(by) ? by : "", slug, name: data.event.name, city: data.city, region });
      setForm((now) => ({ ...now, interest: now.interest === "NOT_SURE" ? "MARKETPLACE" : now.interest, location: now.location || region, message: now.message || `I would like to open my place for ${data.event.name}${region ? ` in ${region}` : ""}.` }));
    }).catch(() => undefined);
  }, []);

  // A new step is read from its question, by eye and by screen reader.
  useEffect(() => {
    if (!moved.current) return;
    if (!waiting) title.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step, done, waiting]);

  // Some places are outside every region NoLSAF has, and the list may not load: neither may stop an owner.
  const areas = [...regions, { code: ELSEWHERE, name: "Another region" }];
  const set = (key: keyof typeof form, value: string | boolean) => { setForm((now) => ({ ...now, [key]: value })); setError(""); };
  const rooms = Number(form.estimatedRooms) || 0;
  // Nothing is marked before the first try; after it, each mark goes as soon as its field is right.
  const gaps: VisitGaps = tried ? visitGaps(form, step) : {};
  const go = (to: number, marked = false) => { moved.current = true; setError(""); setTried(marked); setAsked(null); setCode(""); setStep(to); };
  const note = (key: keyof VisitGaps): ReactNode => (gaps[key] ? <small className={css.gap} id={`vr-gap-${key}`} role="alert">{gaps[key]}</small> : null);
  const mark = (key: keyof VisitGaps) => ({ "aria-invalid": gaps[key] ? true : undefined, "aria-describedby": gaps[key] ? `vr-gap-${key}` : undefined });

  /** Without a code this asks for one by SMS; with it, the request is sent. */
  const send = async (read?: string) => {
    setBusy(true); setError("");
    try {
      const { data } = await apiClient.post<{ ref: string; repeat?: boolean; codeSent?: boolean; phone?: string; minutes?: number }>("/api/public/visit-requests", { ...form, estimatedRooms: rooms, ...(event ? { event: event.slug, city: event.city, by: event.by || null } : {}), ...(read ? { code: read } : {}) });
      moved.current = true;
      if (data.codeSent) { setCode(""); setAsked({ phone: data.phone || form.contactPhone, minutes: data.minutes ?? 5, sentAt: Date.now() }); }
      else { setDone({ ref: data.ref, repeat: Boolean(data.repeat) }); noteAct("SENT", "Visit request"); }
    } catch (cause: any) {
      if (cause?.response?.data?.code) setCode("");
      setError(cause?.response?.data?.error || "Could not send your request. Please check your connection and try again.");
    } finally { setBusy(false); }
  };
  const typed = (value: string) => { setCode(value); setError(""); if (value.length === 6 && !busy) void send(value); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (asked) { if (code.length === 6) await send(code); else setError("Write the 6 numbers from the SMS."); return; }
    if (Object.keys(visitGaps(form, step)).length) {
      setTried(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-visit] [aria-invalid]")?.focus());
      return;
    }
    if (step < 2) { go(step + 1); return; }
    // Whatever changed since, the first step is still needed.
    if (Object.keys(visitGaps(form, 0)).length) { go(0, true); return; }
    await send();
  };

  const back = event ? `/public/events/${event.slug}/owners?city=${event.city}${event.by ? `&by=${event.by}` : ""}` : "/";
  const first = form.contactName.trim().split(/\s+/)[0];

  return (
    <main className={css.page}>
      <header className={css.top}><Link href="/">NoLSAF</Link><em>Quality Stay for Every Wallet</em><Link href={back}><ArrowLeft aria-hidden />{event ? "Back to the event" : "Home"}</Link></header>

      <div className={css.sheet}>
        <aside className={css.side}>
          <p>{event ? `For ${event.name}${event.region ? ` in ${event.region}` : ""}` : "For property owners"}</p>
          <h1>Someone from NoLSAF, at your door</h1>
          <ol className={css.after} data-sent={done ? "" : undefined}>
            {AFTER.map(([name, note, Icon]) => <li key={name}><i aria-hidden><Icon /></i><p><b>{name}</b><span>{note}</span></p></li>)}
          </ol>
          <p className={css.verify}>Check a card at <Link href="/verify/sales">nolsaf.com/verify/sales</Link></p>
        </aside>

        {done ? (
          <section className={css.done} role="status">
            <i aria-hidden><Check /></i>
            <h2 ref={title} tabIndex={-1}>{done.repeat ? "We already have your request" : `Thank you${first ? `, ${first}` : ""}`}</h2>
            <p>{done.repeat ? "Your earlier request is still open, so there is only one." : "A NoLSAF Sales Partner will call you soon."}</p>
            <div className={css.ref}><span>Your request number</span><b>{done.ref}</b></div>
            <Link href={back}>{event ? `Back to ${event.name}` : "Go to NoLSAF"}<ArrowRight aria-hidden /></Link>
          </section>
        ) : (
          <form onSubmit={submit} noValidate className={css.form} data-visit>
            <ol className={css.steps} aria-label="Steps">
              {STEPS.map(([name, Icon], i) => <li key={name} data-is={i < step ? "past" : i === step ? "now" : undefined}><button type="button" disabled={i >= step || busy} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}><i aria-hidden>{i < step ? <Check /> : <Icon />}</i>{name}</button></li>)}
            </ol>

            <div key={asked ? "code" : step} className={css.body}>
              <h2 ref={title} tabIndex={-1}>{asked ? "Write the code from your SMS" : ASK[step]}</h2>
              {asked ? (
                <PhoneCode {...asked} value={code} bad={Boolean(error) && !code} busy={busy} onChange={typed} onAgain={() => void send()} />
              ) : step === 0 ? (
                <>
                  <div className={css.kind}><div role="group" aria-label="Type of property" className={css.types} data-gap={gaps.propertyType ? "" : undefined}>
                    {TYPES.map(([type, Icon], i) => <button key={type} type="button" aria-pressed={form.propertyType === type} {...(i ? {} : mark("propertyType"))} onClick={() => set("propertyType", type)}><Icon aria-hidden />{type}</button>)}
                  </div>{note("propertyType")}</div>
                  <div className={css.pair}>
                    <label><span>Property name</span><input required maxLength={200} {...mark("propertyName")} value={form.propertyName} onChange={(e) => set("propertyName", e.target.value)} />{note("propertyName")}</label>
                    <div className={css.rooms}><label htmlFor="vr-rooms">Rooms, about</label><div data-gap={gaps.estimatedRooms ? "" : undefined}>
                      <button type="button" aria-label="Fewer rooms" disabled={rooms < 1} onClick={() => set("estimatedRooms", rooms > 1 ? String(rooms - 1) : "")}><Minus aria-hidden /></button>
                      <input id="vr-rooms" required {...mark("estimatedRooms")} inputMode="numeric" maxLength={4} placeholder="0" value={form.estimatedRooms} onChange={(e) => set("estimatedRooms", e.target.value.replace(/\D/g, "").replace(/^0+/, ""))} />
                      <button type="button" aria-label="More rooms" disabled={rooms >= 5000} onClick={() => set("estimatedRooms", String(rooms + 1))}><Plus aria-hidden /></button>
                    </div>{note("estimatedRooms")}</div>
                  </div>
                  <label><span>Town or area</span><input required maxLength={200} placeholder="Mikocheni, Dar es Salaam" {...mark("location")} value={form.location} onChange={(e) => set("location", e.target.value)} />{note("location")}</label>
                  {!regions.length ? null : areas.length > REGION_CHIPS ? (
                    <label><span>Region</span><select required {...mark("regionCode")} value={form.regionCode} onChange={(e) => set("regionCode", e.target.value)}><option value="" disabled>Choose the region</option>{areas.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select>{note("regionCode")}</label>
                  ) : (
                    <div role="group" aria-labelledby="vr-region"><span id="vr-region" className={css.label}>Region</span><div className={css.chips} data-gap={gaps.regionCode ? "" : undefined}>{areas.map((r, i) => <button key={r.code} type="button" {...(i ? {} : mark("regionCode"))} aria-pressed={form.regionCode === r.code} onClick={() => set("regionCode", r.code)}>{r.name}</button>)}</div>{note("regionCode")}</div>
                  )}
                </>
              ) : step === 1 ? (
                <>
                  <div role="radiogroup" aria-label={ASK[1]} className={css.needs}>
                    {INTERESTS.map(([value, Icon, name, note]) => <label key={value}><input type="radio" name="interest" value={value} checked={form.interest === value} onChange={() => set("interest", value)} /><i aria-hidden><Icon /></i><span><b>{name}</b><small>{note}</small></span></label>)}
                  </div>
                  <label><span>Anything to add? <em>optional</em></span><textarea rows={3} maxLength={1000} value={form.message} onChange={(e) => set("message", e.target.value)} /></label>
                </>
              ) : (
                <>
                  <div className={css.half}>
                    <label><span>Your name</span><input required maxLength={160} autoComplete="name" {...mark("contactName")} value={form.contactName} onChange={(e) => set("contactName", e.target.value)} />{note("contactName")}</label>
                    <label><span>Phone number</span><input required type="tel" inputMode="tel" maxLength={40} autoComplete="tel" placeholder="07XX XXX XXX" {...mark("contactPhone")} value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />{note("contactPhone")}</label>
                  </div>
                  <label><span>Email <em>optional</em></span><input type="email" maxLength={190} autoComplete="email" {...mark("contactEmail")} value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />{note("contactEmail")}</label>
                  <div className={css.agrees}>
                  <label className={css.agree}><input type="checkbox" required {...mark("owns")} checked={form.owns} onChange={(e) => set("owns", e.target.checked)} /><span>I own or manage this property{note("owns")}</span></label>
                  <label className={css.agree}><input type="checkbox" required {...mark("consent")} checked={form.consent} onChange={(e) => set("consent", e.target.checked)} /><span>NoLSAF and one Sales Partner may contact me about this visit. <Link href="/privacy" target="_blank">Privacy policy</Link>{note("consent")}</span></label>
                  </div>
                </>
              )}
            </div>

            {/* Hidden from people. Bots that fill every field are ignored. */}
            <div aria-hidden="true" className={css.trap}><label htmlFor="vr-website">Website</label><input id="vr-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} /></div>

            {error ? <p className={css.error} role="alert">{error}</p> : null}
            <div className={css.go}>
              {step ? <button type="button" disabled={busy} onClick={() => go(asked ? step : step - 1)}><ArrowLeft aria-hidden />{asked ? "Change number" : "Back"}</button> : <Link href="/account/register?role=owner">I will list it myself</Link>}
              <button type="submit" disabled={busy} data-main>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}{busy ? (asked ? "Checking" : "Sending") : asked ? "Send my request" : step < 2 ? "Continue" : "Send me a code"}{busy ? null : <ArrowRight aria-hidden />}</button>
            </div>
          </form>
        )}
      </div>
      <footer className={css.end}><span>Your phone number is seen only by NoLSAF and the one partner we send.</span><nav aria-label="More from NoLSAF"><Link href="/help">Help</Link><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link></nav></footer>
    </main>
  );
}
