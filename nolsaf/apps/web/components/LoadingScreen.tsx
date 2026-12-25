"use client";

import { useState, type CSSProperties } from "react";
import BrandMark from "@/components/BrandMark";
import { hasClientNavigated } from "@/components/RouteProgress";
import useConnection, { SLOW_AFTER } from "@/components/useConnection";
import { SPLASH_ID } from "@/lib/splashGlide";

const delay = (ms: number) => ({ "--nls-load-delay": `${ms}ms` }) as CSSProperties;

/**
 * Only the logo, with a light running along it. Words appear when something is
 * wrong: slow internet or none. On a first load it fills the screen, and
 * lib/splashGlide.ts moves the logo to the header as the page opens. On a page
 * change it stays inside the page.
 * It fades in after a moment so fast loads never flash, and the slow words are
 * pure CSS so they appear even when JavaScript has not arrived.
 */
export default function LoadingScreen({ label = "Loading" }: { label?: string }) {
  const [inline] = useState(hasClientNavigated);
  const net = useConnection();
  const offline = net === "off";

  return (
    <div id={inline ? undefined : SPLASH_ID} className={inline ? "flex min-h-[60vh] w-full items-center justify-center" : "fixed inset-0 z-[9999] flex items-center justify-center bg-white px-4"}>
      {/* The logo is exactly in the middle; words hang below it and never push it. */}
      <div className="nls-load-appear relative" style={delay(inline ? 400 : 300)}>
        <BrandMark size={inline ? 34 : 42} light={net} />
        <div className="absolute left-1/2 top-full mt-4 w-64 -translate-x-1/2 text-center text-[12.5px] leading-snug text-[#566b65]">
          <div role="status" aria-live="polite">
            {offline ? <p className="m-0">No internet. We go on when it is back.</p> : <p className="sr-only">{label}</p>}
          </div>
          {!offline && <p className="nls-load-still m-0" aria-hidden>Loading</p>}
          {!offline && (
            <div className="nls-load-appear" style={delay(SLOW_AFTER)}>
              <p className="m-0">Slow internet. Almost there.</p>
              {/* A plain link reloads the page even before JavaScript has loaded. */}
              <a href="" className="mt-2 inline-flex min-h-[34px] items-center rounded-md border border-solid border-[#b9d3cb] bg-white px-3 text-[12.5px] font-semibold text-[#02665e] no-underline hover:border-[#02665e]">Try again</a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
