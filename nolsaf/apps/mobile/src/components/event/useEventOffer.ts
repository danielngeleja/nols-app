import { useEffect, useState } from "react";

import type { EventOffer } from "../../events/eventEntry";
import { fetchEventOffer } from "../../events/eventsApi";

type Ask = Parameters<typeof fetchEventOffer>[0];
type Answer = { key: string; offer: EventOffer | null; failed: boolean };

/**
 * The entries a stay can be booked with. While a new answer is on its way the last one stays, marked `asking`,
 * so the card does not jump; nobody may pay on it until the answer is in. A null ask waits for the dates and the room.
 */
export function useEventOffer(ask: Ask | null) {
  const key = ask ? JSON.stringify(ask) : "";
  const [answer, setAnswer] = useState<Answer>({ key: "", offer: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    let mounted = true;
    const wait = setTimeout(() => {
      fetchEventOffer(JSON.parse(key) as Ask)
        .then((offer) => { if (mounted) setAnswer({ key, offer, failed: false }); })
        .catch(() => { if (mounted) setAnswer({ key, offer: null, failed: true }); });
    }, 250);
    return () => { mounted = false; clearTimeout(wait); };
  }, [attempt, key]);
  return {
    offer: answer.offer, failed: Boolean(key) && answer.key === key && answer.failed, asking: Boolean(key) && answer.key !== key,
    again: () => { setAnswer((now) => ({ ...now, key: "" })); setAttempt((n) => n + 1); }
  };
}
