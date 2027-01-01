/**
 * A home a visitor asked us to find ("Find one for me"), given to a Sales
 * Partner who knows the area. The partner gets the request itself and never who
 * asked: no name, no phone, no email. Who has it and what they answered is kept
 * in the audit log, as with the owners asked for an event, so it needs no table.
 */
import { NEAR_COLUMNS, monthlyFrom, nightlyFrom, shownAt } from "./nearPlace.js";
import { notifyUser } from "./notifications.js";
import { buildPropertySlug, pickImages } from "./publicPropertyDto.js";
import { freeStays, parseStayDates, type StayDates } from "./stayAvailability.js";
import { MONTHLY_ON_SALE_WHERE } from "./longStay/leaseBlock.js";
import { kmBetween, onMap } from "./salesEvents.js";
import { homeRequestRef, partnerRef, propertyRef, resolveAmong } from "./salesReference.js";
import { hasLine, parseSalesLines } from "./salesLines.js";
import { isContractEarning } from "./salesPartner.js";
import { matchRegionId } from "./salesRegions.js";
import { KNOWN_PLACES } from "./knownPlaces.js";
import { MESSAGE_ROLE } from "./twiga/handoff.js";
import { mailHomePartner } from "./salesHomeEmail.js";
import { HOME_REQUEST_TITLE, homeKeysIn } from "./twiga/homeRequest.js";

export const HOME_ENTITY = "HOME_REQUEST", HOME_GIVEN = "HOME_REQUEST_GIVEN", HOME_ANSWERED = "HOME_REQUEST_ANSWERED";
export const MAX_FOUND = 3;
/** Places this far from the point are worth offering. */
const REACH_KM = 30;
const DAY_MS = 86_400_000, KEEP_DAYS = 120;

export type HomeStage = "GIVEN" | "LOOKING" | "FOUND" | "NONE";
/** Where one request stands. entityId in the log is the chat message that asks. */
export type HomeTrip = { messageId: number; chatId: number; partnerId: number; givenAt: Date; ask: string | null; stage: HomeStage; at: Date; places: number[]; said: string | null };

/** Phone numbers, emails and links have no place in what a partner reads: guests and partners meet through NoLSAF. */
export const withoutContacts = (text: string) => text
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "(hidden)")
  .replace(/(https?:\/\/|www\.)\S+/gi, "(hidden)")
  .replace(/\+?\d(?:[\s().-]*\d){7,}/g, "(hidden)");

export type HomeAsk = { near: string; monthly: boolean; point: { latitude: number; longitude: number } | null; bedrooms?: number; kind: string; budget: { most: number; currency: string } | null; dates: StayDates | null; /** What the partner's card is drawn from. */ text: string };
/** The request read back from the chat. The lines are written by us, the words after them by the visitor. */
export function readAsk(content: string): HomeAsk | null {
  const [title, ...lines] = content.split("\n");
  if (title !== HOME_REQUEST_TITLE) return null;
  const of = (name: string) => lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2) ?? "";
  const point = /^(-?\d{1,2}\.\d+), (\d{1,3}\.\d+)$/.exec(of("Point"));
  const budget = /^Up to (US\$|TSh )([\d,]+) a /.exec(of("Budget")), stay = /^(\d+) nights? from (\d.*)$/.exec(of("Stay"));
  const from = stay ? Date.parse(`${stay[2]} UTC`) : NaN, iso = (at: number) => new Date(at).toISOString().slice(0, 10);
  const dates = stay && Number.isFinite(from) ? parseStayDates(iso(from), iso(from + Number(stay[1]) * DAY_MS)) : null;
  return {
    bedrooms: Number.parseInt(of("Bedrooms"), 10) || undefined, kind: of("Kind"), dates: dates === "invalid" ? null : dates,
    budget: budget ? { most: Number(budget[2].replace(/,/g, "")), currency: budget[1] === "US$" ? "USD" : "TZS" } : null,
    near: withoutContacts(of("Near")), monthly: /\bmonth/.test(of("Stay")), point: point ? { latitude: Number(point[1]), longitude: Number(point[2]) } : null,
    text: [title, ...lines.map((line) => (/^(Near|Note): /.test(line) ? withoutContacts(line) : line))].join("\n"),
  };
}

