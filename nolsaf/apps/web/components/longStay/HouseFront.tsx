/*
 * The front of the building, cut open: as many floors as the owner recorded, the
 * home's own rooms, and the shared indoor places the listing has. Wider and taller
 * buildings make a wider and taller picture (PlaceScene.tsx).
 */
import type { ReactNode } from "react";
import type { HomeRoom, ThingKey } from "@/lib/homeRooms";
import type { PlaceTopic } from "@/lib/placeTopics";
import css from "./place-scene.module.css";

const INK = "#02665e", MID = "#45aa99", SOFT = "#a4d7d0", PALE = "#e3f3ed", SKIN = "#8a5738", HAIR = "#2a1a12", DEEP = "#013a35", WARM = "#d99a5b", RED = "#c4553d";
const pen = { fill: "none", stroke: INK, strokeWidth: 2.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const OPEN = 66, GROUND = 262, MOST = 30;

/** One room or shared place on a floor: its natural width, and its drawing around x = 0, standing on y = 0. */
type Cell = { id: string; topic: PlaceTopic; wide: number; /** Under 1 when a long floor squeezes its rooms. */ size?: number; paint: string; art: ReactNode; room?: string };
type Floor = { y: number; tall: number; cells?: Cell[] };
export type Front = { width: number; top: number; floors: Floor[]; /** The floor line of the home. */ homeAt: number };

export function Person({ x, y, shirt = "#028a7a", children }: { x: number; y: number; shirt?: string; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-3 -20V0M3 -20V0" stroke={DEEP} strokeWidth="5" strokeLinecap="round" />
      <rect x="-7" y="-41" width="14" height="24" rx="6" fill={shirt} /><circle cy="-48" r="6.5" fill={SKIN} /><path d="M-6.5 -48A6.5 6.5 0 0 1 6.5 -49Q0 -52 -6.5 -48Z" fill={HAIR} />
      {children}
    </g>
  );
}
const washer = (x: number) => <g transform={`translate(${x} 0)`}><rect x="-16" y="-34" width="32" height="34" rx="3" fill="#fff" stroke={INK} strokeWidth="2.6" /><circle cy="-16" r="9" fill="#cfeaf4" stroke={MID} strokeWidth="2.4" /><path className={css.spin} d="M0 -21V-16H5" {...pen} strokeWidth={2.4} /></g>;

function roomCell(room: HomeRoom): Cell {
  const has = (key: ThingKey) => room.things.find((thing) => thing.key === key);
  const part = (key: ThingKey, drawing: ReactNode) => { const thing = has(key); return thing ? <g key={key} data-own={thing.own || undefined}>{drawing}</g> : null; };
  const cell = (topic: PlaceTopic, wide: number, paint: string, art: ReactNode): Cell => ({ id: room.id, room: room.id, topic, wide, paint, art });
  const table = (x: number) => part("TABLE", <><path d={`M${x - 15} -17H${x + 15}M${x - 10} -17V0M${x + 10} -17V0`} {...pen} /><path d={`M${x - 22} -22V0M${x - 22} -9H${x - 14}V0M${x + 22} -22V0M${x + 22} -9H${x + 14}V0`} {...pen} stroke={MID} strokeWidth={2.2} /></>);
  switch (room.kind) {
    case "BED": {
      const beds = room.things.filter(({ key }) => key === "BED").slice(0, 4), wardrobe = has("WARDROBE");
      const sizes = beds.map(({ size }) => ({ King: 46, Queen: 40, Full: 36, Twin: 28 })[size ?? "Queen"]), total = sizes.reduce((a, b) => a + b + 6, 0) + (wardrobe ? 28 : 0);
      let x = -total / 2 + 3;
      return cell("rooms", Math.max(64, total + 14), "#fdf6ea", <>
        <path d="M-9 -56H9V-40H-9Z" fill="#dcf0f7" stroke={MID} strokeWidth="2" />
        {beds.map((bed, i) => { const w = sizes[i], left = x; x += w + 6; return <g key={i} data-own={bed.own || undefined}><path d={`M${left} 0V-24M${left + w} 0V-24`} stroke={WARM} strokeWidth="3" strokeLinecap="round" /><rect x={left} y="-28" width={w} height="15" rx="4" fill={WARM} /><rect x={left + 4} y="-23" width={bed.size === "Twin" ? w - 8 : w / 2 - 5} height="9" rx="3" fill="#fff" />{bed.size === "Twin" ? null : <rect x={left + w / 2 + 1} y="-23" width={w / 2 - 5} height="9" rx="3" fill="#fff" />}<rect x={left + 1} y="-15" width={w - 2} height="11" rx="3" fill={i % 2 ? SOFT : MID} /></g>; })}
        {wardrobe ? <g data-own={wardrobe.own || undefined}><rect x={x + 1} y="-45" width="25" height="45" rx="2" fill={WARM} stroke="#7a4a30" strokeWidth="1.8" /><path d={`M${x + 13.5} -45V0`} stroke="#7a4a30" strokeWidth="1.8" /></g> : null}
      </>);
    }
    case "SITTING": return cell("rooms", 104, "#f5fbf9", <>{part("SEATING", <><path d="M-36 0V-18Q-36 -24 -30 -24H8Q14 -24 14 -18V0" fill={SOFT} /><rect x="-40" y="-15" width="58" height="13" rx="5" fill={MID} /></>)}{part("TV", <><rect x="24" y="-44" width="24" height="16" rx="2" fill={DEEP} /></>)}{table(30)}<rect x="-26" y="-56" width="30" height="19" rx="2" fill="#fff" stroke={MID} strokeWidth="2.2" /><path d="M-24 -40L-15 -49L-8 -43L-3 -47L2 -40Z" fill={SOFT} /></>);
    case "DINING": return cell("rooms", 66, PALE, <><path d="M0 -64V-52M-9 -45Q-9 -52 0 -52Q9 -52 9 -45Z" fill="#f5c451" stroke={INK} strokeWidth="2" />{table(0)}</>);
    case "KITCHEN": {
      const more = has("TABLE") ? 52 : 0, left = -(94 + more) / 2 + 6;
      return cell("rooms", 94 + more, PALE, <g transform={`translate(${left} 0)`}>
        {has("WORKTOP") ? <rect x="2" y="-57" width="46" height="14" rx="2" fill={SOFT} /> : null}<rect x="0" y="-23" width="52" height="23" fill={MID} /><path d="M-2 -23H54" stroke={INK} strokeWidth="3" />
        {part("COOKING", <><rect x="28" y="-22" width="20" height="22" fill={DEEP} /><path d="M29 -31H47V-24H29Z" fill={WARM} /><path className={css.steam} d="M34 -35q-3 -3 0 -6M42 -35q-3 -3 0 -6" stroke={MID} strokeWidth="2" fill="none" strokeLinecap="round" /></>)}
        {part("FRIDGE", <><rect x="60" y="-44" width="22" height="44" rx="3" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M60 -28H82M65 -38V-33M65 -22V-14" stroke={INK} strokeWidth="2" strokeLinecap="round" /></>)}
        {more ? table(112) : null}{has("WASHER") ? <g transform="scale(.7)">{washer(20)}</g> : null}
      </g>);
    }
    case "BATH": {
      const tub = has("TUB"), wide = 62 + (tub ? 30 : 0);
      return cell("bath", wide, "#e4f3f8", <g transform={`translate(${-wide / 2} 0)`}>
        {has("MIRROR") ? <circle cx="13" cy="-46" r="7.500" fill="#fff" stroke={MID} strokeWidth="2.400" /> : null}
        {has("SINK") ? <path d="M4 -27H22Q21 -19 13 -19Q5 -19 4 -27ZM13 -19V0" fill="#fff" stroke={INK} strokeWidth="2.400" strokeLinejoin="round" /> : null}
        {has("TOILET") ? <path d="M27 -31H33V-17H45Q45 -8 38 -7V0H30V-7Q27 -11 27 -17Z" fill="#fff" stroke={INK} strokeWidth="2.400" strokeLinejoin="round" /> : null}
        {has("SHOWER") ? <><path d={`M${wide - 6} -2V-51Q${wide - 6} -57 ${wide - 12} -57H${wide - 20}`} {...pen} /><path d={`M${wide - 27} -52H${wide - 13}L${wide - 16} -58H${wide - 24}Z`} fill={INK} /><path className={css.drops} d={`M${wide - 25} -47V-41M${wide - 20} -44V-38M${wide - 15} -47V-41M${wide - 25} -34V-28M${wide - 20} -31V-25M${wide - 15} -34V-28`} stroke="#5aaccb" strokeWidth="2" strokeLinecap="round" /></> : null}
        {tub ? <path d={`M${wide - 44} -18H${wide - 3}V-10Q${wide - 3} -2 ${wide - 11} -2H${wide - 36}Q${wide - 44} -2 ${wide - 44} -10Z`} fill="#fff" stroke={INK} strokeWidth="2.400" /> : null}
      </g>);
    }
    case "LAUNDRY": return cell("rooms", 44, PALE, has("WASHER") ? washer(0) : <path d="M-14 -46H14M-9 -46V-32H-1V-46M4 -46V-36H11V-46" {...pen} stroke={MID} />);
    case "STORE": return cell("rooms", 38, "#eef1ec", <><path d="M-13 -22H13M-13 -42H13M-13 -48V0M13 -48V0" {...pen} strokeWidth={2.2} /><path d="M-8 -34H2V-24H-8Z" fill={WARM} /></>);
    case "DSQ": return cell("rooms", 48, "#fdf6ea", <><rect x="-18" y="-46" width="16" height="18" rx="2" fill="#dcf0f7" stroke={MID} strokeWidth="2" /><path d="M3 0V-42H20V0" fill={SOFT} stroke={INK} strokeWidth="2.4" /><circle cx="16" cy="-20" r="1.8" fill={INK} /></>);
    default: return cell("relax", 40, PALE, null);
  }
}

export function frontOf({ rooms, items, house, floors, at }: { rooms: HomeRoom[]; items: Partial<Record<PlaceTopic, string[]>>; house: boolean; floors: number; /** The floor of the home, when the owner said. */ at: number | null }): Front {
  const has = (topic: PlaceTopic, match: RegExp) => Boolean(items[topic]?.some((item) => match.test(item)));
  const shared = (topic: PlaceTopic, match: RegExp, wide: number, paint: string, art: ReactNode): Cell[] => has(topic, match) ? [{ id: match.source, topic, wide, paint, art }] : [];
  const safe = has("safety", /extinguisher|first aid|smoke/i), bars = has("safety", /burglar/i), cleaner = has("services", /cleaning/i);
  const lobby: Cell = { id: "door", topic: "rooms", wide: 92 + (safe ? 34 : 0) + (cleaner ? 44 : 0), paint: "#fff", art: (
    <g transform={`translate(${(safe ? -17 : 0) + (cleaner ? 22 : 0)} 0)`}>
      <rect x="-40" y="-52" width="28" height="26" rx="2" fill="#dcf0f7" stroke={MID} strokeWidth="2.4" />{bars ? <path data-topic="safety" d="M-33 -52V-26M-26 -52V-26M-19 -52V-26" {...pen} strokeWidth={2.2} /> : null}
      {has("rooms", /private entrance/i) ? <path d="M-6 0V-48Q-6 -56 2 -56H34Q42 -56 42 -48V0Z" fill={SOFT} /> : null}
      <rect x="2" y="-46" width="32" height="46" fill={MID} stroke={INK} strokeWidth="3" /><circle cx="28" cy="-22" r="2.4" fill={INK} />
      {cleaner ? <><Person x={-70} y={0} shirt="#5a9db1"><path d="M3 -35L14 -29" stroke={SKIN} strokeWidth="4.500" strokeLinecap="round" /></Person><g className={css.sweep}><path d="M-51 -46L-58 -9" stroke="#7a4a30" strokeWidth="3" strokeLinecap="round" /><path d="M-64 -10H-51L-49 0H-67Z" fill={WARM} /></g></> : null}
      {has("safety", /first aid/i) ? <g data-topic="safety"><rect x="50" y="-52" width="24" height="18" rx="3" fill="#fff" stroke={RED} strokeWidth="2.4" /><path d="M62 -48V-38M57 -43H67" stroke={RED} strokeWidth="3" /></g> : null}
      {has("safety", /extinguisher/i) ? <g data-topic="safety"><rect x="56" y="-25" width="12" height="25" rx="4" fill={RED} /><path d="M62 -25V-30H55M62 -30H68L72 -23" fill="none" stroke={DEEP} strokeWidth="2.4" strokeLinecap="round" /></g> : null}
      {has("safety", /smoke/i) ? <g data-topic="safety"><path d="M-6 -64H10V-61Q2 -56 -6 -61Z" fill="#fff" stroke={RED} strokeWidth="2" /><circle className={css.blink} cx="2" cy="-61" r="1.6" fill={RED} /></g> : null}
    </g>
  ) };
  const facilities: Cell[] = [
    ...shared("relax", /gym/i, 78, "#fbe6b4", <g transform="scale(.95)"><Person x={0} y={0} /><g className={css.lift}><path d="M-6 -36L-13 -48M6 -36L13 -48" stroke={SKIN} strokeWidth="4.500" strokeLinecap="round" /><path d="M-25 -50H25" stroke={DEEP} strokeWidth="3" /><path d="M-25 -57V-43M25 -57V-43M-20 -55V-45M20 -55V-45" stroke={DEEP} strokeWidth="4" strokeLinecap="round" /></g></g>),
    lobby,
    ...shared("relax", /sauna/i, 58, "#f3d9b8", <><path d="M-24 -14H24M-20 -14V0M20 -14V0" stroke="#7a4a30" strokeWidth="4" strokeLinecap="round" /><rect x="-15" y="-38" width="13" height="23" rx="6" fill={SKIN} /><circle cx="-8.500" cy="-45" r="6.500" fill={SKIN} /><path d="M-15 -45A6.500 6.500 0 0 1 -2 -46Q-8 -49 -15 -45Z" fill={HAIR} /><path className={css.steam} d="M8 -20q-4 -5 0 -10t0 -10M17 -20q-4 -5 0 -10t0 -10" {...pen} stroke="#fff" strokeWidth={3} /></>),
    ...shared("relax", /social hall/i, 92, "#fdf6ea", <><path d="M-44 -62Q0 -44 44 -62" {...pen} strokeWidth={2} />{[-30, -15, 0, 15, 30].map((x, i) => <path key={x} d={`M${x - 5} ${-54 + (15 - Math.abs(x) / 2) * 0.35}h10l-5 9Z`} fill={[RED, "#f5c451", MID][i % 3]} />)}<path d="M-34 -20H-10M-22 -20V0M10 -20H34M22 -20V0" {...pen} /><path d="M-38 -12V0M-6 -12V0M6 -12V0M38 -12V0" {...pen} stroke={MID} /></>),
    ...shared("services", /laundry/i, 46, PALE, washer(0)),
    ...shared("services", /on-site shop/i, 74, "#fff", <><rect x="-27" y="-38" width="54" height="38" fill="#fff" stroke={INK} strokeWidth="2.4" /><path d="M-31 -52H31V-39Q23 -33 15.500 -39Q8 -33 0 -39Q-8 -33 -15.500 -39Q-23 -33 -31 -39Z" fill={WARM} /><path d="M-20 0V-24H-6V0" fill={SOFT} stroke={INK} strokeWidth="2.2" /></>),
  ];
  const own = rooms.filter(({ kind }) => kind !== "BALCONY").map(roomCell), width = (cells: Cell[]) => cells.reduce((sum, { wide }) => sum + wide, 0);

  // A house has its rooms on its own floors. In a block the home takes its own floor, or the one above the entrance when it was not said.
  let open: Cell[][], level = 0;
  if (floors === 1 || !own.length || (!house && at === 0)) open = [[...facilities, ...own]];
  else if (!house) { level = Math.min(at ?? 1, floors - 1); open = [facilities]; open[level] = own; }
  else {
    const all = [...facilities, ...own.filter(({ id }) => !id.startsWith("BED")), ...own.filter(({ id }) => id.startsWith("BED"))];
    let below = 0, cut = all.findIndex(({ wide }) => (below += wide) > width(all) / 2);
    cut = Math.max(facilities.length, Math.min(all.length - 1, cut));
    open = [all.slice(0, cut), all.slice(cut)];
    level = 1;
  }
  const drawn = Math.min(MOST, Math.max(floors, open.length)), widest = Math.min(760, Math.max(320, ...open.filter(Boolean).map(width))), fit = (cells: Cell[]) => widest / width(cells);
  // A tall building keeps all its floors, each a little lower.
  const shut = Math.min(40, 240 / Math.max(1, drawn - 2));
  const list: Floor[] = [];
  let y = GROUND;
  for (let i = 0; i < drawn; i += 1) { const cells = open[i], tall = cells ? OPEN : shut; list.push({ y, tall, cells: cells?.map((cell) => ({ ...cell, wide: cell.wide * fit(cells), size: Math.min(1, fit(cells)) })) }); y -= tall; }
  return { width: widest, top: y, floors: list, homeAt: list[level].y };
}

export default function HouseFront({ front, on, bars, onTopic, onHome }: { front: Front; on: PlaceTopic | null; bars: boolean; onTopic: (topic: PlaceTopic) => void; onHome: (() => void) | null }) {
  const { width, top, floors } = front, windows = Math.round(width / 78);
  return (
    <g>
      <rect x="440" y={top} width={width} height={GROUND - top} fill="#fff" stroke={INK} strokeWidth="4" /><rect x="432" y={top - 7} width={width + 16} height="9" rx="2" fill={INK} />
      {floors.map(({ y, tall, cells }, f) => {
        let x = 440;
        return (
          <g key={f}>
            {cells ? cells.map((cell, i) => {
              const left = x; x += cell.wide;
              return (
                <g key={cell.id + i} data-lit={on === cell.topic || undefined} data-off={(on && on !== cell.topic && cell.id !== "door") || undefined} className={css.part} onClick={() => { if ((cell.room || cell.id === "door") && onHome) onHome(); else if (cell.id !== "door") onTopic(cell.topic); }}>
                  <rect x={left} y={y - tall + 2} width={cell.wide} height={tall - 4} fill={cell.paint} />{i ? <path d={`M${left} ${y - tall + 2}V${y - 2}`} stroke={SOFT} strokeWidth="2.6" /> : null}
                  <g transform={`translate(${left + cell.wide / 2} ${y - 2}) scale(${cell.size ?? 1})`}>{cell.art}</g>
                </g>
              );
            }) : Array.from({ length: windows }, (_, i) => {
              const wx = 440 + (width / windows) * (i + 0.5) - 17, tw = Math.max(6, tall - 15), wy = y - tall / 2 - tw / 2;
              return <g key={i}><rect x={wx} y={wy} width="34" height={tw} rx="2" fill={(i + f) % 3 === 1 ? "#fbe6b4" : "#dcf0f7"} stroke={MID} strokeWidth="2.4" />{bars && tw > 11 ? <path className={css.part} data-off={(on && on !== "safety") || undefined} d={`M${wx + 8.5} ${wy}v${tw}m8.500 0v-${tw}m8.500 0v${tw}`} {...pen} strokeWidth={2} onClick={() => onTopic("safety")} /> : <path d={`M${wx + 17} ${wy}v${tw}`} stroke={MID} strokeWidth="2" />}</g>;
            })}
            {f ? <path d={`M440 ${y}H${440 + width}`} stroke={INK} strokeWidth={tall < 30 && !cells ? 2 : 4} /> : null}
          </g>
        );
      })}
    </g>
  );
}
