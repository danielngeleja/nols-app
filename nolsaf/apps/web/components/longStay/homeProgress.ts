/** What an owner should know about one monthly home, in one line. Pure, so it is tested on its own. */
export type HomeUnit = {
  label: string; code: string | null; total: number; let: number; monthlyRent: number | null; freeFrom: string | null;
  firstMonth: { rent: number; commission: number; payout: number; direct: number; directMonths: number; termMonths: number } | null;
};
export type MonthlyHome = {
  id: number; key: string; title: string; photo: string | null; district: string | null; regionName: string | null;
  kind: "HOME" | "ADDON"; listingStatus: string; addonStatus: string | null; note: string | null;
  currency: string | null; minTermMonths: number | null;
  stage: "REVIEW" | "TERMS" | "INSPECTION" | "CLOSED" | "OPEN" | "FULL";
  inspection: { state: string; ref: string | null; validUntil: string | null; dueBy: string | null; corrected: boolean };
  units: HomeUnit[];
};
export type HomeProgress = {
  /** Which of Listed, Inspected, Open to tenants, Let is next (0 to 3); 4 when all are done. */
  at: number;
  who: "You" | "NoLSAF" | "Tenant" | "Done";
  title: string;
  text: string;
  action?: { label: string; kind: "manage" | "inspection" | "support" };
};

export const HOME_STEPS = ["Listed", "Inspected", "Open to tenants", "Let"] as const;
export const VISIT_CHECKS = ["Proof you may let it", "Running water", "Electricity on", "Working locks"] as const;

export function shortDay(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function letCount(home: MonthlyHome) {
  return home.units.reduce((sum, u) => ({ let: sum.let + u.let, total: sum.total + u.total }), { let: 0, total: 0 });
}

export function homeProgress(home: MonthlyHome, account: string | null = "ON"): HomeProgress {
  const { inspection } = home;
  if (home.stage === "REVIEW") {
    if (home.listingStatus === "APPROVED" && home.addonStatus === "DRAFT") return { at: 0, who: "You", title: "Finish your monthly terms", text: "Send them to NoLSAF to start.", action: { label: "Finish terms", kind: "manage" } };
    if (home.listingStatus === "APPROVED" && home.addonStatus === "REJECTED") return { at: 0, who: "You", title: "NoLSAF asked for changes", text: home.note || "Open the terms to see what to change.", action: { label: "Change terms", kind: "manage" } };
    if (home.listingStatus === "APPROVED" && home.addonStatus === "PAUSED") return { at: 0, who: "NoLSAF", title: "Monthly renting is paused", text: home.note || "Contact NoLSAF to switch it back on.", action: { label: "Contact NoLSAF", kind: "support" } };
    if (home.listingStatus === "PENDING" || home.addonStatus === "PENDING") {
      if (inspection.state === "FAILED" && !inspection.corrected) return failed();
      return { at: 0, who: "NoLSAF", title: "NoLSAF is checking your listing", text: "We will tell you when it is approved." };
    }
    return { at: 0, who: "You", title: "This listing is not live", text: "Contact NoLSAF to put it back.", action: { label: "Contact NoLSAF", kind: "support" } };
  }
  if (home.stage === "TERMS") return { at: 0, who: "You", title: "Set your rent in TZS", text: "Tenants can only reserve in TZS.", action: { label: "Set rent", kind: "manage" } };
  if (home.stage === "INSPECTION") {
    if (inspection.state === "FAILED") return inspection.corrected
      ? { at: 1, who: "NoLSAF", title: "NoLSAF has your fixes", text: "A new visit comes next.", action: { label: "See the visit", kind: "inspection" } }
      : failed();
    if (inspection.state === "SUBMITTED") return { at: 1, who: "NoLSAF", title: "NoLSAF is checking the visit report", text: "The visit is done. We will tell you the result." };
    if (inspection.state === "ASSIGNED") return { at: 1, who: "NoLSAF", title: inspection.dueBy ? `A partner visits by ${shortDay(inspection.dueBy)}` : "A partner is coming to visit", text: "Tenants can reserve once it passes." };
    if (inspection.state === "EXPIRED") return { at: 1, who: "NoLSAF", title: "The yearly visit is due", text: "New tenants can reserve once it passes." };
    return { at: 1, who: "NoLSAF", title: inspection.state === "INVITED" ? "NoLSAF has asked a partner to visit" : "NoLSAF is choosing a partner to visit", text: "Tenants can reserve once it passes." };
  }
  if (home.stage === "CLOSED") {
    return account === "PAUSED" || account === "OFF"
      ? { at: 2, who: "NoLSAF", title: account === "PAUSED" ? "Long stays are paused on your account" : "Long stays are off for your account", text: "Contact NoLSAF to switch them on.", action: { label: "Contact NoLSAF", kind: "support" } }
      : { at: 2, who: "NoLSAF", title: "Your home is ready", text: "NoLSAF will open monthly bookings soon." };
  }
  const count = letCount(home);
  if (home.stage === "FULL") return { at: 4, who: "Done", title: count.total === 1 ? "Your home is let" : `All ${count.total} are let`, text: "Nothing is free to reserve right now." };
  return { at: 3, who: "Tenant", title: count.let ? `${count.let} of ${count.total} let` : "Open to tenants", text: count.let ? "Tenants can still reserve the rest." : "Tenants can reserve it now." };

  function failed(): HomeProgress {
    return { at: 1, who: "You", title: "Fix what the visit found", text: "Send your fixes, then a new visit follows.", action: { label: "Send your fixes", kind: "inspection" } };
  }
}
