"use client";

import { useEffect, useSyncExternalStore } from "react";

// A record page tells the admin top bar whose record is open, so the path reads
// "Customers / Asha Mushi" and not "Record". Kept in memory only.
let current: string | null = null;
const listeners = new Set<() => void>();
const set = (name: string | null) => { current = name; listeners.forEach((tell) => tell()); };

/** Called by a record page once it knows the name. Cleared when the page closes. */
export function useNameThisRecord(name: string | null | undefined) {
  useEffect(() => {
    if (!name) return;
    set(name);
    return () => set(null);
  }, [name]);
}

export function useAdminRecordName(): string | null {
  return useSyncExternalStore((tell) => { listeners.add(tell); return () => { listeners.delete(tell); }; }, () => current, () => null);
}
