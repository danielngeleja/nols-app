/**
 * What the owner chosen for a group may read about the guest. Until the guest
 * has paid NoLSAF there is no way to reach them outside NoLSAF: a first name
 * only, no phone, email or passenger list, and any number or address written
 * in a note or message is covered.
 */
import { maskContacts } from "./longStay/tenancyService.js";

const covered = (text: string | null | undefined) => (text ? maskContacts(text).text : text ?? null);
/** Never an email address, which stands in for the name on some accounts. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return first && !/[@\d]/.test(first) ? first : null;
}

export function groupStayForOwner(booking: any) {
  const { depositPaid, roster: _roster, ...rest } = booking;
  const passengerCount = booking.passengers?.length ?? 0;
  if (depositPaid === true) return { ...rest, contactsOpen: true, passengerCount };
  const name = firstNameOf(booking.user?.name);
  return {
    ...rest, contactsOpen: false, passengerCount,
    user: booking.user ? { id: booking.user.id, name, email: null, phone: null } : null,
    pickupLocation: covered(booking.pickupLocation), arrangementNotes: covered(booking.arrangementNotes),
    ...(booking.passengers ? { passengers: [] } : {}),
    ...(booking.messages ? {
      messages: booking.messages.map((m: any) => (["USER", "CUSTOMER"].includes(String(m.senderRole).toUpperCase()) ? { ...m, senderName: name, body: covered(m.body) } : m)),
    } : {}),
  };
}
