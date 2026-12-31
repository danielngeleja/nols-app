"use client";

import { Armchair, Bath, BedDouble, Check, CircleAlert, CookingPot, DoorOpen, House, Lamp, MapPin, Shapes, ShieldCheck, Sofa, Truck, Zap, type LucideIcon } from "lucide-react";
import { homeFeatures, type FeatureGroup, type FeatureList } from "@/lib/homeFeatures";
import css from "./submitted.module.css";

export type FurnishingKind = "FURNISHED" | "SEMI" | "UNFURNISHED";
type Keeps = "STAYS" | "TENANT" | "OPEN" | "BUILT_IN";
/** Built by the API (lib/longStay/furnishing.ts furnishingReview). */
export type Furnishing = {
  label: FurnishingKind; refusal: string | null;
  homes: Array<{
    code: string | null; name: string; count: number; whole: boolean; sleeps: number | null; description: string | null;
    bedrooms: Array<{ name: string; beds: string | null; sleeps: number | null; bed: Keeps; wardrobe: Keeps | null }>;
    supplied: string[]; brings: string[] | null; fixed: string[]; bathroom: string[];
  }>;
};

const KINDS: Record<FurnishingKind, { name: string; says: string; Icon: LucideIcon }> = {
  FURNISHED: { name: "Furnished", says: "The tenant arrives with clothes only. Beds, seats and cooking stay.", Icon: Sofa },
  SEMI: { name: "Semi-furnished", says: "Some main items stay. The tenant brings the rest.", Icon: Armchair },
  UNFURNISHED: { name: "Unfurnished", says: "Fixed fittings only. The tenant brings every movable item.", Icon: DoorOpen },
};
const isKind = (value: unknown): value is FurnishingKind => typeof value === "string" && value in KINDS;

/** The kind of home in one glance, the same colour and picture everywhere in admin. */
export function FurnishingBadge({ kind }: { kind: unknown }) {
  if (!isKind(kind)) return null;
  const { name, Icon } = KINDS[kind];
  return <span className={css.badge} data-kind={kind}><Icon aria-hidden />{name}</span>;
}

const KEEP: Record<Keeps, { name: string; Icon: LucideIcon }> = { STAYS: { name: "Stays", Icon: Check }, TENANT: { name: "Tenant brings", Icon: Truck }, OPEN: { name: "Not said", Icon: CircleAlert }, BUILT_IN: { name: "Built in", Icon: Check } };
function Keep({ value, what }: { value: Keeps; what?: string | null }) {
  const { name, Icon } = KEEP[value];
  return <span className={css.keep} data-keep={value}><Icon aria-hidden />{name}{what && <small>{what}</small>}</span>;
}

function Side({ title, Icon, items, none, side }: { title: string; Icon: LucideIcon; items: string[]; none: string; side?: Keeps }) {
  return (
    <section data-side={side}>
      <h4><Icon aria-hidden />{title}{items.length > 0 && <small>{items.length}</small>}</h4>
      {items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>{none}</p>}
    </section>
  );
}

const GROUP_ICONS: Record<FeatureGroup, LucideIcon> = {
  Kitchen: CookingPot, "Rooms and spaces": DoorOpen, Fittings: Lamp, Bathroom: Bath, "Water, power and internet": Zap, Security: ShieldCheck, "Outside and around": MapPin, Other: Shapes,
};
/** Fixed fittings, sorted by what they are for. */
export function Features({ title, list }: { title: string; list: FeatureList }) {
  const total = list.reduce((sum, { items }) => sum + items.length, 0);
  return (
    <section className={css.features}>
      <h4>{title}<small>{total} {total === 1 ? "fitting or feature" : "fittings and features"}</small></h4>
      <div>{list.map(({ group, items }) => {
        const Icon = GROUP_ICONS[group];
        return <section key={group}><h5><i><Icon aria-hidden /></i>{group}</h5><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></section>;
      })}</div>
    </section>
  );
}

/** How the home is let, and every item the owner said stays or is brought, before anyone approves it. */
export default function FurnishingReview({ data }: { data: Furnishing }) {
  const kind = KINDS[data.label], features = homeFeatures(data.homes), shared = features.shared.length > 0;
  return (
    <section className={css.card} aria-label="How this home is let">
      <header className={css.head}>
        <div><h2>{kind.name}</h2><p>{kind.says}</p></div>
        <div className={css.kinds} role="img" aria-label={`This home is ${kind.name.toLowerCase()}`}>
          {(Object.keys(KINDS) as FurnishingKind[]).map((key) => { const { name, Icon } = KINDS[key]; return <span key={key} data-kind={key} data-now={key === data.label || undefined}><i><Icon /></i>{name}</span>; })}
        </div>
      </header>
      <p className={css.match} data-bad={data.refusal ? "" : undefined}>{data.refusal ? <CircleAlert aria-hidden /> : <Check aria-hidden />}{data.refusal ? `The list does not match. ${data.refusal}` : "The owner's list matches this choice."}</p>
      {data.homes.map((home, i) => {
        const wardrobes = home.bedrooms.some((room) => room.wardrobe), own = features.own[i], extra = own.flatMap(({ items }) => items);
        return (
          <article key={home.code ?? i} className={css.home}>
            <header>
              <i>{home.whole ? <House aria-hidden /> : <BedDouble aria-hidden />}</i>
              <div><h3>{home.name}</h3><p>{[home.whole ? "Whole home" : "Room", home.count > 1 ? `${home.count} of these` : null, home.sleeps ? `sleeps\u00a0${home.sleeps}` : null].filter(Boolean).join(", ")}</p></div>
            </header>
            <div className={css.homeBody}>
              {home.bedrooms.length > 0 && (
                <div className={css.scroll}><table className={css.beds}>
                  <thead><tr><th scope="col">Bedroom</th><th scope="col">Bed</th>{wardrobes && <th scope="col">Wardrobe</th>}<th scope="col">Sleeps</th></tr></thead>
                  <tbody>{home.bedrooms.map((room, n) => <tr key={n}><td>{room.name}</td><td><Keep value={room.bed} what={room.beds} /></td>{wardrobes && <td>{room.wardrobe && <Keep value={room.wardrobe} />}</td>}<td>{room.sleeps ?? "Not said"}</td></tr>)}</tbody>
                </table></div>
              )}
              {data.label !== "UNFURNISHED" && (
                <div className={css.sides}>
                  <Side side="STAYS" title="Stays in the home" Icon={House} items={home.supplied} none="Nothing listed" />
                  {data.label === "SEMI" && <Side side="TENANT" title="Tenant brings" Icon={Truck} items={home.brings ?? []} none={home.brings ? "Nothing" : "The owner was not asked yet"} />}
                </div>
              )}
              {shared && extra.length > 0 && extra.length <= 6
                ? <p className={css.also}><b>Also in this home</b>{extra.join(", ")}</p>
                : own.length > 0 && <Features title={shared ? "Also in this home" : "Fixed in this home"} list={own} />}
              {!own.length && !shared && <p className={css.bare}>No fixed fittings listed.</p>}
            </div>
          </article>
        );
      })}
      {shared && <div className={css.all}><Features title={`In ${data.homes.length === 2 ? "both homes" : `all ${data.homes.length} homes`}`} list={features.shared} /></div>}
    </section>
  );
}
