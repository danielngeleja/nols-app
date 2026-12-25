import { useEffect, useRef, useState } from "react";

/**
 * Moves a picture on by one step every `ms` while it is on the screen. It waits while
 * somebody points at it, and stays still for visitors who prefer reduced motion.
 */
export default function useGentleTurn<T extends Element = SVGGElement>(steps: number, ms: number, first = 0) {
  const root = useRef<T>(null);
  const [step, setStep] = useState(first);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    watcher.observe(root.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!seen || held || steps < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setStep((i) => (i + 1) % steps), ms);
    return () => window.clearTimeout(timer);
  }, [seen, held, step, steps, ms]);

  return { root, step, setStep, setHeld };
}
