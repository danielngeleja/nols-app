/**
 * What Twiga's hello asks, best first: what it knows about the visitor, then
 * what they were looking at, then the time of year and the day.
 */
import type { RecentStay } from "./recentStays";
import { USUAL_PLACES, whenChoices } from "./twigaFinder";
import { twigaHelloFor, type TwigaHello } from "./twigaTopics";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Pages where the question is about the page itself. Elsewhere it is about a trip. */
const HOME = /^\/(public\/?(properties\/?)?)?$/;

/** Dates worth asking about now: a holiday when near, else tonight or the weekend. */
function timely(now: Date): { ask: string; when: string } | null {
  const local = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const near = whenChoices(now);
  const day = local.getUTCDate(), month = local.getUTCMonth();
  if (near.includes("Christmas") && !(month === 11 && day >= 25)) return { ask: "Where to for Christmas?", when: "for Christmas" };
  if (near.includes("New Year") && !(month === 0)) return { ask: "Where to for New Year?", when: "for New Year" };
  if (local.getUTCHours() >= 17) return { ask: "Need a room tonight?", when: "tonight" };
  return local.getUTCDay() >= 3 && local.getUTCDay() <= 5 ? { ask: "Away this weekend?", when: "this weekend" } : null;
}

export function twigaHellos({ pathname, personal, places, recent, now = new Date() }: {
  pathname: string | null; personal: TwigaHello | null; places: string[]; recent: RecentStay | null; now?: Date;
}): TwigaHello[] {
  const page = twigaHelloFor(pathname);
  const path = pathname || "/";
  // Nothing should pull someone away from paying or signing in.
  if (/^\/public\/booking|^\/account\/(login|register|forgot-password|reset-password)/.test(path)) return [page];
  if (path.startsWith("/account")) return personal ? [personal, page] : [page];
  if (!HOME.test(path)) return personal ? [page, personal] : [page];

  const towns = (places.length ? places : USUAL_PLACES).slice(0, 3);
  const to = (when: string) => towns.map((town): [string, string] => [town, `Stays in ${town}${when ? ` ${when}` : ""}`]);
  const fresh = recent && recent.at && now.getTime() - recent.at < 14 * DAY_MS ? recent : null;
  const town = fresh?.place.split(",").pop()?.trim();
  const again: TwigaHello | null = fresh ? {
    ask: `Still thinking about ${fresh.title.length > 24 ? `${fresh.title.slice(0, 23).trimEnd()}…` : fresh.title}?`,
    picks: [["See it again", `/public/properties/${encodeURIComponent(fresh.slug)}`], ...(town ? [["More like it", `Stays in ${town}`] as [string, string]] : [])],
  } : null;
  const soon = timely(now);
  const season = soon ? { ask: soon.ask, picks: to(soon.when) } : null;
  return [personal, again, season, { ask: "Where are you going?", picks: to("") }].filter((hello): hello is TwigaHello => hello !== null).slice(0, 3);
}
