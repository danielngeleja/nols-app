/** Homes visitors asked NoLSAF to find, as the partner who looks for them sees them. */
import type { HomeAsk } from "./homeRequest";
import type { HomePlace, HomeStage } from "./homeSearch";

export type PartnerHome = { ref: string; text: string; monthly: boolean; givenAt: string; note: string | null; stage: HomeStage; at: string; said: string | null; ended: boolean; /** When NoLSAF sent it on to the visitor. */ sharedAt: string | null; /** When the visitor booked the place they found. */ bookedAt: string | null };
export type OwnPlace = HomePlace & { ref: string; offered: boolean };
export type OpenHome = PartnerHome & { near: OwnPlace[] };
export const MAX_OFFERED = 3;

export const factOf = (ask: HomeAsk, name: string) => ask.facts.find((fact) => fact.name === name)?.value ?? "";
/** "Apartment, 2 bedrooms, 4 months from 2 February 2027". The place itself stands above it. */
export function needLine(ask: HomeAsk): string {
  const rooms = factOf(ask, "Bedrooms");
  return [factOf(ask, "Kind"), rooms && `${rooms} bedroom${rooms === "1" ? "" : "s"}`, factOf(ask, "Stay")].filter(Boolean).join(", ");
}
export function stageWords({ stage, ended, sharedAt, bookedAt }: Pick<PartnerHome, "stage" | "ended"> & { sharedAt?: string | null; bookedAt?: string | null }): string {
  if (bookedAt) return "They booked it";
  if (sharedAt) return "Visitor has it";
  if (ended) return stage === "FOUND" ? "Ended, you found one" : "Ended";
  return { GIVEN: "New for you", LOOKING: "You are looking", FOUND: "Sent to NoLSAF", NONE: "Nothing found" }[stage];
}
