/**
 * "Find one for me": a visitor who found nothing near the place they are coming
 * for tells us what they need. It is kept as one message of their own chat, in
 * lines a person reads and both consoles draw as a card, so the team answers
 * them in the same place they asked. The words are written here, never by the browser.
 */
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { proEmail } from "../emailBase.js";
import { sendMail } from "../mailer.js";
import { publishUserNotification } from "../notifications.js";
import { esc, escLines, para, signOff } from "../proEmailParts.js";
import { buildPropertySlug } from "../publicPropertyDto.js";
import { sanitizeText } from "../sanitize.js";
import { pointInCountry } from "../salesEventPlaces.js";
import { HANDOFF_REASON } from "./handoff.js";
import { formatMention, resolveMentions } from "./mentions.js";

/** The first line of the message, which the web looks for to draw the card. */
export const HOME_REQUEST_TITLE = "Find a home for me";
export const MAX_MONTHS = 24, MAX_NIGHTS = 60;
const DAY_MS = 86_400_000;

/** A place of ours linked in a reply: only this answers a home request, never a greeting. The key ends the slug. */
const HOME_LINK = /(?:\]\(property:|\/public\/properties\/)([\w-]+)/g;
export const homeKeysIn = (text: string): string[] => [...new Set([...text.matchAll(HOME_LINK)].map(([, slug]) => slug.slice(slug.lastIndexOf("-") + 1)))];

