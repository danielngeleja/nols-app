// Which phone or email really speaks for an account.
//
// Sign-up proves one contact with a code; the second one is only typed in. It
// may be a typo or somebody else's number, so while the account has another
// PROVEN contact, the unproven one must not open the account, reset it, collect
// other people's bookings, or stop its real holder from signing up.
//
// Accounts with no proven contact at all (older sign-ups, staff-created
// accounts) are left as they were: there is no better contact to fall back on.

export type ContactField = "phone" | "email";

export const CONTACT_PROOF_SELECT = {
  phone: true,
  email: true,
  phoneVerifiedAt: true,
  emailVerifiedAt: true,
} as const;

type ContactOwner = {
  phone?: string | null;
  email?: string | null;
  phoneVerifiedAt?: Date | string | null;
  emailVerifiedAt?: Date | string | null;
};

const verifiedField = (field: ContactField) => (field === "phone" ? "phoneVerifiedAt" : "emailVerifiedAt") as "phoneVerifiedAt" | "emailVerifiedAt";
const otherField = (field: ContactField): ContactField => (field === "phone" ? "email" : "phone");

/** True when this contact was only typed in, and the account has a different contact that was proven. */
export function isUnprovenSecondContact(user: ContactOwner, field: ContactField): boolean {
  const other = otherField(field);
  return !user[verifiedField(field)] && Boolean(user[other] && user[verifiedField(other)]);
}

/** Staff and partner accounts are never changed by a public claim. */
const CLAIMABLE_ROLES = new Set(["CUSTOMER", "USER", "TRAVELLER", "OWNER", "DRIVER"]);

/** May the person who proves this contact with a code take it off the account that only typed it in? */
export function canClaimContact(user: ContactOwner & { role?: string | null }, field: ContactField): boolean {
  return CLAIMABLE_ROLES.has(String(user.role || "").toUpperCase()) && isUnprovenSecondContact(user, field);
}

export class ContactClaimError extends Error {}

/**
 * Takes an unproven contact off the account holding it. Call inside the same
 * transaction that gives it to the person who proved it. The conditions are
 * repeated in the write, so a contact proven in the meantime is never taken.
 */
export async function releaseUnprovenContact(
  tx: any,
  holder: { id: number },
  field: ContactField,
): Promise<void> {
  const other = otherField(field);
  const released = await tx.user.updateMany({
    where: {
      id: holder.id,
      [field]: { not: null },
      [verifiedField(field)]: null,
      [verifiedField(other)]: { not: null },
    },
    // Registration is COMPLETE only while name, email and phone are all stored.
    data: { [field]: null, registrationStatus: "INCOMPLETE" },
  });
  if (released.count !== 1) throw new ContactClaimError("This contact can no longer be claimed.");
  const label = field === "phone" ? "phone number" : "email address";
  await tx.notification.create({
    data: {
      userId: holder.id,
      title: `Add your ${label} again`,
      body: `The ${label} on your account was never confirmed, and someone has now confirmed it with a code. We removed it from your account. Add your own ${label} in Account security.`,
      type: "security",
    },
  });
}
