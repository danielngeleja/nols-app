"use client";

import { usePathname } from "next/navigation";
import css from "./loading.module.css";

/** The page inside the owner frame; the menu and header stay where they are. NRMS has its own way in (WorkspaceCrossing). */
export default function OwnerLoading() {
  const pathname = usePathname() ?? "";
  if (pathname === "/owner/nrms" || pathname.startsWith("/owner/nrms/")) return null;
  return (
    <div className={css.card} role="status" aria-label="Loading the page">
      <div className={css.top}><i /><i /></div>
      <div className={css.line}><i /><i /><i /><i /></div>
      <div className={css.rows}>{Array.from({ length: 5 }, (_, n) => <div key={n}><i /><i /><i /></div>)}</div>
    </div>
  );
}
