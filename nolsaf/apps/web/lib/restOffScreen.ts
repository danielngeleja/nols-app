import { useEffect, type RefObject } from "react";

/**
 * Parts of a page that are off the screen, or all of it behind a popup, are marked `data-rest`; the page's
 * styles pause everything that moves inside. Nothing changes in what is seen, and the phone stays cool.
 */
export function useRestOffScreen(page: RefObject<HTMLElement | null>, behind: boolean, shown: string) {
  useEffect(() => { page.current?.toggleAttribute("data-rest", behind); }, [page, behind]);
  // `shown` changes when parts come and go, so new ones are watched too.
  useEffect(() => {
    if (!page.current || typeof IntersectionObserver === "undefined") return;
    const eye = new IntersectionObserver((seen) => seen.forEach(({ target, isIntersecting }) => target.toggleAttribute("data-rest", !isIntersecting)), { rootMargin: "80px" });
    page.current.querySelectorAll("section, aside, footer").forEach((part) => eye.observe(part));
    return () => eye.disconnect();
  }, [page, shown]);
}
