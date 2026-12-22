import { problemText, rangeLabel, tripParams, type Lang, type PlaceAnswer } from "./placeAnswers";
import { knownPlaces } from "./staySearch";
import { ASKS_ABOUT, ASKS_PRICE, earlierTalk, fillIn, pageSubject, subjectOf } from "./subject";
import { PLACES, plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";
import type { TwigaResolution } from "./types";

/*
 * Group stays, answered for the place, people and dates given.
 *
 * A group is not matched to one listing. They send a request and owners in that
 * region reply with a price, so Twiga collects what the request needs, one
 * thing at a time, and opens the form with it filled in.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);

/** A request they already sent, or something the form does not answer. */
const NOT_LOOKING = /\b(my|yangu|yetu) (\w+ )?(booking|stay|request|offers?|deposit|ombi|amana)\b|\bour group (booking|stay|request)\b|\b(cancel\w*|cancellation|refund\w*|ghairi|rudishi\w*|receipt|register|venues?|halls?|ukumbi|kumbi)\b/;
const GIVES_WAY = new Set(["group-stay", "too-short", "pricing", "how-to-book", "nearby", "properties", "about-nolsaf", "greeting", "family", "transport", "dest-zanzibar", "dest-dar", "dest-northern", "dest-tanzania"]);
const PEOPLE = "people|persons|person|guests?|adults?|pax|of us|students|pupils|employees|staff|workers|colleagues|members|delegates";
/** Below this, booking a stay straight away is quicker than asking for offers. */
const SMALL = 5;
/** From here a group request beats searching listings one by one. */
const LARGE = 20;
/** The form's regions for places in Zanzibar, which has five. */
const ZANZIBAR: Record<string, string> = { "Stone Town": "mjini-magharibi", Nungwi: "unguja-kaskazini", Kendwa: "unguja-kaskazini", Matemwe: "unguja-kaskazini", Paje: "unguja-kusini", Jambiani: "unguja-kusini" };

/** How many are travelling. Groups run past the two digits a stay search reads. */
function headcount(text: string): number | null {
  const hit = /\b(?:watu|wageni|wanafunzi|wafanyakazi|kikundi cha|group of)\s+(\d{1,4})\b/.exec(text) ?? new RegExp(`\\b(\\d{1,4})\\s*(?:${PEOPLE})\\b`).exec(text);
  const count = hit ? Number(hit[1]) : 0;
  return count > 0 && count <= 1000 ? count : null;
}

/** The region the request form knows this place by, when there is only one. */
function regionId(place: KnownPlace | null): string | null {
  if (!place) return null;
  if (ZANZIBAR[place.name]) return ZANZIBAR[place.name];
  const region = place.near ?? place.name;
  return region !== "Zanzibar" && PLACES.some((entry) => entry.name === region && !entry.near) ? region.toLowerCase().replace(/ /g, "-") : null;
}

function answer(words: StayWords, heads: number | null, text: string, lang: Lang): PlaceAnswer {
  const { place, stay } = words;
  const dated = Boolean(stay.checkIn && stay.checkOut);
  const region = regionId(place);
  const params = new URLSearchParams({ ...(region ? { region } : {}), ...(dated ? { checkIn: stay.checkIn!, checkOut: stay.checkOut! } : {}) }).toString();
  const request = { label: t(lang, "Start your group request", "Anza ombi la kikundi"), href: `/public/group-stays${params ? `?${params}` : ""}#group-stay-builder` };
  const search = new URLSearchParams({ rental: "nightly", ...(place ? { [place.near ? "q" : "region"]: place.name } : {}) });
  new URLSearchParams(tripParams(stay, heads) ?? "").forEach((value, key) => search.set(key, value));
  const stays = { label: t(lang, place ? `Stays in ${place.name}` : "Browse stays", place ? `Malazi ${place.name}` : "Tazama malazi"), href: `/public/properties?${search}` };

  if (heads && heads < SMALL) {
    return {
      text: t(lang, `For ${heads} ${heads === 1 ? "person" : "people"}, booking a stay yourself is quicker: you see the price and pay right away. A group request suits ${SMALL} people or more.`, `Kwa watu ${heads}, ni haraka zaidi kuhifadhi malazi mwenyewe: unaona bei na kulipa papo hapo. Ombi la kikundi linafaa watu ${SMALL} au zaidi.`),
      links: [stays, request], followUps: [],
    };
  }

  const parts: string[] = [];
  const known = [
    place ? place.name : null,
    heads ? t(lang, `${heads} people`, `watu ${heads}`) : null,
    dated ? rangeLabel(stay, lang) : null,
  ].filter(Boolean);
  if (known.length) parts.push(`${t(lang, "Your group stay", "Malazi ya kikundi chenu")}: ${known.join(" · ")}`);
  parts.push(t(lang,
    `${place ? `Owners in ${place.name}` : "Owners where you are going"} answer your request with their price. You compare the offers, choose one and pay a deposit to hold it.`,
    `${place ? `Wenye malazi ${place.name}` : "Wenye malazi unakokwenda"} wanajibu ombi lako kwa bei yao. Unalinganisha ofa, unachagua moja na kulipa amana kuishikilia.`));
  if (ASKS_PRICE.test(text)) parts.push(t(lang, "There is no fixed group price: it comes with each offer.", "Hakuna bei moja ya kikundi: inakuja na kila ofa."));
  if (/\b(transport|pick ?up|shuttle|usafiri)\b/.test(text)) parts.push(t(lang, "You can ask for pickup and transport in the same request.", "Unaweza kuomba kuchukuliwa na usafiri kwenye ombi hilo hilo."));

  const problem = problemText(stay, lang);
  const chips = (places: string[]) => places.map((name) => t(lang, `Group stay in ${name}`, `Malazi ya kikundi ${name}`));
  let followUps: string[] = [];
  if (problem) parts.push(problem);
  else if (!place) {
    parts.push(t(lang, "Where is your group going?", "Kikundi chenu kinakwenda wapi?"));
    followUps = chips(["Dar es Salaam", "Zanzibar", "Arusha", "Dodoma"]);
  } else if (!heads) {
    parts.push(t(lang, "How many people are you?", "Mko watu wangapi?"));
    followUps = [10, 20, 40].map((n) => t(lang, `${n} people`, `watu ${n}`));
  } else if (!dated) parts.push(t(lang, 'Which dates? For example "12 to 15 January".', 'Tarehe gani? Kwa mfano "12 hadi 15 Januari".'));
  else parts.push(region
    ? t(lang, "Open the request: your region and dates are already filled in.", "Fungua ombi: mkoa na tarehe zako tayari zimejazwa.")
    : t(lang, "Open the request: your dates are already filled in.", "Fungua ombi: tarehe zako tayari zimejazwa."));
  return { text: parts.join("\n\n"), links: [request, ...(heads && heads >= LARGE ? [] : [stays])], followUps };
}

/** The answer to a message about a group stay, or null when it is not one. */
export async function answerForGroups(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    const { found } = input;
    if (NOT_LOOKING.test(text) || text.length > 300) return null;
    if (found.entryId && !GIVES_WAY.has(found.entryId) && found.confidence === 1) return null;

    const places = await knownPlaces();
    const words = readStayWords(input.message, places, now);
    const heads = headcount(text);
    const names = subjectOf(text, words);
    if (names === "tours" || names === "transport") return null;
    const asksPrice = ASKS_PRICE.test(text);
    const adds = Boolean(words.place || words.stay.mentionsDates || heads || asksPrice);
    if (!adds) return null;

    const earlier = await earlierTalk(input.conversationId, input.messageId, places, now);
    const onPage = pageSubject(input.page) === "group";
    if (names !== "group") {
      if (earlier.tagged) return null;
      // On the group page a named hotel is still for the group, unless it is for two or three.
      if (names === "stays" && heads && heads < SMALL) return null;
      const many = heads !== null && heads >= LARGE && earlier.subject !== "tours" && earlier.subject !== "transport";
      const talking = names === "stays" || earlier.subject === "stays" || !earlier.subject ? onPage : earlier.subject === "group";
      if (!many && !talking) return null;
      // "What does a stay cost?" is about one stay, wherever it is asked.
      if (names === "stays" && !words.place && !words.stay.mentionsDates && !heads) return null;
    }

    if (names !== "group" && words.place && ASKS_ABOUT.test(text) && found.entryId?.startsWith("dest-")) {
      const chip = t(lang, `Group stay in ${words.place.name}`, `Malazi ya kikundi ${words.place.name}`);
      return { text: found.text, links: [], followUps: [chip] };
    }

    const said = !earlier.tagged && (earlier.subject === "group" || onPage || earlier.subject === "stays") && earlier.subject !== "tours" && earlier.subject !== "transport" ? earlier.said : [];
    const whole = fillIn(words, said, places, now);
    const people = heads ?? said.map((content) => headcount(plainWords(content))).find(Boolean) ?? null;
    return answer(whole, people, text, lang);
  } catch (error: any) {
    console.warn("Twiga group answer failed:", error?.message || error);
    return null;
  }
}
