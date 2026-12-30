"use client";

/**
 * A stay that exists but did not open: the door is there and the handle will not
 * turn. The visitor did nothing wrong, so it says so, and trying again is the
 * first thing offered. A stay that is gone gets StayNotFound instead.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import css from "./stay-closed-door.module.css";

const watchLine = (tell: () => void) => {
  window.addEventListener("online", tell);
  window.addEventListener("offline", tell);
  return () => { window.removeEventListener("online", tell); window.removeEventListener("offline", tell); };
};

export default function StayClosedDoor({ onRetry, href = "/public/properties" }: { onRetry: () => Promise<unknown>; href?: string }) {
  const [state, setState] = useState<"shut" | "trying" | "still">("shut");
  const online = useSyncExternalStore(watchLine, () => navigator.onLine, () => true), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const trying = state === "trying";
  const again = async () => {
    setState("trying");
    // Long enough to see the handle turn, so a quick failure does not look like a dead button.
    await Promise.allSettled([onRetry(), new Promise((done) => setTimeout(done, 900))]);
    if (here.current) setState("still");
  };

  return (
    <section className={css.stay} data-trying={trying || undefined}>
      <svg className={css.scene} viewBox="0 0 320 190" aria-hidden="true">
        <path d="M14 172h292" className={css.ground} />
        <path d="M66 172V66h188v106" className={css.wall} />
        <path d="M52 68 74 30h172l22 38z" className={css.roof} />
        <g className={css.glass}><rect x="84" y="88" width="38" height="36" rx="3" /><rect x="198" y="88" width="38" height="36" rx="3" /></g>
        <path d="M103 88v36M84 106h38M217 88v36M198 106h38" className={css.bars} />
        <rect x="137" y="84" width="46" height="88" rx="3" className={css.door} />
        <path d="M145 93h30v26h-30zM145 128h30v34h-30z" className={css.panel} />
        <g className={css.handle}><circle cx="174" cy="124" r="4.500" /><path d="M174 124h-12" /></g>
        <path d="M130 172h60" className={css.step} />
        <g className={css.plant}><path d="M34 172v-22M34 160q-12-2-13-15 13 1 13 15M34 154q11-3 12-16-12 2-12 16" /></g>
      </svg>
      <h1>{online ? "This stay did not open" : "You are offline"}</h1>
      <p role="status">{trying ? "Trying the door again" : !online ? "Connect to the internet, then try again." : state === "still" ? "Still closed. Give us a few minutes." : "The problem is on our side, not your link."}</p>
      <div className={css.ways}>
        <button type="button" onClick={() => void again()} disabled={trying}><RefreshCw aria-hidden />Try again</button>
        <Link href={href}>See other stays</Link>
      </div>
    </section>
  );
}
