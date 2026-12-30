/*
 * How the home comes, in one line: a small house with what is in it, the words,
 * and one bar split between what is there and what the tenant brings. The bar
 * uses the drawing's colours, so it is also the key to it.
 */
import { furnishingKind, type ItemAt, type MainItems } from "@/lib/furnishingView";
import css from "./furnishing-lead.module.css";

type Kind = NonNullable<ReturnType<typeof furnishingKind>>;
const NAMES: Record<ItemAt, string> = { STAYS: "In the home", PART: "Partly there", BRING: "You bring" };

export default function FurnishingLead({ id, kind, items, count }: {
  id: string; kind: Kind | null; items: MainItems;
  /** Everything listed below, when there is one home and its owner answered. */
  count?: { stays: number; brings: number } | null;
}) {
  const parts = count
    ? [{ at: "STAYS" as const, n: count.stays }, { at: "BRING" as const, n: count.brings }]
    : (["STAYS", "PART", "BRING"] as const).map((at) => ({ at, n: items.filter((item) => item.at === at).length }));
  const own = kind?.key === "UNFURNISHED", split = parts.filter(({ n }) => n > 0);
  return (
    <header className={css.lead}>
      <svg className={css.mark} viewBox="0 0 56 56" aria-hidden="true">
        <path className={css.house} d="M5 25 28 6l23 19M10 21v29h36V21" />
        <g data-own={own || undefined}><path d="M15 36q0-3 3-3h11q3 0 3 3v3H15zM13 39h21v6H13zM16 45v2M31 45v2" /></g>
        <g data-own={(own || kind?.key === "SEMI") || undefined}><path d="M37 41h6M40 41v6M37 41l1-6h4l1 6" /></g>
      </svg>
      <div className={css.words}><h2 id={id}>{kind ? kind.name : "The home"}</h2>{kind ? <p>{kind.promise}</p> : null}</div>
      {split.length ? (
        <ul className={css.split}>
          {split.map(({ at, n }) => <li key={at} data-at={at} style={{ flexGrow: n }}>{count ? <b>{n}</b> : null}<span>{NAMES[at]}</span></li>)}
        </ul>
      ) : null}
    </header>
  );
}
