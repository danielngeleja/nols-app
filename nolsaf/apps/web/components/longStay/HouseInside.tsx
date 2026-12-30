"use client";

/*
 * The home with its roof off, built from the rooms the owner listed (lib/homeRooms.ts).
 * Touching a room moves the view into it and names what is there. The rooms, beds and
 * furniture are the listing's; how they sit beside each other is only a drawing.
 */
import { ArrowLeft, Bath, BedDouble, ChevronLeft, ChevronRight, CookingPot, DoorOpen, Fence, Package, Sofa, Utensils, WashingMachine, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BedSize, HomeRoom, RoomKind, Thing, ThingKey } from "@/lib/homeRooms";
import { useLively } from "@/lib/useLively";
import ItemIcons from "./ItemIcons";
import css from "./house-inside.module.css";

const ICONS: Record<RoomKind, LucideIcon> = { BED: BedDouble, SITTING: Sofa, DINING: Utensils, KITCHEN: CookingPot, BATH: Bath, LAUNDRY: WashingMachine, STORE: Package, DSQ: DoorOpen, BALCONY: Fence };
/** Metres: how wide a room is drawn before its beds are counted. */
const WIDE: Record<RoomKind, number> = { BED: 2.9, SITTING: 4, DINING: 2.9, KITCHEN: 3.5, BATH: 2.7, LAUNDRY: 1.9, STORE: 1.8, DSQ: 2.4, BALCONY: 2.6 };
const FLOOR: Record<RoomKind, string> = { BED: "#f0e2cd", SITTING: "#f0e2cd", DINING: "#f0e2cd", KITCHEN: "#e1f0eb", BATH: "#d8ebf3", LAUNDRY: "#e1f0eb", STORE: "#e6e9e4", DSQ: "#f0e2cd", BALCONY: "#dbe6d6" };
const BED: Record<BedSize, number> = { King: 1.93, Queen: 1.52, Full: 1.37, Twin: 0.97 };
const DEEP = 3.3, HALL = 0.8, LOW = 0.5, HIGH = 1.5, M = 46;

type Placed = { room: HomeRoom; x: number; y: number; w: number; row: number };
type Paint = [top: string, front: string, side: string];
const at = (x: number, y: number, z = 0): [number, number] => [(x - y) * 0.866 * M, ((x + y) * 0.5 - z) * M];
const path = (...points: Array<[number, number, number?]>) => `M${points.map((p) => at(...p).map((n) => n.toFixed(1)).join(" ")).join("L")}Z`;

const WOOD: Paint = ["#d99a5b", "#c08347", "#a56c36"], GREEN: Paint = ["#5fb8a9", "#45aa99", "#2f8f80"], INK: Paint = ["#0b7a6f", "#02665e", "#014d47"], WHITE: Paint = ["#ffffff", "#e6eeeb", "#d3dfdb"], LINEN: Paint = ["#bfe3dc", "#a4d7d0", "#8cc6be"], WATER: Paint = ["#8fd0e6", "#78bfd8", "#62abc6"], DARK: Paint = ["#24524d", "#013a35", "#012b27"];
function Box({ x, y, z = 0, w, d, h, paint }: { x: number; y: number; z?: number; w: number; d: number; h: number; paint: Paint }) {
  const X = x + w, Y = y + d, Z = z + h;
  return <><path d={path([x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z])} fill={paint[1]} /><path d={path([X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z])} fill={paint[2]} /><path d={path([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z])} fill={paint[0]} /></>;
}

const bedWide = (thing: Thing) => BED[thing.size ?? "Queen"];
function widthOf(room: HomeRoom) {
  const beds = room.things.filter(({ key }) => key === "BED");
  const extra = room.things.some(({ key }) => key === "WARDROBE") ? 1.2 : 0, table = room.kind === "KITCHEN" && room.things.some(({ key }) => key === "TABLE") ? 0.4 : 0;
  return room.kind === "BED" ? Math.max(WIDE.BED, beds.reduce((sum, bed) => sum + bedWide(bed) + 0.35, 0.4) + extra) : WIDE[room.kind] + table;
}

