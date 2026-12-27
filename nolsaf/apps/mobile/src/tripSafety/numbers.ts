import type { TripSafetyResponse } from "./api";

export type EmergencyKind = "police" | "fire" | "ambulance" | "disaster" | "other";
export type EmergencyNumber = { kind: EmergencyKind; name: string; phone: string };

/** Kept in the app, so the numbers are there without internet and before anything has loaded. */
const TANZANIA: EmergencyNumber[] = [
  { kind: "police", name: "Police", phone: "112" },
  { kind: "fire", name: "Fire", phone: "114" },
  { kind: "ambulance", name: "Ambulance", phone: "115" },
  { kind: "disaster", name: "Disaster", phone: "190" }
];

const kindOf = (label: string): EmergencyKind =>
  /police/i.test(label) ? "police" : /fire/i.test(label) ? "fire" : /ambulance/i.test(label) ? "ambulance" : /disaster/i.test(label) ? "disaster" : "other";

/** The server's numbers when it has answered, so a changed number needs no new app. The police always stay in. */
export function emergencyNumbers(contacts?: TripSafetyResponse["emergencyContacts"]): EmergencyNumber[] {
  const sent = (contacts ?? []).filter((contact) => contact.phone).map((contact) => {
    const kind = kindOf(contact.label);
    return { kind, name: TANZANIA.find((one) => one.kind === kind)?.name ?? contact.label, phone: contact.phone };
  });
  return sent.some((one) => one.kind === "police") ? sent : [TANZANIA[0], ...(sent.length ? sent : TANZANIA.slice(1))];
}
