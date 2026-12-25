import Link from "next/link";
import { Eye, Handshake, Link2, Link2Off } from "lucide-react";
import { initials, n, type PartnerRow } from "./model";
import css from "./distribution.module.css";

const SHOWN = 6, PARTNERS = "/admin/sales/distribution/partners";

/** Every partner stands on the furthest step their link has reached. */
export default function Track({ partners }: { partners: PartnerRow[] }) {
  const live = partners.filter((p) => p.collection === "LIVE");
  const steps = [
    { label: "Brought a booking", Icon: Handshake, list: live.filter((p) => p.starts > 0), href: PARTNERS },
    { label: "Opened by guests", Icon: Eye, list: live.filter((p) => !p.starts && p.collectionOpens > 0), href: `${PARTNERS}?show=sharing` },
    { label: "Live, not opened", Icon: Link2, list: live.filter((p) => !p.starts && !p.collectionOpens), href: `${PARTNERS}?show=quiet` },
    { label: "No live link", Icon: Link2Off, list: partners.filter((p) => p.collection !== "LIVE"), href: PARTNERS },
  ];
  return (
    <section className={css.card} aria-label="Where each partner stands">
      <header><h2>Where each partner stands</h2></header>
      <ol className={css.track}>
        {steps.map(({ label, Icon, list, href }) => (
          <li key={label} data-some={list.length > 0 || undefined}>
            <Link href={href}>
              <i aria-hidden><Icon /></i><span>{label}</span>
              <span className={css.faces} aria-hidden>{list.length ? <>{list.slice(0, SHOWN).map((p) => <em key={p.agentCode} title={p.name} data-paused={p.collection === "PAUSED" || undefined}>{initials(p.name)}</em>)}{list.length > SHOWN ? <em data-more>+{n(list.length - SHOWN)}</em> : null}</> : <em data-none />}</span>
              <b>{n(list.length)}</b>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