/** The last home this chat asked for. */
export async function askInChat(db: any, chatId: number): Promise<{ id: number; content: string; createdAt: Date } | null> {
  return db.chatbotMessage.findFirst({ where: { conversationId: chatId, role: MESSAGE_ROLE.USER, content: { startsWith: HOME_REQUEST_TITLE } }, orderBy: { id: "desc" }, select: { id: true, content: true, createdAt: true } });
}

const ids = (value: unknown) => (Array.isArray(value) ? value.map(Number).filter((id) => Number.isInteger(id) && id > 0) : []);
/** Who has each request now, and the last thing they answered. Oldest first in. */
export function tripsFrom(rows: Array<{ action: string; entityId: number | null; afterJson: any; createdAt: Date }>): Map<number, HomeTrip> {
  const trips = new Map<number, HomeTrip>();
  for (const { action, entityId, afterJson: was, createdAt } of rows) {
    if (!entityId || !was) continue;
    if (action === HOME_GIVEN) trips.set(entityId, { messageId: entityId, chatId: Number(was.chatId), partnerId: Number(was.partnerId), givenAt: createdAt, ask: was.ask ?? null, stage: "GIVEN", at: createdAt, places: [], said: null });
    const trip = trips.get(entityId);
    // Someone it was taken from no longer answers for it.
    if (action === HOME_ANSWERED && trip && trip.partnerId === Number(was.partnerId)) Object.assign(trip, { stage: was.stage as HomeStage, at: createdAt, places: ids(was.places), said: was.said ?? null });
  }
  return trips;
}
export async function homeTrips(db: any, messageIds?: number[], now = new Date()): Promise<Map<number, HomeTrip>> {
  if (messageIds && !messageIds.length) return new Map();
  const rows = await db.auditLog.findMany({
    where: { action: { in: [HOME_GIVEN, HOME_ANSWERED] }, entity: HOME_ENTITY, ...(messageIds ? { entityId: { in: messageIds } } : { createdAt: { gte: new Date(now.getTime() - KEEP_DAYS * DAY_MS) } }) },
    orderBy: { id: "desc" }, take: 5000, select: { action: true, entityId: true, afterJson: true, createdAt: true },
  });
  return tripsFrom(rows.reverse());
}

export type HomeChat = { id: number; userId: number | null; status: string; resolvedAt: Date | null; /** The last home they asked for. */ lastAsk?: number };
/** Our team ended it, or the visitor asked for another home since: there is nothing left to look for. */
export const homeEnded = (chat: HomeChat | undefined, trip: Pick<HomeTrip, "givenAt" | "messageId">) => !chat || (chat.lastAsk ?? 0) > trip.messageId || Boolean(chat.status === "RESOLVED" || (chat.resolvedAt && chat.resolvedAt > trip.givenAt));
export async function chatsOf(db: any, trips: HomeTrip[]): Promise<Map<number, HomeChat>> {
  if (!trips.length) return new Map();
  const ids = [...new Set(trips.map((trip) => trip.chatId))];
  const [rows, asks] = await Promise.all([
    db.chatbotConversation.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, status: true, resolvedAt: true } }),
    db.chatbotMessage.findMany({ where: { conversationId: { in: ids }, role: MESSAGE_ROLE.USER, content: { startsWith: HOME_REQUEST_TITLE } }, orderBy: { id: "asc" }, select: { id: true, conversationId: true } }),
  ]);
  const last = new Map<number, number>(asks.map((one: any) => [one.conversationId, one.id]));
  return new Map(rows.map((row: HomeChat) => [row.id, { ...row, lastAsk: last.get(row.id) }]));
}

