import { Lock, MapPin, MapPinOff } from "lucide-react";
import type { AdminPlace, CityAsk, CityRooms } from "./model";
import css from "./needs.module.css";

/** One city of an event: rooms still free in the ring, and what it still needs in a few words. */
export default function CityRing({ place, stays, rooms, asked }: { place: AdminPlace; /** Undefined while it is counted, null when it is not counted. */
  stays: number | null | undefined; rooms?: CityRooms; asked?: CityAsk }) {
  const few = Boolean(rooms && !rooms.more && rooms.rooms && (rooms.free <= 3 || rooms.free / rooms.rooms <= 0.2));
  const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  const [state, inside, text] = !place.open ? ["shut", <Lock key="i" />, `${place.countryName}, not open`]
    : place.latitude == null ? ["warn", <MapPinOff key="i" />, "Pin missing"]
      : stays == null ? ["shut", stays === undefined ? "" : <MapPin key="i" />, stays === undefined ? "Checking" : ""]
        : !stays ? ["none", "0", "Needs owners"]
          : rooms ? [rooms.free ? (few ? "warn" : "good") : "none", `${rooms.free}${rooms.more ? "+" : ""}`, `${rooms.free === 1 ? "room" : "rooms"} left, ${plural(stays, "stay")}`]
            : ["good", String(stays), stays === 1 ? "stay" : "stays"];
  const told = asked && (state === "none" || few) ? (asked.owners ? `${plural(asked.owners, "owner")} asked` : "Regional lead asked") : null;
  return (
    <li className={css.city} data-state={told ? "asked" : state} title={[place.venue, place.region, place.countryName].filter(Boolean).join(", ") + (rooms ? `. Nights ${rooms.checkIn} to ${rooms.checkOut}` : "")}
      style={{ "--part": `${rooms?.rooms ? Math.round((1 - rooms.free / rooms.rooms) * 100) : state === "good" ? 100 : 0}%` } as React.CSSProperties}>
      <i aria-hidden><span>{inside}</span></i>
      <p><b>{place.region}</b><small>{told ?? text}</small></p>
    </li>
  );
}
