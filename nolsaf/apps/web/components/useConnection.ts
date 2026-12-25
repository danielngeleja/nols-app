import { useEffect, useState } from "react";

/** After this long a loading screen says the internet is slow. */
export const SLOW_AFTER = 6000;

/** How the internet is doing while something loads. */
export default function useConnection(): "on" | "slow" | "off" {
  const [offline, setOffline] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return offline ? "off" : slow ? "slow" : "on";
}
