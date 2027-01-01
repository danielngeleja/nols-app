"use client";

import { isValidElement, type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import SideMenu, { type SideSection } from "@/components/SideMenu";
import css from "./workspace-menu.module.css";

/**
 * The side menu of a workspace with its own frame (NRMS, Sales): its name on
 * top, the shared menu, and the way out. Icons only when `slim`, and then it
 * opens over the page while the mouse rests on it.
 */
export default function WorkspaceMenu({ name, note, sections, waitingAt, root, slim, onToggle, exit, top }: {
  name: string;
  note: string;
  sections: SideSection[];
  waitingAt: Record<string, number>;
  root: string;
  slim: boolean;
  /** Between the name and the pages. */
  top?: ReactNode;
  /** Only the menu beside the page can be made slim; the phone drawer cannot. */
  onToggle?: () => void;
  /** Or a button of its own, when leaving takes more than a link. */
  exit: { label: string; href: string } | { label: string; onClick: () => void } | ReactElement;
}) {
  const [floating, setFloating] = useState(false);
  const rest = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rest.current), []);

  const narrow = slim && !floating;
  const own = isValidElement(exit) ? exit : null, way = own ? null : (exit as Exclude<typeof exit, ReactElement>);
  const leave = <><LogOut aria-hidden /><span>{way?.label}</span></>, title = narrow ? way?.label : undefined;
  const menu = (
    <aside
      className={css.side}
      data-slim={narrow || undefined}
      data-floating={(slim && floating) || undefined}
      aria-label={`${name} workspace navigation`}
      onPointerEnter={(event) => {
        if (!slim || event.pointerType !== "mouse") return;
        rest.current = window.setTimeout(() => setFloating(true), 160);
      }}
      onPointerLeave={() => { window.clearTimeout(rest.current); setFloating(false); }}
    >
      <div className={css.head}>
        <span className={css.mark}><BrandMark size={18} /></span>
        <div><h1>{name}</h1><p title={note}>{note}</p></div>
      </div>
      {top}
      <div className={css.menu}><SideMenu sections={sections} waitingAt={waitingAt} root={root} label={`${name} pages`} slim={narrow} floating={slim && floating} /></div>
      <div className={css.foot}>
        {own ?? (way && ("href" in way ? <Link href={way.href} title={title}>{leave}</Link> : <button type="button" onClick={way.onClick} title={title}>{leave}</button>))}
        {onToggle && <button type="button" className={css.fold} onClick={() => { setFloating(false); onToggle(); }} aria-label={slim ? "Keep the menu open" : "Show icons only"} title={slim ? "Keep the menu open" : "Show icons only"}>{slim ? <ChevronsRight aria-hidden /> : <ChevronsLeft aria-hidden />}</button>}
      </div>
    </aside>
  );
  return onToggle ? <div className={css.place} data-slim={slim || undefined}>{menu}</div> : menu;
}
