import { useId, type ReactNode } from "react";
import Link from "next/link";
import css from "./karibu.module.css";

/** Each place keeps one ink, so a guest's places can be told apart at a glance. */
const INKS = ["#02665e", "#9a5230", "#2b7389", "#5d6b1f"];
export const inkOf = (place: string, places: string[]) => INKS[Math.max(0, places.indexOf(place)) % INKS.length];
/** A stamp is never pressed quite straight. */
const TILTS = [-7, 5, -3, 8, -5, 4];

const size = (text: string, room: number, most: number) => Math.min(most, room / Math.max(1, text.length));

/** One stay, pressed into the passport: the place around the rim and the day it ended in the middle. */
export function Stamp({ href, place, day, month, year, nights, name, extra, ink, turn }: {
  href: string; place: string; day: string; month: string; year: string; nights: string; name: string; extra?: ReactNode; ink: string; turn: number;
}) {
  const id = useId(), square = turn % 3 === 1;
  return (
    <li className={css.stamp}>
      <Link href={href} aria-label={`${name}, ${place}, ${nights}, until ${day} ${month} ${year}`}>
        <svg viewBox="0 0 160 160" style={{ color: ink, transform: `rotate(${TILTS[turn % TILTS.length]}deg)`, animationDelay: `${turn * 90}ms` }} aria-hidden>
          {square ? (
            <>
              <rect x="8" y="22" width="144" height="116" rx="12" className={css.rim} /><rect x="15" y="29" width="130" height="102" rx="7" className={css.thin} />
              <text x="80" y="49" fontSize={size(place, 190, 14)} className={css.word}>{place}</text><path d="M24 57H136M24 107H136" className={css.thin} />
              <text x="80" y="93" fontSize="36" className={css.day}>{day}</text><text x="34" y="86" fontSize="12" className={css.word}>{month}</text><text x="126" y="86" fontSize="12" className={css.word}>{year}</text>
              <text x="80" y="123" fontSize="13" className={css.word}>{nights}</text>
            </>
          ) : (
            <>
              <circle cx="80" cy="80" r="73" className={css.rim} /><circle cx="80" cy="80" r="67" className={css.thin} /><circle cx="80" cy="80" r="44" className={css.thin} />
              <path id={`${id}a`} d="M29 80a51 51 0 0 1 102 0" fill="none" /><path id={`${id}b`} d="M19 80a61 61 0 0 0 122 0" fill="none" />
              <text fontSize={size(place, 190, 15)} className={css.word}><textPath href={`#${id}a`} startOffset="50%">{place}</textPath></text>
              <text fontSize="13" className={css.word}><textPath href={`#${id}b`} startOffset="50%">{nights}</textPath></text>
              <text x="80" y="66" fontSize="11" className={css.word}>{month}</text><text x="80" y="95" fontSize="32" className={css.day}>{day}</text><text x="80" y="110" fontSize="11" className={css.word}>{year}</text>
            </>
          )}
        </svg>
        <b>{name}</b>
      </Link>
      {extra}
    </li>
  );
}

/** The space kept for the stay to come. */
export function NextStamp({ href, big, small, name }: { href: string; big: string; small: string; name: string }) {
  return (
    <li className={css.stamp} data-next>
      <Link href={href}>
        <svg viewBox="0 0 160 160" aria-hidden><circle cx="80" cy="80" r="71" className={css.dash} /><text x="80" y="80" fontSize={size(big, 190, 19)} className={css.day}>{big}</text><text x="80" y="99" fontSize="12" className={css.word}>{small}</text></svg>
        <b>{name}</b>
      </Link>
    </li>
  );
}
