export type Status = "NEW" | "ASSIGNED" | "CLOSED";
export type Stage = "GIVEN" | "CALLED" | "VISITED" | "JOINED" | "ENDED";
export type VisitRequest = {
  ref: string; status: Status; region: string | null;
  contactName: string; contactPhone: string; contactEmail: string | null;
  propertyName: string; propertyType: string | null; estimatedRooms: number | null; location: string;
  interest: string; message: string | null;
  assignedTo: { code: string; name: string } | null; assignedByRole: "ADMIN" | "REGION_LEAD" | null; assignedAt: string | null;
  closedReason: string | null; closedAt: string | null; createdAt: string; waitedHours: number;
  /** The event page they came from, and whose link it was. */
  from: { event: string; partner: string | null } | null;
  progress: { stage: Stage; late: boolean; visitedAt: string | null; joinedAt: string | null; why: string | null; calledAt: string | null; followedUpAt: string | null; nextAt: string | null; last: { text: string; at: string } | null } | null;
};
export type Payload = { counts: Record<Status, number>; late: number; promisedHours: number; regions: Array<{ code: string; name: string }>; requests: VisitRequest[] };
export type VisitPartner = { code: string; name: string; region: string | null; near: boolean; knows: boolean; sent: boolean; toCall: number };

export const INTEREST: Record<string, string> = { MARKETPLACE: "Bookings on NoLSAF", NRMS: "NRMS", NRMS_AND_MARKETPLACE: "Bookings and NRMS", NOT_SURE: "Not sure yet" };
export const STAGES: Array<[Exclude<Stage, "ENDED">, string]> = [["GIVEN", "Given"], ["CALLED", "Called"], ["VISITED", "Visited"], ["JOINED", "Joined"]];

export const failure = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("");
/** 5 h, then whole days. */
export const waited = (hours: number) => (hours < 1 ? "new" : hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`);
export const origin = (r: VisitRequest) => (r.from ? `From ${r.from.event}${r.from.partner ? `, sent by ${r.from.partner}` : ""}` : "");
export const place = (r: VisitRequest) => [r.propertyType, r.estimatedRooms ? `${r.estimatedRooms} ${r.estimatedRooms === 1 ? "room" : "rooms"}` : "", r.location].filter(Boolean).join(", ");
export const when = (at: string | null) => (at ? `${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "");
export function dial(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  return digits.startsWith("0") ? `255${digits.slice(1)}` : digits.length === 9 ? `255${digits}` : digits;
}
