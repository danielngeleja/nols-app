/**
 * Every home visitors asked us to find, for the team: where each search stands,
 * who has it, and the areas where people ask for homes we do not have. Read from
 * the chats and the audit log, so it keeps nothing of its own.
 */
import { MONTHLY_ON_SALE_WHERE } from "./longStay/leaseBlock.js";
import { kmBetween, onMap } from "./salesEvents.js";
import { homeEnded, homeTrips, homesBooked, homesSent, readAsk, toldOf, type HomeAsk, type HomeChat, type HomeTrip } from "./salesHomeRequests.js";
import { matchRegionId } from "./salesRegions.js";
import { partnerLabels } from "./salesVisitRequests.js";
import { MESSAGE_ROLE } from "./twiga/handoff.js";
import { HOME_REQUEST_TITLE } from "./twiga/homeRequest.js";

/** The areas count what was asked in this many days. */
export const DEMAND_DAYS = 90;
/** Requests this close are one area, and a place this close serves it. */
export const AREA_KM = 10;
const DAY_MS = 86_400_000, MAX_ASKS = 1000, MAX_AREAS = 20, MAX_ENDED = 50;

/** NEW nobody looks yet, LOOKING a partner has it, TELL the visitor waits for our word, TOLD they have a home from us, BOOKED they took it. */
export type DemandStage = "NEW" | "LOOKING" | "TELL" | "TOLD" | "BOOKED" | "ENDED";
const DONE: DemandStage[] = ["BOOKED", "ENDED"];
export function demandStage({ askedAt, trip, ended, booked = false, homeAt, repliedAt, wroteAt }: { askedAt: Date; trip: Pick<HomeTrip, "stage" | "at"> | null; ended: boolean; booked?: boolean; /** When we last sent them a home. A reply without one leaves them waiting. */ homeAt: Date | null; /** Our last reply. */ repliedAt: Date | null; /** Their last message. */ wroteAt: Date | null }): DemandStage {
  if (booked) return "BOOKED";
  if (ended) return "ENDED";
  if (trip && (trip.stage === "GIVEN" || trip.stage === "LOOKING")) return "LOOKING";
  if (!homeAt || homeAt < (trip?.at ?? askedAt)) return trip ? "TELL" : "NEW";
  return wroteAt && wroteAt > (repliedAt && repliedAt > homeAt ? repliedAt : homeAt) ? "TELL" : "TOLD";
}

type Asked = { userId: number; ask: HomeAsk; open: boolean };
type Spot = { latitude: number; longitude: number; monthly: boolean; nightly: boolean };
export type DemandArea = { key: string; name: string; around: string; at: [number, number] | null; /** People, not messages. */ people: number; open: number; /** Places of ours that sell the kind of stay they asked for. */ places: number | null };
/** Requests gathered by where they are for. The busiest spot gives the area its name. */
export function gatherAreas(all: Asked[], spots: Spot[]): { areas: DemandArea[]; of: Map<Asked, string> } {
  const groups: Array<{ middle: HomeAsk["point"]; all: Asked[] }> = [], word = (ask: HomeAsk) => ask.near.trim().toLowerCase();
  for (const one of all) {
    const { point } = one.ask;
    const group = groups.find(({ middle, all: [first] }) => (point && middle ? kmBetween(point, middle) <= AREA_KM : !point && !middle && word(first.ask) === word(one.ask)));
    if (group) group.all.push(one); else groups.push({ middle: point, all: [one] });
  }
  const of = new Map<Asked, string>();
  const areas = groups.map(({ middle, all: asks }) => {
    const names = new Map<string, number>();
    for (const { ask } of asks) names.set(ask.near, (names.get(ask.near) ?? 0) + 1);
    const [name = "", ...rest] = [...names].sort((a, b) => b[1] - a[1])[0][0].split(", "), monthly = asks.some(({ ask }) => ask.monthly), nightly = asks.some(({ ask }) => !ask.monthly);
    const key = middle ? `${middle.latitude.toFixed(3)},${middle.longitude.toFixed(3)}` : word(asks[0].ask);
    for (const one of asks) of.set(one, key);
    return {
      key, name, around: rest.join(", "), at: middle ? onMap(middle) : null, people: new Set(asks.map(({ userId }) => userId)).size, open: asks.filter(({ open }) => open).length,
      places: middle ? spots.filter((spot) => ((monthly && spot.monthly) || (nightly && spot.nightly)) && kmBetween(middle, spot) <= AREA_KM).length : null,
    };
  });
  // The widest gap between people and places first.
  return { areas: areas.sort((a, b) => b.people - (b.places ?? 0) - (a.people - (a.places ?? 0)) || b.people - a.people || a.name.localeCompare(b.name)), of };
}

