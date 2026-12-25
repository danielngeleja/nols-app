// One owner in the admin list, in words.

export type OwnerRow = {
  id: number; name: string | null; email: string | null; phone: string | null; createdAt: string; suspendedAt: string | null; deleted: boolean; kycStatus: string | null;
  _count: { properties: number }; nrmsActive: boolean; paymentsActive: boolean;
};
export type Tone = "yes" | "no" | "need";
export type Cell = { text: string; tone: Tone };

export const ownerName = (row: Pick<OwnerRow, "name" | "deleted">) => (row.deleted ? "Deleted owner" : row.name?.trim() || "Name not set");
export const nrmsCell = (row: OwnerRow): Cell => (row.nrmsActive ? { text: "On", tone: "yes" } : { text: "Off", tone: "no" });
/** Running NRMS with no way to be paid is the one worth a call. */
export const paymentCell = (row: OwnerRow): Cell => (row.paymentsActive ? { text: "Ready", tone: "yes" } : { text: "None", tone: row.nrmsActive && !row.deleted ? "need" : "no" });
export const kycCell = (row: OwnerRow): Cell => (row.kycStatus === "APPROVED_KYC" ? { text: "Approved", tone: "yes" } : row.kycStatus === "PENDING_KYC" ? { text: "To check", tone: "need" } : row.kycStatus === "REJECTED_KYC" ? { text: "Rejected", tone: "need" } : { text: "Not sent", tone: "no" });
export const accountCell = (row: OwnerRow): Cell => (row.deleted ? { text: "Deleted", tone: "no" } : row.suspendedAt ? { text: "Suspended", tone: "need" } : { text: "Active", tone: "yes" });

/** Spaced to be read aloud. A Tanzanian number of the wrong length cannot be called, so it is marked. */
export function phoneCell(phone: string | null): { text: string; wrong: boolean } | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (!digits.startsWith("255")) return { text: String(phone).trim(), wrong: false };
  const own = digits.slice(3);
  return own.length === 9 ? { text: `+255 ${own.slice(0, 3)} ${own.slice(3, 6)} ${own.slice(6)}`, wrong: false } : { text: `+255 ${own}`, wrong: true };
}

export type Stop = Cell & { key: "account" | "kyc" | "properties" | "nrms" | "payments" };
/** The road an owner takes with NoLSAF, in the order it is walked. */
export const roadOf = (row: OwnerRow): Stop[] => {
  const places = row._count.properties;
  return [{ key: "account", ...accountCell(row) }, { key: "kyc", ...kycCell(row) }, { key: "properties", text: places ? `${places} ${places === 1 ? "place" : "places"}` : "None", tone: places ? "yes" : "no" }, { key: "nrms", ...nrmsCell(row) }, { key: "payments", ...paymentCell(row) }];
};
