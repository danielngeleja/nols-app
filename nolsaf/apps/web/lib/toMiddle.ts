/** Slides a row sideways so the chosen thing sits in its middle. The page itself never moves. */
export function toMiddle(chosen: HTMLElement) {
  const row = chosen.parentElement;
  if (!row || row.scrollWidth <= row.clientWidth) return;
  const at = chosen.getBoundingClientRect(), box = row.getBoundingClientRect();
  row.scrollBy({ left: at.left + at.width / 2 - box.left - box.width / 2, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
