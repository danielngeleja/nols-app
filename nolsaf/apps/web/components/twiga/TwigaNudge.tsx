"use client";

/**
 * Twiga's hello over the closed chat: a question chosen for this visitor and a
 * few answers to tap. With more than one question, each has its line at the top;
 * when a line has filled, the next question comes in. It waits while the pointer
 * or keyboard is on it, and rests on the first after one round.
 */
import { useState } from "react";
import { MessageCircleMore, X } from "lucide-react";
import type { TwigaHello } from "@/lib/twigaTopics";

/** The tile a light keeps running round: Twiga is awake. */
export function TwigaLive({ small }: { small?: boolean }) {
  return (
    <span className={`twg-live${small ? " is-small" : ""}`} aria-hidden>
      <svg viewBox="0 0 36 36">
        <rect x="1.25" y="1.25" width="33.5" height="33.5" rx="7" pathLength={100} />
        <rect x="1.25" y="1.25" width="33.5" height="33.5" rx="7" pathLength={100} className="twg-live-run" />
      </svg>
      <MessageCircleMore />
    </span>
  );
}

export default function TwigaNudge({ hellos, left, onAsk, onOpen, onClose }: {
  hellos: TwigaHello[];
  left: boolean;
  onAsk: (message: string) => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const [turn, setTurn] = useState(0);
  const resting = hellos.length < 2 || turn >= hellos.length;
  const at = turn % hellos.length;
  const hello = hellos[at];
  return (
    <div className={`twg-nudge${left ? " is-left" : ""}`} role="complementary" aria-label="Twiga">
      {hellos.length > 1 && (
        <div className="twg-nudge-lines" aria-hidden>
          {hellos.map((item, i) => (
            <span key={item.ask} className={i < at || (resting && i === at) ? "is-full" : i === at ? "is-now" : ""}>
              <i onAnimationEnd={i === at && !resting ? () => setTurn(turn + 1) : undefined} />
            </span>
          ))}
        </div>
      )}
      <div className="twg-nudge-top">
        <button type="button" className="twg-nudge-ask" onClick={onOpen}>
          <TwigaLive small />
          <span className="sr-only">{hello.ask}</span>
          <b aria-hidden key={hello.ask}>{hello.ask.split(" ").map((word, i) => <span key={i} className="twg-word" style={{ animationDelay: `${(turn ? 0 : 260) + i * 60}ms` }}>{word}</span>)}</b>
        </button>
        <button type="button" className="twg-nudge-close" aria-label="Dismiss" onClick={onClose}><X aria-hidden /></button>
      </div>
      <div className="twg-nudge-picks">
        {hello.picks.map(([label, message], i) => {
          const style = { animationDelay: `${(turn ? 120 : 520) + i * 70}ms` };
          return message.startsWith("/")
            ? <a key={hello.ask + label} href={message} style={style} onClick={onClose}>{label}</a>
            : <button key={hello.ask + label} type="button" style={style} onClick={() => onAsk(message)}>{label}</button>;
        })}
      </div>
    </div>
  );
}
