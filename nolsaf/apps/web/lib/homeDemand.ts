/** The homes visitors asked us to find, as the team reads them. */
import type { Point } from "./mapView";
import type { HomeStage } from "./homeSearch";

export type DemandStage = "NEW" | "LOOKING" | "TELL" | "TOLD" | "BOOKED" | "ENDED";
export type DemandItem = { chatId: number; visitor: string | null; text: string; askedAt: string; stage: DemandStage; area: string; partner: { name: string; stage: HomeStage; at: string; places: number } | null; team: string | null };
export type DemandArea = { key: string; name: string; around: string; at: Point | null; people: number; open: number; places: number | null; lead: string | null };
export type Demand = { counts: Record<DemandStage, number>; items: DemandItem[]; areas: DemandArea[] };

/** Asked more than we have, or not. */
export type Supply = "none" | "few" | "enough" | "unknown";
export const supplyOf = ({ people, places }: Pick<DemandArea, "people" | "places">): Supply => (places == null ? "unknown" : places === 0 ? "none" : places < people ? "few" : "enough");
export const placesWords = ({ places }: Pick<DemandArea, "places">) => (places == null ? "Spot not given" : places === 0 ? "No place there" : `${places} ${places === 1 ? "place" : "places"} there`);

/** Who has it, and how far they are. */
export function handlerWords({ stage, partner, team }: Pick<DemandItem, "stage" | "partner" | "team">): { name: string; says: string } {
  if (partner) return { name: partner.name, says: { GIVEN: "No answer yet", LOOKING: "Is looking", FOUND: `Found ${partner.places} ${partner.places === 1 ? "place" : "places"}`, NONE: "Found nothing" }[partner.stage] };
  if (team) return { name: team, says: stage === "NEW" ? "No partner yet" : "Our team" };
  return { name: "Nobody yet", says: "" };
}
/** "3 days", from when they asked. */
export function waitedFor(from: string, now = Date.now()): string {
  const hours = Math.max(0, Math.floor((now - Date.parse(from)) / 3_600_000));
  if (hours < 1) return "Just now";
  const [n, unit] = hours < 24 ? [hours, "hour"] : [Math.floor(hours / 24), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
