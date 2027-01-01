import { useRef, type TouchEvent } from "react";

/** A finger slid sideways moves a picture one step: 1 forward, -1 back. Scrolling up and down is left alone. */
export default function useSwipe(go: (by: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => { from.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; },
    onTouchEnd: (e: TouchEvent) => {
      if (!from.current) return;
      const x = e.changedTouches[0].clientX - from.current.x, y = e.changedTouches[0].clientY - from.current.y;
      from.current = null;
      if (Math.abs(x) > 44 && Math.abs(x) > Math.abs(y) * 1.6) go(x < 0 ? 1 : -1);
    },
  };
}
