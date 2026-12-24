"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import css from "./event-stays.module.css";

/** The question is asked again every two minutes; between, the answers follow each other. */
const ASK_EVERY = 120_000;
const READ = 5200;

/** `asked`: letters of the question typed so far, null when it stands whole. `line`: the answer on show, -1 for none. */
type Now = { of: string; asked: number | null; line: number; gone: number; thinking: boolean };

/**
 * The page speaks: it types its question as on a keyboard, thinks for a moment, and NoLSAF answers,
 * each answer rising word by word as the last one leaves. It waits while the pointer is on it or the page is hidden.
 */
export default function Greeting({ name, answers }: { name: string; answers: string[] }) {
  const [now, setNow] = useState<Now | null>(null);
  const count = useRef(answers.length);
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => { count.current = answers.length; }, [answers.length]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const letters = Array.from(`${name}?`);
    let timer = 0, line = 0, askedAt = 0;
    const later = (step: () => void, wait: number) => { timer = window.setTimeout(step, wait); };
    const type = (asked: number) => {
      setNow({ of: name, asked, line: -1, gone: line, thinking: false });
      if (asked < letters.length) return later(() => type(asked + 1), (letters[asked] === " " ? 120 : 55) + Math.random() * 60);
      later(() => { setNow({ of: name, asked: null, line: -1, gone: -1, thinking: true }); later(() => say(0), 1200); }, 450);
    };
    const erase = (asked: number) => {
      setNow({ of: name, asked, line: -1, gone: line, thinking: false });
      later(() => (asked > 0 ? erase(asked - 1) : type(1)), asked > 0 ? 18 : 260);
    };
    const ask = () => { askedAt = Date.now(); erase(letters.length); };
    const say = (next: number) => {
      const gone = next === 0 && count.current < 2 ? -1 : line;
      line = next;
      setNow({ of: name, asked: null, line, gone: gone === line ? -1 : gone, thinking: false });
      later(on, READ);
    };
    const on = () => {
      if (document.hidden || box.current?.matches(":hover, [data-rest] *")) return later(on, 600);
      if (Date.now() - askedAt >= ASK_EVERY) return ask();
      if (count.current < 2) return later(on, READ);
      say((line + 1) % count.current);
    };
    later(ask, 1600);
    return () => window.clearTimeout(timer);
  }, [name]);

  const at = now?.of === name ? now : null;
  const question = Array.from(`${name}?`);
  const asked = at?.asked ?? question.length;
  const line = !at ? 0 : at.line < 0 ? -1 : Math.min(at.line, answers.length - 1);
  return (
    <>
      <h1 className={css.title} aria-label={`Going to ${name}?`}>
        <span aria-hidden>Going to <span className={at?.asked != null ? css.typing : undefined}>{question.slice(0, asked).join("")}</span><span className={css.toCome}>{question.slice(asked).join("")}</span></span>
      </h1>
      <p ref={box} className={css.answer} aria-hidden>
        <span className={css.thinking} data-on={at?.thinking || undefined}><i /><i /><i /></span>
        {answers.map((text, n) => (
          <span key={n} className={css.said} data-now={n === line ? "in" : n === at?.gone ? "out" : undefined}>
            {text.split(" ").map((word, w) => <span key={w}><span data-brand={word === "NoLSAF" || undefined} style={{ "--w": w } as CSSProperties}>{word}</span> </span>)}
          </span>
        ))}
      </p>
    </>
  );
}
