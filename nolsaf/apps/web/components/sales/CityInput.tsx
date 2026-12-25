"use client";

import { useId } from "react";
import { regionName } from "@/lib/browseSeo";
import { REGIONS } from "@/lib/tzRegions";

const TANZANIA = [...new Set([...REGIONS.map((region) => regionName(region.name) ?? region.name), "Zanzibar"])].sort();

/** A city in words. Tanzanian regions are offered, because stays and tours are found by them. */
export default function CityInput({ country, value, onChange, className }: { country: string; value: string; onChange: (value: string) => void; className: string }) {
  const id = useId();
  return (
    <>
      <input value={value} maxLength={80} list={country === "TZ" ? id : undefined} placeholder={country === "TZ" ? "Arusha" : "Nairobi"} onChange={(e) => onChange(e.target.value)} className={className} />
      {country === "TZ" ? <datalist id={id}>{TANZANIA.map((name) => <option key={name} value={name} />)}</datalist> : null}
    </>
  );
}
