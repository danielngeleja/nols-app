"use client";

/** What a month costs, how the money moves, how the lease runs, who may live there, and the lease itself. */
import { Ban, Banknote, CalendarCheck, CalendarRange, CigaretteOff, CircleAlert, CreditCard, DoorOpen, Droplets, FileText, HandCoins, KeyRound, MoonStar, PawPrint, PiggyBank, ReceiptText, ShieldCheck, Smartphone, Tag, Users, UserPlus, Wifi, Zap, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import Image from "next/image";
import { homeFeatures } from "@/lib/homeFeatures";
import { missingAreas } from "@/lib/monthlyPhotos";
import { photoAreaLabel, photoAreaOrder } from "@/lib/photoAreas";
import { Features } from "./FurnishingReview";
import ReviewRoad, { type RoadStop } from "./ReviewRoad";
import { day, many, money, type Data, type Terms } from "./longStayReviewModel";
import css from "./long-stay-review.module.css";

const BILLS: Record<string, { name: string; Icon: LucideIcon }> = { water: { name: "Water", Icon: Droplets }, electricity: { name: "Electricity", Icon: Zap }, internet: { name: "Internet", Icon: Wifi }, security: { name: "Security", Icon: ShieldCheck }, serviceCharge: { name: "Service charge", Icon: ReceiptText } };
const SMOKING: Record<string, string> = { outside: "Outside only", none: "Not allowed", allowed: "Allowed" };
const deposit = (t: Terms) => (t.securityDepositAmount != null ? money(t.securityDepositAmount, "TZS") : !t.securityDepositMonths ? "None" : t.securityDepositMonths === 0.5 ? "Half a month" : many(t.securityDepositMonths, "month"));

export default function MonthlyTerms({ data, unit, onUnit, onLease }: { data: Data; unit?: NonNullable<Data["units"]>[number]; onUnit: (code: string) => void; onLease: () => void }) {
  const t = data.terms, quote = unit ? unit.quote : data.quote, raw = data.rawRules, living = t?.residencyRules;
  if (!t) return <section className={pay.card}><header className={css.top}><h3>Monthly terms</h3></header><p className={css.none}>The landlord has not saved monthly terms yet.</p></section>;

  const cash: RoadStop[] = quote ? [
    { key: "card", Icon: CreditCard, big: money(quote.bookingAmount, t.currency), says: "tenant pays NoLSAF", tone: "plain" },
    { key: "in", Icon: KeyRound, big: quote.balanceDue ? money(quote.balanceDue, t.currency) : "Nothing", says: "tenant pays the landlord at move-in", tone: quote.balanceDue ? "plain" : "none" },
    { key: "out", Icon: HandCoins, big: money(quote.landlordPayout, t.currency), says: "NoLSAF releases to the landlord", tone: "strong" },
  ] : [];
  const lease: RoadStop[] = [
    { key: "from", Icon: DoorOpen, big: day(t.availableFrom), says: "free from", tone: "plain" },
    { key: "upfront", Icon: Banknote, big: many(t.upfrontMonths, "month"), says: "paid up front", tone: "plain" },
    { key: "deposit", Icon: PiggyBank, big: deposit(t), says: "deposit to the landlord", tone: deposit(t) === "None" ? "none" : "plain" },
    { key: "stay", Icon: CalendarRange, big: t.maxTermMonths ? `${t.minTermMonths} to ${t.maxTermMonths} months` : many(t.minTermMonths, "month"), says: t.maxTermMonths ? "stay" : "shortest stay", tone: "plain" },
    { key: "notice", Icon: CalendarCheck, big: many(t.noticePeriodDays, "day"), says: "notice to leave", tone: "plain" },
  ];
  const rules: Array<{ Icon: LucideIcon; name: string; value: string | null | undefined; none?: string }> = [
    ...(living ? [{ Icon: Users, name: "People", value: `Up to ${living.maxOccupants}` }, { Icon: living.petsAllowed ? PawPrint : Ban, name: "Pets", value: living.petsAllowed ? "Allowed" : "Not allowed" }] : []),
    { Icon: CigaretteOff, name: "Smoking", value: SMOKING[raw?.smokingPolicy ?? ""] },
    { Icon: UserPlus, name: "Overnight visitors", value: { allowed: "Welcome", limited: `Up to ${raw?.overnightNights || 7} nights a month`, none: "Not allowed" }[raw?.overnightGuests ?? ""] },
    { Icon: MoonStar, name: "Quiet hours", value: raw?.quietHours, none: "None" },
    { Icon: Tag, name: "Other rules", value: raw?.other?.trim(), none: "None" },
  ];
  const bills = Object.entries(t.utilities), groups = living?.monthlyAmenities?.filter(({ items }) => items.length) ?? [];
  const roomName = (code: string | null) => (code ? data.addon?.roomLines?.find((line) => line.code === code)?.label ?? data.units?.find((one) => one.code === code)?.label ?? code : "the whole home");

  // An add-on names the photos of each home it lets; a full long stay shows its own gallery.
  const codes = data.addon ? (unit ? [unit.code] : data.addon.roomLines?.length ? data.addon.roomLines.map(({ code }) => code) : [data.addon.roomCode ?? null]) : [];
  const albums = codes.map((code) => { const photos = living?.monthlyPhotos?.find((group) => group.roomCode === code)?.photos ?? []; return { code, photos: [...photos].sort((a, b) => photoAreaOrder(a.area) - photoAreaOrder(b.area)), missing: missingAreas(photos) }; });

  return (
    <section className={pay.card} aria-label="Monthly terms">
      {data.units && data.units.length > 1 ? (
        <div className={css.units} role="group" aria-label="Choose a home to see its rent, money and lease">
          {data.units.map((one) => <button key={one.code} type="button" aria-pressed={one.code === unit?.code} onClick={() => onUnit(one.code)}><b>{one.label}</b><span>{one.count > 1 ? `${one.count} of these, ` : ""}{money(one.rent, t.currency)}</span></button>)}
        </div>
      ) : null}
      <div className={css.rent}>
        <div><p>Monthly rent{unit ? <>, {unit.label}</> : null}</p><strong>{money(unit?.rent ?? t.monthlyRent, t.currency)}</strong></div>
        {quote ? (
          <div>
            <ReviewRoad label={`How the money moves for ${many(t.minTermMonths, "month")}`} stops={cash} />
            <p>For {many(t.minTermMonths, "month")} at today&apos;s rates. NoLSAF earns {money(quote.tenantFee, t.currency)} from the tenant and {money(quote.landlordCommission, t.currency)} from the landlord.</p>
          </div>
        ) : null}
      </div>
      <div className={css.part}><h3>How the lease runs</h3><ReviewRoad label="How the lease runs" stops={lease} /></div>
      <div className={css.pair}>
        <div>
          <h3>Living there</h3>
          <dl>{rules.map(({ Icon, name, value, none }) => <div key={name} data-off={value ? undefined : ""}><dt><Icon aria-hidden />{name}</dt><dd>{value || none || "Not set"}</dd></div>)}</dl>
        </div>
        <div>
          <h3>Bills and payment</h3>
          <dl>
            {bills.map(([key, who]) => { const { name, Icon } = BILLS[key] ?? { name: key, Icon: ReceiptText }; return <div key={key} data-side={who === "INCLUDED" ? "in" : "tenant"}><dt><Icon aria-hidden />{name}</dt><dd>{who === "INCLUDED" ? "In the rent" : "Tenant pays"}</dd></div>; })}
            <div><dt><Smartphone aria-hidden />Balance paid by</dt><dd>{t.balanceMethods.map((method) => (method === "BANK" ? "Bank" : "Mobile money")).join(" or ") || "Not set"}</dd></div>
          </dl>
        </div>
      </div>
      {groups.map((group) => <div key={group.roomCode ?? "whole"} className={css.extras}><Features title={`Comes with ${roomName(group.roomCode)}`} list={homeFeatures([{ fixed: group.items, bathroom: [] }]).own[0]} /></div>)}
      {albums.map(({ code, photos, missing }) => (
        <div key={code ?? "whole"} className={css.extras}>
          <h3>Photos of {roomName(code)}</h3>
          {missing.length ? <p className={css.lacks}><CircleAlert aria-hidden />Tenants cannot see the {missing.map((area) => photoAreaLabel(area).toLowerCase()).join(", ")} yet.</p> : null}
          {photos.length ? <ul className={css.photos}>{photos.map(({ url, area }) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${photoAreaLabel(area).toLowerCase()} photo`}><Image src={url} alt="" fill sizes="150px" unoptimized /></a><span>{photoAreaLabel(area)}</span></li>)}</ul> : null}
        </div>
      ))}
      <footer className={css.lease}><p>Every lease also bars subletting and nightly re-letting, and needs 24 hours&apos; notice before a visit.</p><button type="button" className={pay.ghost} onClick={onLease}><FileText aria-hidden />Read the lease</button></footer>
    </section>
  );
}
