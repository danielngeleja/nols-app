/** One event in a Sales Partner's workspace: what the server sends, and the words around it. */
import { eventDays, type EventBasics, type ProgrammeShort } from "./eventStays";

export type PartnerCity = { slug: string; region: string; venue: string | null; wanted: number; ready: number; coming: number };
export type PartnerPlace = { title: string; region: string; city: string; km: number; approximate: boolean; free: number | null; rooms: number | null };
export type NextStep = { kind: "SHARE" | "ROOMS" | "OWNERS" | "REMIND"; count: number; city: string | null; region: string | null };
export type Part = "guests" | "owners" | "places";
export type PartnerEvent = {
  blocked: string | null; earning: boolean; today: string; event: EventBasics & { state: "LIVE" | "ENDED" }; url: string; ownersUrl: string;
  /** Set for an event of a sponsored programme. */ programme?: ProgrammeShort | null; roomsOpenOn: string | null; sharerRatePercent: number | null; cities: PartnerCity[]; mine: PartnerPlace[]; next: NextStep[];
};

const some = (count: number, one: string, more: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

export function stepInWords(step: NextStep): { title: string; note: string; act: string; part: Part } {
  switch (step.kind) {
    case "SHARE": return { title: "Send your link", note: "Nobody has opened it yet", act: "Share", part: "guests" };
    case "ROOMS": return { title: `${some(step.count, "place of yours has", "places of yours have")} no free room`, note: "Ask the owner to open the event nights", act: "See them", part: "places" };
    case "REMIND": return { title: `${some(step.count, "stay was", "stays were")} viewed, none booked`, note: "Send your link again", act: "Share", part: "guests" };
    default: return { title: `${step.region} needs ${some(step.count, "more place", "more places")}`, note: "Bring an owner close to the venue", act: "Invite", part: "owners" };
  }
}

export type Tongue = "en" | "sw";
/** The message sent with a link, ready to read by the person it is for. */
export function shareWords(who: "guests" | "owners", tongue: Tongue, event: EventBasics, region: string | null, programme?: ProgrammeShort | null): string {
  if (who === "guests" && programme && (programme.stage === "COMING" || programme.stage === "SELLING")) {
    const on = event.startsOn && tongue === "en" ? `, ${eventDays(event)}` : "";
    return programme.stage === "SELLING"
      ? tongue === "sw" ? `Unakimbia ${event.name}? Pata namba yako na sehemu ya kulala kwa malipo mamoja NoLSAF` : `Running ${event.name}${on}? Get your race number and a place to sleep in one payment on NoLSAF`
      : tongue === "sw" ? `${event.name} inakuja! Namba za mbio na malazi vitauzwa pamoja NoLSAF hivi karibuni. Tazama sehemu za kulala` : `${event.name} is coming${on}! Entries open soon on NoLSAF, sold together with your stay. See the places to sleep`;
  }
  const days = event.startsOn && tongue === "en" ? `, ${eventDays(event)}` : "";
  if (who === "guests") return tongue === "sw" ? `Unaenda ${event.name}? Chagua sehemu ya kulala karibu${region ? `, ${region},` : ""} na uweke nafasi NoLSAF` : `Going to ${event.name}${days}? Choose a place to sleep close by${region ? ` in ${region}` : ""} and book it on NoLSAF`;
  return tongue === "sw" ? `Wageni wa ${event.name} watahitaji sehemu za kulala ${region ?? "karibu"}. Tazama sehemu yako iko umbali gani na uiorodheshe NoLSAF` : `${region ?? "The host city"} needs places to sleep for ${event.name}${days}. See how near yours is and list it on NoLSAF`;
}

/** The partner's link, for one city or the whole event, and where it was shared. */
export function linkFor(url: string, city: string, channel?: string): string {
  const link = new URL(url);
  if (city) link.searchParams.set("city", city);
  if (channel) link.searchParams.set("channel", channel);
  return link.toString();
}

export const daysLeft = (event: { startsOn: string | null }, today: string) => (event.startsOn ? Math.round((Date.parse(event.startsOn) - Date.parse(today)) / 86_400_000) : null);