/** Every request of the last days with where it stands, newest first. */
async function askedHomes(db: any, now: Date) {
  const messages: Array<{ id: number; conversationId: number; content: string; createdAt: Date }> = await db.chatbotMessage.findMany({
    where: { role: MESSAGE_ROLE.USER, createdAt: { gte: new Date(now.getTime() - DEMAND_DAYS * DAY_MS) }, content: { startsWith: HOME_REQUEST_TITLE } },
    orderBy: { id: "desc" }, take: MAX_ASKS, select: { id: true, conversationId: true, content: true, createdAt: true },
  });
  const chatIds = [...new Set(messages.map((one) => one.conversationId))];
  if (!chatIds.length) return [];
  const [chats, last, trips, sent] = await Promise.all([
    db.chatbotConversation.findMany({ where: { id: { in: chatIds } }, select: { id: true, userId: true, status: true, resolvedAt: true, assignedToId: true, user: { select: { name: true, fullName: true } } } }),
    db.chatbotMessage.groupBy({ by: ["conversationId", "role"], where: { conversationId: { in: chatIds }, role: { in: [MESSAGE_ROLE.USER, MESSAGE_ROLE.AGENT] } }, _max: { createdAt: true } }),
    homeTrips(db, messages.map(({ id }) => id)), homesSent(db, chatIds),
  ]);
  const chatOf = new Map<number, HomeChat & { assignedToId: number | null; user: any }>(chats.map((chat: any) => [chat.id, chat]));
  const newest = new Map<number, number>();
  for (const { id, conversationId } of messages) newest.set(conversationId, Math.max(id, newest.get(conversationId) ?? 0));
  const lastOf = (chatId: number, role: string): Date | null => last.find((one: any) => one.conversationId === chatId && one.role === role)?._max.createdAt ?? null;

  const booked = await homesBooked(db, sent, messages.filter(({ id, conversationId }) => newest.get(conversationId) === id).map(({ id, conversationId, createdAt }) => ({ messageId: id, chatId: conversationId, userId: chatOf.get(conversationId)?.userId ?? null, since: createdAt })));
  return messages.flatMap((message) => {
    const chat = chatOf.get(message.conversationId), ask = readAsk(message.content);
    // Without an account it has not reached us yet: Twiga keeps it until they join.
    if (!chat?.userId || !ask) return [];
    const trip = trips.get(message.id) ?? null, given = { messageId: message.id, givenAt: trip?.givenAt ?? message.createdAt };
    const wroteAt = lastOf(chat.id, MESSAGE_ROLE.USER), homeAt = sent.filter(({ chatId }) => chatId === chat.id).at(-1)?.at ?? null;
    const stage = demandStage({ askedAt: message.createdAt, trip, ended: homeEnded({ ...chat, lastAsk: newest.get(chat.id) }, given), booked: booked.has(message.id), homeAt, repliedAt: lastOf(chat.id, MESSAGE_ROLE.AGENT), wroteAt });
    /** From when it has stood still. */
    const since = stage === "NEW" ? message.createdAt : homeAt && homeAt > (trip?.at ?? message.createdAt) ? wroteAt ?? homeAt : trip?.at ?? message.createdAt;
    return [{ userId: chat.userId, ask, open: !DONE.includes(stage), message, chat, trip, stage, since }];
  });
}

