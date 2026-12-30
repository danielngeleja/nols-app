"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { BedDouble, CalendarCheck2, CircleAlert, House, Star, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import { photoAreaLabel, photoAreaOrder, readPhotoAreas } from "@/lib/photoAreas";
import { formatMoney } from "@/lib/money";
import css from "./submitted.module.css";

type Offer = { Icon: LucideIcon; name: string; detail: string };
type Shown = { area: string; urls: string[] };
type Home = { name: string; units: number; whole: boolean; bedrooms: Array<{ name: string; beds: string }>; guests: number; extra: string; photos: string[]; rooms: Shown[] };

const yes = (value: unknown) => value === true || value === "true";
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const links = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter((url): url is string => typeof url === "string" && /^(\/|https?:\/\/|data:image\/)/.test(url.trim())))] : []);
const bedsOf = (beds: any) => ["king", "queen", "full", "twin"].flatMap((key) => (Number(beds?.[key]) > 0 ? [`${beds[key]} ${key}`] : [])).join(", ");

/** Photos grouped by the room the owner said they show, in the order a visitor walks. */
function byRoom(urls: string[], areas: Record<string, string>): Shown[] {
  const shown = new Map<string, string[]>();
  for (const url of urls) if (areas[url]) shown.set(areas[url], [...(shown.get(areas[url]) ?? []), url]);
  return [...shown].map(([area, list]) => ({ area, urls: list })).sort((a, b) => photoAreaOrder(a.area) - photoAreaOrder(b.area));
}

function homesOf(property: any, long: boolean, currency: string): Home[] {
  const rooms: any[] = Array.isArray(property?.roomsSpec) ? property.roomsSpec : [];
  return rooms.map((room) => {
    const whole = Array.isArray(room?.bedrooms) && room.bedrooms.length > 0, photos = links(room?.roomImages);
    const slept = whole ? room.bedrooms.reduce((sum: number, bedroom: any) => sum + (Number(bedroom?.sleeps) || 0), 0) : 0;
    return {
      name: String(room?.roomType || "Room"), units: Number(room?.roomsCount) || 1, whole,
      bedrooms: whole
        ? room.bedrooms.map((bedroom: any, i: number) => ({ name: String(bedroom?.name || `Bedroom ${i + 1}`), beds: bedsOf(bedroom?.beds) }))
        : [{ name: "One room", beds: bedsOf(room?.beds) }],
      guests: Number(room?.maxGuestsPerUnit) || (long ? slept : 0),
      extra: !long && Number(room?.extraGuestFee) > 0 ? `${formatMoney(Number(room.extraGuestFee), currency)} for each one after ${room.includedGuests || 1}` : "",
      photos, rooms: byRoom(photos, readPhotoAreas(room?.roomPhotoAreas)),
    };
  });
}

function offersOf(property: any): Offer[] {
  let services = property?.services;
  if (typeof services === "string") try { services = JSON.parse(services); } catch { services = null; }
  if (!services || typeof services !== "object" || Array.isArray(services)) services = {};
  const offers: Offer[] = [];
  const add = (Icon: LucideIcon, name: string, detail: string, given = true) => { if (given) offers.push({ Icon, name, detail }); };

  // Saved as a word (basic to luxury); a number is accepted too.
  const stars = Number(property?.hotelStar) || ["basic", "simple", "moderate", "high", "luxury"].indexOf(String(property?.hotelStar || "").toLowerCase()) + 1;
  add(Star, "Hotel rating", count(stars, "star"), stars > 0);
  add(UsersRound, "Group stays", "Accepted", yes(services.acceptGroupBookings));
  add(CalendarCheck2, "Free cancellation", "Offered", yes(services.freeCancellation));
  const paid = (Array.isArray(services.tags) ? services.tags : []).filter((tag: unknown): tag is string => typeof tag === "string" && tag.startsWith("Payment: ")).map((tag: string) => tag.slice(9));
  add(Wallet, "Guests can pay with", [...new Set(paid)].join(", "), paid.length > 0);
  return offers;
}

