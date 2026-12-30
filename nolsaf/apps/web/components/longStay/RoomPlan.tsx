/* The bedrooms from above, sharing their walls, each bed drawn to size (the app's BedroomPlan.tsx). A drawing, not the real shape. */
import css from "./room-plan.module.css";

/** Centimetres. */
const BEDS = { Twin: [97, 191], Full: [137, 191], Queen: [152, 203], King: [193, 203] } as const;
type BedName = keyof typeof BEDS;
export type PlanRoom = { name: string; bedsSummary: string; /** The tenant brings the bed. */ ownBed?: boolean; wardrobe?: "STAYS" | "BRING" | null };

const bedsOf = (summary: string) => (summary || "").split(",").flatMap((part) => {
  const [, count, name] = part.trim().match(/^(\d+)\s+(\w+)$/) ?? [];
  return name && name in BEDS ? [{ bed: name as BedName, count: Math.min(12, Number(count)) }] : [];
});

function Drawing({ room }: { room: PlanRoom }) {
  const listed = bedsOf(room.bedsSummary).flatMap(({ bed, count }) => Array<BedName>(count).fill(bed));
  const beds = listed.length ? listed : room.ownBed ? ["Queen" as BedName] : [];
  let x = 5;
  const drawn = beds.map((bed, i) => {
    const [wide, long] = BEDS[bed], left = x, pillows = bed === "Twin" ? 1 : 2, pillow = (wide - 16 - (pillows - 1) * 8) / pillows;
    x += wide + 22;
    return (
      <g key={i} transform={`translate(${left} 5)`}>
        <rect className={css.frame} width={wide} height={long} rx="14" />
        {Array.from({ length: pillows }, (_, p) => <rect key={p} className={css.pillow} x={8 + p * (pillow + 8)} y="13" width={pillow} height="34" rx="10" />)}
        <path className={css.cover} d={`M3 70H${wide - 3}V${long - 17}Q${wide - 3} ${long - 3} ${wide - 17} ${long - 3}H17Q3 ${long - 3} 3 ${long - 17}Z`} />
        <rect className={css.fold} x="3" y="70" width={wide - 6} height="24" />
      </g>
    );
  });
  const closet = x, wide = room.wardrobe ? x + 63 : x - 17;
  if (!beds.length && !room.wardrobe) return null;
  return (
    <svg viewBox={`0 0 ${wide} 213`} style={{ width: `${Math.round(wide * 0.34)}px` }} aria-hidden>
      <g data-own={!listed.length || undefined}>{drawn}</g>
      {room.wardrobe ? <g data-own={room.wardrobe === "BRING" || undefined} transform={`translate(${closet} 5)`}><rect className={css.frame} width="58" height="160" rx="5" /><path className={css.rail} d="M29 14V146M16 30H42M16 55H42M16 80H42M16 105H42M16 130H42" /></g> : null}
    </svg>
  );
}

export default function RoomPlan({ rooms }: { rooms: PlanRoom[] }) {
  return (
    <ul className={css.plan} data-pairs={rooms.length === 2 || rooms.length === 4 || undefined} aria-label="Bedrooms">
      {rooms.map((room, i) => {
        const beds = bedsOf(room.bedsSummary).map(({ bed, count }) => (count > 1 ? `${count} ${bed} beds` : `${bed} bed`)).join(", ");
        return (
          <li key={i} style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
            <Drawing room={room} />
            <b>{room.name}</b>
            <span data-own={!beds && room.ownBed ? true : undefined}>{beds || (room.ownBed ? "Your bed" : "Beds not listed")}{room.wardrobe ? <span className="sr-only">{room.wardrobe === "BRING" ? ", your wardrobe" : ", wardrobe"}</span> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}
