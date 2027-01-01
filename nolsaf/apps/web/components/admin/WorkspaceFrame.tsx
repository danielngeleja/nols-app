"use client";

import { type ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { KeyRound, LogOut, Menu, X } from "lucide-react";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import { type SideSection, whereIn } from "@/components/SideMenu";
import WorkspaceMenu from "@/components/WorkspaceMenu";

export const askFinanceCode = () => window.dispatchEvent(new CustomEvent("finance-grant-required"));

/**
 * The frame of an admin workspace that stands apart from the admin pages
 * (Sales, Expenses, Disbursements, Goals, Event hire, Security Centre): its
 * menu, its top bar and the way back to admin. See the pathname bypass in
 * (admin)/admin/layout.tsx. The finance code pop-up is always at hand here.
 */
export default function WorkspaceFrame({ name, note, root, sections, waitingAt = {}, memory, look = "soft", unlock = true, tools, top, children }: {
  name: string;
  /** A few words under the name; the menu is 200px wide. */
  note: string;
  root: string;
  sections: SideSection[];
  waitingAt?: Record<string, number>;
  /** Where this browser remembers that the menu is small. */
  memory: string;
  /** "soft" pages use the softened admin controls, "boxed" only the sizing rule, "plain" neither. */
  look?: "soft" | "boxed" | "plain";
  unlock?: boolean;
  /** Beside the unlock button. */
  tools?: ReactNode;
  /** In the menu, above its pages. */
  top?: ReactNode;
  children: ReactNode;
}) {
  const path = usePathname() ?? root;
  const [slim, setSlim] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setSlim(localStorage.getItem(memory) === "1"); } catch { /* storage blocked */ } }, [memory]);
  useEffect(() => setOpen(false), [path]);
  const toggle = () => {
    try { localStorage.setItem(memory, slim ? "0" : "1"); } catch { /* storage blocked */ }
    setSlim(!slim);
  };

  const trail = [name, ...whereIn(sections, path, root)], plain = look === "plain";
  const menu = (beside: boolean) => <WorkspaceMenu name={name} note={note} sections={sections} waitingAt={waitingAt} top={top} root={root} slim={beside && slim} onToggle={beside ? toggle : undefined} exit={{ label: "Exit to Admin", href: "/admin/home" }} />;

  return (
    <div data-workspace={plain ? undefined : ""} className={`flex h-screen min-h-[36rem] min-w-0 overflow-hidden bg-neutral-100 ${look === "soft" ? "admin-soft-ui" : ""}`}>
      {plain ? null : <style>{"[data-workspace], [data-workspace] * { box-sizing: border-box; }"}</style>}
      <FinanceGrantPanel showTrigger={false} listenForRequired />
      {menu(true)}

      {open && (
        <div className="fixed inset-0 z-[10000] lg:hidden">
          <button type="button" aria-label={`Close ${name} navigation`} className="absolute inset-0 border-0 bg-neutral-950/45" onClick={() => setOpen(false)} />
          <div className="relative box-border h-full w-[17rem] max-w-[88vw] p-3">
            {menu(false)}
            <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation" className="absolute right-6 top-6 box-border grid h-8 w-8 place-items-center rounded-md border-0 bg-white/10 p-0 text-white"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="mx-3 mt-3 shrink-0 rounded-lg border border-solid border-neutral-200 bg-white [&_*]:box-border">
          <div className="flex min-h-[3.5rem] items-center gap-2 px-3 sm:gap-3 sm:px-4">
            <button type="button" onClick={() => setOpen(true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white p-0 text-neutral-700 lg:hidden" aria-label={`Open ${name} navigation`}><Menu className="h-5 w-5" /></button>
            {/* A phone has room for the page's own name only. */}
            <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-neutral-500">
              {trail.map((step, i) => (i < trail.length - 1 ? <span key={i} className="hidden sm:inline">{step} <span className="text-neutral-300">/</span> </span> : <span key={i} className="text-neutral-900">{step}</span>))}
            </p>
            {tools}
            {unlock && (
              <button type="button" onClick={askFinanceCode} aria-label="Unlock finance" className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100">
                <KeyRound className="h-3.5 w-3.5" /><span className="hidden sm:inline">Unlock finance</span>
              </button>
            )}
            <Link href="/admin/home" aria-label="Exit to Admin" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-600 no-underline hover:bg-neutral-50 hover:text-neutral-900 hover:no-underline">
              <LogOut className="h-3.5 w-3.5" /><span className="hidden sm:inline">Exit</span>
            </Link>
          </div>
        </header>
        <main className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 ${plain ? "" : "admin-workspace"}`}>{children}</main>
      </div>
    </div>
  );
}