type Place = { id: number; title: string; slug: string; km: number; area: string };
/** What the visitor asked that this place does not give. */
export type Miss = "kind" | "size" | "budget" | "dates";
export type HomePlace = Place & { image: string | null; at: [number, number] | null; price: number | null; currency: string; misses: Miss[] };
/** Approved places near the point that these partners signed. */
export async function signedNear(db: any, ask: HomeAsk, partnerIds: number[]): Promise<Array<Place & { partnerId: number; /** When they signed it. */ since: Date }>> {
  if (!ask.point || !partnerIds.length) return [];
  const { latitude, longitude } = ask.point, lat = REACH_KM / 111.2, lng = lat / Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  const rows = await db.property.findMany({
    where: { status: "APPROVED", latitude: { gte: latitude - lat, lte: latitude + lat }, longitude: { gte: longitude - lng, lte: longitude + lng }, ...(ask.monthly ? { AND: [MONTHLY_ON_SALE_WHERE] } : { rentalMode: "NIGHTLY" }) },
    select: { id: true, title: true, nrmsBookingKey: true, latitude: true, longitude: true, ward: true, district: true, regionName: true }, take: 1000,
  });
  const near = rows.map((row: any) => ({ row, km: kmBetween(ask.point!, { latitude: Number(row.latitude), longitude: Number(row.longitude) }) })).filter(({ km }: any) => km <= REACH_KM);
  if (!near.length) return [];
  const signed = await db.propertySalesAttribution.findMany({ where: { propertyId: { in: near.map(({ row }: any) => row.id) }, salesPartnerId: { in: partnerIds }, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true, salesPartnerId: true, createdAt: true } });
  const by = new Map<number, any>(signed.map((one: any) => [one.propertyId, one]));
  return near.filter(({ row }: any) => by.has(row.id)).sort((a: any, b: any) => a.km - b.km).map(({ row, km }: any) => ({ partnerId: by.get(row.id).salesPartnerId, since: by.get(row.id).createdAt, ...placeOf(row, km) }));
}
const placeOf = (row: any, km: number): Place => ({
  id: row.id, title: String(row.title || "Stay"), slug: buildPropertySlug(String(row.title || ""), String(row.nrmsBookingKey || "")), km: Math.round(km * 10) / 10,
  area: [...new Set([row.ward, row.district || row.regionName].filter(Boolean))].join(", "),
});
const KINDS: Record<string, RegExp> = { Apartment: /apart|condo|flat|studio/i, House: /^(?!.*guest).*(house|villa|bungalow|cottage|home)/i, "Hotel or guest house": /hotel|guest|lodge|hostel|motel|inn|resort|breakfast/i };
/** Places as the visitor would see them, best fit first: the picture, what they pay, and what of the request is missing. */
export async function placesFor(db: any, placeIds: number[], ask: HomeAsk): Promise<HomePlace[]> {
  if (!placeIds.length) return [];
  const [rows, settings] = await Promise.all([db.property.findMany({ where: { id: { in: placeIds }, status: "APPROVED" }, select: NEAR_COLUMNS }), db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } })]);
  const free = !ask.monthly && ask.dates && rows.length ? await freeStays(rows, ask.dates) : null, commission = Number(settings?.commissionPercent ?? 0);
  return rows.map((row: any): HomePlace => {
    const from = (bedrooms?: number) => (ask.monthly ? monthlyFrom(row, bedrooms) : nightlyFrom(row, bedrooms, commission));
    // Private homes are measured from the shifted point guests see, as everywhere before a booking.
    const shown = row.latitude == null || row.longitude == null ? null : shownAt(row).at, right = from(ask.bedrooms), price = right ?? from();
    const currency = String((ask.monthly ? row.longStayListing?.currency : row.currency) || "TZS");
    const misses: Miss[] = [];
    if (free && !free.has(row.id)) misses.push("dates");
    if (ask.kind && KINDS[ask.kind] && !KINDS[ask.kind].test(String(row.type ?? ""))) misses.push("kind");
    if (ask.bedrooms && right == null) misses.push("size");
    if (ask.budget && price != null && currency === ask.budget.currency && price > ask.budget.most) misses.push("budget");
    return { ...placeOf(row, shown && ask.point ? kmBetween(ask.point, shown) : 0), image: pickImages({ images: row.images, photos: row.photos, limit: 1 })[0] ?? null, at: shown ? onMap(shown) : null, price, currency, misses };
  }).sort((a: HomePlace, b: HomePlace) => a.misses.length - b.misses.length || a.km - b.km);
}
/** This partner's own places near it, ready to offer. */
export const partnerPlaces = async (db: any, ask: HomeAsk, partnerId: number) => placesFor(db, (await signedNear(db, ask, [partnerId])).slice(0, 40).map(({ id }) => id), ask);

