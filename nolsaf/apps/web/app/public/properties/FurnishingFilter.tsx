"use client";

/** The furnishing choice above the long stays, with how many homes of each kind this search holds. */
import { useEffect, useState } from "react";
import FurnishingKinds from "@/components/longStay/FurnishingKinds";
import { FURNISHING_KINDS } from "@/lib/furnishingView";
import type { Furnishing } from "@/lib/listingInventory";

export default function FurnishingFilter({ search, onPick }: { search: string; onPick: (kind: Furnishing | "") => void }) {
  const [counts, setCounts] = useState<Partial<Record<Furnishing, number>>>({});
  const current = new URLSearchParams(search), value = current.get("furnishing") ?? "";
  // The kinds are counted without the kind already chosen, so choosing one does not recount.
  ["furnishing", "sort", "page"].forEach((key) => current.delete(key));
  current.set("pageSize", "1");
  const base = current.toString();

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all(FURNISHING_KINDS.map(async ({ key }) => {
      try {
        const res = await fetch(`/api/public/properties?${base}&furnishing=${key}`, { signal: controller.signal });
        const total: unknown = res.ok ? (await res.json())?.total : null;
        return typeof total === "number" ? [[key, total] as const] : [];
      } catch { return []; /* the choice still works without its number */ }
    })).then((found) => { if (!controller.signal.aborted) setCounts(Object.fromEntries(found.flat())); });
    return () => controller.abort();
  }, [base]);

  return <FurnishingKinds value={value} counts={counts} onPick={onPick} />;
}
