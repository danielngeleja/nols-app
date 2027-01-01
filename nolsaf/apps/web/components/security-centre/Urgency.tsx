import Link from "next/link";
import type { Severity } from "./securityApi";
import css from "./urgency.module.css";

const STEPS: Array<[Severity, string]> = [["P1", "Act now"], ["P2", "Today"], ["P3", "Review"]];

/** Open incidents by how soon each needs a person. One total would hide a P1 among reviews. */
export default function Urgency({ open }: { open: Record<Severity, number> }) {
  return (
    <ol className={css.road} aria-label="Open incidents">
      {STEPS.map(([severity, when]) => (
        <li key={severity}>
          <Link href={`/admin/security?severity=${severity}`} data-level={open[severity] ? severity : undefined} aria-label={`${when}: ${open[severity]} open`} title={`${when}: ${open[severity]} open`}>
            <b>{open[severity] > 99 ? "99+" : open[severity]}</b><span>{when}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
