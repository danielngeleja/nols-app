"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentType } from "react";
import { ArrowRight, Check, CircleHelp, Loader2, RefreshCw } from "lucide-react";
import { sayNothingWaiting, sayQueue, type BriefQueue } from "@/lib/adminBrief";
import styles from "./admin-brief.module.css";

type Icon = ComponentType<{ className?: string }>;
type Fact = { title: string; note: string; href: string; hint?: string };

/**
 * The top of the admin home: one sentence about the work that waits, with a ring
 * that has one part per queue. With several queues waiting it moves to the next
 * one by itself, and rests while the admin points at it.
 */
export default function AdminBrief({ greeting, stamp, queues, icons, rooms, bars, region, onRefresh }: {
  greeting: string; stamp: string; queues: BriefQueue[]; icons: Record<string, Icon>;
  rooms: Fact; bars: number[]; region: Fact; onRefresh: () => void;
}) {
  const waiting = queues.filter((queue) => Number(queue.count) > 0);
  const [spoken, setSpoken] = useState<string | null>(null);
  const [resting, setResting] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [turns, setTurns] = useState(0);
  const now = waiting.find((queue) => queue.key === spoken) ?? waiting[0] ?? null;
  const order = waiting.map((queue) => queue.key).join();
  const nowKey = now?.key;

  useEffect(() => {
    const keys = order ? order.split(",") : [];
    if (resting || keys.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setSpoken(keys[(keys.indexOf(nowKey ?? "") + 1) % keys.length]), 4500);
    return () => window.clearTimeout(timer);
  }, [order, nowKey, resting]);

  const missing = queues.some((queue) => queue.count == null);
  useEffect(() => {
    setGaveUp(false);
    if (!missing) return;
    const timer = window.setTimeout(() => setGaveUp(true), 12_000);
    return () => window.clearTimeout(timer);
  }, [missing, turns]);

  const quiet = sayNothingWaiting(queues, gaveUp);
  const NowIcon: Icon = now ? icons[now.key] ?? CircleHelp : quiet.state === "clear" ? Check : quiet.state === "checking" ? Loader2 : CircleHelp;
  const part = 100 / queues.length;
  const ring = (
    <>
      <svg viewBox="0 0 42 42" aria-hidden>
        {queues.map((queue, i) => (
          <circle
            key={queue.key} cx="21" cy="21" r="18.5" pathLength={100}
            strokeDasharray={`${part - 6} ${100 - part + 6}`} strokeDashoffset={-(part * i + 3)}
            data-state={queue.count == null ? "unread" : queue.count > 0 ? "waiting" : "clear"}
            data-now={queue.key === nowKey || undefined}
            onClick={queue.count ? (event) => { event.stopPropagation(); setSpoken(queue.key); } : undefined}
          />
        ))}
      </svg>
      <NowIcon key={nowKey ?? quiet.state} className={quiet.state === "checking" && !now ? styles.turning : styles.arrive} aria-hidden />
    </>
  );
  const next = () => setSpoken(waiting[(waiting.findIndex((queue) => queue.key === nowKey) + 1) % waiting.length].key);

  return (
    <header className={styles.brief}>
      <div
        className={styles.speak}
        onPointerEnter={() => setResting(true)} onPointerLeave={() => setResting(false)}
        onFocus={() => setResting(true)} onBlur={() => setResting(false)}
      >
        {waiting.length > 1
          ? <button type="button" className={styles.ring} data-hot onClick={next} aria-label={`${waiting.length} kinds of work wait. Show the next one`} title="Show the next one">{ring}</button>
          : <span className={styles.ring} data-hot={now ? "" : undefined}>{ring}</span>}
        <div className={styles.words}>
          <small>{stamp ? `${greeting}, ${stamp}` : "\u00a0"}</small>
          {now
            ? <Link key={now.key} href={now.href} title={now.why} className={styles.say}><span>{sayQueue(now.key, now.count ?? 0)}</span><ArrowRight aria-hidden /></Link>
            : <p key={quiet.state} className={styles.say}><span>{quiet.text}</span></p>}
        </div>
      </div>
      <Link href={rooms.href} title={rooms.hint} className={styles.fact}>
        <span className={styles.bars} data-empty={bars.length ? undefined : ""} aria-hidden>
          {(bars.length ? bars : [0, 0, 0, 0, 0]).map((height, i) => <i key={i} style={{ height: bars.length ? `${Math.max(14, height)}%` : undefined, animationDelay: `${i * 0.06}s` }} />)}
        </span>
        <span><b>{rooms.title}</b><small>{rooms.note}</small></span>
      </Link>
      <Link href={region.href} title={region.hint} className={styles.fact}><span><b>{region.title}</b><small>{region.note}</small></span></Link>
      <button type="button" className={styles.again} onClick={() => { setTurns((n) => n + 1); onRefresh(); }} aria-label="Refresh" title="Refresh">
        <RefreshCw key={turns} className={turns ? styles.once : undefined} aria-hidden />
      </button>
    </header>
  );
}
