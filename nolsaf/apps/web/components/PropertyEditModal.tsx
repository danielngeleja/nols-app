"use client";

// Pricing for one property, for admin. A nightly listing: NoLSAF's percent on top of the owner's price,
// and the owner's room prices (PATCH /api/admin/properties/:id, checked by lib/adminPricing.ts).
// A home let by the month: its real money, read only, because the owner sets the rent and the monthly
// rates are one set for every home.

import { useEffect, useState, type ReactNode } from "react";
import { Building2, CalendarRange, CircleAlert, KeyRound, Minus, Plus, UserRound } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { formatMoney } from "@/lib/money";
import { discountedNightlyNet, roomDiscountPercent } from "@/lib/roomDiscount";
import Popup from "@/components/ui/Popup";
import css from "./property-pricing.module.css";

type Props = { property: any; isOpen: boolean; onClose: () => void; onSave: () => void };

const priceOf = (value: unknown) => {
  const n = value == null || value === "" ? NaN : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const failure = (error: any, fallback: string) => { const said = error?.response?.data?.error; return typeof said === "string" && said ? said : fallback; };

/** Who gets what: three people on one line, above the columns they own. */
function Head({ first, people }: { first: string; people: Array<{ name: string; Icon: typeof UserRound }> }) {
  return (
    <thead><tr>
      <th scope="col">{first}</th>
      {people.map(({ name, Icon }) => <th key={name} scope="col"><span className={css.who}><i><Icon aria-hidden /></i>{name}</span></th>)}
    </tr></thead>
  );
}
const Note = ({ children, warm }: { children: ReactNode; warm?: boolean }) => <p className={css.note} data-warm={warm || undefined}>{warm && <CircleAlert aria-hidden />}{warm ? <span>{children}</span> : children}</p>;

export default function PropertyEditModal({ property, isOpen, onClose, onSave }: Props) {
  if (!property) return null;
  const Body = property.rentalMode === "LONG_STAY" ? MonthlyMoney : NightlyPricing;
  // Closed means gone: the next opening always starts from the saved prices.
  return isOpen ? <Body property={property} onClose={onClose} onSave={onSave} /> : null;
}

type Quote = { currency: string; termMonths: number; monthlyRent: number; bookingAmount: number; tenantFee: number; landlordCommission: number; landlordPayout: number; rates: { tenantPercent: number; landlordPercent: number } };
type Monthly = { terms: any; quote: Quote | null; units?: Array<{ code: string | null; label: string; count: number; quote: Quote | null }> };

function MonthlyMoney({ property, onClose }: { property: any; onClose: () => void }) {
  const [data, setData] = useState<Monthly | null>(null), [problem, setProblem] = useState<string | null>(null), [turn, setTurn] = useState(0);
  useEffect(() => {
    let on = true;
    setProblem(null);
    apiClient.get(`/api/admin/long-stay/properties/${property.id}`).then((res) => { if (on) setData(res.data); }, (error) => { if (on) setProblem(failure(error, "The rent could not be loaded.")); });
    return () => { on = false; };
  }, [property.id, turn]);

  const units = data?.units?.length ? data.units : data?.quote ? [{ code: null, label: "The home", count: 1, quote: data.quote }] : [];
  const priced = units.flatMap((unit) => (unit.quote ? [{ ...unit, quote: unit.quote }] : [])), any = priced[0]?.quote;
  const off = [6, 12].flatMap((months) => { const percent = Number(data?.terms?.discounts?.[`m${months}`]); return percent > 0 ? [`${percent}% off for ${months} months or more`] : []; });
  return (
    <Popup open wide onClose={onClose} title="Monthly rent" note={property.title} foot={<button type="button" className={css.ghost} onClick={onClose}>Close</button>}>
      <div className={css.pricing}>
        {problem ? <div className={css.fail} role="alert"><Note warm>{problem}</Note><button type="button" className={css.ghost} onClick={() => setTurn(turn + 1)}>Try again</button></div>
          : !data ? <p className={css.wait} role="status">Loading the rent</p>
          : !any ? <Note warm>The owner has not saved a monthly rent yet.</Note>
          : (
            <>
              <Note>The first month of a {any.termMonths}-month lease. The rest is paid to the owner directly.</Note>
              <table className={css.split}>
                <Head first="Home" people={[{ name: "Tenant pays", Icon: UserRound }, { name: "NoLSAF keeps", Icon: Building2 }, { name: "Owner gets", Icon: KeyRound }]} />
                <tbody>{priced.map(({ code, label, count, quote }, i) => (
                  <tr key={code ?? i}>
                    <td><b>{label}</b><small>{[count > 1 && `${count} of these`, `rent ${formatMoney(quote.monthlyRent, quote.currency)}`].filter(Boolean).join(", ")}</small></td>
                    <td data-name="Tenant pays"><b>{formatMoney(quote.bookingAmount, quote.currency)}</b><small>with a {formatMoney(quote.tenantFee, quote.currency)} fee</small></td>
                    <td data-name="NoLSAF keeps"><strong>{formatMoney(quote.tenantFee + quote.landlordCommission, quote.currency)}</strong></td>
                    <td data-name="Owner gets"><b>{formatMoney(quote.landlordPayout, quote.currency)}</b><small>after {formatMoney(quote.landlordCommission, quote.currency)} commission</small></td>
                  </tr>
                ))}</tbody>
              </table>
              {off.length > 0 && <Note><b>Owner&apos;s offer:</b> {off.join(", ")}.</Note>}
              <Note><CalendarRange aria-hidden />Only the owner can change the rent. NoLSAF&apos;s monthly rates, {any.rates.tenantPercent}% from the tenant and {any.rates.landlordPercent}% from the owner, are the same for every home.</Note>
            </>
          )}
      </div>
    </Popup>
  );
}

function NightlyPricing({ property, onClose, onSave }: { property: any; onClose: () => void; onSave: () => void }) {
  const savedPercent = (() => { const raw = property.services?.commissionPercent, n = Number(raw); return raw == null || raw === "" || !Number.isFinite(n) || n < 0 || n > 100 ? null : n; })();
  const specs: any[] = Array.isArray(property.roomsSpec) ? property.roomsSpec : [];
  const [usual, setUsual] = useState<number | null>(null), [usualFailed, setUsualFailed] = useState(false);
  const [own, setOwn] = useState(savedPercent !== null), [percent, setPercent] = useState(savedPercent === null ? "" : String(savedPercent));
  const [prices, setPrices] = useState<string[]>(() => specs.map((room) => String(priceOf(room?.pricePerNight ?? room?.price) ?? "")));
  const [reason, setReason] = useState(""), [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    apiClient.get("/api/public/support/system-settings").then((res) => {
      const n = Number(res.data?.commissionPercent);
      if (on) { if (res.data?.commissionPercent != null && Number.isFinite(n)) setUsual(n); else setUsualFailed(true); }
    }, () => { if (on) setUsualFailed(true); });
    return () => { on = false; };
  }, []);

  const currency = property.currency || "TZS", money = (n: number) => formatMoney(Math.round(n), currency);
  const typed = percent.trim() === "" ? NaN : Number(percent), typedOk = Number.isFinite(typed) && typed >= 0 && typed <= 100;
  const rate = own ? (typedOk ? typed : null) : usual;
  const step = (by: number) => setPercent(String(Math.max(0, Math.min(100, Math.round(((typedOk ? typed : usual ?? 0) + by) * 10) / 10))));

  const base = priceOf(property.basePrice);
  const rows = specs.map((room, i) => {
    const was = priceOf(room?.pricePerNight ?? room?.price), now = priceOf(prices[i]), off = roomDiscountPercent(room);
    return { i, name: String(room?.roomType || room?.name || `Room ${i + 1}`), units: Number(room?.roomsCount) || 1, was, now, off, net: now === null ? null : discountedNightlyNet(now, off), changed: now !== was };
  });
  const changedRooms = rows.filter((row) => row.changed), percentChanged = own ? typedOk && typed !== savedPercent : savedPercent !== null;
  const block = own && !typedOk ? "Enter a percent between 0 and 100."
    : changedRooms.some((row) => row.now === null) ? "Every changed price must be above zero."
    : changedRooms.length > 0 && reason.trim().length < 5 ? "Say why you are changing the owner's price." : null;
  const changes = [percentChanged && (own ? `NoLSAF's share to ${typed}%` : "NoLSAF's share back to the usual rate"), changedRooms.length > 0 && `${changedRooms.length} room ${changedRooms.length === 1 ? "price" : "prices"}`].filter(Boolean);

  async function save() {
    if (block || saving || !changes.length) return;
    setSaving(true); setError(null);
    try {
      await apiClient.patch(`/api/admin/properties/${property.id}`, {
        ...(percentChanged && { commissionPercent: own ? typed : null }),
        // "was" lets the server refuse if the owner changed the price while this was open.
        ...(changedRooms.length > 0 && { priceReason: reason.trim(), roomPrices: changedRooms.map((row) => ({ index: row.i, was: row.was, price: row.now, roomType: String(specs[row.i]?.roomType ?? "") })) }),
      });
      onSave(); onClose();
    } catch (err) {
      setError(failure(err, "The prices were not saved. Try again.")); setSaving(false);
    }
  }

  const line = (net: number | null) => (
    <>
      <td data-name="NoLSAF adds"><strong>{net === null || rate === null ? "Not known" : money((net * rate) / 100)}</strong></td>
      <td data-name="Guest pays"><b>{net === null || rate === null ? "Not known" : money(net + (net * rate) / 100)}</b></td>
    </>
  );
  return (
    <Popup open wide busy={saving} onClose={onClose} title="Nightly pricing" note={property.title} foot={(
      <>
        <p className={css.state} data-warm={Boolean(block || error) || undefined} role={error ? "alert" : undefined}>{error ?? block ?? (changes.length ? `You are changing ${changes.join(" and ")}.` : "Nothing changed yet.")}</p>
        <button type="button" className={css.ghost} disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className={css.go} disabled={saving || Boolean(block) || !changes.length} onClick={() => void save()}>{saving ? "Saving" : "Save"}</button>
      </>
    )}>
      <div className={css.pricing}>
        <section className={css.share}>
          <div><h3>NoLSAF&apos;s share</h3><p>Added on top of the owner&apos;s price.</p></div>
          <div className={css.pick} role="group" aria-label="NoLSAF's share">
            <button type="button" aria-pressed={!own} onClick={() => setOwn(false)}>Usual rate<b>{usual === null ? (usualFailed ? "Not loaded" : "...") : `${usual}%`}</b></button>
            <button type="button" aria-pressed={own} onClick={() => { setOwn(true); if (!percent && usual !== null) setPercent(String(usual)); }}>Only this property{own ? null : <b>{savedPercent === null ? "Set a rate" : `${savedPercent}%`}</b>}</button>
            {own && (
              <span className={css.step} data-bad={!typedOk || undefined}>
                <button type="button" aria-label="Half a percent less" onClick={() => step(-0.5)}><Minus aria-hidden /></button>
                <input inputMode="decimal" value={percent} aria-label="Percent for this property" onChange={(e) => setPercent(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))} />
                <em>%</em>
                <button type="button" aria-label="Half a percent more" onClick={() => step(0.5)}><Plus aria-hidden /></button>
              </span>
            )}
          </div>
        </section>

        {rows.length > 0 || base !== null ? (
          <table className={css.split}>
            <Head first="One night" people={[{ name: "Owner gets", Icon: KeyRound }, { name: "NoLSAF adds", Icon: Building2 }, { name: "Guest pays", Icon: UserRound }]} />
            <tbody>
              {rows.map((row) => (
                <tr key={row.i}>
                  <td><b>{row.name}</b>{row.units > 1 && <small>{row.units} of these</small>}</td>
                  <td data-name="Owner gets">
                    <label className={css.price} data-changed={row.changed || undefined}><span>{currency}</span>
                      <input inputMode="numeric" value={prices[row.i] ? Number(prices[row.i]).toLocaleString("en-US") : ""} aria-label={`Owner's price for ${row.name}`} onChange={(e) => { const digits = e.target.value.replace(/\D/g, "").slice(0, 9); setPrices(prices.map((price, n) => (n === row.i ? digits : price))); }} />
                    </label>
                    {row.changed && <small data-warm>{row.was === null ? "No price before" : `Was ${money(row.was)}`}</small>}
                    {row.off && row.net !== null && <small>{money(row.net)} after the owner&apos;s {row.off}% discount</small>}
                  </td>
                  {line(row.net)}
                </tr>
              ))}
              {rows.length === 0 && <tr><td><b>Whole place</b></td><td data-name="Owner gets"><b>{money(base!)}</b></td>{line(base)}</tr>}
            </tbody>
          </table>
        ) : <Note warm>The owner has not set a price yet.</Note>}

        {changedRooms.length > 0 && (
          <label className={css.why}><b>Why is the owner&apos;s price changing?</b><input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="For example: the owner asked by phone" /><small>Kept in the price history with your name.</small></label>
        )}
        {property.monthlyAddon && <Note><CalendarRange aria-hidden />Rooms let by the month have their own rent and rates. This changes nightly stays only.</Note>}
      </div>
    </Popup>
  );
}
