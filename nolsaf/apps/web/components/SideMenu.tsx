"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import styles from "./admin-menu.module.css";

export type SideItem = {
  href: string;
  label: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  /** Other pages this row stands for, e.g. the tabs of one workspace. */
  also?: string[];
  /** Pages this row stands for that do not share its address. */
  match?: (path: string) => boolean;
  /** Its number only informs; nothing waits on the reader. */
  calm?: boolean;
};

/** A page inside a group. It may fold pages of its own. */
export type SidePage = SideItem & { pages?: SideItem[] };

export type SideEntry = SideItem & {
  /** Only the exact path is active, not pages below it. */
  exact?: boolean;
  /** Replaces the address rule when pages of two groups share an address. */
  active?: (path: string) => boolean;
  waiting?: number;
  /** One or two words in place of the number, e.g. "Seal due". */
  say?: string;
  pages?: SidePage[];
};

export type SideSection = { title: string | null; rows: SideEntry[] };

/** The root ("/admin", "/owner") is a page of its own, not the parent of every page. */
const under = (path: string, href: string, root: string) => path === href || (href !== root && path.startsWith(href + "/"));
const pageActive = (path: string, page: SideItem, root: string) => under(path, page.href, root) || Boolean(page.also?.some((href) => under(path, href, root))) || Boolean(page.match?.(path));
const rowActive = (path: string, row: SideEntry, root: string) =>
  row.active ? row.active(path) : (row.exact ? path === row.href : under(path, row.href, root)) || Boolean(row.also?.some((href) => under(path, href, root)));

/** The longest address that holds this path, so a page and its parent are never both marked. */
const nearest = <T extends SideItem>(path: string, pages: T[], root: string): T | undefined => pages.filter((page) => pageActive(path, page, root)).sort((a, b) => b.href.length - a.href.length)[0];

/** The names on the way to this page: its row, then its page inside the row. The first page of a row is the row itself. */
export function whereIn(sections: SideSection[], path: string, root: string): string[] {
  const rows = sections.flatMap((section) => section.rows), row = rows.filter((r) => rowActive(path, r, root)).sort((a, b) => b.href.length - a.href.length)[0] ?? rows[0];
  const page = nearest(path, row.pages ?? [], root);
  if (!page || page.href === row.href) return [row.label];
  const inner = nearest(path, page.pages ?? [], root);
  return [row.label, page.label, ...(inner && inner.href !== page.href ? [inner.label] : [])];
}

/**
 * The side menu of the admin and owner workspaces. `slim` shows icons only.
 * `floating` is the slim menu opened by the pointer: groups start closed
 * there, so rows do not move away from the pointer. `first` is the group left
 * open on pages that belong to none.
 */
export default function SideMenu({ sections, waitingAt, root, label, first = null, slim = false, floating = false }: {
  sections: SideSection[];
  waitingAt: Record<string, number>;
  root: string;
  label: string;
  first?: string | null;
  slim?: boolean;
  floating?: boolean;
}) {
  const path = usePathname() ?? "";
  const router = useRouter();

  // One group is open at a time: the one you are in, until you open another.
  const here = sections.flatMap((section) => section.rows).find((row) => row.pages && rowActive(path, row, root))?.label ?? first;
  const [openGroup, setOpenGroup] = useState<string | null>(here);
  useEffect(() => setOpenGroup((group) => (slim ? null : floating ? group : here)), [here, slim, floating]);

  // A page with pages of its own is open while you are in it, until you say otherwise.
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  useEffect(() => setFolds({}), [path]);

  // A long group can open below the edge: once open, bring the page you are on into view.
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (slim || floating) return;
    const timer = window.setTimeout(() => {
      const menu = menuRef.current;
      const page = menu?.querySelector('a[aria-current="page"]');
      if (!menu || !page) return;
      const box = menu.getBoundingClientRect();
      const row = page.getBoundingClientRect();
      if (row.bottom > box.bottom - 40) menu.scrollBy({ top: row.bottom - box.bottom + 90, behavior: "smooth" });
      else if (row.top < box.top) menu.scrollBy({ top: row.top - box.top - 40, behavior: "smooth" });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [path, slim, floating]);

  const count = (n: number | undefined, calm = false) => (n ? <span className={styles.count} data-calm={calm || undefined} aria-label={calm ? `${n} now` : `${n} waiting`}>{n > 99 ? "99+" : n}</span> : null);

  const mark = (row: SideEntry) => (row.say ? <span className={styles.count} data-calm={row.calm || undefined}>{row.say}</span> : count(row.waiting, row.calm));

  return (
    <nav ref={menuRef} className={styles.menu} data-slim={slim || undefined} aria-label={label}>
      {sections.map((section) => (
        <div key={section.title ?? "pages"}>
          {section.title && <p className={styles.title}><span>{section.title}</span></p>}
          {section.rows.map((row) => {
            const active = rowActive(path, row, root);
            const { pages } = row;
            if (!pages) {
              return (
                <Link key={row.href} href={row.href} className={styles.row} data-active={active || undefined} aria-current={active ? "page" : undefined} title={slim ? row.label : undefined}>
                  <row.Icon aria-hidden /><span className={styles.name}>{row.label}</span>{mark(row)}
                </Link>
              );
            }
            const open = !slim && openGroup === row.label;
            const current = nearest(path, pages, root);
            return (
              <div key={row.href}>
                <button type="button" className={styles.row} data-active={active || undefined} aria-expanded={open} title={slim ? row.label : undefined} onClick={() => (slim ? router.push(row.href) : setOpenGroup(open ? null : row.label))}>
                  <row.Icon aria-hidden /><span className={styles.name}>{row.label}</span>{!open && mark(row)}<ChevronRight className={styles.turn} aria-hidden />
                </button>
                <div className={styles.sub} data-open={open || undefined}>
                  <div>
                    {pages.map((page) => {
                      const on = page === current;
                      if (!page.pages) {
                        return (
                          <Link key={page.href} href={page.href} data-active={on || undefined} aria-current={on ? "page" : undefined}>
                            <span className={styles.name}>{page.label}</span>{count(waitingAt[page.href], page.calm)}
                          </Link>
                        );
                      }
                      const unfolded = folds[page.href] ?? on, inside = nearest(path, page.pages, root);
                      return (
                        <div key={page.href} className={styles.fold}>
                          <Link href={page.href} data-active={on || undefined}><span className={styles.name}>{page.label}</span></Link>
                          <button type="button" aria-expanded={unfolded} aria-label={`${unfolded ? "Hide" : "Show"} the pages of ${page.label}`} onClick={() => setFolds((now) => ({ ...now, [page.href]: !unfolded }))}><ChevronRight aria-hidden /></button>
                          <div className={styles.sub} data-open={unfolded || undefined}>
                            <div>{page.pages.map((p) => <Link key={p.href} href={p.href} data-active={p === inside || undefined} aria-current={p === inside ? "page" : undefined}><span className={styles.name}>{p.label}</span></Link>)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
