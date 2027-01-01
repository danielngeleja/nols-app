"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import css from "./thread.module.css";

/**
 * From a name in the list to its point on the map: a line across the window, for
 * whoever points at either. It stands beside `[data-thread-list]`, where the lit
 * name is `[data-on]`, and `[data-map]`, where the lit point is `[data-thread-end]`.
 */
export default function Thread({ lit }: { lit: string }) {
  const own = useRef<SVGSVGElement>(null), [line, setLine] = useState<{ d: string; x: number; y: number; map: Element; seam: number } | null>(null);
  useEffect(() => {
    setLine(null);
    if (!lit || !window.matchMedia("(min-width: 761px) and (hover: hover)").matches) return;
    // After the list has brought the name into sight.
    const soon = setTimeout(() => {
      const frame = own.current?.parentElement, list = frame?.querySelector("[data-thread-list]"), name = list?.querySelector("[data-on]"), mark = frame?.querySelector("[data-thread-end]"), map = mark?.closest("[data-map]");
      if (!frame || !list || !name || !mark || !map) return;
      const from = frame.getBoundingClientRect(), a = name.getBoundingClientRect(), b = mark.getBoundingClientRect(), edge = list.getBoundingClientRect(), ground = map.getBoundingClientRect();
      if (a.bottom < edge.top || a.top > edge.bottom) return;
      const x1 = a.right - from.left, y1 = a.top + a.height / 2 - from.top, x2 = b.left - from.left, y2 = b.top + b.height / 2 - from.top;
      if (b.left < ground.left + 8 || b.left > ground.right || b.top < ground.top || b.bottom > ground.bottom) return;
      const bend = Math.max(36, (x2 - x1) * 0.45);
      setLine({ map, seam: ground.left - from.left, d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, x: x1, y: y1 });
    }, 170);
    return () => clearTimeout(soon);
  }, [lit]);
  const drawn = line ? <g key={line.d}><path d={line.d} pathLength={1} /><path d={line.d} pathLength={1} /><circle cx={line.x} cy={line.y} r="4" /></g> : null;
  // Over the list and the soft edge here; from there on it runs under the marks of the map.
  return (
    <>
      <svg ref={own} className={css.thread} style={line ? { width: line.seam + 34, height: "100%", overflow: "hidden" } : undefined} aria-hidden>{drawn}</svg>
      {line ? createPortal(<svg className={css.thread} style={{ left: -line.seam, height: "100%", zIndex: 2 }} aria-hidden>{drawn}</svg>, line.map) : null}
    </>
  );
}