export type SentHomes = { chatId: number; at: Date; places: Array<{ id: number; title: string }> };
/** Our replies that carry places of ours, oldest first. */
export async function homesSent(db: any, chatIds: number[]): Promise<SentHomes[]> {
  if (!chatIds.length) return [];
  const replies: Array<{ conversationId: number; content: string; createdAt: Date }> = await db.chatbotMessage.findMany({ where: { conversationId: { in: [...new Set(chatIds)] }, role: MESSAGE_ROLE.AGENT, OR: [{ content: { contains: "](property:" } }, { content: { contains: "/public/properties/" } }] }, orderBy: { id: "asc" }, select: { conversationId: true, content: true, createdAt: true } });
  const keys = [...new Set(replies.flatMap(({ content }) => homeKeysIn(content)))];
  if (!keys.length) return [];
  const rows = await db.property.findMany({ where: { nrmsBookingKey: { in: keys } }, select: { id: true, title: true, nrmsBookingKey: true } }), by = new Map<string, any>(rows.map((row: any) => [row.nrmsBookingKey, row]));
  return replies.flatMap(({ conversationId, content, createdAt }) => {
    const places = homeKeysIn(content).flatMap((key) => { const row = by.get(key); return row ? [{ id: row.id, title: String(row.title || "Stay") }] : []; });
    return places.length ? [{ chatId: conversationId, at: createdAt, places }] : [];
  });
}
/** Which of these answers our team has passed on: a reply after the partner had it that links one of their places. */
function sharedAt(sent: SentHomes[], trips: HomeTrip[]): Map<number, Date> {
  return new Map(trips.filter(({ stage }) => stage === "FOUND").flatMap((trip) => {
    const reply = sent.find(({ chatId, at, places }) => chatId === trip.chatId && at > trip.givenAt && places.some(({ id }) => trip.places.includes(id)));
    return reply ? [[trip.messageId, reply.at] as const] : [];
  }));
}
export type HomeBooked = { at: Date; id: number; title: string };
/** Whoever booked a place we sent them, after we sent it, and paid for it. A cancelled stay does not count. */
export async function homesBooked(db: any, sent: SentHomes[], asks: Array<{ messageId: number; chatId: number; userId: number | null; /** Homes sent before this answered something else. */ since: Date }>): Promise<Map<number, HomeBooked>> {
  const out = new Map<number, HomeBooked>(), able = asks.filter(({ userId, chatId }) => userId && sent.some((one) => one.chatId === chatId));
  if (!able.length) return out;
  const people = [...new Set(able.map(({ userId }) => userId))], places = [...new Set(sent.flatMap((one) => one.places.map(({ id }) => id)))], from = { gte: sent.reduce((least, { at }) => (at < least ? at : least), sent[0].at) };
  const [nights, months] = await Promise.all([
    db.booking.findMany({ where: { userId: { in: people }, propertyId: { in: places }, createdAt: from, status: { in: ["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN", "CHECKED_OUT"] } }, select: { userId: true, propertyId: true, createdAt: true } }),
    db.tenancy.findMany({ where: { tenantId: { in: people }, propertyId: { in: places }, createdAt: from, paidAt: { not: null }, status: { not: "CANCELLED" } }, select: { tenantId: true, propertyId: true, createdAt: true } }),
  ]);
  const taken = [...nights, ...months.map((one: any) => ({ ...one, userId: one.tenantId }))].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const ask of able) for (const { userId, propertyId, createdAt } of taken) {
    if (userId !== ask.userId || out.has(ask.messageId)) continue;
    const place = sent.find((one) => one.chatId === ask.chatId && one.at > ask.since && one.at < createdAt && one.places.some(({ id }) => id === propertyId))?.places.find(({ id }) => id === propertyId);
    if (place) out.set(ask.messageId, { at: createdAt, ...place });
  }
  return out;
}
/** The same for searches a partner has. A home they asked for later is another search. */
async function tripsBooked(db: any, sent: SentHomes[], trips: HomeTrip[], chats: Map<number, HomeChat>) {
  return homesBooked(db, sent, trips.flatMap((trip) => { const chat = chats.get(trip.chatId); return chat && (chat.lastAsk ?? 0) <= trip.messageId ? [{ messageId: trip.messageId, chatId: trip.chatId, userId: chat.userId, since: trip.givenAt }] : []; }));
}

