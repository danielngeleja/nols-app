"use client";

// The button behind "unsubscribe" in a newsletter. Mail programs open links by
// themselves, so only the button takes someone off the list.

import { useState } from "react";
import { Loader2, MailCheck, MailX } from "lucide-react";
import css from "../stop/[code]/stop.module.css";

export default function LeaveNewsletter({ token }: { token: string }) {
  const [left, setLeft] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const leave = async () => {
    setBusy(true); setWrong("");
    try {
      const answer = await fetch(`/api/public/newsletter/unsubscribe?token=${token}`, { method: "POST" });
      if (answer.ok) setLeft(true); else setWrong(answer.status === 404 ? "This link is not right. Open it again from the email." : "That did not work. Please try again.");
    } catch { setWrong("That did not work. Please try again."); } finally { setBusy(false); }
  };
  return (
    <section className={css.stop} data-off={left || undefined}>
      <div className={css.line} aria-hidden><b>NoLSAF</b><i /><span>{left ? <MailX /> : <MailCheck />}</span></div>
      <h1>{left ? "You have left the newsletter" : "Leave the newsletter?"}</h1>
      <p>{left ? "Changed your mind? Sign up again at the bottom of any page." : "We will stop sending you travel updates by email."}</p>
      <ul><li><MailCheck aria-hidden /><span>You still get emails about your bookings, payments and account.</span></li></ul>
      {left ? null : <button type="button" disabled={busy} onClick={() => void leave()}>{busy ? <Loader2 aria-hidden /> : null}Yes, leave</button>}
      {wrong ? <p role="alert">{wrong}</p> : null}
    </section>
  );
}
