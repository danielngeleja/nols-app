"use client";

/**
 * "Also rent monthly" on a live nightly listing (docs/LONG_STAY_RENTALS.md
 * section 16). One calendar: a confirmed lease holds its room on the nightly
 * calendar, and nightly bookings shape when a lease can start. The nightly
 * listing stays on sale the whole time; NoLSAF reviews only the monthly part.
 *
 * Layout: the same as the rent and terms of a monthly home. Lines on the left,
 * one question on the right, what the tenant sees last, one main action at the
 * foot. The listing is addressed by its public key.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Banknote, Camera, CalendarCheck, CalendarDays, CalendarRange, Check, CircleAlert, FileText, HandCoins, Home, Info, KeyRound, Loader2, Lock, Minus, Pencil, PiggyBank, Plus, Power, ScrollText, Send, Sofa, Undo2, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { isLongStaySuppliedFurnishing } from "@/lib/listingInventory";
import { missingAreas, savedAlbums, type ListingPhoto, type MonthlyPhoto, type MonthlyPhotoGroup } from "@/lib/monthlyPhotos";
import { FURNITURE_ITEMS, furnitureNeeds, type FurnitureFacts, type FurnitureKey } from "@/lib/monthlyFurniture";
import { photoAreaLabel } from "@/lib/photoAreas";
import MonthlyFurniture from "@/components/longStay/MonthlyFurniture";
import MonthlyNotice from "@/components/longStay/MonthlyNotice";
import MonthlyPhotos from "@/components/longStay/MonthlyPhotos";
import LeasePreviewDialog from "@/components/longStay/LeasePreviewDialog";
import { Waiting } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import {
  EMPTY_LONG_STAY_TERMS,
  LongStayTermsDialog,
  readWholeTzs,
  longStayTermsComplete,
  longStayTermsForServer,
  longStayTermsFromServer,
  type LongStayTermsDraft,
} from "@/app/(owner)/owner/properties/add/_components/LongStayTermsCard";
import look from "@/app/(owner)/owner/properties/add/_components/LongStayTermsDialog.module.css";
import "@/styles/add-property.css";
import css from "./monthly-addon.module.css";

type Status = "DRAFT" | "PENDING" | "APPROVED" | "PAUSED" | "REJECTED";
type Addon = {
  status: Status;
  note: string | null;
  roomCode: string | null;
  maxLeases: number;
  turnoverDays: number;
  monthlyPriority: boolean;
  terms: any;
  bookingsOpen: boolean;
  /** Every unit type let by the month; null = the whole place. */
  rooms?: Array<{ roomCode: string; maxLeases: number; monthlyRent: number | null }> | null;
};
type Extra = { roomCode: string | null; items: string[] };
type RoomOption = { inherited?: string[]; supplied?: string[]; photos?: ListingPhoto[]; furniture?: FurnitureFacts; code: string; label: string; rooms: number };
/** One unit type's monthly line, as the owner edits it. rent "" = the main rent. */
type Line = { on: boolean; max: number; rent: string };

function linesFrom(rooms: RoomOption[], addon: Addon | null): Record<string, Line> {
  const saved = addon?.rooms ?? (addon?.roomCode ? [{ roomCode: addon.roomCode, maxLeases: addon.maxLeases, monthlyRent: null }] : null);
  return Object.fromEntries(rooms.map((r) => {
    const s = saved?.find((x) => x.roomCode === r.code);
    // Sold on demand: a new add-on offers every unit of every type; the owner switches off or lowers what they keep nightly.
    return [r.code, s ? { on: true, max: Math.min(r.rooms, s.maxLeases), rent: s.monthlyRent ? String(s.monthlyRent) : "" } : { on: !addon, max: r.rooms, rent: "" }];
  }));
}

const grouped = (v: string) => (v ? Number(v).toLocaleString("en-US") : "");
type Payload = { /** False when this kind of property never rents monthly. */ homeType?: boolean; sharedPhotos?: ListingPhoto[]; amenityGroups?: Record<string, string[]>; eligibility: string | null; rooms: RoomOption[]; addon: Addon | null; houseRules?: unknown };

/** The add-on's own living rules: the nightly listing's house rules are for nightly guests. */
type LivingRules = { smokingPolicy: string; overnightGuests: string; overnightNights: number; quietFrom: string; quietTo: string; other: string };
const NO_RULES: LivingRules = { smokingPolicy: "", overnightGuests: "", overnightNights: 7, quietFrom: "", quietTo: "", other: "" };
const RULE_TIMES = ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "00:00", "05:00", "06:00", "07:00", "08:00"];

function rulesFromServer(r: any): LivingRules {
  if (!r || typeof r !== "object") return NO_RULES;
  const [from = "", to = ""] = String(r.quietHours || "").split(" to ");
  return {
    smokingPolicy: ["outside", "none", "allowed"].includes(r.smokingPolicy) ? r.smokingPolicy : "",
    overnightGuests: ["allowed", "limited", "none"].includes(r.overnightGuests) ? r.overnightGuests : "",
    overnightNights: Number(r.overnightNights) || 7,
    quietFrom: from.trim(),
    quietTo: to.trim(),
    other: String(r.other || ""),
  };
}

/** As the API stores them (inside the terms' residencyRules) and the lease reads them. */
function rulesForServer(r: LivingRules) {
  return {
    smokingPolicy: r.smokingPolicy || null,
    overnightGuests: r.overnightGuests || null,
    overnightNights: r.overnightGuests === "limited" ? r.overnightNights : null,
    quietHours: r.quietFrom && r.quietTo ? `${r.quietFrom} to ${r.quietTo}` : null,
    other: r.other.trim() || null,
  };
}

