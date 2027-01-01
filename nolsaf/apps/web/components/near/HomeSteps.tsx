"use client";

/** Where a home request stands, under the chat: kept until the visitor has an account, then with our team. */
import { Check, Send, UserRound, X } from "lucide-react";
import { joinHref } from "@/lib/homeRequest";
import css from "./home-steps.module.css";

export default function HomeSteps({ sent, onClose }: { /** Our team has it: the request in one line. */ sent?: string; onClose?: () => void }) {
  const go = (way: "register" | "login") => window.location.assign(joinHref(way, window.location.pathname, window.location.search)), done = sent !== undefined;
  return (
    <section className={css.steps} data-sent={done ? "" : undefined} role={done ? "status" : undefined} aria-label={done ? "Your home request is with our team" : "Your home request is waiting for your account"}>
      {done && onClose ? <button type="button" className={css.close} aria-label="Hide this card" onClick={onClose}><X aria-hidden /></button> : null}
      <ol>
        <li data-done=""><i aria-hidden><Check /></i>Request kept</li>
        <li data-done={done ? "" : undefined} aria-current={done ? undefined : "step"}><i aria-hidden>{done ? <Check /> : <UserRound />}</i>Your account</li>
        <li data-done={done ? "" : undefined}><i aria-hidden>{done ? <Check /> : <Send />}</i>Our team</li>
      </ol>
      {done ? (
        <div className={css.working}>
          <Looking />
          <div><b>NoLSAF is working on it</b>{sent ? <span>{sent}</span> : null}<span>We answer here and in your inbox.</span></div>
        </div>
      ) : (
        <>
          <button type="button" className={css.join} onClick={() => go("register")}>Create my free account</button>
          <p>Already with us? <button type="button" onClick={() => go("login")}>Sign in</button></p>
        </>
      )}
    </section>
  );
}

/** Streets with homes on them, and a glass that goes from one to the next. */
function Looking() {
  const home = (x: number, y: number) => <path key={x} d={`M${x - 9} ${y}l9-8 9 8v11h-18z`} fill="#fff" stroke="#02665e" strokeWidth="1.800" strokeLinejoin="round" />;
  return (
    <svg className={css.looking} viewBox="0 0 96 72" aria-hidden>
      <rect width="96" height="72" rx="5" fill="#c3e5db" /><path d="M0 40h96M32 0v72M66 0v72" stroke="#fff" strokeWidth="5" />
      {home(16, 22)}{home(49, 20)}{home(81, 55)}{home(49, 57)}
      <g className={css.glass}><circle cx="16" cy="22" r="13" fill="#f4b740" fillOpacity=".3" stroke="#063f3a" strokeWidth="3" /><path d="m25.500 31.500 8 8" stroke="#063f3a" strokeWidth="4.500" strokeLinecap="round" /></g>
    </svg>
  );
}
