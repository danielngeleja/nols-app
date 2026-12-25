"use client";

// Home section: the partners switched on in admin, one at a time in the spotlight. The next
// and the last one wait small and pale on each side. It moves on by itself while it is on the
// screen; touching a waiting partner or swiping brings another one forward. A partner in the
// middle opens its website, when it has one.

import { useRef, type CSSProperties, type MouseEvent } from "react";
import css from "./partner-spotlight.module.css";
import useGentleTurn from "./useGentleTurn";

export type Partner = { name: string; logoUrl?: string; href?: string };

export default function PartnerSpotlight({ partners }: { partners: Partner[] }) {
  const total = partners.length;
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLUListElement>(total, 3500);
  const start = useRef(0);

  return (
    <section aria-labelledby="our-partners" className={css.stage}>
      <h2 id="our-partners">Our partners</h2>
      <ul
        ref={root}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setHeld(true); }}
        onPointerLeave={() => setHeld(false)}
        onTouchStart={(event) => { start.current = event.touches[0].clientX; }}
        onTouchEnd={(event) => {
          const moved = event.changedTouches[0].clientX - start.current;
          if (Math.abs(moved) > 40) setStep((i) => (i + (moved < 0 ? 1 : total - 1)) % total);
        }}
      >
        {partners.map(({ name, logoUrl, href }, i) => {
          // How far this partner stands from the middle, by the shorter way round.
          const ahead = (i - step + total) % total;
          const place = ahead > total / 2 ? ahead - total : ahead;
          const lit = place === 0;
          const logo = logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logoUrl} alt={name} draggable={false} />
            : <span>{name}</span>;
          const forward = (event: MouseEvent) => { if (!lit) { event.preventDefault(); setStep(i); } };
          return (
            <li
              key={`${name}-${i}`}
              data-place={lit ? "middle" : Math.abs(place) === 1 ? "side" : "away"}
              style={{ "--place": place } as CSSProperties}
            >
              {href
                ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={forward} aria-label={lit ? `${name} (opens in a new tab)` : `Show ${name}`}>{logo}</a>
                : <button type="button" onClick={forward} aria-current={lit}>{logo}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
