import { apiRequest } from "@nolsaf/native-ui";
export type ExternalGuest = { guestName: string; guestPhone: string; nationality: string; roomRate: string; amountPaid: string; currency: string; paidVia: "" | "CASH" | "MOBILE" };
export const emptyExternalGuest: ExternalGuest = { guestName: "", guestPhone: "", nationality: "", roomRate: "", amountPaid: "", currency: "", paidVia: "" };
export function availabilityRoomOptions(value: unknown) {
  let rows = value;
  if (typeof rows === "string") { try { rows = JSON.parse(rows); } catch { return []; } }
  if (!Array.isArray(rows)) return [];
  return rows.map((row: any) => {
    const label = (row.roomType === "Other" ? row.otherRoomType || row.otherType : row.roomType) || row.name || row.type || row.code;
    const code = row.roomCode || row.code || label;
    const count = Number(row.roomsCount ?? row.count ?? row.unitsCount);
    return { ...row, code: String(code || ""), roomCode: String(code || ""), roomType: String(label || ""), roomsCount: Number.isSafeInteger(count) && count > 0 ? count : 0 };
  }).filter(row => row.code && row.roomType);
}
export function externalBlockPayload(input: { propertyId: number; from: string; to: string; roomCode: string | null; quantity: number; source: string; notes: string; guest: ExternalGuest }) {
  const { guest } = input;
  if (!Number.isFinite(Date.parse(input.from)) || !Number.isFinite(Date.parse(input.to)) || !/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || input.to <= input.from) throw new Error("Choose a valid arrival and departure date.");
  if (!input.roomCode) throw new Error("Choose the room type or unit being occupied.");
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) throw new Error("Enter the number of rooms occupied.");
  if (!input.source) throw new Error("Choose where the external booking came from.");
  if (!guest.guestName.trim()) throw new Error("Enter the external guest’s name.");
  if (!guest.nationality.trim()) throw new Error("Enter the guest’s country.");
  const money = (raw: string) => { if (!raw.trim()) return undefined; const value = Number(raw.replace(/,/g, "")); if (!Number.isFinite(value) || value < 0) throw new Error("Enter valid amounts of zero or more."); return value; };
  const roomRate = money(guest.roomRate), amountPaid = money(guest.amountPaid);
  if ((roomRate !== undefined || amountPaid !== undefined) && !guest.currency.trim()) throw new Error("Enter the currency for the external booking amounts.");
  const nights = (Date.parse(input.to) - Date.parse(input.from)) / 86400000;
  return { propertyId: input.propertyId, startDate: `${input.from}T00:00:00+03:00`, endDate: `${input.to}T00:00:00+03:00`, roomCode: input.roomCode, bedsBlocked: input.quantity, source: input.source,
    guestName: guest.guestName.trim(), guestPhone: guest.guestPhone.trim() || undefined, nationality: guest.nationality.trim(), roomRate, amountPaid,
    calculatedAmount: roomRate === undefined ? undefined : roomRate * nights * input.quantity, currency: guest.currency.trim().toUpperCase() || undefined, paidVia: guest.paidVia || undefined, notes: input.notes.trim() || undefined };
}
export async function checkExternalAvailability(token: string | null, body: ReturnType<typeof externalBlockPayload>) {
  const params = new URLSearchParams({ propertyId: String(body.propertyId), startDate: body.startDate, endDate: body.endDate, roomCode: body.roomCode });
  const [conflicts, capacity] = await Promise.all([
    apiRequest<{ conflictingBookings: unknown[]; conflictingBlocks: unknown[] }>(`/api/owner/availability/check-conflicts?${params}`, { token }),
    apiRequest<{ byRoomType?: Record<string, { availableRooms: number }> }>(`/api/owner/availability/calculate?${params}`, { token })
  ]);
  if (!Array.isArray(conflicts.conflictingBookings) || !Array.isArray(conflicts.conflictingBlocks)) throw new Error("Conflict checks are unavailable. Try again before saving.");
  if (conflicts.conflictingBookings.length) throw new Error("Existing NoLSAF bookings overlap these dates. Review them before blocking rooms.");
  const types = Object.values(capacity.byRoomType || {});
  const selected = capacity.byRoomType?.[body.roomCode] || Object.entries(capacity.byRoomType || {}).find(([key]) => key.trim().toLowerCase() === body.roomCode.trim().toLowerCase())?.[1] || (types.length === 1 ? types[0] : null);
  if (!selected || !Number.isFinite(Number(selected.availableRooms))) throw new Error("Room capacity could not be verified. Refresh and try again.");
  if (body.bedsBlocked > Number(selected.availableRooms)) throw new Error(`Only ${selected.availableRooms} rooms are available for these dates. Reduce the quantity or choose another period.`);
  return conflicts;
}
export async function createExternalBlock(token: string | null, body: ReturnType<typeof externalBlockPayload>) {
  await checkExternalAvailability(token, body);
  return apiRequest("/api/owner/availability/blocks", { token, method: "POST", body });
}
