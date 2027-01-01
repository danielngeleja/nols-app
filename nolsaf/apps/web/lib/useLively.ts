import { useEffect, type RefObject } from "react";

/**
 * Lets a drawing move only while someone can enjoy it. The element rests
 * (`data-rest`, its CSS pauses the animations) while it is off screen, when the tab
 * is hidden, and after `seconds` of moving. Coming back to it, or a new `wake`,
 * starts it again. Render it with `data-rest=""`.
 */
export function useLively(ref: RefObject<HTMLElement | null>, wake: unknown, seconds = 12) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { el.removeAttribute("data-rest"); return; }
    let seen = false, left = seconds * 1000, since = 0, stop = 0;
    const turn = () => {
      const on = seen && !document.hidden && left > 0;
      if (on === since > 0) return;
      window.clearTimeout(stop);
      if (on) {
        since = performance.now();
        stop = window.setTimeout(turnOff, left);
        el.removeAttribute("data-rest");
      } else {
        left -= performance.now() - since;
        since = 0;
        el.setAttribute("data-rest", "");
      }
    };
    const turnOff = () => { left = 0; if (since) { since = 0; el.setAttribute("data-rest", ""); } };
    const watch = new IntersectionObserver((entries) => {
      // Several reports can arrive together; only the last one is true now.
      const now = entries[entries.length - 1].isIntersecting;
      if (now === seen) return;
      seen = now;
      if (seen) left = seconds * 1000;
      turn();
    }, { threshold: 0.3 });
    watch.observe(el);
    document.addEventListener("visibilitychange", turn);
    return () => { watch.disconnect(); window.clearTimeout(stop); document.removeEventListener("visibilitychange", turn); el.setAttribute("data-rest", ""); };
  }, [ref, wake, seconds]);
}
