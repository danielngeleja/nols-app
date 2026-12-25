import css from "./wire.module.css";

export const wired = css.wired, lit = css.lit;
const WAY = "M2 20h8l4-8 6 16 6-16 4 8h8";

/** The live wire between two steps. */
export default function Wire({ className = "" }: { className?: string }) {
  return <svg className={`${css.wire} ${className}`} viewBox="0 0 40 40" aria-hidden><path d={WAY} /><path d={WAY} pathLength={100} /><circle cx="1" cy="20" r="4" /><circle cx="39" cy="20" r="4" /></svg>;
}