/** A pasted address of a live place becomes the link the visitor can press. */
export async function linkPastedHomes(text: string): Promise<string> {
  const pasted = /(?:https?:\/\/[\w.:-]+)?\/public\/properties\/([\w-]+)(?:[/?#][\w\-./?=&%#]*[\w/=])?/g, keys = [...text.matchAll(pasted)].flatMap(([url]) => homeKeysIn(url));
  if (!keys.length) return text;
  const rows = await prisma.property.findMany({ where: { nrmsBookingKey: { in: keys }, status: "APPROVED" }, select: { id: true, title: true, nrmsBookingKey: true } });
  return text.replace(pasted, (url) => { const row = rows.find(({ nrmsBookingKey }) => homeKeysIn(url).includes(nrmsBookingKey)); return row ? formatMention({ kind: "property", id: row.id, key: row.nrmsBookingKey, label: row.title, slug: buildPropertySlug(row.title, row.nrmsBookingKey) }) : url; });
}

/** One line of plain text: nothing written here can pass for another line. */
const line = (max: number) => z.string().max(max).transform((text) => sanitizeText(text).replace(/\s+/g, " ").trim());
const todayEat = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((text) => {
  const at = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === text && text >= todayEat() && at < Date.now() + 730 * DAY_MS;
});

export const homeRequestSchema = z.object({
  place: line(120).refine((text) => text.length > 1),
  area: line(120).nullish(),
  lat: z.number().nullish(),
  lng: z.number().nullish(),
  per: z.enum(["night", "month"]),
  kind: z.enum(["APARTMENT", "HOUSE", "HOTEL"]).nullish(),
  bedrooms: z.enum(["1", "2", "3"]).nullish(),
  furnishing: z.enum(["FURNISHED", "SEMI", "UNFURNISHED"]).nullish(),
  from: day.nullish(),
  length: z.number().int().min(1).max(MAX_NIGHTS),
  budget: z.number().int().positive().max(1_000_000_000).nullish(),
  currency: z.enum(["TZS", "USD"]).default("TZS"),
  note: line(500).nullish(),
  language: z.enum(["en", "sw", "es", "fr", "pt", "ar", "zh"]).default("en"),
}).strict()
  .refine((ask) => ask.per === "night" || ask.length <= MAX_MONTHS)
  .refine((ask) => (ask.lat == null) === (ask.lng == null) && (ask.lat == null || pointInCountry("TZ", ask.lat, ask.lng as number)));
export type HomeRequest = z.infer<typeof homeRequestSchema>;

const KIND = { APARTMENT: "Apartment", HOUSE: "House", HOTEL: "Hotel or guest house" };
const FURNISHING = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" };
const longDay = (text: string) => new Date(`${text}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** The request as it stands in the chat. */
export function homeRequestText(ask: HomeRequest): string {
  const month = ask.per === "month";
  const rows: Array<[string, string | null | undefined]> = [
    ["Near", [ask.place, ask.area].filter(Boolean).join(", ")],
    ["Kind", ask.kind && KIND[ask.kind]],
    ["Bedrooms", ask.bedrooms === "3" ? "3 or more" : ask.bedrooms],
    ["Stay", `${ask.length} ${month ? "month" : "night"}${ask.length === 1 ? "" : "s"}${ask.from ? ` from ${longDay(ask.from)}` : ", date not decided"}`],
    ["Furniture", month && ask.furnishing ? FURNISHING[ask.furnishing] : null],
    ["Budget", ask.budget ? `Up to ${ask.currency === "USD" ? "US$" : "TSh "}${ask.budget.toLocaleString("en-US")} a ${ask.per}` : null],
    ["Point", ask.lat == null || ask.lng == null ? null : `${ask.lat.toFixed(5)}, ${ask.lng.toFixed(5)}`],
    ["Note", ask.note],
  ];
  return [HOME_REQUEST_TITLE, ...rows.flatMap(([name, value]) => (value ? [`${name}: ${value}`] : []))].join("\n");
}

/** What Twiga says once the team has it. No time and no home is promised. */
export function homeRequestTakenFor(language: string, firstName?: string | null): string {
  const name = firstName ? ` ${firstName}` : "";
  return language === "sw"
    ? `Safi sana${name}, limefika! Timu yetu ina ombi lako na NoLSAF sasa inalifanyia kazi. Watakujibu hapa hapa, na tutakujulisha watakapojibu. Wakati unasubiri, unaweza kuendelea kuniuliza chochote.`
    : `Wonderful${name}, it is done! Our team has your request and NoLSAF is now working on it. They answer right here, and we let you know when they do. While you wait, you can still ask me anything.`;
}
const KIND_SAID = { APARTMENT: "apartment", HOUSE: "house", HOTEL: "hotel room" };
/**
 * Said to a visitor without an account. The request is kept in their chat and
 * reaches nobody until they have one: the team must know who to answer.
 */
export function homeRequestSignInFor(ask: HomeRequest): string {
  if (ask.language === "sw") return [
    `Karibu sana! Sehemu ya kukaa karibu na ${ask.place} ni chaguo zuri! Nimelihifadhi ombi lako hapa hapa.`,
    "Fungua akaunti yako ya bure, ili timu yetu ijue wa kumwandikia. Ukishaingia tu, nitalituma mwenyewe. Hutajaza chochote mara mbili.",
  ].join("\n\n");
  const rooms = ask.bedrooms && `with ${ask.bedrooms === "3" ? "3 or more bedrooms" : ask.bedrooms === "1" ? "1 bedroom" : `${ask.bedrooms} bedrooms`}`;
  const home = [ask.per === "month" && ask.furnishing && FURNISHING[ask.furnishing].toLowerCase(), ask.kind ? KIND_SAID[ask.kind] : ask.per === "month" ? "home" : "place to stay", rooms].filter(Boolean).join(" ");
  return [
    `Karibu! ${/^[au]/.test(home) ? "An" : "A"} ${home} near ${ask.place} sounds lovely! I am keeping your request safe right here.`,
    "Create your free account, so our team knows who to write to. The moment you are in, I send it myself. You will not fill in anything twice.",
  ].join("\n\n");
}

const QUIET_MS = 12 * 3_600_000, READING_MS = 2 * 60_000, SAME_HOMES_MS = 10 * 60_000;

/**
 * A home can take days to find, long after the visitor closed the page, so the
 * answer to a home request also goes to their inbox and email. A home we found
 * always goes, once for those sent together. Any other word goes once in twelve
 * hours at most, and not while they read the chat. Never fails the reply.
 */
export async function tellHomeAnswer(conversationId: number, reply: string): Promise<void> {
  try {
    const chat = await prisma.chatbotConversation.findUnique({
      where: { id: conversationId },
      select: { userId: true, handoffReason: true, visitorLastReadAt: true, user: { select: { email: true, fullName: true, name: true } } },
    });
    if (!chat?.userId) return;
    const found = homeKeysIn(reply).length > 0;
    // The mark is gone once they went back to Twiga, but a home we send still answers what they asked.
    if (chat.handoffReason !== HANDOFF_REASON.HOME_REQUEST && !(found && await prisma.chatbotMessage.findFirst({ where: { conversationId, role: "user", content: { startsWith: HOME_REQUEST_TITLE } }, select: { id: true } }))) return;
    if (!found && chat.visitorLastReadAt && Date.now() - chat.visitorLastReadAt.getTime() < READING_MS) return;
    const told = await prisma.notification.findMany({ where: { userId: chat.userId, type: "home_request", createdAt: { gte: new Date(Date.now() - (found ? SAME_HOMES_MS : QUIET_MS)) } }, orderBy: { id: "desc" }, take: 20, select: { meta: true } });
    if (found ? told.some(({ meta }) => (meta as { found?: boolean } | null)?.found) : told.length) return;
    const title = found ? "We found a home for you" : "We answered your home request";
    const link = "/public/properties?twiga=open";
    const note = await prisma.notification.create({ data: {
      userId: chat.userId, unread: true, type: "home_request",
      title, body: found ? "Our team sent you a home near the place you asked for. Open the chat to see it." : "Our team wrote to you about the home you asked us to find. Open the chat to read it.",
      meta: { kind: "home_request_answer", link, found },
    } });
    publishUserNotification(note, "home_request_answer");
    const email = chat.user?.email;
    if (!email) return;
    const { plain } = await resolveMentions(reply), firstName = String(chat.user?.fullName || chat.user?.name || "").trim().split(/\s+/)[0];
    const web = (process.env.WEB_ORIGIN || "https://www.nolsaf.com").replace(/\/+$/, "");
    await sendMail(email, title, proEmail(title, [
      para(`Hello${firstName ? ` ${esc(firstName)}` : ""},`),
      para(found ? "We found this for the home you asked for:" : "Our team wrote to you about the home you asked us to find:"),
      para(escLines(plain.slice(0, 1500))),
      para(`<a href="${web}${link}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#02665e;color:#ffffff;text-decoration:none;font-weight:bold;">Open the chat</a>`),
      signOff(),
    ].join("")));
  } catch (error) {
    console.warn("[home-request] the visitor was not told of the answer:", (error as Error)?.message);
  }
}
