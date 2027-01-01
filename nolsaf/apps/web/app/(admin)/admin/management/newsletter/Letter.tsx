// The newsletter as it lands in an inbox.

import Image from "next/image";
import { BUTTONS, type Button } from "./issueWords";
import css from "./newsletter.module.css";

export default function Letter({ subject, body, photoUrl, button }: { subject: string; body: string; photoUrl: string | null; button: Button | null }) {
  return (
    <article className={css.letter}>
      <strong>NoLSAF</strong>
      <h3 data-blank={subject ? undefined : ""}>{subject || "Your subject"}</h3>
      {photoUrl ? <Image src={photoUrl} alt="" width={536} height={300} unoptimized /> : null}
      {(body.trim() || "Your newsletter").split(/\n\s*\n/).map((part, n) => <p key={n} data-blank={body.trim() ? undefined : ""}>{part.trim()}</p>)}
      {button ? <span>{BUTTONS[button].label}</span> : null}
      <footer>You asked for NoLSAF updates at this address. <u>Unsubscribe</u></footer>
    </article>
  );
}