/** Rows of rooms with a hall between them, each row stretched to the same length. */
export function placeRooms(rooms: HomeRoom[]): { placed: Placed[]; length: number; rows: number } {
  const rows = rooms.length <= 3 ? 1 : rooms.length <= 9 ? 2 : 3, lists: HomeRoom[][] = Array.from({ length: rows }, () => []);
  const sum = (list: HomeRoom[]) => list.reduce((total, room) => total + widthOf(room), 0), fair = sum(rooms) / rows;
  let row = 0;
  for (const room of rooms) {
    if (row < rows - 1 && lists[row].length && sum(lists[row]) + widthOf(room) / 2 > fair) row += 1;
    lists[row].push(room);
  }
  const length = Math.max(...lists.map(sum));
  const placed = lists.flatMap((list, r) => {
    const stretch = length / (sum(list) || 1);
    let x = 0;
    return list.map((room) => { const w = widthOf(room) * stretch, spot = { room, x, y: r * (DEEP + HALL), w, row: r }; x += w; return spot; });
  });
  return { placed, length, rows };
}

function Furniture({ room, x, y, w }: Placed) {
  const has = (key: ThingKey) => room.things.find((thing) => thing.key === key);
  const own = (thing: Thing, key: string, drawing: ReactNode) => <g key={key} data-own={thing.own || undefined}>{drawing}</g>;
  const out: ReactNode[] = [], back = y + 0.12;
  let left = x + 0.3;
  const wardrobe = has("WARDROBE"), seating = has("SEATING"), table = has("TABLE"), tv = has("TV");
  if (room.kind === "BED") {
    room.things.filter(({ key }) => key === "BED").forEach((bed, i) => {
      const wide = bedWide(bed), pillows = bed.size === "Twin" ? 1 : 2, pillow = (wide - 0.2 - (pillows - 1) * 0.1) / pillows, bx = left;
      out.push(own(bed, `bed${i}`, <><Box x={bx} y={back} w={wide} d={0.1} h={0.85} paint={WOOD} /><Box x={bx} y={back + 0.1} w={wide} d={1.95} h={0.28} paint={WOOD} /><Box x={bx + 0.03} y={back + 0.12} z={0.28} w={wide - 0.06} d={1.9} h={0.18} paint={WHITE} />{Array.from({ length: pillows }, (_, p) => <Box key={p} x={bx + 0.1 + p * (pillow + 0.1)} y={back + 0.2} z={0.46} w={pillow} d={0.36} h={0.1} paint={WHITE} />)}<Box x={bx + 0.02} y={back + 0.75} z={0.4} w={wide - 0.04} d={1.3} h={0.1} paint={i % 2 ? LINEN : GREEN} /></>));
      left += wide + 0.35;
    });
    if (wardrobe) out.push(own(wardrobe, "w", <><Box x={x + w - 1.2} y={back} w={1.05} d={0.55} h={1.45} paint={WOOD} /><path d={path([x + w - 0.675, back + 0.55, 0.05], [x + w - 0.665, back + 0.55, 0.05], [x + w - 0.665, back + 0.55, 1.4], [x + w - 0.675, back + 0.55, 1.4])} fill="#7a4a30" stroke="#7a4a30" /></>));
  }
  if (seating) {
    const wide = Math.min(2, w - 0.6), sx = room.kind === "BED" ? x + w - wide - 0.15 : x + (w - wide) / 2, sy = room.kind === "BED" ? y + 2.3 : back;
    out.push(own(seating, "s", <>{room.kind === "BED" ? null : <path data-rug d={path([sx - 0.2, sy + 0.7], [sx + wide + 0.2, sy + 0.7], [sx + wide + 0.2, sy + 2.3], [sx - 0.2, sy + 2.3])} fill="#cfe9e3" />}<Box x={sx} y={sy} w={wide} d={0.22} h={0.8} paint={INK} /><Box x={sx} y={sy + 0.22} w={0.2} d={0.66} h={0.58} paint={INK} /><Box x={sx + 0.2} y={sy + 0.22} w={wide - 0.4} d={0.66} h={0.4} paint={GREEN} /><Box x={sx + wide - 0.2} y={sy + 0.22} w={0.2} d={0.66} h={0.58} paint={INK} /></>));
  }
  if (tv) out.push(<Box key="tv" x={x + 0.08} y={y + 1.2} z={0.35} w={0.08} d={1.2} h={0.7} paint={DARK} />);
  if (room.kind === "KITCHEN") {
    const stove = has("COOKING"), fridge = has("FRIDGE"), washer = has("WASHER"), end = x + w - (fridge ? 0.95 : 0.15);
    out.push(<g key="top"><Box x={x + 0.15} y={back} w={end - x - 0.15} d={0.6} h={0.8} paint={LINEN} /><Box x={x + 0.13} y={back - 0.02} z={0.8} w={end - x - 0.11} d={0.64} h={0.06} paint={WHITE} />{has("WORKTOP") ? <path d={path([x + 0.35, back + 0.15, 0.87], [x + 0.95, back + 0.15, 0.87], [x + 0.95, back + 0.48, 0.87], [x + 0.35, back + 0.48, 0.87])} fill="#a9cfd9" /> : null}</g>);
    if (stove) out.push(own(stove, "st", <><Box x={x + 1.25} y={back} w={0.62} d={0.66} h={0.88} paint={DARK} />{[[1.42, 0.2], [1.7, 0.2], [1.42, 0.46], [1.7, 0.46]].map(([a, b], i) => { const [cx, cy] = at(x + a, back + b, 0.88); return <ellipse key={i} cx={cx} cy={cy} rx="6" ry="3.4" fill="#f0a35a" />; })}</>));
    if (fridge) out.push(own(fridge, "f", <><Box x={x + w - 0.85} y={back} w={0.68} d={0.66} h={1.5} paint={WHITE} /><path d={path([x + w - 0.85, back + 0.66, 0.95], [x + w - 0.17, back + 0.66, 0.95], [x + w - 0.17, back + 0.66, 0.97], [x + w - 0.85, back + 0.66, 0.97])} fill="#8fb0a8" stroke="#8fb0a8" /></>));
    if (washer) out.push(<Washer key="wa" x={x + 0.2} y={y + 2.3} />);
  }
  if (table) {
    const inBed = room.kind === "BED", tw = inBed ? 1 : 1.3, tx = inBed ? x + 0.25 : x + (w - tw) / 2 + (room.kind === "KITCHEN" ? 0.3 : 0), ty = inBed ? y + 2.55 : room.kind === "DINING" ? y + 1.2 : y + 1.85;
    out.push(own(table, "t", <>{inBed ? null : [0.2, 0.8].map((a) => <Box key={a} x={tx + a} y={ty - 0.38} w={0.32} d={0.32} h={0.42} paint={GREEN} />)}<Box x={tx + 0.12} y={ty + 0.1} w={tw - 0.24} d={0.5} h={0.62} paint={["#a56c36", "#b77c45", "#a56c36"]} /><Box x={tx} y={ty} z={0.62} w={tw} d={0.72} h={0.07} paint={WOOD} />{inBed ? null : [0.2, 0.8].map((a) => <Box key={a} x={tx + a} y={ty + 0.8} w={0.32} d={0.32} h={0.42} paint={GREEN} />)}</>));
  }
  if (room.kind === "BATH") {
    if (has("MIRROR")) out.push(<path key="m" d={path([x + 0.25, y + 0.01, 0.8], [x + 0.75, y + 0.01, 0.8], [x + 0.75, y + 0.01, 1.35], [x + 0.25, y + 0.01, 1.35])} fill="#fff" stroke="#45aa99" strokeWidth="1.5" />);
    if (has("SINK")) out.push(<g key="si"><Box x={x + 0.35} y={back + 0.08} w={0.28} d={0.28} h={0.6} paint={WHITE} /><Box x={x + 0.22} y={back} z={0.6} w={0.56} d={0.46} h={0.14} paint={WHITE} /><path d={path([x + 0.3, back + 0.08, 0.745], [x + 0.7, back + 0.08, 0.745], [x + 0.7, back + 0.38, 0.745], [x + 0.3, back + 0.38, 0.745])} fill="#a9d6e6" /></g>);
    if (has("TOILET")) out.push(<g key="to"><Box x={x + 1} y={back} w={0.44} d={0.2} h={0.75} paint={WHITE} /><Box x={x + 1.02} y={back + 0.2} w={0.4} d={0.48} h={0.4} paint={WHITE} /></g>);
    if (has("SHOWER")) { const [px, py] = at(x + w - 0.35, back + 0.1, 1.6), [bx, by] = at(x + w - 0.35, back + 0.1), [hx, hy] = at(x + w - 0.35, back + 0.55, 1.6); out.push(<g key="sh"><Box x={x + w - 0.95} y={back} w={0.85} d={0.95} h={0.06} paint={WATER} /><path d={`M${bx} ${by}L${px} ${py}L${hx} ${hy}`} fill="none" stroke="#02665e" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" /><path className={css.water} d={`M${hx - 5} ${hy + 8}v9M${hx} ${hy + 10}v9M${hx + 5} ${hy + 12}v9M${hx - 5} ${hy + 27}v9M${hx} ${hy + 29}v9M${hx + 5} ${hy + 31}v9`} stroke="#5aaccb" strokeWidth="2" strokeLinecap="round" /></g>); }
    if (has("TUB")) { const tw = Math.min(1.6, w - 0.5); out.push(<g key="tu"><Box x={x + 0.25} y={y + 1.9} w={tw} d={0.8} h={0.5} paint={WHITE} /><path d={path([x + 0.35, y + 2, 0.5], [x + 0.15 + tw, y + 2, 0.5], [x + 0.15 + tw, y + 2.6, 0.5], [x + 0.35, y + 2.6, 0.5])} fill="#8fd0e6" /></g>); }
  }
  if (room.kind === "LAUNDRY" && has("WASHER")) out.push(<Washer key="wa" x={x + 0.3} y={back} />);
  if (room.kind === "STORE") out.push(<g key="b">{[0.35, 1.05].map((z) => <Box key={z} x={x + 0.2} y={back} z={z} w={w - 0.4} d={0.45} h={0.06} paint={WOOD} />)}</g>);
  if (room.kind === "BALCONY") out.push(<g key="r" fill="none" stroke="#02665e" strokeWidth="2.4" strokeLinejoin="round"><path d={path([x + 0.05, y + DEEP - 0.05, 0.7], [x + w - 0.05, y + DEEP - 0.05, 0.7]).replace("Z", "")} />{Array.from({ length: 9 }, (_, i) => { const px = x + 0.05 + ((w - 0.1) * i) / 8; return <path key={i} strokeWidth="1.8" d={path([px, y + DEEP - 0.05], [px, y + DEEP - 0.05, 0.7]).replace("Z", "")} />; })}</g>);
  return <>{out}</>;
}
function Washer({ x, y }: { x: number; y: number }) {
  const [cx, cy] = at(x + 0.32, y + 0.62, 0.42);
  return <><Box x={x} y={y} w={0.64} d={0.62} h={0.82} paint={WHITE} /><ellipse cx={cx} cy={cy} rx="8" ry="10" transform={`rotate(-14 ${cx} ${cy})`} fill="#a9d6e6" stroke="#02665e" strokeWidth="2" /></>;
}

export default function HouseInside({ title, rooms, note, start, onLeave }: { title: string; rooms: HomeRoom[]; /** What the drawing cannot know, such as the floor. */ note?: string; start?: string | null; onLeave: () => void }) {
  const [picked, setPicked] = useState<string | null>(start ?? null);
  const stage = useRef<HTMLDivElement>(null);
  useLively(stage, picked);
  const [told, setTold] = useState(true);
  useEffect(() => { const wait = window.setTimeout(() => setTold(false), 6000); return () => window.clearTimeout(wait); }, []);
  const { placed, length, rows } = useMemo(() => placeRooms(rooms), [rooms]);
  const depth = rows * DEEP + (rows - 1) * HALL, pad = 16;
  const box = { x: at(0, depth)[0] - pad, y: -HIGH * M - pad, w: at(length, 0)[0] - at(0, depth)[0] + pad * 2, h: at(length, depth)[1] + HIGH * M + pad * 2 + 8 };
  const now = placed.findIndex(({ room }) => room.id === picked), spot = placed[now];

  let zoom = "none";
  if (spot) {
    const { x, y, w } = spot, l = at(x, y + DEEP)[0], r = at(x + w, y)[0], t = at(x, y, 1.6)[1], b = at(x + w, y + DEEP)[1];
    const scale = Math.min(3.4, box.w / (r - l) / 1.12, box.h / (b - t) / 1.08);
    zoom = `translate(${box.x + box.w / 2 - (scale * (l + r)) / 2}px, ${box.y + box.h / 2 - (scale * (t + b)) / 2}px) scale(${scale})`;
  }
  const step = (by: number) => setPicked(placed[(now + by + placed.length) % placed.length].room.id);
  const stays = spot?.room.things.filter(({ own }) => !own).map(({ name }) => name) ?? [], brings = spot?.room.things.filter(({ own }) => own).map(({ name }) => name) ?? [];
  /** "2 Twin beds" rather than the same line twice. */
  const once = (names: string[]) => [...new Set(names)].map((name) => { const n = names.filter((other) => other === name).length; return n > 1 ? `${n} ${name}s` : name; });

  return (
    <div className={css.house} data-many={rooms.length > 9 || undefined}>
      <div ref={stage} data-rest="" className={css.stage}>
        <div className={css.frame} style={{ aspectRatio: `${box.w} / ${box.h}`, "--shape": box.w / box.h } as React.CSSProperties}>
          <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} aria-hidden>
            <g className={css.camera} style={{ transform: zoom }}>
              <path d={path([-0.12, -0.12, -0.18], [length + 0.12, -0.12, -0.18], [length + 0.12, depth + 0.12, -0.18], [-0.12, depth + 0.12, -0.18])} fill="#b9d3cb" />
              <path d={path([-0.12, -0.12], [length + 0.12, -0.12], [length + 0.12, depth + 0.12], [-0.12, depth + 0.12])} fill="#dfeae6" />
              {placed.map((place, i) => {
                const { room, x, y, w, row } = place, X = x + w, Y = y + DEEP, top = row ? LOW : HIGH, side = x < 0.01 ? HIGH : LOW, gap = row ? 0.85 : 0;
                const open = room.kind === "BALCONY";
                return (
                  <g key={room.id} className={css.room} data-off={(picked && picked !== room.id) || undefined} style={{ "--i": i } as React.CSSProperties} onClick={() => setPicked(room.id)}>
                    <path d={path([x, y], [X, y], [X, Y], [x, Y])} fill={FLOOR[room.kind]} stroke="#fff" strokeWidth="2" />
                    {open && row ? null : <><path d={path([x, y], [X - gap, y], [X - gap, y, top], [x, y, top])} fill="#f7fbf9" stroke="#c6ddd5" /><path d={path([x, y - 0.1, top], [X - gap, y - 0.1, top], [X - gap, y, top], [x, y, top])} fill="#02665e" /></>}
                    <path d={path([x, y], [x, Y], [x, Y, side], [x, y, side])} fill="#e4f0ec" stroke="#c6ddd5" /><path d={path([x - 0.05, y, side], [x + 0.05, y, side], [x + 0.05, Y, side], [x - 0.05, Y, side])} fill="#02665e" />
                    {!row && !open && w > 2.2 && room.kind !== "STORE" && room.kind !== "BATH" ? <path d={path([x + w / 2 - 0.45, y, 0.92], [x + w / 2 + 0.45, y, 0.92], [x + w / 2 + 0.45, y, 1.38], [x + w / 2 - 0.45, y, 1.38])} fill="#cdeaf4" stroke="#45aa99" strokeWidth="1.6" /> : null}
                    <Furniture {...place} />
                  </g>
                );
              })}
            </g>
          </svg>
          {placed.map(({ room, x, y, w }) => {
            const [cx, cy] = at(x + w / 2, y + DEEP * 0.66, 0.35), Icon = ICONS[room.kind];
            return <button key={room.id} type="button" className={css.pin} aria-label={`Look at ${room.name}`} title={room.name} data-away={picked ? true : undefined} tabIndex={picked ? -1 : 0} style={{ left: `${((cx - box.x) / box.w) * 100}%`, top: `${((cy - box.y) / box.h) * 100}%` }} onClick={() => setPicked(room.id)}><Icon aria-hidden /></button>;
          })}
        </div>
        {/* Shown each time the house is opened, then gone. Timed here so it also shows where animations are off. */}
        <p className={css.visual} data-shown={told || undefined}>This is a visual, not the real structure of the house.</p>
      </div>
      <div className={css.side}>
        <button type="button" className={css.leave} onClick={() => (spot ? setPicked(null) : onLeave())}><ArrowLeft aria-hidden />{spot ? "Whole home" : "Outside"}</button>
        <div aria-live="polite">
          {spot ? (
            <>
              <h4>{spot.room.name}</h4>
              {stays.length ? <ItemIcons items={once(stays)} /> : null}
              {brings.length ? <div className={css.own}><h5>You bring</h5><ItemIcons items={once(brings)} own /></div> : null}
              {!stays.length && !brings.length ? <p>Nothing more is listed for this room.</p> : null}
            </>
          ) : (
            <><h4>{title}</h4><p><strong>{rooms.length} {rooms.length === 1 ? "room" : "rooms and spaces"}.</strong> Touch one to go in.</p>{note ? <p>{note}</p> : null}</>
          )}
        </div>
        {spot && placed.length > 1 ? <div className={css.steps}><button type="button" aria-label="Room before" onClick={() => step(-1)}><ChevronLeft aria-hidden /></button><span>{now + 1} of {placed.length}</span><button type="button" aria-label="Next room" onClick={() => step(1)}><ChevronRight aria-hidden /></button></div> : null}
      </div>
    </div>
  );
}
