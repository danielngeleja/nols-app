"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { readPolicy, textOf, type PolicyBlock, type PolicySection } from "./policy/policyText";
import styles from "./policy/policy.module.css";

export type TermsSection = PolicySection;

/** One line under each title, so a reader knows what the document covers before scrolling. */
const SUMMARIES: Record<string, string> = {
  "Cancellation Policy": "How cancellations, no-shows and refunds work for stays, group stays and tour packages booked on NoLSAF.",
  "Terms and Conditions": "The agreement between you and NoLSAF when you use the platform.",
  "Terms of Service": "The agreement between you and NoLSAF when you use the platform.",
  "Owner Terms and Conditions": "The agreement between you and NoLSAF when you use the platform.",
  "Driver Terms and Conditions": "The agreement between you and NoLSAF when you use the platform.",
  "Privacy Policy": "What personal data NoLSAF collects, why, and the choices you have.",
  "Cookies Policy": "Which cookies NoLSAF uses, what they do, and how to control them.",
  "Verification Policy": "How NoLSAF verifies the people and places listed on the platform.",
  "Disbursement Policy": "When and how NoLSAF pays out earnings.",
  "Driver Disbursement Policy": "When and how drivers are paid on NoLSAF.",
  "Property Owner Disbursement Policy": "When and how property owners are paid on NoLSAF.",
  "Tour Operator Disbursement Policy": "When and how tour operators are paid on NoLSAF.",
  "Long-Stay Policy": "How homes are listed, let and paid for by the month on NoLSAF.",
  "Event Hire Policy": "How spaces are hired for events, and how owners are paid.",
  "NRMS Policy": "The rules for running a property with the NoLSAF Rooms Management System.",
};

const small = (num: string) => num.replace(/\.$/, "");

function Block({ block }: { block: PolicyBlock }) {
  if (block.kind === "head") return <h3 className={styles.head} data-level={block.level}><i>{small(block.num)}</i><span>{block.title}</span></h3>;
  if (block.kind === "clause") return <div className={styles.clause}><i>{small(block.num)}</i><p>{block.nodes}</p></div>;
  if (block.kind === "list") {
    return (
      <ul className={styles.list} data-short={block.short || undefined}>
        {block.items.map((item, i) => <li key={i} data-sub={item.sub || undefined}><i>{item.mark}.</i><span>{item.nodes}</span></li>)}
      </ul>
    );
  }
  if (block.kind === "text") return <p className={styles.text} data-tight={block.tight || undefined}>{block.nodes}</p>;
  return <p className={styles[block.kind]}>{block.nodes}</p>;
}

/** The nearest box that scrolls, or null when the page itself does. */
function scrollBox(from: HTMLElement): HTMLElement | null {
  for (let el = from.parentElement; el && el !== document.body; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

type Props = { headline?: string; lastUpdated?: string; sections: TermsSection[] };

/** The one layout every NoLSAF policy is read in, on the public site and in every workspace. */
export default function Terms({ headline = "Terms of Service", lastUpdated, sections }: Props) {
  const parts = useMemo(() => readPolicy(sections), [sections]);
  const minutes = useMemo(() => Math.max(1, Math.round(sections.reduce((words, s) => words + textOf(s.content).split(/\s+/).length, 0) / 220)), [sections]);
  const listed = parts.filter((part) => part.num || textOf(part.title));
  const root = useRef<HTMLElement>(null);
  const [here, setHere] = useState(listed[0]?.id);
  const [open, setOpen] = useState(false);
  const current = listed.find((part) => part.id === here) ?? listed[0];

  // Which part is being read. In a workspace the page area scrolls, not the window.
  useEffect(() => {
    const doc = root.current;
    if (!doc) return;
    const box = scrollBox(doc);
    doc.toggleAttribute("data-inner", Boolean(box));
    const heads = Array.from(doc.querySelectorAll<HTMLElement>("section[id]"));
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = (box?.getBoundingClientRect().top ?? 0) + 150;
      const end = box ? box.scrollTop + box.clientHeight >= box.scrollHeight - 4 : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = heads.filter((head) => head.getBoundingClientRect().top <= line);
      const at = end && passed.length ? heads[heads.length - 1] : passed[passed.length - 1];
      setHere((at ?? heads[0])?.id);
    };
    const queue = () => { frame ||= requestAnimationFrame(read); };
    const target: HTMLElement | Window = box ?? window;
    target.addEventListener("scroll", queue, { passive: true });
    read();
    return () => { target.removeEventListener("scroll", queue); cancelAnimationFrame(frame); };
  }, [parts]);

  // Keep the current part in view inside the contents list, without moving the page.
  useEffect(() => {
    const list = root.current?.querySelector<HTMLElement>("nav ol");
    const link = list?.querySelector<HTMLElement>("[aria-current]");
    if (!list || !link) return;
    const top = link.offsetTop - list.offsetTop;
    if (top < list.scrollTop + 30 || top > list.scrollTop + list.clientHeight - 60) list.scrollTop = top - list.clientHeight / 2;
  }, [here, open]);

  return (
    <article ref={root} className={styles.policy} data-policy>
      <header className={styles.header}>
        {headline && <h1>{headline}</h1>}
        {headline && SUMMARIES[headline] && <p>{SUMMARIES[headline]}</p>}
        <ul>
          {lastUpdated && <li>Last updated <b>{lastUpdated}</b></li>}
          <li>{listed.length} parts</li>
          <li>About {minutes} min to read</li>
        </ul>
      </header>

      <div className={styles.body}>
        <nav className={styles.contents} aria-label="Contents" data-open={open || undefined}>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span><b>{current?.num}</b> {current?.title}</span><ChevronDown aria-hidden />
          </button>
          <p>Contents</p>
          <ol>
            {listed.map((part) => (
              <li key={part.id}><a href={`#${part.id}`} aria-current={part.id === current?.id ? "location" : undefined} onClick={() => setOpen(false)}><i>{part.num}</i><span>{part.title}</span></a></li>
            ))}
          </ol>
        </nav>

        <div className={styles.reading}>
          {parts.map((part) => (
            <section key={part.id} id={part.id} className={styles.part}>
              {(part.num || textOf(part.title)) && <h2><i>{part.num}</i><span>{part.title}</span></h2>}
              {part.blocks.map((block, i) => <Block key={i} block={block} />)}
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