const openLink = (messageId: number) => `/sales/home-requests?open=${homeRequestRef(messageId)}`;
/** After our team's reply or when they end the chat, the partner hears how it went. Never fails what the team did. */
export async function tellHomePartner(db: any, chatId: number, what: "shared" | "ended"): Promise<void> {
  try {
    const asked = await askInChat(db, chatId), ask = asked && readAsk(asked.content), trip = asked && ask ? (await homeTrips(db, [asked.id])).get(asked.id) : null;
    if (!asked || !ask || !trip) return;
    if (what === "shared" ? !sharedAt(await homesSent(db, [chatId]), [trip]).size : trip.stage !== "GIVEN" && trip.stage !== "LOOKING") return;
    const kind = what === "shared" ? "sales_home_shared" : "sales_home_request_ended", homeKey = `${asked.id}:${trip.partnerId}`;
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: trip.partnerId }, select: { userId: true } });
    if (!partner || await toldOf(db, partner.userId, kind, homeKey)) return;
    await notifyUser(partner.userId, kind, { place: ask.near, homeKey, actionPath: openLink(asked.id) });
  } catch (error: any) { console.warn("[home-request] the partner was not told:", error?.message); }
}
/** The notification itself remembers that it was said. A null user is the team. */
export async function toldOf(db: any, userId: number | null, kind: string, homeKey: string): Promise<boolean> {
  return Boolean(await db.notification.findFirst({ where: { userId, AND: [{ meta: { path: "$.notificationKind", equals: kind } }, { meta: { path: "$.homeKey", equals: homeKey } }] }, select: { id: true } }));
}

const REMIND_AFTER = DAY_MS, QUIET_AFTER = 3 * DAY_MS, QUIET_UNTIL = 6 * DAY_MS;
/**
 * Keeps a search moving, in the daytime (EAT): a partner who has not opened it is
 * reminded after a day, our team hears after three quiet days, and a partner is
 * told when a place they signed for it can be offered, and when the visitor books
 * the one they found.
 */
export async function chaseHomes(db: any, tellAdmins: (kind: string, data: any) => Promise<unknown>, now = new Date()): Promise<number> {
  const hour = (now.getUTCHours() + 3) % 24;
  if (hour < 8 || hour > 18) return 0;
  const trips = [...(await homeTrips(db, undefined, now)).values()];
  if (!trips.length) return 0;
  const chats = await chatsOf(db, trips), booked = await tripsBooked(db, await homesSent(db, trips.map(({ chatId }) => chatId)), trips, chats);
  const open = trips.filter((trip) => (trip.stage !== "FOUND" && !booked.has(trip.messageId) && !homeEnded(chats.get(trip.chatId), trip)) || trip.places.includes(booked.get(trip.messageId)?.id ?? 0));
  if (!open.length) return 0;
  const [messages, partners] = await Promise.all([
    db.chatbotMessage.findMany({ where: { id: { in: open.map(({ messageId }) => messageId) } }, select: { id: true, content: true } }),
    db.salesPartnerProfile.findMany({ where: { id: { in: open.map(({ partnerId }) => partnerId) } }, select: { id: true, userId: true, user: { select: { name: true, fullName: true } } } }),
  ]);
  let told = 0;
  for (const trip of open) {
    const ask = readAsk(messages.find((one: any) => one.id === trip.messageId)?.content ?? ""), partner = partners.find((one: any) => one.id === trip.partnerId), age = now.getTime() - trip.at.getTime();
    if (!ask || !partner) continue;
    const say = async (kind: string, homeKey: string, go: () => Promise<unknown>, userId: number | null = partner.userId) => { if (await toldOf(db, userId, kind, homeKey)) return; await go(); told++; };
    const key = `${trip.messageId}:${trip.partnerId}`, about = { place: ask.near, homeKey: key }, actionPath = openLink(trip.messageId), won = booked.get(trip.messageId);
    const tell = async (kind: string, more: object, mail: { title: string; body: string }) => { await notifyUser(partner.userId, kind, { ...about, ...more, actionPath }); await mailHomePartner(db, partner.userId, { ...mail, path: actionPath }); };
    if (won) { await say("sales_home_booked", key, () => tell("sales_home_booked", { title: won.title }, { title: `${won.title} was booked`, body: `The visitor who needed a home near ${ask.near} booked ${won.title}, the place you offered. Thank you for finding it.` })); continue; }
    if (trip.stage === "GIVEN" && age >= REMIND_AFTER && age < QUIET_AFTER) await say("sales_home_reminder", key, () => tell("sales_home_reminder", {}, { title: `Still waiting: a home near ${ask.near}`, body: "NoLSAF gave you this request yesterday and a visitor is waiting. Offer a place, or say that there is nothing there." }));
    if (trip.stage !== "NONE" && age >= QUIET_AFTER && age < QUIET_UNTIL) await say("sales_home_quiet", key, () => tellAdmins("sales_home_quiet", { ...about, name: nameOf(partner), href: `/admin/agents/ai?conversation=${trip.chatId}` }), null);
    const fresh = (await signedNear(db, ask, [trip.partnerId])).filter(({ since }) => since > trip.givenAt).slice(0, 3);
    for (const place of fresh) await say("sales_home_place_live", `${key}:${place.id}`, () => tell("sales_home_place_live", { title: place.title, homeKey: `${key}:${place.id}` }, { title: `${place.title} can be offered now`, body: `It is live on NoLSAF, and a visitor still needs a home near ${ask.near}. Open the request to send it.` }));
  }
  return told;
}

