import type { ReactNode } from "react";
import css from "./agreed.module.css";

export type Point = { mark: ReactNode; title: string; note?: string; /** Not there yet. */ next?: boolean; /** Something is still missing. */ open?: boolean };

/** What was agreed for a place, point by point on one line, up to what comes next. */
export default function Agreed({ points, children }: { points: Point[]; children?: ReactNode }) {
  return (
    <div className={css.row} role="status">
      <ol className={css.points}>{points.map((p, i) => <li key={p.title} data-first={!i || undefined} data-next={p.next || undefined} data-open={p.open || undefined}><i aria-hidden>{p.mark}</i><p><b>{p.title}</b>{p.note}</p></li>)}</ol>
      {children ? <div className={css.act}>{children}</div> : null}
    </div>
  );
}