/** Answers from the listing form that the rest of the preview has no place for. */
export default function SubmittedExtras({ property, longStay = false, onOpenPhoto }: { property: any; longStay?: boolean; onOpenPhoto: (url: string) => void }) {
  const currency = property?.currency || "TZS";
  const homes = homesOf(property, longStay, currency), offers = offersOf(property);
  const photos = links(property?.photos), rooms = byRoom(photos, readPhotoAreas(property?.photoAreas));
  // An API that does not send the room names yet leaves them unknown, which is not the same as missing.
  const unnamed = property?.photoAreas === undefined ? [] : photos.filter((url) => !rooms.some((room) => room.urls.includes(url)));
  if (!homes.length && !offers.length && !photos.length) return null;

  const photo = (url: string, label: string, over?: ReactNode) => (
    <button key={url} type="button" className={css.shot} onClick={() => onOpenPhoto(url)} aria-label={`Open photo: ${label}`}>
      <Image src={url} alt="" fill sizes="112px" />{over}
    </button>
  );
  return (
    <section className={css.card} aria-label="Homes and photos">
      <header className={css.head}><div><h2>Homes and photos</h2><p>What else the owner sent with this listing.</p></div></header>

      {homes.length > 0 && (
        <table className={css.homes}>
          <thead><tr><th>Home</th><th>Bedrooms</th><th>Guests</th><th>Its own photos</th></tr></thead>
          <tbody>{homes.map((home, i) => (
            <tr key={`${home.name}-${i}`}>
              <td>
                <span className={css.home1}><i>{home.whole ? <House aria-hidden /> : <BedDouble aria-hidden />}</i><span><b>{home.name}</b>{home.units > 1 && <small>{home.units} like this</small>}</span></span>
              </td>
              <td data-name="Bedrooms">
                {longStay ? <b>{home.whole ? count(home.bedrooms.length, "bedroom") : "One room"}</b> : (
                  <ul className={css.rooms}>{home.bedrooms.map((bedroom, n) => <li key={n}><BedDouble aria-hidden /><span><b>{bedroom.name}</b>{bedroom.beds ? <small>{bedroom.beds}</small> : <small data-warm>No bed listed</small>}</span></li>)}</ul>
                )}
              </td>
              <td data-name="Guests">{home.guests > 0 ? <><b>Up to {home.guests}</b>{home.extra && <small>{home.extra}</small>}</> : <small data-warm>Not stated</small>}</td>
              <td data-name="Its own photos">
                {home.photos.length > 0 ? (
                  <>
                    <span className={css.strip}>{home.photos.slice(0, 5).map((url, n) => photo(url, `${home.name}, ${n + 1}`, n === 4 && home.photos.length > 5 ? <em>+{home.photos.length - 4}</em> : null))}</span>
                    <small>{home.rooms.length ? home.rooms.map((room) => `${photoAreaLabel(room.area)} ${room.urls.length}`).join(", ") : count(home.photos.length, "photo")}</small>
                  </>
                ) : <small>None</small>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {offers.length > 0 && (
        <div className={css.part}>
          <h3><CalendarCheck2 aria-hidden />Booking with this property</h3>
          <ul className={css.offers}>{offers.map(({ Icon, name, detail }) => <li key={name}><i><Icon aria-hidden /></i><span><b>{name}</b><small>{detail}</small></span></li>)}</ul>
        </div>
      )}

      {(rooms.length > 0 || unnamed.length > 0) && (
        <div className={css.part}>
          <h3><House aria-hidden />What the main photos show<small>{count(photos.length, "photo")}</small></h3>
          <div className={css.shown}>
            {rooms.map((room) => <figure key={room.area}>{photo(room.urls[0], photoAreaLabel(room.area), room.urls.length > 1 ? <em data-small>{room.urls.length}</em> : null)}<figcaption>{photoAreaLabel(room.area)}</figcaption></figure>)}
            {unnamed.length > 0 && <figure data-warm>{photo(unnamed[0], "room not named", unnamed.length > 1 ? <em data-small>{unnamed.length}</em> : null)}<figcaption><CircleAlert aria-hidden />Room not named</figcaption></figure>}
          </div>
        </div>
      )}
    </section>
  );
}
