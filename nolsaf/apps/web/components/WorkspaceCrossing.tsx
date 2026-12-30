"use client";

// Moving between the owner workspace and NRMS. One screen covers the whole way,
// from the click until the other workspace is ready, in the shape of the
// workspace being opened, so nothing jumps when it lifts. The line fills on real
// progress only: the workspace arrived, then its data did.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BedDouble, Check, House, UserRound, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import useConnection from "@/components/useConnection";
import css from "./WorkspaceCrossing.module.css";

type Place = "nrms" | "owner" | "account";
type Going = { to: Place; from: "owner" | "nrms" | "you" };

const PLACES: Record<Place | "you", { label: string; opening: string; href: string; Icon: LucideIcon }> = {
  nrms: { label: "NRMS", opening: "Opening NRMS", href: "/owner/nrms", Icon: BedDouble },
  owner: { label: "Owner workspace", opening: "Back to your workspace", href: "/owner", Icon: House },
  account: { label: "Your account", opening: "Back to your account", href: "/account", Icon: UserRound },
  you: { label: "You", opening: "", href: "", Icon: UserRound },
};
// Short enough not to hold anyone up, long enough that a fast load is not a flash.
const MIN_MS = 700;
const FILL_MS = 380;
const LIFT_MS = 320;

const inNrms = (path: string) => path === "/owner/nrms" || path.startsWith("/owner/nrms/");

type Crossing = { leave: (to: "owner" | "account") => void; report: (ready: boolean, name: string | null) => void };
const CrossingContext = createContext<Crossing | null>(null);

/** NRMS says when it is ready, and announces that someone is leaving it. */
export function useWorkspaceCrossing(): Crossing {
  const crossing = useContext(CrossingContext);
  if (!crossing) throw new Error("useWorkspaceCrossing must be used inside WorkspaceCrossing");
  return crossing;
}

export default function WorkspaceCrossing({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const inside = inNrms(pathname);
  const [at, setAt] = useState(pathname);
  const [going, setGoing] = useState<Going | null>(inside ? { to: "nrms", from: "you" } : null);
  const [nrms, setNrms] = useState<{ ready: boolean; name: string | null }>({ ready: false, name: null });

  // Settled while rendering, so no frame of the new workspace shows uncovered.
  if (at !== pathname) {
    const wasInside = inNrms(at);
    setAt(pathname);
    if (inside && !wasInside) {
      setNrms({ ready: false, name: null });
      if (going?.to !== "nrms") setGoing({ to: "nrms", from: "owner" });
    } else if (!inside && going?.to === "nrms") {
      setGoing(null); // They went somewhere else instead.
    }
  }

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || !inNrms(url.pathname) || inNrms(window.location.pathname)) return;
      setGoing({ to: "nrms", from: "owner" });
    };
    // The browser's back button calls the trip off.
    const onBack = () => setGoing((g) => (g && g.from !== "you" && (g.to === "nrms") !== inNrms(window.location.pathname) ? null : g));
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onBack);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("popstate", onBack); };
  }, []);

  const value = useMemo<Crossing>(() => ({
    leave: (to) => setGoing({ to, from: "nrms" }),
    report: (ready, name) => setNrms((now) => (now.ready === ready && now.name === name ? now : { ready, name })),
  }), []);
  const done = useCallback(() => setGoing(null), []);

  const step = !going ? 0 : going.to === "nrms" ? (!inside ? 0 : nrms.ready ? 2 : 1) : going.to === "owner" && !inside ? 2 : 0;
  return (
    <CrossingContext.Provider value={value}>
      {children}
      {going && <Screen key={`${going.from}-${going.to}`} going={going} step={step} name={going.to === "nrms" ? nrms.name : null} onDone={done} />}
    </CrossingContext.Provider>
  );
}

function Screen({ going, step, name, onDone }: { going: Going; step: 0 | 1 | 2; name: string | null; onDone: () => void }) {
  const net = useConnection();
  const [began] = useState(() => Date.now());
  const [lifting, setLifting] = useState(false);
  const [slim, setSlim] = useState(false);
  const arrived = step === 2;

  // NRMS remembers whether its menu is slim; the frame takes the same width.
  useEffect(() => { try { setSlim(localStorage.getItem("nrms-sidebar-collapsed") === "1"); } catch { /* Full width. */ } }, []);

  useEffect(() => {
    if (!arrived) return;
    const wait = Math.max(FILL_MS, MIN_MS - (Date.now() - began));
    const lift = window.setTimeout(() => setLifting(true), wait);
    const end = window.setTimeout(onDone, wait + LIFT_MS);
    return () => { window.clearTimeout(lift); window.clearTimeout(end); };
  }, [arrived, began, onDone]);

  const from = PLACES[going.from], to = PLACES[going.to];
  const words = net === "off" ? "No internet. We go on when it is back." : net === "slow" ? "Slow internet. Almost there." : null;
  return (
    <div className={css.screen} data-to={going.to === "nrms" ? "nrms" : "owner"} data-from={going.from} data-slim={slim || undefined} data-lifting={lifting || undefined} role="status" aria-live="polite">
      <div className={css.frame} aria-hidden>
        <div className={css.top}><i /><i /><i /></div>
        <div className={css.side}><b />{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
        <div className={css.page}><i /><i /><i /><i /><i /></div>
      </div>

      <div className={css.middle}>
        <div className={css.card}>
          <ol className={css.line} aria-hidden>
            <li data-done><i><from.Icon /></i><span>{from.label}</span></li>
            <li data-done={step > 0 || undefined} data-moving={step === 0 || undefined}><i className={css.mark}><BrandMark size={27} light={arrived ? undefined : net} /></i><span>NoLSAF</span></li>
            <li data-done={arrived || undefined} data-moving={step === 1 || undefined}><i>{arrived ? <Check /> : <to.Icon />}</i><span>{to.label}</span></li>
          </ol>
          <p className={css.title}>{to.opening}</p>
          {going.to === "nrms" && <p className={css.name}>{name ?? "Getting your property ready"}</p>}
          {!arrived && words && (
            <p className={css.words}>{words}{net === "slow" && <a href={to.href}>Try again</a>}</p>
          )}
        </div>
      </div>
    </div>
  );
}
