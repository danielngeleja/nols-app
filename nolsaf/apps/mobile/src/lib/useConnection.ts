import { useEffect, useState } from "react";

import { apiBaseUrl } from "./apiClient";

export type Connection = "on" | "slow" | "off";

/** After this long a loading screen says the internet is slow. */
const SLOW_AFTER = 6000;
/** Ordinary loads finish before this, so they never ask anything. */
const ASK_AFTER = 2500;
const ASK_AGAIN = 5000;
const ANSWER_WITHIN = 8000;

/**
 * How the internet is doing while something loads. The phone is not asked, as it
 * calls any Wi-Fi "connected": our own server is, and any answer from it will do.
 * `mayAsk` is false until the app is allowed to use the network.
 */
export function useConnection(mayAsk = true): Connection {
  const [slow, setSlow] = useState(false);
  const [off, setOff] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!mayAsk) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | null = null;
    const ask = async () => {
      const mine = (request = new AbortController());
      let late = false;
      const limit = setTimeout(() => { late = true; mine.abort(); }, ANSWER_WITHIN);
      try {
        await fetch(`${apiBaseUrl()}/health`, { signal: mine.signal });
        if (live) setOff(false);
      } catch {
        // No answer in time is slow internet; a refused connection is none.
        if (live) setOff(!late);
      } finally {
        clearTimeout(limit);
        if (live) timer = setTimeout(ask, ASK_AGAIN);
      }
    };
    timer = setTimeout(ask, ASK_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
      request?.abort();
    };
  }, [mayAsk]);

  return off ? "off" : slow ? "slow" : "on";
}

export const CONNECTION_WORDS: Record<Connection, string> = {
  on: "",
  slow: "Slow internet. Almost there.",
  off: "No connection. We go on when it is back."
};
