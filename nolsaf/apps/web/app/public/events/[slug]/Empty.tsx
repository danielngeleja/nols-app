import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import css from "./empty.module.css";

/** Nothing to list yet, said with a picture and a few words. The ways forward stand in one joined row under it. */
export default function Empty({ icon: Icon, around, title, note, level: Title = "h3", children }: { icon: LucideIcon; around: LucideIcon; title: string; note?: ReactNode; level?: "h2" | "h3"; children: ReactNode }) {
  const Around = around;
  return (
    <div className={css.empty}>
      <div className={css.sign} aria-hidden>
        <i /><i />
        <span className={css.orbit}><Around /></span>
        <span className={css.heart}><Icon /></span>
      </div>
      <Title>{title}</Title>
      {note ? <p>{note}</p> : null}
      <div className={css.ways}>{children}</div>
    </div>
  );
}
