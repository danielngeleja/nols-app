"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import css from "./reports.module.css";

const REPORTS = [
  { href: "/admin/management/reports", label: "Overview", Icon: BarChart3 },
  { href: "/admin/management/reports/revenue", label: "Revenue", Icon: TrendingUp },
  { href: "/admin/management/reports/bookings", label: "Bookings", Icon: CalendarDays },
] as const;

/** The head shared by the three management reports: name, tabs and the page's own actions. */
export default function NoLSAFReportsFrame({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const pathname = usePathname();
  const here = [...REPORTS].reverse().find((report) => pathname.startsWith(report.href))?.href ?? REPORTS[1].href;
  return (
    <div className={css.frame}>
      <header className={css.head}>
        <h1>Reports</h1>
        <nav aria-label="Reports">
          {REPORTS.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={href === here ? "page" : undefined}><Icon aria-hidden />{label}</Link>)}
        </nav>
        {actions ? <div className={css.acts}>{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

/** A white section: what it is, one line about it, then the content. `bleed` lets a table touch the edges. */
export function ReportPanel({ title, note, right, bleed = false, children }: { title: string; note?: string; right?: ReactNode; bleed?: boolean; children: ReactNode }) {
  return (
    <section className={`${css.card} ${bleed ? css.bleed : ""}`}>
      <header>
        <div><h3>{title}</h3>{note ? <p className={css.sub}>{note}</p> : null}</div>
        {right}
      </header>
      {children}
    </section>
  );
}

const TONES: Array<[RegExp, string]> = [
  [/^(CONFIRMED|PAID|COMPLETED|CHECKED_OUT|SETTLED|APPROVED|ACTIVE|SUCCESS|DISBURSED)/, "good"],
  [/^(ACCEPTED|CHECKED_IN|IN_PROGRESS|PROCESSING|BOOKED|CLAIMED|VERIFIED)/, "going"],
  [/^(PENDING|NEW|AWAITING|DRAFT|REQUESTED|UNPAID|PARTIAL)/, "wait"],
  [/^(CANCEL|REJECT|FAILED|DECLINED|EXPIRED|NO_SHOW|REFUND)/, "off"],
];

/** A status as a dot and a plain word. */
export function NoLSAFStatusBadge({ status }: { status?: string | null }) {
  const raw = String(status || "").trim();
  if (!raw) return <NoLSAFMuted />;
  const words = raw.toLowerCase().replaceAll("_", " ");
  return <span className={css.badge} data-tone={TONES.find(([pattern]) => pattern.test(raw.toUpperCase()))?.[1] ?? "other"}>{words.charAt(0).toUpperCase() + words.slice(1)}</span>;
}

/** Quiet placeholder for a value that was never recorded. */
export function NoLSAFMuted({ text = "Not set" }: { text?: string }) {
  return <span className="text-[12.5px] text-[#6d837d]">{text}</span>;
}

/** Two-line cell: a strong first line and a quiet second line. */
export function NoLSAFStack({ top, bottom, strong = true }: { top: ReactNode; bottom?: ReactNode; strong?: boolean }) {
  return (
    <span className="block min-w-0">
      <span className={`block truncate ${strong ? "font-bold text-neutral-900" : "text-neutral-700"}`}>{top}</span>
      {bottom ? <span className="mt-0.5 block truncate text-[12px] text-[#566b65]">{bottom}</span> : null}
    </span>
  );
}

export type NoLSAFRegisterColumn<T> = {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  align?: "left" | "right";
  /** Column width, e.g. "14rem". */
  width?: string;
};

/** A register: its head with a count, then one table that scrolls sideways on a phone. */
const PER_PAGE = 10;
/** The page buttons under a list; nothing when one page holds everything. */
export function Pager({ page: asked, total, name, onPage }: { page: number; total: number; name: string; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE)), page = Math.min(asked, pages), start = (page - 1) * PER_PAGE;
  const first = Math.max(1, Math.min(page - 2, pages - 4)), near = Array.from({ length: Math.min(5, pages) }, (_, i) => first + i);
  if (pages < 2) return null;
  return (
    <nav className={css.pager} aria-label={`${name} pages`}>
      <p aria-live="polite">{start + 1} to {Math.min(start + PER_PAGE, total)} of {total}</p>
      <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft aria-hidden /></button>
      {near.map((number) => <button key={number} type="button" aria-current={number === page ? "page" : undefined} aria-label={`Page ${number} of ${pages}`} onClick={() => onPage(number)}>{number}</button>)}
      <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight aria-hidden /></button>
    </nav>
  );
}

/** Cuts a list into pages of ten. */
export function usePages<T>(rows: T[], name: string): { shown: T[]; pager: ReactElement } {
  const [asked, setAsked] = useState(1);
  const page = Math.min(asked, Math.max(1, Math.ceil(rows.length / PER_PAGE)));
  return { shown: rows.slice((page - 1) * PER_PAGE, page * PER_PAGE), pager: <Pager page={page} total={rows.length} name={name} onPage={setAsked} /> };
}

export function NoLSAFRegister<T>({
  icon: Icon,
  title,
  subtitle,
  rows,
  rowKey,
  columns,
  noun,
  emptyTitle,
  emptyText,
  loading,
  right,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  rows: T[];
  rowKey: (row: T, index: number) => string | number;
  columns: Array<NoLSAFRegisterColumn<T>>;
  noun: [singular: string, plural: string];
  emptyTitle: string;
  emptyText: string;
  loading?: boolean;
  /** Said beside the count, such as the step the list is narrowed to. */
  right?: ReactNode;
}) {
  const { shown, pager } = usePages(rows, title);
  return (
    <ReportPanel title={title} note={rows.length ? subtitle : undefined} bleed right={<span className={css.side}>{right}<span className={css.count}>{rows.length} {rows.length === 1 ? noun[0] : noun[1]}</span></span>}>
      {rows.length === 0 ? <ReportEmpty icon={<Icon aria-hidden />} title={loading ? "Reading the records" : emptyTitle} text={loading ? undefined : emptyText} /> : (
        <div className={css.wrap} role="region" aria-label={title} tabIndex={0}>
          <table style={{ minWidth: "56rem", tableLayout: "fixed" }}>
            <colgroup>{columns.map((column) => <col key={column.key} style={column.width ? { width: column.width } : undefined} />)}</colgroup>
            <thead><tr>{columns.map((column) => <th key={column.key} scope="col" style={{ textAlign: column.align }}>{column.label}</th>)}</tr></thead>
            <tbody>{shown.map((row, index) => <tr key={rowKey(row, index)}>{columns.map((column) => <td key={column.key} style={{ textAlign: column.align }}>{column.render(row)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {pager}
    </ReportPanel>
  );
}

export function ReportEmpty({ icon, title, text }: { icon: ReactElement; title: string; text?: string }) {
  return <div className={css.empty}>{icon}<b>{title}</b>{text ? <p>{text}</p> : null}</div>;
}