export type HomePartner = { ref: string; name: string; region: string | null; /** Works in the region of the request. */ near: boolean; /** Leads that region. */ leads: boolean; /** Places they signed close to it. */ places: number; /** Requests still in their hands. */ busy: number };
const best = (a: HomePartner, b: HomePartner) => Number(b.places > 0) - Number(a.places > 0) || Number(b.near) - Number(a.near) || a.busy - b.busy || b.places - a.places || a.name.localeCompare(b.name);

async function ablePartners(db: any, ask: HomeAsk, now: Date) {
  const rows = await db.salesPartnerProfile.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, userId: true, regionId: true, salesLines: true, user: { select: { name: true, fullName: true, suspendedAt: true, isDisabled: true } }, contracts: { orderBy: { startsAt: "desc" }, take: 5, select: { status: true, startsAt: true, expiresAt: true } } },
  });
  return rows.filter((p: any) => !p.user?.suspendedAt && !p.user?.isDisabled && p.contracts.some((c: any) => isContractEarning(c, now)) && hasLine(parseSalesLines(p.salesLines), ask.monthly ? "LONG_STAY" : "STAYS"));
}
const nameOf = (p: any) => p.user?.fullName || p.user?.name || "Sales partner";

/** Who could go, best first: they have a place close by, then they work in the region, then whoever is least busy. */
export async function homePartners(db: any, ask: HomeAsk, now = new Date()): Promise<HomePartner[]> {
  const able = await ablePartners(db, ask, now);
  if (!able.length) return [];
  const [regions, trips, near] = await Promise.all([
    db.salesRegion.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, areas: true, leadPartnerId: true } }),
    homeTrips(db, undefined, now), signedNear(db, ask, able.map((p: any) => p.id)),
  ]);
  const held = [...trips.values()].filter(({ stage }) => stage === "GIVEN" || stage === "LOOKING"), chats = await chatsOf(db, held), regionId = matchRegionId(ask.near, regions);
  return able.map((p: any): HomePartner => ({
    ref: partnerRef(p.id), name: nameOf(p), region: regions.find((r: any) => r.id === p.regionId)?.name ?? null, near: regionId != null && p.regionId === regionId,
    leads: regions.some((r: any) => r.id === regionId && r.leadPartnerId === p.id),
    places: near.filter((one) => one.partnerId === p.id).length, busy: held.filter((trip) => trip.partnerId === p.id && !homeEnded(chats.get(trip.chatId), trip)).length,
  })).sort(best);
}
/** The partner behind a reference, among those who may take this request. */
export async function chosenPartner(db: any, ref: string, ask: HomeAsk, now = new Date()): Promise<{ id: number; userId: number; name: string } | null> {
  const able = await ablePartners(db, ask, now), id = resolveAmong("sales-partner", ref, able.map((p: any) => p.id)), found = able.find((p: any) => p.id === id);
  return found ? { id: found.id, userId: found.userId, name: nameOf(found) } : null;
}

