"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentType } from "react";
import { ArrowRight } from "lucide-react";
import styles from "./home-lines.module.css";

export type HomeLeader = { key: string; label: string; icon: ComponentType<{ className?: string }>; name: string | null; share: number | null; detail: string; href: string; rule: string; opens: string };

/** Who leads, as one connected line. One leader at a time opens its details. */
export default function LeadersLine({ days, leaders, ready }: { days: number; leaders: HomeLeader[]; ready: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [resting, setResting] = useState(false);
  const order = leaders.filter((leader) => leader.name).map((leader) => leader.key).join();
  const now = order.split(",").includes(picked ?? "") ? picked : order.split(",")[0];

  useEffect(() => {
    const keys = order.split(",");
    if (resting || keys.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setPicked(keys[(keys.indexOf(now ?? "") + 1) % keys.length]), 4500);
    return () => window.clearTimeout(timer);
  }, [order, now, resting]);

  return (
    <section className={styles.card} aria-label={`Leaders, last ${days} days`}>
      <header><h2>Leaders <span>{days} days</span></h2><Link href="/admin/analytics">Analytics <ArrowRight aria-hidden /></Link></header>
      <ul className={styles.leaders} onPointerEnter={() => setResting(true)} onPointerLeave={() => setResting(false)} onFocus={() => setResting(true)} onBlur={() => setResting(false)}>
        {leaders.map((leader) => {
          const Icon = leader.icon;
          const face = (
            <>
              <span className={styles.ring}>
                <svg viewBox="0 0 44 44" aria-hidden>
                  <circle cx="22" cy="22" r="20" />
                  {leader.name && leader.share ? <circle cx="22" cy="22" r="20" pathLength={100} strokeDasharray={`${Math.min(100, leader.share)} 100`} data-share /> : null}
                </svg>
                <Icon aria-hidden />
              </span>
              <span className={styles.words}>
                <small>{leader.label}{leader.name && leader.share ? `, ${leader.share}%` : ""}</small>
                <b>{leader.name ?? (ready ? leader.opens : "…")}</b>
                {leader.name ? <span className={styles.more}><span>{leader.detail}</span></span> : null}
              </span>
            </>
          );
          return (
            <li key={leader.key}>
              {leader.name
                ? <Link href={leader.href} title={leader.rule} className={styles.leader} data-now={leader.key === now || undefined} onPointerEnter={() => setPicked(leader.key)} onFocus={() => setPicked(leader.key)}>{face}</Link>
                : <span className={styles.leader} data-empty>{face}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
