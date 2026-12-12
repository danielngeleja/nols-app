import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { partnerGreeting } from "./partnerGreeting";

export function usePartnerGreeting(user: Parameters<typeof partnerGreeting>[0]) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(() => { if (AppState.currentState === "active") update(); }, 60000);
    const subscription = AppState.addEventListener("change", state => { if (state === "active") update(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return partnerGreeting(user, now);
}