const OURS_AFTER = 4 * 3_600_000, LOOKING_AFTER = 4 * DAY_MS;
/** Our own turn is chased too, twice a day at most: a visitor nobody looks for, an answer not passed on, a partner who went quiet. */
export async function remindTeam(db: any, tellAdmins: (kind: string, data: any) => Promise<unknown>, now = new Date()): Promise<number> {
  const eat = new Date(now.getTime() + 3 * 3_600_000), hour = eat.getUTCHours();
  if (hour < 8 || hour > 18) return 0;
  const homeKey = `${eat.toISOString().slice(0, 10)}:${hour < 13 ? "am" : "pm"}`;
  if (await toldOf(db, null, "sales_home_waiting", homeKey)) return 0;
  const late = (await askedHomes(db, now)).filter(({ stage, since }) => { const age = now.getTime() - since.getTime(); return stage === "LOOKING" ? age >= LOOKING_AFTER : (stage === "NEW" || stage === "TELL") && age >= OURS_AFTER; });
  if (!late.length) return 0;
  const first = late.reduce((a, b) => (b.message.createdAt < a.message.createdAt ? b : a)), hours = Math.floor((now.getTime() - first.message.createdAt.getTime()) / 3_600_000), days = Math.floor(hours / 24);
  await tellAdmins("sales_home_waiting", { count: late.length, place: first.ask.near, waited: days ? `${days} ${days === 1 ? "day" : "days"}` : `${hours} hours`, homeKey, href: "/admin/sales/home-requests" });
  return late.length;
}

export async function homeDemand(db: any, now = new Date()) {
  const counts = { NEW: 0, LOOKING: 0, TELL: 0, TOLD: 0, BOOKED: 0, ENDED: 0 }, all = await askedHomes(db, now);
  if (!all.length) return { counts, items: [], areas: [] };
  const regions = await db.salesRegion.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, areas: true, leadPartnerId: true } });
  const points = all.flatMap(({ ask }) => (ask.point ? [ask.point] : [])), reach = AREA_KM / 111.2 + 0.01;
  const lats = points.map((p) => p.latitude), lngs = points.map((p) => p.longitude);
  const box = points.length ? { status: "APPROVED", latitude: { gte: Math.min(...lats) - reach, lte: Math.max(...lats) + reach }, longitude: { gte: Math.min(...lngs) - reach, lte: Math.max(...lngs) + reach } } : null;
  const [homes, months, labels, team] = await Promise.all([
    box ? db.property.findMany({ where: box, select: { id: true, latitude: true, longitude: true, rentalMode: true }, take: 20_000 }) : [],
    box ? db.property.findMany({ where: { ...box, AND: [MONTHLY_ON_SALE_WHERE] }, select: { id: true }, take: 20_000 }) : [],
    partnerLabels(db, [...all.map(({ trip }) => trip?.partnerId ?? 0), ...regions.map((r: any) => r.leadPartnerId ?? 0)].filter(Boolean)),
    db.user.findMany({ where: { id: { in: [...new Set(all.map(({ chat }) => chat.assignedToId).filter(Boolean))] } }, select: { id: true, name: true, fullName: true } }),
  ]);
  const monthly = new Set(months.map(({ id }: any) => id)), nameOf = (user: any) => user?.fullName || user?.name || null;
  const { areas, of } = gatherAreas(all, homes.map((one: any) => ({ latitude: Number(one.latitude), longitude: Number(one.longitude), monthly: monthly.has(one.id), nightly: one.rentalMode === "NIGHTLY" })));

  for (const { stage } of all) counts[stage]++;
  // Who has waited longest stands first; what has ended is newest first, and only the last of it.
  const open = all.filter((one) => one.open).reverse(), ended = all.filter((one) => !one.open).slice(0, MAX_ENDED);
  return {
    counts,
    items: [...open, ...ended].map((one) => ({
      chatId: one.chat.id, visitor: nameOf(one.chat.user), text: one.message.content, askedAt: one.message.createdAt, stage: one.stage, area: of.get(one)!,
      partner: one.trip ? { name: labels.get(one.trip.partnerId)?.name ?? "A partner", stage: one.trip.stage, at: one.trip.at, places: one.trip.places.length } : null,
      team: nameOf(team.find(({ id }: any) => id === one.chat.assignedToId)),
    })),
    areas: areas.slice(0, MAX_AREAS).map((area) => {
      const region = regions.find((r: any) => r.id === matchRegionId([area.name, area.around].filter(Boolean).join(", "), regions));
      return { ...area, lead: region?.leadPartnerId ? labels.get(region.leadPartnerId)?.name ?? null : null };
    }),
  };
}
