/**
 * The ring of the loading screen becomes the ring of the page: where the first one stood is
 * kept for a moment, and the second one starts from there and moves to its own place.
 */
let left: { box: DOMRect; at: number } | null = null;

export function leaveRing(ring: Element | null) {
  // A page that opened before the ring had faded in has nothing to carry over.
  const shown = ring && Number(getComputedStyle(ring.parentElement ?? ring).opacity) > 0.3;
  left = shown ? { box: ring.getBoundingClientRect(), at: performance.now() } : null;
}

export function arriveRing(ring: Element | null, words: (Element | null)[]) {
  const start = left;
  left = null;
  if (!ring || !start || performance.now() - start.at > 500 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = ring.getBoundingClientRect();
  if (!box.width) return;
  const x = start.box.x + start.box.width / 2 - box.x - box.width / 2;
  const y = start.box.y + start.box.height / 2 - box.y - box.height / 2;
  ring.animate(
    [{ transform: `translate(${x}px, ${y}px) scale(${start.box.width / box.width})` }, { transform: "none" }],
    { duration: 750, easing: "cubic-bezier(.5, 0, .15, 1)" },
  );
  words.forEach((part) => part?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: 850, easing: "ease-out" }));
}