/** Beside the chat on the team's desk: who has it, and what they found. */
export async function homeOnDesk(db: any, chatId: number) {
  const asked = await askInChat(db, chatId), ask = asked && readAsk(asked.content);
  if (!asked || !ask) return null;
  const trip = (await homeTrips(db, [asked.id])).get(asked.id);
  const chat = await db.chatbotConversation.findUnique({ where: { id: chatId }, select: { userId: true } }), won = (await homesBooked(db, await homesSent(db, [chatId]), [{ messageId: asked.id, chatId, userId: chat?.userId ?? null, since: asked.createdAt }])).get(asked.id);
  const booked = won ? { title: won.title, at: won.at } : null;
  if (!trip) return { trip: null, booked };
  const [partner, places] = await Promise.all([db.salesPartnerProfile.findUnique({ where: { id: trip.partnerId }, select: { user: { select: { name: true, fullName: true } } } }), placesFor(db, trip.places, ask)]);
  return { booked, trip: { name: nameOf(partner ?? {}), givenAt: trip.givenAt, stage: trip.stage, at: trip.at, said: trip.said, places: places.map(({ id: _id, ...place }) => place) } };
}

/** The partner's own requests, newest first; an ended one stays a while. */
export async function partnerHomes(db: any, partnerId: number, now = new Date()) {
  const mine = [...(await homeTrips(db, undefined, now)).values()].filter((trip) => trip.partnerId === partnerId).sort((a, b) => b.givenAt.getTime() - a.givenAt.getTime()).slice(0, 60);
  if (!mine.length) return [];
  const [chats, sent, messages] = await Promise.all([chatsOf(db, mine), homesSent(db, mine.map(({ chatId }) => chatId)), db.chatbotMessage.findMany({ where: { id: { in: mine.map((trip) => trip.messageId) } }, select: { id: true, content: true } })]);
  const shared = sharedAt(sent, mine), booked = await tripsBooked(db, sent, mine, chats);
  const said = new Map<number, string>(messages.map((one: any) => [one.id, one.content]));
  return mine.flatMap((trip) => {
    const ask = readAsk(said.get(trip.messageId) ?? "");
    return ask ? [{ trip, ask, ended: booked.has(trip.messageId) || homeEnded(chats.get(trip.chatId), trip), sharedAt: shared.get(trip.messageId) ?? null, bookedAt: trip.places.includes(booked.get(trip.messageId)?.id ?? 0) ? booked.get(trip.messageId)!.at : null }] : [];
  }).sort((a, b) => Number(a.ended) - Number(b.ended));
}
export type PartnerHome = Awaited<ReturnType<typeof partnerHomes>>[number];
/** When the partner should be heard from: the first answer within a day, then a word every three days, and never after the visitor arrives. */
export function replyBy(trip: Pick<HomeTrip, "stage" | "at">, ask: Pick<HomeAsk, "text">): Date | null {
  if (trip.stage !== "GIVEN" && trip.stage !== "LOOKING") return null;
  const due = trip.at.getTime() + (trip.stage === "GIVEN" ? REMIND_AFTER : QUIET_AFTER), from = Date.parse(`${/^Stay: .* from (\d.*)$/m.exec(ask.text)?.[1] ?? ""} UTC`);
  // The day starts three hours earlier in Tanzania. One that has begun already sets no earlier hour.
  const arrival = from - 3 * 3_600_000;
  return new Date(arrival > trip.at.getTime() ? Math.min(due, arrival) : due);
}
/** The place people know that is nearest to a point touched on the map. */
export function knownNear(point: HomeAsk["point"]): { name: string; area: string; km: number } | null {
  if (!point) return null;
  const [first] = KNOWN_PLACES.map(({ name, area, at }) => ({ name, area, km: Math.round(kmBetween(point, { latitude: at[1], longitude: at[0] }) * 10) / 10 })).sort((a, b) => a.km - b.km);
  return first.km <= 60 ? first : null;
}
export const homeView = ({ trip, ask, ended, sharedAt, bookedAt }: PartnerHome) => ({ ref: homeRequestRef(trip.messageId), text: ask.text, monthly: ask.monthly, givenAt: trip.givenAt, note: trip.ask, stage: trip.stage, at: trip.at, said: trip.said, ended, sharedAt, bookedAt, replyBy: ended ? null : replyBy(trip, ask), close: knownNear(ask.point) });
export const findHome = (homes: PartnerHome[], ref: unknown) => { const id = resolveAmong("home-request", ref, homes.map(({ trip }) => trip.messageId)); return homes.find(({ trip }) => trip.messageId === id) ?? null; };
export const nearView = (near: HomePlace[], chosen: number[]) => near.map(({ id, ...place }) => ({ ref: propertyRef(id), ...place, offered: chosen.includes(id) }));
