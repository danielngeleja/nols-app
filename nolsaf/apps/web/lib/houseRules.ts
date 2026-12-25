/** House rules in the one shape guests are shown, from every shape owners' saved listings use. */
import { readElectricityRule } from "./electricityRule";

export const parseHouseRulesValue = (v: any) => {
  if (!v) return null;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof v === "object" && v !== null && !Array.isArray(v)) return v;
  return null;
};
export const normalizeHouseRules = (hr: any) => {
  if (!hr || typeof hr !== "object") return null;
  // Already-normalized shape used by the owner submit payload:
  // { checkIn, checkOut, pets, petsNote, smoking, other, safetyMeasures? }
  const out: any = {};
  if (typeof hr.checkIn === "string" && hr.checkIn.trim()) out.checkIn = hr.checkIn.trim();
  if (typeof hr.checkOut === "string" && hr.checkOut.trim()) out.checkOut = hr.checkOut.trim();
  // Support legacy/un-normalized shape (from TotalsStep state)
  const fmtWindow = (from: string, to: string) => {
    const f = String(from || "").trim();
    const t = String(to || "").trim();
    if (f && t) return `${f} - ${t}`;
    if (f) return `From ${f}`;
    if (t) return `Until ${t}`;
    return "";
  };
  if (!out.checkIn) {
    const v = fmtWindow(hr.checkInFrom, hr.checkInTo);
    if (v) out.checkIn = v;
  }
  if (!out.checkOut) {
    const v = fmtWindow(hr.checkOutFrom, hr.checkOutTo);
    if (v) out.checkOut = v;
  }
  if (typeof hr.pets === "boolean") out.pets = hr.pets;
  if (typeof hr.petsAllowed === "boolean") out.pets = hr.petsAllowed;
  if (typeof hr.petsNote === "string" && hr.petsNote.trim()) out.petsNote = hr.petsNote.trim();
  // In the public UI, `houseRules.smoking === true` means "Smoking Not Allowed"
  if (typeof hr.smoking === "boolean") out.smoking = hr.smoking;
  if (typeof hr.smokingNotAllowed === "boolean") out.smoking = hr.smokingNotAllowed;
  if (Array.isArray(hr.safetyMeasures)) out.safetyMeasures = hr.safetyMeasures;
  if (typeof hr.other === "string" && hr.other.trim()) out.other = hr.other.trim();
  // Long-stay living rules (written into the lease as well).
  if (typeof hr.smokingPolicy === "string" && hr.smokingPolicy) out.smokingPolicy = hr.smokingPolicy;
  if (typeof hr.overnightGuests === "string" && hr.overnightGuests) out.overnightGuests = hr.overnightGuests;
  if (Number(hr.overnightNights)) out.overnightNights = Number(hr.overnightNights);
  if (typeof hr.quietHours === "string" && hr.quietHours.trim()) out.quietHours = hr.quietHours.trim();
  // Nightly stays: who pays for electricity (lib/electricityRule.ts).
  if (hr.electricity && typeof hr.electricity === "object") out.electricity = readElectricityRule(hr.electricity);
  return Object.keys(out).length ? out : null;
};