/** The terms as saved: the living rules ride inside residencyRules. */
function termsPayload(t: LongStayTermsDraft, r: LivingRules, extras: Extra[] = [], photos: MonthlyPhotoGroup[] = []) {
  const base: any = longStayTermsForServer(t);
  return { ...base, residencyRules: { ...(base.residencyRules ?? {}), ...rulesForServer(r), ...(extras.length ? { monthlyAmenities: extras } : {}), ...(photos.length ? { monthlyPhotos: photos } : {}) } };
}

const NEEDS: Record<FurnitureKey, string> = { BED: "a bed in every bedroom", SEATING: "somewhere to sit", COOKING: "a stove or oven", TABLE: "a table", FRIDGE: "a fridge", WARDROBE: "a wardrobe" };
const TURNOVER = [0, 1, 2, 3, 5, 7];
const HORIZON = 60;
type Topic = "rent" | "homes" | "furniture" | "photos" | "extras" | "rules" | "calendar" | "preview";
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const FURNISHED: Record<string, string> = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" };

function money(value: number, currency: string) {
  return `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}

/** The saved terms, never empty of furniture: nightly guests stay here too. */
const termsFrom = (saved: unknown): LongStayTermsDraft => {
  const terms = longStayTermsFromServer(saved as any) ?? EMPTY_LONG_STAY_TERMS;
  return terms.furnished === "UNFURNISHED" ? { ...terms, furnished: null } : terms;
};

export default function MonthlyAddonDialog({ propertyKey, propertyTitle, onClose }: { propertyKey: string; propertyTitle: string; onClose: () => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [terms, setTerms] = useState<LongStayTermsDraft>(EMPTY_LONG_STAY_TERMS);
  const [rules, setRules] = useState<LivingRules>(NO_RULES);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [photos, setPhotos] = useState<MonthlyPhotoGroup[]>([]);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [turnover, setTurnover] = useState(2);
  const [priority, setPriority] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [topic, setTopic] = useState<Topic | null>("rent");
  const [extraFor, setExtraFor] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "submit" | "off" | "withdraw">("");
  const [leaseOpen, setLeaseOpen] = useState(false);
  const [readLeaseKey, setReadLeaseKey] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [failed, setFailed] = useState({ text: "", at: "" });
  const [notice, setNotice] = useState("");

  const adopt = useCallback((payload: Payload) => {
    setData(payload);
    const a = payload.addon;
    setTerms(termsFrom(a?.terms));
    setRules(rulesFromServer(a?.terms?.residencyRules));
    setExtras(a?.terms?.residencyRules?.monthlyAmenities ?? []);
    setPhotos(savedAlbums(a?.terms?.residencyRules?.monthlyPhotos));
    setLines(linesFrom(payload.rooms, a));
    setTurnover(a?.turnoverDays ?? 2);
    setPriority(Boolean(a?.monthlyPriority));
  }, []);

  const base = `/api/owner/long-stay/addon/${encodeURIComponent(propertyKey)}`;

  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<Payload>(base, { signal: controller.signal })
      .then(({ data: payload }) => { if (!controller.signal.aborted) adopt(payload); })
      .catch((e) => { if (!controller.signal.aborted) setLoadError(e?.response?.data?.error || "Could not load monthly renting for this listing."); });
    return () => controller.abort();
  }, [base, adopt, attempt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !termsOpen && !leaseOpen && !busy) onClose(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [termsOpen, leaseOpen, busy, onClose]);

  const addon = data?.addon ?? null;
  const rooms = data?.rooms ?? [];
  const wholeAllowed = rooms.length === 0 || (rooms.length === 1 && rooms[0].rooms <= 1);
  const roomChoices = wholeAllowed ? [] : rooms;
  const rent = Number(terms.monthlyRent) || 0;
  // The unit types let by the month, in listing order, as the API takes them.
  const picked = roomChoices
    .filter((r) => lines[r.code]?.on)
    .map((r) => ({ roomCode: r.code, label: r.label, rooms: r.rooms, maxLeases: Math.min(r.rooms, lines[r.code].max), monthlyRent: Number(lines[r.code].rent) || null }));
  const totalUnits = roomChoices.reduce((sum, room) => sum + room.rooms, 0);
  const monthlyUnits = picked.reduce((sum, room) => sum + room.maxLeases, 0);
  const roomsBody = wholeAllowed ? null : picked.map(({ roomCode, maxLeases, monthlyRent }) => ({ roomCode, maxLeases, monthlyRent }));
  const first = picked[0] ?? null;
  // The same fixed deposit applies to every room type. Check it against the
  // cheapest selected rent, including that type's own rent override.
  const lowestSelectedRent = picked.length
    ? Math.min(...picked.map((room) => room.monthlyRent || rent))
    : rent;
  const termsComplete = longStayTermsComplete({ ...terms, monthlyRent: lowestSelectedRent });
  const rulesComplete = Boolean(rules.smokingPolicy && rules.overnightGuests);
  const roomsComplete = wholeAllowed || picked.length > 0;
  // Ready to send: the terms, the living rules a tenant signs, and at least one type.
  const homes = wholeAllowed ? [{ code: null, label: "The whole place", photos: rooms[0]?.photos, furniture: rooms[0]?.furniture, supplied: rooms[0]?.supplied }] : roomChoices.filter((room) => lines[room.code]?.on);
  const albumOf = (code: string | null) => photos.find((group) => group.roomCode === code)?.photos ?? [];
  const album = photos.filter((group) => group.photos.length && homes.some(({ code }) => code === group.roomCode));
  const unseen = homes.filter(({ code }) => missingAreas(albumOf(code)).length);
  const photosComplete = !unseen.length;
  const addedTo = (code: string | null) => extras.find((entry) => entry.roomCode === code)?.items ?? [];
  const bare = homes.map((home) => ({ home, needs: furnitureNeeds(terms.furnished, home.furniture, addedTo(home.code)) })).filter(({ needs }) => needs.length);
  const furnitureComplete = terms.furnished != null && !bare.length;
  const stillNeeds = bare.length ? bare[0].needs.map((key) => NEEDS[key]).join(" and ") : "furnished or semi";
  const complete = termsComplete && rulesComplete && roomsComplete && furnitureComplete && photosComplete;
  const setLine = (code: string, patch: Partial<Line>) => setLines((all) => ({ ...all, [code]: { ...all[code], ...patch } }));

  // What changed since the saved add-on: review fields vs owner-only settings.
  const savedTerms = useMemo(() => JSON.stringify(termsPayload(longStayTermsFromServer(addon?.terms) ?? EMPTY_LONG_STAY_TERMS, rulesFromServer(addon?.terms?.residencyRules), addon?.terms?.residencyRules?.monthlyAmenities, savedAlbums(addon?.terms?.residencyRules?.monthlyPhotos))), [addon]);
  const savedRooms = useMemo(() => {
    if (!data || wholeAllowed) return "null";
    const saved = linesFrom(data.rooms, addon);
    return JSON.stringify(data.rooms.filter((r) => saved[r.code]?.on).map((r) => ({ roomCode: r.code, maxLeases: saved[r.code].max, monthlyRent: Number(saved[r.code].rent) || null })));
  }, [data, addon, wholeAllowed]);
  const targets = wholeAllowed ? [{ code: null, label: "Whole home", inherited: rooms[0]?.inherited }]
    : roomChoices.filter(room => lines[room.code]?.on);
  const activeExtras = extras.filter(entry => targets.some(target => target.code === entry.roomCode));
  const monthlyTerms = termsPayload(terms, rules, activeExtras, album);
  // What the previewed tenant receives: the layout's own beds and items, plus the ones added for monthly tenants.
  const previewed = first ? rooms.find(room => room.code === first.roomCode) : rooms[0];
  const leaseSupplied = terms.furnished === "UNFURNISHED" ? [] : Array.from(new Set([
    ...(previewed?.supplied ?? []),
    ...activeExtras.filter(entry => entry.roomCode === (first?.roomCode ?? null)).flatMap(entry => entry.items.filter(isLongStaySuppliedFurnishing)),
  ]));
  function toggleExtra(roomCode: string | null, item: string) {
    setExtras(previous => {
      const items = previous.find(entry => entry.roomCode === roomCode)?.items ?? [];
      const next = items.includes(item) ? items.filter(value => value !== item) : [...items, item];
      return [...previous.filter(entry => entry.roomCode !== roomCode), ...(next.length ? [{ roomCode, items: next }] : [])];
    });
  }
  const reviewDirty = !addon || savedTerms !== JSON.stringify(monthlyTerms) || savedRooms !== JSON.stringify(roomsBody);
  const settingsDirty = Boolean(addon) && (addon!.turnoverDays !== turnover || addon!.monthlyPriority !== priority);
  const dirty = reviewDirty || settingsDirty;
  const live = addon?.status === "APPROVED" || addon?.status === "PAUSED";
  const canSend = !addon || addon.status === "DRAFT" || addon.status === "REJECTED";
  // With NoLSAF: locked, so NoLSAF approves exactly what was sent.
  const locked = addon?.status === "PENDING";

  // The owner reads the lease these terms make before sending them; reading again after any change.
  const leaseKey = JSON.stringify([monthlyTerms, roomsBody]);
  const leaseRead = readLeaseKey === leaseKey;
  // A refusal is about the version that was sent, so it goes once something changes.
  const error = failed.at === leaseKey ? failed.text : "";
  const needsLease = complete && !leaseRead && (canSend || reviewDirty);

  const body = () => ({ terms: monthlyTerms, ...(roomsBody ? { rooms: roomsBody } : { roomCode: null, maxLeases: 1 }), turnoverDays: turnover, monthlyPriority: priority });

  const run = async (kind: "save" | "submit" | "off" | "withdraw", work: () => Promise<string>) => {
    setBusy(kind);
    setFailed({ text: "", at: "" });
    setNotice("");
    try {
      setNotice(await work());
    } catch (e: any) {
      setFailed({ at: leaseKey, text: e?.response?.data?.error || "That did not work. Try again." });
    } finally {
      setBusy("");
    }
  };

  const reload = async () => {
    const { data: payload } = await apiClient.get<Payload>(base);
    adopt(payload);
  };

  /** Saves what changed: settings alone need no review. */
  const save = () => run("save", async () => {
    if (addon && !reviewDirty && settingsDirty) {
      await apiClient.patch(`${base}/settings`, { turnoverDays: turnover, monthlyPriority: priority });
      await reload();
      return "Saved.";
    }
    await apiClient.put(base, body());
    await reload();
    return live ? "Saved. NoLSAF reviews the new terms before new tenants reserve. Running leases keep theirs." : "Saved as a draft.";
  });

  /** Draft or sent back: save anything changed, then send for review. */
  const send = () => run("submit", async () => {
    if (dirty || !addon) await apiClient.put(base, body());
    await apiClient.post(`${base}/submit`);
    await reload();
    return "Sent to NoLSAF. You will be told when it is reviewed.";
  });

  const withdraw = () => run("withdraw", async () => {
    await apiClient.post(`${base}/withdraw`);
    await reload();
    return "Taken back from review. Edit it, then send it again.";
  });

  const turnOff = () => run("off", async () => {
    const { data: result } = await apiClient.delete(base);
    setConfirmOff(false);
    await reload();
    const closed = Number(result?.reservationsClosed || 0);
    return `Monthly renting is off.${closed ? ` ${closed} open reservation${closed === 1 ? " was" : "s were"} closed and the tenant${closed === 1 ? " was" : "s were"} told.` : ""}`;
  });

  if (typeof document === "undefined") return null;
  const blocked = Boolean(data?.eligibility) && !addon;
  const stage = !addon || addon.status === "DRAFT" || addon.status === "REJECTED" ? 0 : addon.status === "PENDING" ? 1 : 2;
  const stages = ["Set up", "NoLSAF review", addon?.status === "PAUSED" ? "Paused" : "On sale"];
  const placeLabel = wholeAllowed ? "The whole place" : picked.length === 1 ? first!.label : picked.length ? "the monthly homes" : "One home";

  const rents = picked.length ? picked.map((room) => room.monthlyRent ?? rent) : [rent];
  const extraCount = (items: string[]) => items.filter((item) => !FURNITURE_ITEMS.has(item)).length;
  const added = activeExtras.reduce((sum, entry) => sum + extraCount(entry.items), 0);
  const depositText = terms.securityDepositMonths == null ? null : terms.securityDepositCustom ? money(Number(terms.securityDepositAmount), "TZS") : terms.securityDepositMonths === 0.5 ? "Half a month" : terms.securityDepositMonths ? many(terms.securityDepositMonths, "month") : "No deposit";
  const leaseText = terms.maxTermMonths ? `${terms.minTermMonths} to ${terms.maxTermMonths} months` : `${many(terms.minTermMonths, "month")} or more`;
  const extraTarget = targets.find((target) => target.code === extraFor) ?? targets[0];
  const photoHome = homes.find((home) => home.code === extraFor) ?? homes[0];
  const setAlbum = (roomCode: string | null, change: (photos: MonthlyPhoto[]) => MonthlyPhoto[]) => setPhotos((all) => [...all.filter((group) => group.roomCode !== roomCode), { roomCode, photos: change(all.find((group) => group.roomCode === roomCode)?.photos ?? []) }]);
  const cutoff = eatDayLabel(HORIZON);
  const goTo = (key: Topic) => { if (key === "furniture" && bare.length) setExtraFor(bare[0].home.code); if (key === "photos" && unseen.length) setExtraFor(unseen[0].code); setTopic(key); requestAnimationFrame(() => document.getElementById(`addon-line-${key}`)?.scrollIntoView({ block: "nearest" })); };

  const openTopic = (key: Topic) => {
    // Phones list the lines one under another: a second touch closes, and the opened line comes to the top.
    const narrow = window.matchMedia("(max-width: 767px)").matches;
    setTopic((now) => (now === key && narrow ? null : key));
    if (narrow && topic !== key) requestAnimationFrame(() => document.getElementById(`addon-line-${key}`)?.scrollIntoView({ block: "start" }));
  };
  /** One line of the menu, with its question right under it (beside it on a computer). */
  const line = (key: Topic, Icon: LucideIcon, name: string, value: ReactNode, missing: boolean, title: string, says: string, panel: () => ReactNode) => [
    <button key={key} id={`addon-line-${key}`} type="button" className={look.line} aria-expanded={topic === key} aria-controls={topic === key ? `addon-${key}` : undefined} data-open={topic === key || undefined} data-result={key === "preview" || undefined} onClick={() => openTopic(key)}>
      <Icon aria-hidden /><span><small>{name}</small><strong data-missing={missing || undefined}>{value}</strong></span>
    </button>,
    topic === key ? (
      <section key={`${key}-panel`} id={`addon-${key}`} className={look.panel} aria-labelledby={`addon-line-${key}`}>
        <header><h3>{title}</h3><p>{says}</p></header>
        <fieldset disabled={locked} className={css.fields}>{panel()}</fieldset>
      </section>
    ) : null,
  ];
  const spinner = <Loader2 className={css.spin} aria-hidden />;
  const lacks: Topic | null = !termsComplete ? "rent" : !roomsComplete ? "homes" : !furnitureComplete ? "furniture" : !photosComplete ? "photos" : !rulesComplete ? "rules" : null;

  // Nothing to set up here: a small card with the reason, not an empty window.
  if (loadError || blocked) return createPortal(
    <div className={css.back} data-small="" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="monthly-addon-title">
        <MonthlyNotice title={propertyTitle} says={loadError || data?.eligibility || ""} wrongType={!loadError && data?.homeType === false} onRetry={loadError ? () => { setLoadError(""); setAttempt((n) => n + 1); } : undefined} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );

  return createPortal(
    <div className={css.back} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy && !termsOpen && !leaseOpen) onClose(); }}>
      <div id="monthly-addon" role="dialog" aria-modal="true" aria-labelledby="monthly-addon-title" className={`${look.card} ${css.window}`}>
        <header className={`${look.head} ${css.head}`}>
          <div><p>Also rent monthly</p><h2 id="monthly-addon-title">{propertyTitle}</h2></div>
          {data ? (
            <ol className={css.way} aria-label="Progress">
              {stages.map((label, i) => <li key={label} data-on={i <= stage || undefined} aria-current={i === stage ? "step" : undefined}><i>{i < stage ? <Check aria-hidden /> : i + 1}</i>{label}</li>)}
            </ol>
          ) : <span />}
          <button type="button" className={css.close} onClick={onClose} disabled={Boolean(busy)} aria-label="Close"><X aria-hidden /></button>
        </header>

        {!data ? <div className={css.wait}><Waiting label="Loading monthly renting" /></div>
          : (
          <>
            {locked ? (
              <div className={css.strip}><Lock aria-hidden /><p><b>With NoLSAF for review.</b> Locked, so NoLSAF approves exactly what you sent.</p>
                <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={withdraw}>{busy === "withdraw" ? spinner : <Undo2 size={16} aria-hidden />}Withdraw to edit</button></div>
            ) : addon?.note && addon.status === "REJECTED" ? <div className={css.strip} data-tone="bad"><CircleAlert aria-hidden /><p><b>Sent back:</b> {addon.note}</p></div>
              : addon?.note && addon.status === "PAUSED" ? <div className={css.strip} data-tone="rest"><Power aria-hidden /><p><b>Paused by NoLSAF:</b> {addon.note}</p></div> : null}

            <div className={`${look.topics} ${css.lines}`}>
              {line("rent", Banknote, "Rent and terms", rent > 0 ? <>{money(rent, terms.currency)}{termsComplete ? null : ", unfinished"}</> : "Set the rent", !termsComplete, "Rent and terms", wholeAllowed ? "Everything here goes into the lease." : "Shared by every home. Each type can have its own rent.", () => (
                <>
                  <div className={css.figure}>
                    <p><small>Monthly rent</small><strong>{rent > 0 ? money(rent, terms.currency) : "Not set"}</strong></p>
                    <button type="button" className={rent > 0 ? pay.ghost : pay.go} onClick={() => setTermsOpen(true)}>{rent > 0 ? <Pencil size={16} aria-hidden /> : <Plus size={16} aria-hidden />}{rent > 0 ? "Change" : "Set rent and terms"}</button>
                  </div>
                  {terms.currency !== "TZS" ? <p className={look.warn}>Set the new rent in TZS.</p> : null}
                  <dl className={css.facts}>
                    {([[CalendarRange, "Lease", leaseText], [HandCoins, "Paid up front", many(terms.upfrontMonths, "month")], [PiggyBank, "Deposit", depositText], [CalendarCheck, "Notice to leave", terms.noticePeriodDays ? many(terms.noticePeriodDays, "day") : null], [Sofa, "Home", terms.furnished ? FURNISHED[terms.furnished] : null]] as Array<[LucideIcon, string, string | null]>)
                      .map(([Icon, name, value]) => <div key={name} data-missing={value ? undefined : ""}><dt><Icon aria-hidden />{name}</dt><dd>{value ?? "Not set"}</dd></div>)}
                  </dl>
                </>
              ))}

              {line("homes", Home, "Homes by the month", roomChoices.length ? (picked.length ? `${monthlyUnits} of ${totalUnits}` : "Choose at least one") : "The whole place", !roomsComplete, "Which homes go by the month?", roomChoices.length ? "They sell on demand, up to the number you set. The rest stay nightly." : "The whole place, one tenant at a time.", () => roomChoices.length ? (
                <>
                  <div className={css.share} aria-hidden><i style={{ flexGrow: monthlyUnits }} data-none={monthlyUnits ? undefined : ""} /><i style={{ flexGrow: totalUnits - monthlyUnits }} data-none={totalUnits > monthlyUnits ? undefined : ""} /></div>
                  <p className={css.counts} role="status"><b>{monthlyUnits} by the month</b><span>{totalUnits - monthlyUnits} nightly only</span></p>
                  {roomChoices.map((r) => {
                    const l = lines[r.code] ?? { on: false, max: r.rooms, rent: "" }, max = Math.min(r.rooms, Math.max(1, l.max));
                    return (
                      <div key={r.code} className={css.home}>
                        <header><div><h4>{r.label}</h4><p>{l.on ? `${max} of ${r.rooms} by the month` : `${r.rooms} nightly only`}</p></div>
                          <button type="button" role="switch" className={css.switch} aria-checked={l.on} aria-label={`Let ${r.label} by the month`} onClick={() => setLine(r.code, { on: !l.on, max: l.on ? l.max : r.rooms })} /></header>
                        {l.on ? (
                          <div className={css.set}>
                            <div><small>At most, at once</small><Stepper label={`${r.label} monthly limit`} value={max} most={r.rooms} onChange={(value) => setLine(r.code, { max: value })} /></div>
                            <label><small>{rent > 0 && !l.rent ? "Rent, same as the main rent" : "Rent for this home"}</small>
                              <span className={css.money}><span>{terms.currency}</span><input inputMode="numeric" aria-label={`${r.label} monthly rent`} value={grouped(l.rent)} disabled={terms.currency !== "TZS"} placeholder={rent > 0 ? grouped(String(rent)) : "Rent"} onChange={(e) => readWholeTzs(e, (v) => setLine(r.code, { rent: String(v) }))} /></span></label>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {!roomsComplete ? <p className={look.warn}>Switch on at least one home.</p> : null}
                </>
              ) : <p className={css.calendar}><Home aria-hidden />While a tenant lives here, no nightly guest can book it.</p>)}

              {photoHome?.furniture ? line("furniture", Sofa, "Furniture", terms.furnished == null ? "Choose one" : bare.length ? (bare.length > 1 ? `${bare.length} of ${homes.length} homes need it` : bare[0].needs.length > 1 ? `${bare[0].needs.length} things needed` : `Add ${stillNeeds}`) : FURNISHED[terms.furnished], !furnitureComplete, "What stays in the home?", "Nightly guests stay here too, so it is never empty.", () => (
                <>
                  <div className={look.row}>
                    <div className={look.rowName}><p>This home is</p>{terms.furnished ? null : <small data-missing="">Choose one</small>}</div>
                    <div>
                      <div className={look.seg} role="radiogroup" aria-label="Furnishing">{([["FURNISHED", "Furnished"], ["SEMI", "Semi"]] as const).map(([value, name]) => <button key={value} type="button" role="radio" aria-checked={terms.furnished === value} onClick={() => setTerms((t) => ({ ...t, furnished: value }))}>{name}</button>)}</div>
                      <p className={look.note}>{terms.furnished === "SEMI" ? "Only what is ticked below stays. The tenant brings the rest." : "Ready to live in: beds, somewhere to sit, and a stove if it has a kitchen."}</p>
                    </div>
                  </div>
                  {homes.length > 1 ? <div className={look.units} role="radiogroup" aria-label="Home">{homes.map((home) => { const missing = bare.find((entry) => entry.home.code === home.code)?.needs.length; return <button key={home.code} type="button" role="radio" aria-checked={home.code === photoHome.code} onClick={() => setExtraFor(home.code)}><strong>{home.label}</strong><small>{missing ? `${missing} still needed` : "Ready"}</small></button>; })}</div> : null}
                  <MonthlyFurniture furnishing={terms.furnished} facts={photoHome.furniture!} beds={(photoHome.supplied ?? []).filter((item) => /\bbeds?$/.test(item))} added={addedTo(photoHome.code)} onToggle={(item) => toggleExtra(photoHome.code, item)} />
                </>
              )) : null}

              {photoHome ? line("photos", Camera, "Photos", photosComplete ? many(album.reduce((sum, group) => sum + group.photos.length, 0), "photo") : homes.length > 1 ? `${unseen.length} of ${homes.length} homes need them` : `Add ${missingAreas(albumOf(photoHome.code)).map((area) => photoAreaLabel(area).toLowerCase()).join(", ")}`, !photosComplete, "Which photos show this home?", "Tenants see these first, so they get the home they saw.", () => (
                <>
                  {homes.length > 1 ? <div className={look.units} role="radiogroup" aria-label="Home">{homes.map((home) => { const missing = missingAreas(albumOf(home.code)).length; return <button key={home.code} type="button" role="radio" aria-checked={home.code === photoHome.code} onClick={() => setExtraFor(home.code)}><strong>{home.label}</strong><small>{missing ? `${missing} still needed` : many(albumOf(home.code).length, "photo")}</small></button>; })}</div> : null}
                  <MonthlyPhotos key={photoHome.code ?? "whole"} value={albumOf(photoHome.code)} listing={[...(photoHome.photos ?? []), ...(data.sharedPhotos ?? [])]} onChange={(change) => setAlbum(photoHome.code, change)} />
                </>
              )) : null}

              {data.amenityGroups && extraTarget ? line("extras", Plus, "Extra for tenants", added ? many(added, "item") : "Nothing added", false, "What do tenants get on top?", "Optional. A partner checks each one on site before approval.", () => (
                <>
                  {targets.length > 1 ? <div className={look.units} role="radiogroup" aria-label="Home">{targets.map((target) => <button key={target.code} type="button" role="radio" aria-checked={target.code === extraTarget.code} onClick={() => setExtraFor(target.code)}><strong>{target.label}</strong><small>{many(extraCount(addedTo(target.code)), "item")} added</small></button>)}</div> : null}
                  {extraTarget.inherited?.length ? <p className={css.have}><b>Already there:</b> {extraTarget.inherited.join(", ")}</p> : null}
                  {Object.entries(data.amenityGroups ?? {}).map(([title, choices]) => {
                    const selected = extras.find((entry) => entry.roomCode === extraTarget.code)?.items ?? [];
                    const options = choices.filter((item) => !FURNITURE_ITEMS.has(item)).filter((item) => selected.includes(item) || !(extraTarget.inherited ?? []).some((existing) => existing.trim().toLowerCase() === item.toLowerCase()));
                    return options.length ? <fieldset key={title} className={css.group}><legend>{title}</legend><div>{options.map((item) => { const on = selected.includes(item), Icon = on ? Check : Plus; return <button key={item} type="button" aria-pressed={on} onClick={() => toggleExtra(extraTarget.code, item)}><Icon aria-hidden />{item}</button>; })}</div></fieldset> : null;
                  })}
                </>
              )) : null}

              {line("rules", ScrollText, "Living rules", rulesComplete ? RULES.map(({ key, options }) => options.find(([value]) => value === rules[key])?.[1]).join(", ") : "Smoking and visitors", !rulesComplete, "How do tenants live here?", "These go into the lease. Your nightly guests keep their own rules.", () => (
                <>
                  {RULES.map(({ key, label, options }) => (
                    <div key={key} className={look.row}>
                      <div className={look.rowName}><p>{label}</p>{rules[key] ? null : <small data-missing="">Choose one</small>}</div>
                      <div>
                        <div className={look.seg} role="radiogroup" aria-label={label}>{options.map(([value, name]) => <button key={value} type="button" role="radio" aria-checked={rules[key] === value} onClick={() => setRules((r) => ({ ...r, [key]: value }))}>{name}</button>)}</div>
                        {key === "overnightGuests" && rules.overnightGuests === "limited" ? <div className={css.nights}><Stepper label="Nights a month" value={rules.overnightNights} most={30} onChange={(value) => setRules((r) => ({ ...r, overnightNights: value }))} />nights a month</div> : null}
                      </div>
                    </div>
                  ))}
                  <div className={look.row}>
                    <div className={look.rowName}><p>Quiet hours</p><small>Optional</small></div>
                    <div className={css.times}>
                      {(["quietFrom", "quietTo"] as const).map((field, i) => [
                        i ? <ArrowRight key="to" aria-hidden /> : null,
                        <select key={field} aria-label={i ? "Quiet hours until" : "Quiet hours from"} value={rules[field]} onChange={(e) => setRules((r) => ({ ...r, [field]: e.target.value }))}>
                          <option value="">{i ? "Until" : "From"}</option>
                          {(rules[field] && !RULE_TIMES.includes(rules[field]) ? [...RULE_TIMES, rules[field]] : RULE_TIMES).map((time) => <option key={time} value={time}>{time}</option>)}
                        </select>,
                      ])}
                    </div>
                  </div>
                  <div className={look.row}>
                    <label className={look.rowName} htmlFor="addon-rule-other"><p>Anything else</p><small>Optional</small></label>
                    <input id="addon-rule-other" className={css.text} value={rules.other} maxLength={300} placeholder="For example: the gate closes at 22:00" onChange={(e) => setRules((r) => ({ ...r, other: e.target.value }))} />
                  </div>
                </>
              ))}

              {line("calendar", CalendarDays, "Calendar", priority ? "Monthly first" : "First come, first served", false, "How do nights and months share it?", "Change this any time, no review.", () => (
                <>
                  <div className={look.row}>
                    <div className={look.rowName}><p>Between tenants</p><small>{turnover ? `${many(turnover, "day")} for cleaning` : "No free day"}</small></div>
                    <div className={look.seg} role="radiogroup" aria-label="Days kept free after a lease">{TURNOVER.map((d) => <button key={d} type="button" role="radio" aria-checked={turnover === d} onClick={() => setTurnover(d)}>{d === 0 ? "None" : many(d, "day")}</button>)}</div>
                  </div>
                  <div className={look.row}>
                    <div className={look.rowName}><p>Who comes first<button type="button" className={look.info} aria-expanded={info} aria-label="How Monthly first works" onClick={() => setInfo((v) => !v)}><Info aria-hidden /></button></p></div>
                    <div>
                      <div className={look.seg} role="radiogroup" aria-label="Who comes first">{([[false, "First come"], [true, "Monthly first"]] as const).map(([value, name]) => <button key={name} type="button" role="radio" aria-checked={priority === value} onClick={() => setPriority(value)}>{name}</button>)}</div>
                      <div className={css.half} aria-hidden>
                        <div className={css.bar} data-on={priority || undefined}><span>Both</span><span>{priority ? "Kept for tenants" : "Both"}</span></div>
                        <div className={css.dates}><span>Today</span><span>{priority ? cutoff : ""}</span><span>{eatDayLabel(180)}</span></div>
                      </div>
                      <p className={look.note}>{priority ? `Nightly guests can book ${placeLabel.toLowerCase()} until ${cutoff}. Later nights are kept for tenants.` : "Any guest can book any night. A lease starts where enough nights are free."}</p>
                      {info ? (
                        <dl className={look.infoList}>{([
                          ["The problem", "A lease needs a long free run of nights. One far-off nightly booking can break it."],
                          ["Monthly first", `Nightly guests can book at most ${HORIZON} days ahead, so later dates stay open for tenants.`],
                          ["Never affected", "Bookings you already have, and your other rooms."],
                          ["Good for", "Owners who mainly want a tenant and fill the gaps with nightly guests."],
                        ] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                      ) : null}
                    </div>
                  </div>
                </>
              ))}

              {line("preview", KeyRound, "What tenants see", Math.min(...rents) > 0 && roomsComplete ? `${picked.length > 1 ? "From " : ""}${money(Math.min(...rents), terms.currency)}` : "Not ready yet", false, "What tenants see", "On your listing, under Monthly.", () => (
                <>
                  <ul className={css.lets}>{(picked.length ? picked : wholeAllowed ? [{ roomCode: "whole", label: "The whole place", monthlyRent: null }] : []).map((p) => <li key={p.roomCode}><span>{p.label}</span><b>{(p.monthlyRent ?? rent) > 0 ? <>{money(p.monthlyRent ?? rent, terms.currency)}<small> a month</small></> : "No rent yet"}</b></li>)}</ul>
                  <dl className={css.facts}>
                    <div><dt><CalendarRange aria-hidden />Lease</dt><dd>{leaseText}</dd></div>
                    <div><dt><HandCoins aria-hidden />Paid before moving in</dt><dd>{many(terms.upfrontMonths, "month")}</dd></div>
                    <div><dt><Sofa aria-hidden />Home</dt><dd>{terms.furnished ? FURNISHED[terms.furnished] : "Not set"}</dd></div>
                  </dl>
                  <p className={css.calendar}><CalendarDays aria-hidden />One calendar: a lease closes its dates for nightly guests.</p>
                </>
              ))}
            </div>

            {confirmOff ? (
              <div className={css.strip} data-tone="bad" data-foot="" role="alertdialog" aria-label="Turn monthly renting off?">
                <CircleAlert aria-hidden /><p><b>Turn monthly renting off?</b> Open reservations close and those tenants are told. Not possible while a lease is running or about to start.</p>
                <button type="button" className={pay.ghost} onClick={() => setConfirmOff(false)}>Keep it</button>
                <button type="button" className={`${pay.go} ${css.danger}`} disabled={Boolean(busy)} onClick={turnOff}>{busy === "off" ? spinner : <Power size={16} aria-hidden />}Turn off</button>
              </div>
            ) : null}

            <footer className={`${look.foot} ${css.foot}`}>
              <div className={look.left} data-bad={error ? "" : undefined} data-ready={!error && notice ? "" : undefined}>
                {error ? <span role="alert">{error}</span>
                  : notice ? <><Check aria-hidden /><span role="status">{notice}</span></>
                  : live && reviewDirty ? <span>NoLSAF reviews changes to rent, terms, homes or photos.</span>
                  : lacks && !locked ? <>Still needed:<button type="button" onClick={() => goTo(lacks)}>{{ rent: "rent and terms", homes: "a home", furniture: stillNeeds, photos: "photos of the home", rules: "living rules" }[lacks as "rent" | "homes" | "furniture" | "photos" | "rules"]}</button></>
                  : addon && !addon.bookingsOpen ? <span>Tenants can reserve once long stays open.</span> : null}
                {addon && !confirmOff ? <button type="button" className={css.off} disabled={Boolean(busy)} onClick={() => setConfirmOff(true)}><Power aria-hidden />Turn off monthly</button> : null}
              </div>
              {complete && !needsLease ? <button type="button" className={pay.ghost} onClick={() => setLeaseOpen(true)}><FileText size={16} aria-hidden />Lease{leaseRead ? <Check size={14} aria-label="read" /> : null}</button> : null}
              {locked ? null : (
                <>
                  {canSend && dirty && addon ? <button type="button" className={pay.ghost} disabled={Boolean(busy) || (!needsLease && !termsComplete)} onClick={save}>{busy === "save" ? spinner : null}Save draft</button> : null}
                  {/* Before anything goes to NoLSAF, the owner reads the lease these terms make. */}
                  {needsLease ? <button type="button" className={pay.go} disabled={Boolean(busy)} onClick={() => setLeaseOpen(true)}><FileText size={16} aria-hidden />Read the lease</button>
                    : canSend ? <button type="button" className={pay.go} disabled={Boolean(busy) || !complete} onClick={send}>{busy === "submit" ? spinner : <Send size={16} aria-hidden />}Send to NoLSAF</button>
                    : <button type="button" className={pay.go} disabled={Boolean(busy) || !dirty || !complete} onClick={save}>{busy === "save" ? spinner : <Check size={16} aria-hidden />}Save changes</button>}
                </>
              )}
            </footer>
          </>
        )}
      </div>

      <LongStayTermsDialog
        open={termsOpen}
        value={terms}
        subtitle={!wholeAllowed ? "Shared by every home let by the month. Each type can have its own rent. Everything here goes into the lease." : undefined}
        nightlyToo
        onClose={() => setTermsOpen(false)}
        onSave={(next) => {
          if (terms.currency !== next.currency) {
            setLines(current => Object.fromEntries(Object.entries(current).map(([key, line]) => [key, { ...line, rent: "" }])));
          }
          setTerms(next);
          setTermsOpen(false);
        }}
      />

      <LeasePreviewDialog
        open={leaseOpen}
        onClose={() => { setLeaseOpen(false); setReadLeaseKey(leaseKey); }}
        terms={first?.monthlyRent ? { ...monthlyTerms, monthlyRent: first.monthlyRent } : monthlyTerms}
        houseRules={rulesForServer(rules)}
        homeTitle={propertyTitle}
        roomLet={first?.label ?? null}
        supplied={leaseSupplied}
      />
    </div>,
    document.body,
  );
}

/** Today in Dar es Salaam, plus some days, as a short date. */
function eatDayLabel(plusDays: number) {
  const day = new Date(Date.now() + 3 * 3_600_000 + plusDays * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const RULES = [
  { key: "smokingPolicy", label: "Smoking", options: [["outside", "Outside only"], ["none", "Not at all"], ["allowed", "Allowed"]] },
  { key: "overnightGuests", label: "Overnight visitors", options: [["allowed", "Welcome"], ["limited", "Some nights"], ["none", "Not allowed"]] },
] as const;

function Stepper({ label, value, most, onChange }: { label: string; value: number; most: number; onChange: (value: number) => void }) {
  return (
    <div className={look.stepper} role="group" aria-label={label}>
      <button type="button" aria-label="Fewer" disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus aria-hidden /></button>
      <span aria-live="polite">{value}</span>
      <button type="button" aria-label="More" disabled={value >= most} onClick={() => onChange(value + 1)}><Plus aria-hidden /></button>
    </div>
  );
}
