"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Armchair, Bath, Building2, Car, ChevronDown, ChevronLeft, ChevronRight, DoorOpen, Grid2X2, House, Plus, ShieldCheck, Sparkles, Trees, UtensilsCrossed, WashingMachine, Zap, type LucideIcon } from "lucide-react";
import type { DiagramConnection } from "@/components/PropertyDiagramConnector";
import { BATHROOM_ICONS, HOME_AMENITIES_ICONS, OTHER_AMENITIES_ICONS } from "@/lib/amenityIcons";

type Unit = {
  roomType: string;
  roomCode?: string;
  amenities: string[];
  bathItems: string[];
};
type Group = { title: string; Icon: LucideIcon; items: string[] };

export const isParkingAmenity = (label: string) =>
  /^(?:(?:open|covered|free|paid|no) )?parking(?: for \d+ cars?)?(?:, (?:in the rent|extra each month|tzs [\d,.]+ a month)| \([^()]* tzs\))?$/i.test(label.trim());
const longStayFacilities = [
  { title: "Shared facilities", Icon: Building2, labels: [
    ["Swimming pool", "Pool"],
    ["Gym"], ["Sauna"], ["Social hall"], ["On-site shop"],
    ["Children’s play area"],
    ["Sports court", "Sports & games", "Sports and games"],
  ] },
  { title: "Connectivity and comfort", Icon: Zap, labels: [["Wi-Fi", "Wifi"], ["Air conditioning"]] },
  { title: "Tenant services", Icon: Sparkles, labels: [
    ["24-hour guard", "24h security", "Guard on duty, 24 hours", "Security guard"],
    ["Cleaning service"],
    ["Laundry service", "Laundry"],
  ] },
  { title: "Safety", Icon: ShieldCheck, labels: [
    ["First aid kit", "First aid"],
    ["Fire extinguisher"],
    ["CCTV", "Security cameras", "CCTV cameras"],
    ["Smoke detector", "Smoke alarm"],
    ["Gated compound"], ["Burglar bars"], ["Electric fence"], ["Alarm system"],
  ] },
];
const mapLabels: Record<string, string> = {
  "Kitchen and dining": "Kitchen",
  "Living and sleeping": "Living",
  "Water, power and internet": "Utilities",
  "Access and security": "Security",
  "Outdoor space and parking": "Outdoors",
  "More features": "More",
};
const unitCategories = [
  { title: "Kitchen and dining", Icon: UtensilsCrossed, matches: /kitchen|cooking|cookware|stove|oven|refrigerator|fridge|freezer|microwave|dishes|cutlery|dining|kettle|coffee maker|sink|worktop/i },
  { title: "Living and sleeping", Icon: Armchair, matches: /sitting|living|bed|mattress|sofa|couch|wardrobe|clothes rack|curtain|mosquito|lamp|chair|desk|table|air condition|heating|fan|\btv\b|entertainment|phone|servant quarter/i },
  { title: "Water, power and internet", Icon: Zap, matches: /water|borehole|power|luku|generator|solar|wi[ -]?fi|internet|electric meter|fiber|fibre/i },
  { title: "Access and security", Icon: ShieldCheck, matches: /entrance|gated|burglar|fence|lock|security|guard|cctv|alarm|first aid|fire|emergency|safe\b/i },
  { title: "Outdoor space and parking", Icon: Trees, matches: /parking|garden|courtyard|balcony|terrace|patio|outdoor|pool|public transport/i },
  { title: "Laundry", Icon: WashingMachine, matches: /laundry|washer|washing machine|dryer|iron/i },
];

function amenityKey(value: string) {
  if (isParkingAmenity(value)) return "parking";
  return value.trim().toLowerCase().replace(/,\s+in the rent$/, "").replace(/\b(free|included|inclusive|complimentary)\b/g, "").replace(/[^\p{L}\p{N}]/gu, "");
}

const amenityIconsByKey = new Map(
  Object.entries({ ...HOME_AMENITIES_ICONS, ...OTHER_AMENITIES_ICONS, ...BATHROOM_ICONS })
    .map(([label, Icon]) => [amenityKey(label), Icon] as const),
);

