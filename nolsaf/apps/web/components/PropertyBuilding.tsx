import { BedDouble, CircleAlert, House } from "lucide-react";
import { floorName, floorUseLabel, parseFloorUses } from "@/app/(owner)/owner/properties/add/_components/floorUses";
import { buildingOf } from "@/lib/propertyBuilding";
import css from "./property-building.module.css";

const TYPES: Record<string, string> = { single_storey: "Single storey", single_story: "Single storey", multi_storey: "Multi-storey", separate_units: "Separate units" };
const label = (floor: number) => (floor === 0 ? "Ground floor" : `${floorName(floor)} floor`);
const kindOf = (homes: Array<{ whole: boolean }>, n: number) => (homes.every((home) => home.whole) ? (n === 1 ? "home" : "homes") : homes.some((home) => home.whole) ? (n === 1 ? "unit" : "units") : n === 1 ? "room" : "rooms");

/** The building as the owner described it, for the reviewer: every floor at once, and where each home stands. */
export default function PropertyBuilding({ property, type, totalFloors }: { property: any; type: string; totalFloors: number | null }) {
  const rooms: any[] = Array.isArray(property?.roomsSpec) ? property.roomsSpec : [];
  const { apart, total, homes, rows, units } = buildingOf({ type, totalFloors, rooms, floorUses: parseFloorUses(property?.services) });
  const stated = Boolean(String(property?.buildingType || "").trim()), tall = !apart && total > 1;
  const facts = [stated ? TYPES[type] ?? type : null, tall && `${total} floors`, homes.length > 0 && `${units} ${kindOf(homes, units)}`].filter(Boolean).join(", ");
  const summed = homes.some((home) => home.unplaced > 0);
  return (
    <div className={css.card}>
      <header className={css.head}><h2>Building</h2><p>{facts}</p></header>
      {(!stated || summed) && (
        <p className={css.alert}><CircleAlert aria-hidden />{!stated ? "The owner did not say what kind of building this is." : "The owner did not say which floor every home is on."}</p>
      )}
      <div className={css.body}>
        {apart ? (
          <ul className={css.blocks} aria-label="Separate units">{homes.map((home, i) => (
            <li key={i}><span>{Array.from({ length: Math.min(home.units, 12) }, (_, n) => <House key={n} aria-hidden />)}{home.units > 12 && <em>+{home.units - 12}</em>}</span><b>{home.name}</b></li>
          ))}</ul>
        ) : (
          <div className={css.building}>
            <span className={css.roof} aria-hidden />
            <ol>{rows.map((row) => row.kind === "empty" ? (
              <li key={row.from} data-empty><b>{row.from === row.to ? label(row.from) : `${row.from === 0 ? "Ground" : floorName(row.from)} to ${floorName(row.to)} floor`}</b><span>Nothing listed</span></li>
            ) : (
              <li key={row.floor}>
                <b>{label(row.floor)}</b>
                <span>
                  {row.homes.map((home, i) => <i key={i}>{home.whole ? <House aria-hidden /> : <BedDouble aria-hidden />}{home.count} × {home.name}</i>)}
                  {row.uses.map((use) => <i key={use} data-use>{floorUseLabel(use)}</i>)}
                </span>
              </li>
            ))}</ol>
            <span className={css.ground} aria-hidden />
          </div>
        )}
        {homes.length > 0 && (
          <table className={css.where}>
            <thead><tr><th>Home</th><th>How many</th><th>Where</th></tr></thead>
            <tbody>{homes.map((home, i) => (
              <tr key={i}>
                <td>{home.name}</td><td>{home.units}</td>
                <td>
                  {apart ? "Its own block" : home.floors.map(({ floor, count }) => `${floor === 0 ? "Ground" : floorName(floor)}${home.floors.length > 1 ? ` (${count})` : ""}`).join(", ")}
                  {home.unplaced > 0 && <small>{home.floors.length ? `${home.unplaced} of ${home.units} have no floor` : "Floor not given"}</small>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
