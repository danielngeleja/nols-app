"use client";

import Link from "next/link";
import { ArrowRight, Check, Circle, Printer, X } from "lucide-react";
import { activityHref, sayActivity, type AdminActivity } from "@/lib/adminActivity";
import styles from "./home-lines.module.css";

const ICON = { good: Check, stop: X, print: Printer, plain: Circle };
const timeZone = "Africa/Dar_es_Salaam";
const dayKey = (at: Date) => at.toLocaleDateString("en-CA", { timeZone });

/** The last admin actions as sentences on one thread, newest first. */
export default function ActivityThread({ items, failed, onRetry }: { items: AdminActivity[] | null; failed: boolean; onRetry: () => void }) {
  const today = dayKey(new Date());
  return (
    <section className={styles.card} aria-label="Recent activity">
      <header><h2>Recent activity <span>EAT</span></h2><Link href="/admin/management/audit-log">Audit log <ArrowRight aria-hidden /></Link></header>
      {items?.length ? (
        <ol className={styles.thread}>
          {items.map((item, i) => {
            const at = new Date(item.at);
            const day = dayKey(at);
            const first = i === 0 || dayKey(new Date(items[i - 1].at)) !== day;
            const said = sayActivity(item);
            const Icon = ICON[said.tone];
            const href = activityHref(item);
            const line = (
              <>
                <span className={styles.day}>{first ? (day === today ? "Today" : at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone })) : ""}</span>
                <i data-tone={said.tone}><Icon aria-hidden /></i>
                <span className={styles.said}>{said.who} {said.did}{said.name ? <> <b>{said.name}</b></> : null}</span>
                <time dateTime={item.at} title={`${at.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone })} EAT`}>{at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone })}</time>
              </>
            );
            return <li key={`${item.at}-${item.action}-${i}`}>{href ? <Link href={href}>{line}</Link> : <span>{line}</span>}</li>;
          })}
        </ol>
      ) : (
        <p className={styles.quiet}>{failed ? <>Activity did not load. <button type="button" onClick={onRetry}>Try again</button></> : items ? "No recorded activity yet" : "Reading the last actions"}</p>
      )}
    </section>
  );
}