function uniqueItems(items: string[], seen = new Set<string>()) {
  return items.filter((item) => {
    const key = amenityKey(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function groupLongStayFacilities(included: string[], available: string[], propertyKeys: Set<string>): Group[] {
  const includedParking = included.find(isParkingAmenity);
  const parking = includedParking ?? available.find(isParkingAmenity);
  const groups: Group[] = [];
  if (parking) {
    const paid = /^paid parking(?: \(([\d,.]+) TZS\))?$/i.exec(parking);
    const label = includedParking
      ? `${parking.replace(/^free /i, "").replace(/, in the rent$/i, "").replace(/^./, (first) => first.toUpperCase())}, included in rent`
      : paid ? `Parking, ${paid[1] ? `TZS ${paid[1]} a month` : "extra each month"}` : parking;
    groups.push({ title: "Parking", Icon: Car, items: [label] });
    propertyKeys.add("parking");
  }

  const declaredKeys = new Set([...included, ...available].map(amenityKey));
  for (const { title, Icon, labels } of longStayFacilities) {
    const items = labels.flatMap(([label, ...aliases]) => {
      const keys = [label, ...aliases].map(amenityKey);
      if (!keys.some((key) => declaredKeys.has(key))) return [];
      keys.forEach((key) => propertyKeys.add(key));
      return [label];
    });
    if (items.length) groups.push({ title, Icon, items });
  }
  return groups;
}

function groupUnit(unit: Unit, propertyKeys: Set<string>): Group[] {
  const seen = new Set(propertyKeys);
  const bath = uniqueItems(unit.bathItems, seen);
  const items = uniqueItems(unit.amenities, seen);
  const categories: Group[] = unitCategories.map(({ title, Icon }) => ({ title, Icon, items: [] }));
  const other = { title: "More features", Icon: Plus, items: [] as string[] };
  for (const item of items) {
    const index = unitCategories.findIndex(({ matches }) => matches.test(item));
    (categories[index] ?? other).items.push(item);
  }
  return [...categories, { title: "Bathroom", Icon: Bath, items: bath }, other].filter(({ items }) => items.length);
}

function PropertyOverview({ groups }: { groups: Group[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,145px),1fr))] gap-x-4 gap-y-4 rounded-xl bg-gradient-to-b from-[#f1f9f7] to-[#f8fafc] p-3.5">
      {groups.map(({ title, Icon, items }) => (
        <div key={title} className="min-w-0">
          <h4 className="m-0 flex items-center gap-2 text-[13px] font-semibold leading-4 text-slate-900">
            <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-lg bg-white text-[#02665e] ring-1 ring-[#c6e5dd]">
              <Icon className="size-4" aria-hidden />
            </span>
            {title}
          </h4>
          <ul className="m-0 list-none p-0 text-[12.5px] leading-[18px] text-slate-700">
            {items.map((item, i) => (
              <li key={item} className="relative break-words pl-9 pt-1.5">
                <span aria-hidden className="absolute left-[13px] top-0 h-[16px] w-3 rounded-bl-md border-0 border-b border-l border-solid border-[#85bfb3]" />
                <span aria-hidden className="absolute bottom-0 left-[13px] top-0 w-px bg-[#85bfb3]" hidden={i === items.length - 1} />
                <span aria-hidden className="absolute left-[23px] top-[13px] size-[5px] rounded-full bg-[#258577]" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function AmenityLink({ sx, sy, ex, ey }: DiagramConnection) {
  const mid = (sx + ex) / 2;
  const curve = "M " + sx + " " + sy + " C " + mid + " " + sy + " " + mid + " " + ey + " " + ex + " " + ey;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 hidden h-full w-full overflow-visible text-[#078376] @min-[640px]:block">
      <path d={curve} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="motion-safe:transition-[d] motion-safe:duration-300" />
      {[[sx, sy], [ex, ey]].map(([x, y], i) => (
        <g key={i} style={{ transform: "translate(" + x + "px," + y + "px)" }} className="motion-safe:transition-transform motion-safe:duration-300">
          <circle r="8" fill="currentColor" opacity=".12" />
          <circle r="4" fill="currentColor" stroke="white" strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

function AmenityMap({ groups }: { groups: Group[] }) {
  const [selected, setSelected] = useState(groups[0]?.title);
  const [showAll, setShowAll] = useState(false);
  const [connection, setConnection] = useState<DiagramConnection | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const panelId = useId();
  const active = groups.find(({ title }) => title === selected) ?? groups[0];
  const activeTitle = active?.title;
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const rail = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const container = frame.current;
    const detail = panel.current;
    const node = activeTitle ? nodes.current.get(activeTitle) : undefined;
    if (showAll || !container || !detail || !node) {
      setConnection(null);
      return;
    }
    const strip = rail.current;
    if (strip && strip.scrollWidth > strip.clientWidth) {
      const bounds = strip.getBoundingClientRect();
      const tab = node.getBoundingClientRect();
      if (tab.left < bounds.left || tab.right > bounds.right) {
        strip.scrollBy({ left: tab.left - bounds.left - (bounds.width - tab.width) / 2,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      }
    }
    const measure = () => {
      const root = container.getBoundingClientRect();
      const from = node.getBoundingClientRect();
      const to = detail.getBoundingClientRect();
      if (container.clientWidth < 640 || to.left - from.right < 24 || !from.width || !to.height) {
        setConnection(null);
        return;
      }
      const center = from.top + from.height / 2;
      const end = to.top + Math.min(36, to.height / 2);
      const next = { sx: from.right - root.left, sy: center - root.top, ex: to.left - root.left, ey: end - root.top };
      setConnection((current) => current && current.sx === next.sx && current.sy === next.sy && current.ex === next.ex && current.ey === next.ey ? current : next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(detail);
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTitle, groups.length, showAll]);

  if (!active) return null;
  const activeIndex = groups.indexOf(active);
  const detailCount = showAll ? total : active.items.length;
  const DetailIcon = showAll ? Grid2X2 : active.Icon;

  function selectGroup(index: number, focus = false) {
    const group = groups[index];
    if (!group) return;
    setSelected(group.title);
    setShowAll(false);
    if (focus) nodes.current.get(group.title)?.focus();
  }

  return (
    <div className="@container min-w-0">
      <style>{`@keyframes nols-amenities-in { from {opacity:0; transform:translateY(5px)} to {opacity:1; transform:translateY(0)} }`}</style>
      {groups.length > 1 ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="m-0 text-neutral-600"><strong className="font-semibold text-[#02665e]">{total} amenities</strong> · {groups.length} groups</p>
          <button type="button" aria-pressed={showAll} aria-controls={panelId} onClick={() => setShowAll((value) => !value)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-[#d7e5e1] bg-white px-2.5 font-semibold text-[#28645a] transition-colors hover:bg-[#edf6f3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#39796d]">
            <Grid2X2 className="size-3.5" aria-hidden />{showAll ? "Back to group" : "View all amenities"}
          </button>
        </div>
      ) : null}
      <div ref={frame} className={`relative grid grid-cols-1 items-start gap-2 ${groups.length > 1 ? "@min-[640px]:grid-cols-[minmax(0,35fr)_minmax(0,65fr)] @min-[640px]:gap-12" : ""}`}>
        {connection && !showAll ? <AmenityLink {...connection} /> : null}
        {groups.length > 1 ? (
          <div className="min-w-0">
            <ul ref={rail} aria-label="Amenity groups" className="m-0 flex list-none gap-1.5 overflow-x-auto overscroll-x-contain p-0 pb-1 [scrollbar-width:thin] @min-[640px]:grid @min-[640px]:overflow-visible @min-[640px]:pb-0">
              {groups.map(({ title, Icon, items }, index) => {
                const current = !showAll && active.title === title;
                return (
                  <li key={title} className="min-w-max shrink-0 @min-[640px]:min-w-0">
                    <button type="button" ref={(element) => { if (element) nodes.current.set(title, element); else nodes.current.delete(title); }}
                      aria-label={`${title}, ${items.length} ${items.length === 1 ? "amenity" : "amenities"}`}
                      aria-pressed={current} aria-controls={panelId}
                      onClick={() => selectGroup(index)}
                      onKeyDown={(event) => {
                        const destinations: Partial<Record<string, number>> = {
                          ArrowUp: index - 1, ArrowLeft: index - 1,
                          ArrowDown: index + 1, ArrowRight: index + 1,
                          Home: 0, End: groups.length - 1,
                        };
                        const destination = destinations[event.key];
                        if (typeof destination !== "number") return;
                        event.preventDefault();
                        selectGroup(destination, true);
                      }}
                      className={"flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl border border-solid px-3 py-2 text-left text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] [font-family:inherit] " +
                        (current ? "border-[#84c5b9] bg-[#e5f6f1] text-[#015b53]" : "border-slate-100 bg-slate-50 text-slate-700 hover:border-[#bedfd7] hover:bg-[#f2faf8]")}>
                      <Icon className="size-4 shrink-0 text-[#02665e]" aria-hidden />
                      <span className="flex-1">{mapLabels[title] ?? title}</span>
                      <span className={"min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 tabular-nums " +
                        (current ? "bg-[#02665e] text-white" : "bg-white text-slate-600")}>{items.length}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        <section ref={panel} id={panelId} aria-label="Selected amenities" className="@container min-w-0 self-start overflow-hidden rounded-xl border border-solid border-[#dce7e3] bg-white shadow-sm">
          <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-0 border-b border-solid border-[#e3ece8] bg-[#f7faf9] px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="shrink-0 text-[#02665e]"><DetailIcon className="size-5" aria-hidden /></span>
              <div aria-live="polite" aria-atomic="true" className="min-w-0">
                <h5 className="m-0 text-[15px] font-semibold text-neutral-950">{showAll ? "All amenities" : active.title}</h5>
                <p className="m-0 mt-0.5 text-xs text-neutral-600">{detailCount} {detailCount === 1 ? "amenity" : "amenities"}</p>
              </div>
            </div>
            {!showAll && groups.length > 1 ? (
              <div role="group" aria-label="Browse amenity groups" className="ml-auto flex shrink-0 items-center gap-1">
                {[
                  { offset: -1, label: "Previous amenity group", Arrow: ChevronLeft },
                  { offset: 1, label: "Next amenity group", Arrow: ChevronRight },
                ].map(({ offset, label, Arrow }) => (
                  <button key={offset} type="button" aria-label={label} aria-controls={panelId}
                    aria-disabled={!groups[activeIndex + offset]}
                    onClick={() => selectGroup(activeIndex + offset)}
                    className="inline-grid size-9 cursor-pointer place-items-center rounded-md border border-solid border-[#d7e5e1] bg-white p-0 text-[#28645a] transition-colors hover:bg-[#edf6f3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#39796d] aria-disabled:cursor-default aria-disabled:text-neutral-400 aria-disabled:hover:bg-white">
                    <Arrow className="size-4" aria-hidden />
                  </button>
                ))}
              </div>
            ) : null}
          </header>
          <div key={showAll ? "all" : active.title} className="space-y-3 px-4 py-3 motion-safe:animate-[nols-amenities-in_220ms_ease-out]">
            {(showAll ? groups : [active]).map(({ title, Icon: GroupIcon, items }) => (
              <div key={title}>
                {showAll ? <h6 className="m-0 mb-1 text-[13px] font-semibold text-neutral-900">{title}</h6> : null}
                <ul className="m-0 grid list-none gap-x-4 gap-y-3 p-0 @min-[350px]:grid-cols-2">
                  {items.map((item) => {
                    const ItemIcon = amenityIconsByKey.get(amenityKey(item)) ?? GroupIcon;
                    return (
                      <li key={item} className="flex min-w-0 items-start gap-2 text-[13px] leading-5 text-neutral-700">
                        <ItemIcon className="mt-0.5 size-4 shrink-0 text-[#39796d]" aria-hidden />
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function PropertyOfferings({ included, available, units, selectedUnit = false }: {
  selectedUnit?: boolean;
  included: string[];
  available: string[];
  units: Unit[];
}) {
  const propertyKeys = new Set<string>();
  const propertyGroups = groupLongStayFacilities(included, available, propertyKeys);
  const unitGroups = units.map((unit, index) => ({
    index,
    title: selectedUnit ? unit.roomType : units.length === 1 ? "Inside the home" : unit.roomType,
    groups: groupUnit(unit, propertyKeys),
    code: unit.roomCode,
  }));
  if (!propertyGroups.length && !unitGroups.some(({ groups }) => groups.length)) return null;

  const unitsWithFeatures = unitGroups.filter(({ groups }) => groups.length);

  return (
    <section id="property-offers" aria-labelledby="property-offers-title" className="stay-edge scroll-mt-24 rounded-xl border border-solid border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex items-center gap-3">
        <House className="size-5 shrink-0 text-[#02665e]" aria-hidden />
        <h3 id="property-offers-title" className="m-0 text-lg font-semibold leading-6 tracking-tight text-slate-950">What this place offers</h3>
      </header>

      {propertyGroups.length ? <div className="mt-3"><PropertyOverview groups={propertyGroups} /></div> : null}
      {unitsWithFeatures.length ? (
        <div className="mt-5">
          {unitGroups.length === 1 ? (
            <div id="offers-unit-0" className="scroll-mt-24">
              <h4 className="m-0 mb-2.5 text-[15px] font-semibold text-neutral-950">{unitGroups[0].title}</h4>
              <AmenityMap groups={unitGroups[0].groups} />
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {unitsWithFeatures.map(({ index, title, groups, code }) => (
                <details key={index} id={`offers-unit-${index}`} className="group scroll-mt-24 py-2">
                  <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-semibold text-neutral-900 [&::-webkit-details-marker]:hidden">
                    <DoorOpen className="h-4 w-4 shrink-0 text-neutral-700" aria-hidden />
                    <span className="min-w-0 flex-1">{title}{code && unitGroups.filter((entry) => entry.title === title).length > 1 ? <small className="ml-2 font-normal text-neutral-600">{code}</small> : null}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-neutral-600 group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="pb-2 pt-3"><AmenityMap groups={groups} /></div>
                </details>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
