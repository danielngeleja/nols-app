// What a passenger is told when they check a driver's ID card.
//
// "Cleared to drive" is a promise from NoLSAF, so every part of it must have
// been checked by a person: the application is approved, and the licence on file
// is the one that was approved. A licence replaced after approval waits for its
// own check, and until then the answer is "not cleared yet".

export type PublicDriverStatus = { status: "ACTIVE" | "NOT_ACTIVE"; reason: "LICENCE_REVIEW" | null };

export function publicDriverStatus(input: {
  driver: { kycStatus?: string | null; suspendedAt?: Date | string | null; isDisabled?: boolean | null };
  licence: { status?: string | null; expiresAt: Date | null; updatedAt?: Date | string | null } | null;
  /** When the application was last approved; covers the licence that was on file then. */
  approvedAt?: Date | string | null;
  now?: Date;
}): PublicDriverStatus {
  const { driver, licence } = input;
  const now = input.now ?? new Date();
  const no: PublicDriverStatus = { status: "NOT_ACTIVE", reason: null };

  if (driver.suspendedAt || driver.isDisabled) return no;
  if (String(driver.kycStatus ?? "").toUpperCase() !== "APPROVED_KYC") return no;
  if (!licence?.expiresAt || licence.expiresAt.getTime() < now.getTime()) return no;

  const licenceStatus = String(licence.status ?? "").toUpperCase();
  if (licenceStatus === "APPROVED") return { status: "ACTIVE", reason: null };
  if (licenceStatus === "REJECTED") return no;

  // Older approvals left the document marked as waiting. The approval still
  // covers it when the document has not changed since.
  if (input.approvedAt && licence.updatedAt && new Date(licence.updatedAt) <= new Date(input.approvedAt)) {
    return { status: "ACTIVE", reason: null };
  }
  return { status: "NOT_ACTIVE", reason: "LICENCE_REVIEW" };
}
