"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Loader2, type LucideIcon } from "lucide-react";

/**
 * Compact status card for the account security flows (reset links, device
 * sign-out). Same language as the sign-in security popup: one icon, one
 * short line, one main action and a quiet text link, with a light entrance.
 */
type Tone = "brand" | "amber" | "rose";
type Action = { label: string; href?: string; onClick?: () => void; busy?: boolean; external?: boolean };

const TONE: Record<Tone, { badge: string; ring: string; button: string }> = {
  brand: { badge: "bg-[#02665e]/10 text-[#02665e]", ring: "2,102,94", button: "bg-[#02665e] hover:bg-[#014f49]" },
  amber: { badge: "bg-amber-100 text-amber-800", ring: "186,117,23", button: "bg-[#02665e] hover:bg-[#014f49]" },
  rose: { badge: "bg-rose-50 text-rose-700", ring: "190,18,60", button: "bg-rose-700 hover:bg-rose-800" },
};

const primaryCls = "inline-flex h-[38px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 text-[14px] font-semibold text-white no-underline disabled:opacity-70";
const linkCls = "cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] no-underline hover:text-[#014f49]";

function ActionEl({ a, className }: { a: Action; className: string }) {
  const body = (
    <>
      {a.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {a.label}
    </>
  );
  if (a.href && a.external) return <a href={a.href} className={className}>{body}</a>;
  if (a.href) return <Link href={a.href} className={className}>{body}</Link>;
  return <button type="button" onClick={a.onClick} disabled={a.busy} className={className}>{body}</button>;
}

export default function AuthStatusCard({
  tone = "brand",
  icon: Icon,
  title,
  line,
  primary,
  secondary,
  animateIcon = true,
  children,
}: {
  tone?: Tone;
  icon: LucideIcon;
  title: string;
  line?: ReactNode;
  primary?: Action;
  secondary?: Action;
  animateIcon?: boolean;
  children?: ReactNode;
}) {
  const t = TONE[tone];
  return (
    <section
      id="auth-status-card"
      className="asc-card mx-auto w-full max-w-[340px] rounded-lg border border-solid border-slate-200 bg-white p-6 text-center shadow-sm"
      style={{ boxSizing: "border-box" }}
      aria-live="polite"
    >
      <style>{`
        #auth-status-card, #auth-status-card * { box-sizing: border-box; }
        @keyframes asc-pop { from { transform: scale(.95); opacity: 0 } to { transform: none; opacity: 1 } }
        @keyframes asc-ring { from { box-shadow: 0 0 0 0 rgba(${t.ring},.32) } to { box-shadow: 0 0 0 10px rgba(${t.ring},0) } }
        @keyframes asc-wig { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-10deg) } 50% { transform: rotate(8deg) } }
        .asc-card { animation: asc-pop .26s ease-out both }
        .asc-badge.asc-live { animation: asc-ring 1.6s ease-out 3 }
        .asc-badge.asc-live svg { animation: asc-wig 2s ease-in-out .3s 2 }
        @media (prefers-reduced-motion: reduce) { .asc-card, .asc-badge, .asc-badge svg { animation: none !important } }
      `}</style>
      <div className={`asc-badge ${animateIcon ? "asc-live" : ""} mx-auto mb-3 grid h-[44px] w-[44px] place-items-center rounded-md ${t.badge}`}>
        <Icon className="h-5 w-5" aria-hidden />
      </div>
      <h1 className="m-0 text-[17px] font-semibold text-slate-900">{title}</h1>
      {line && <p className="m-0 mt-1 text-[13px] leading-5 text-slate-500">{line}</p>}
      {children && <div className="mt-4 text-left">{children}</div>}
      {primary && <div className="mt-4"><ActionEl a={primary} className={`${primaryCls} ${t.button}`} /></div>}
      {secondary && <div className="mt-3"><ActionEl a={secondary} className={linkCls} /></div>}
    </section>
  );
}
