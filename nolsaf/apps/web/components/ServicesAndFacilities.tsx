"use client";

import {
  Bandage, Beer, Car, Coffee, ConciergeBell, Dumbbell, FireExtinguisher, Gamepad2, PartyPopper, Shield, ShoppingBag, Sparkles, Store,
  Thermometer, ToyBrick, UtensilsCrossed, WashingMachine, Waves, Wifi, type LucideIcon,
} from "lucide-react";
import { formatMoney } from "@/lib/money";
import css from "./services-and-facilities.module.css";

/** `tag` finds the service in listings that saved only words. */
type Service = { key: string; name: string; Icon: LucideIcon; tag?: RegExp };

const GROUPS: Array<{ title: string; items: Service[] }> = [
  { title: "Food and drink", items: [
    { key: "breakfastIncluded", name: "Breakfast included", Icon: Coffee, tag: /breakfast included/i },
    { key: "breakfastAvailable", name: "Breakfast available", Icon: Coffee, tag: /breakfast available/i },
    { key: "restaurant", name: "Restaurant", Icon: UtensilsCrossed, tag: /restaurant/i },
    { key: "bar", name: "Bar", Icon: Beer, tag: /\bbar\b/i },
    { key: "privateChef", name: "Private chef", Icon: UtensilsCrossed, tag: /private chef/i },
  ] },
  { title: "Relax and play", items: [
    { key: "pool", name: "Swimming pool", Icon: Waves, tag: /\bpool\b/i },
    { key: "gym", name: "Gym", Icon: Dumbbell, tag: /\bgym\b/i },
    { key: "sauna", name: "Sauna or spa", Icon: Thermometer, tag: /sauna/i },
    { key: "sportsGames", name: "Sports and games", Icon: Gamepad2, tag: /sports|games/i },
    { key: "playground", name: "Children's play area", Icon: ToyBrick },
    { key: "socialHall", name: "Event hall", Icon: PartyPopper, tag: /social hall/i },
  ] },
  { title: "Help and comfort", items: [
    { key: "wifi", name: "Free Wi-Fi", Icon: Wifi, tag: /wi-?fi/i },
    { key: "roomService", name: "Room service", Icon: ConciergeBell, tag: /room service/i },
    { key: "laundry", name: "Laundry", Icon: WashingMachine, tag: /laundry/i },
    { key: "cleaningService", name: "Cleaning service", Icon: Sparkles },
  ] },
  { title: "Safety", items: [
    { key: "security24", name: "24-hour security", Icon: Shield, tag: /24(h|-hour) security/i },
    { key: "firstAid", name: "First aid", Icon: Bandage, tag: /first aid/i },
    { key: "fireExtinguisher", name: "Fire extinguisher", Icon: FireExtinguisher, tag: /fire extinguisher/i },
  ] },
  { title: "Parking and shops", items: [
    { key: "onSiteShop", name: "On-site shop", Icon: ShoppingBag, tag: /on-site shop/i },
    { key: "nearbyMall", name: "Mall nearby", Icon: Store, tag: /nearby mall/i },
  ] },
];

function parkingOf(services: any, words: string[], currency: string): { name: string; detail: string } | null {
  const kind = services.parking === "free" || services.parking === "paid" ? services.parking : null;
  if (!kind) return words.some((word) => /parking/i.test(word) && !/no parking/i.test(word)) ? { name: "Parking", detail: "" } : null;
  // Older listings saved the price as words, such as "5,000 per day".
  const price = String(services.parkingPrice ?? "").trim(), money = Number(price.replace(/,/g, ""));
  const cost = kind === "paid" && price ? `${money > 0 ? formatMoney(money, currency) : price}${services.parkingPeriod === "month" ? " a month" : ""}` : "";
  const spaces = Number(services.parkingSpaces);
  return {
    name: kind === "free" ? "Free parking" : "Paid parking",
    detail: [cost, spaces > 0 && `${spaces} ${spaces === 1 ? "car" : "cars"}, ${services.parkingCovered ? "covered" : "open air"}`].filter(Boolean).join(", "),
  };
}

/** What the property offers. A reviewer also sees which safety items, and on a monthly home which parking, are missing. */
export default function ServicesAndFacilities({ normalizedServicesObj: services, effectiveServicesArray, servicesArray, currency, reviewer = false, longStay = false }: {
  normalizedServicesObj: any;
  effectiveServicesArray: string[];
  servicesArray: string[];
  currency?: string | null;
  reviewer?: boolean;
  longStay?: boolean;
}) {
  // "Payment: ..." and "Near ..." words are not services of the property.
  const words = [...effectiveServicesArray, ...servicesArray].map(String).filter((word) => !/^(payment:|near )/i.test(word));
  const has = ({ key, tag }: Service) => services[key] === true || services[key] === "true" || Boolean(tag && words.some((word) => tag.test(word)));
  const parking = parkingOf(services, words, currency || "TZS");

  const groups = GROUPS.map(({ title, items }) => {
    const rows = items.map((item) => ({ ...item, detail: "", none: !has(item) })).filter((item) => !item.none || (reviewer && title === "Safety"));
    if (title === "Parking and shops" && (parking || longStay)) rows.unshift({ key: "parking", name: parking?.name ?? "No parking", detail: parking?.detail ?? "", Icon: Car, none: !parking });
    return { title, rows };
  }).filter((group) => group.rows.length > 0);
  const offered = groups.reduce((sum, group) => sum + group.rows.filter((row) => !row.none).length, 0);
  if (!groups.length) return null;

  return (
    <div className={css.card}>
      <header className={css.head}><h2>Services and facilities</h2><p>{offered ? `${offered} at this property` : "None listed yet"}</p></header>
      <div className={css.groups}>{groups.map(({ title, rows }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul>{rows.map(({ key, name, detail, none, Icon }) => (
            <li key={key} data-none={none || undefined}><i><Icon aria-hidden /></i><span><b>{name}</b>{none && key !== "parking" ? <small>Not listed</small> : detail && <small>{detail}</small>}</span></li>
          ))}</ul>
        </section>
      ))}</div>
    </div>
  );
}
