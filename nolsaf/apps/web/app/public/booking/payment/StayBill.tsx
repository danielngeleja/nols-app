import { BedDouble, Moon, UserRound } from "lucide-react";
import Bill, { type BillFact, type BillLine } from "@/components/booking/pay/Bill";
import type { EventOnBill } from "@/lib/eventEntry";
import { eventMoney } from "@/lib/eventStays";

export type InvoiceData = {
  id: number; invoiceNumber: string; paymentRef: string; status: string; totalAmount: number; currency: string;
  booking: { id: number; bookingCode: string; checkIn: string; checkOut: string; nights: number; guestName: string | null; guestPhone: string | null; roomCode: string | null; roomsQty?: number; includeTransport?: boolean; totalAmount: number };
  property: { id: number; title: string; type: string; slug?: string; primaryImage: string | null; basePrice: number };
  draftAvailability?: {
    available: boolean; status: "AVAILABLE" | "UNAVAILABLE" | "PROPERTY_UNAVAILABLE"; reason: "AVAILABLE" | "BOOKED" | "BLOCKED" | "FULL" | "PROPERTY_UNAVAILABLE"; message: string; checkedAt: string;
    requestedRooms: number; availableRooms: number; bookedRooms: number; blockedRooms: number; selectedRoomType: string | null;
  } | null;
  event?: EventOnBill | null;
  priceBreakdown: { accommodationSubtotal: number; taxPercent: number; taxAmount: number; discount: number; transportFare: number; commission: number; subtotal: number; total: number };
};

const titleCase = (s: string) => (s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : s);

export default function StayBill({ invoice, paid }: { invoice: InvoiceData; paid: boolean }) {
  const { booking, property, event, currency, priceBreakdown: pb } = invoice, nights = booking.nights, rooms = Math.max(1, booking.roomsQty ?? 1);
  const money = (n: number) => eventMoney(n, currency), nightWord = `${nights} ${nights === 1 ? "night" : "nights"}`, roomWord = rooms > 1 ? `, ${rooms} rooms` : "";
  const lines: BillLine[] = [{ label: "Stay", note: `${nightWord}${roomWord}`, amount: money(pb?.accommodationSubtotal ?? property.basePrice * nights) }], facts: BillFact[] = [];
  if (event && event.amount > 0) lines.push({ label: event.entries === 1 ? "Entry" : "Entries", note: `${event.entries} for ${event.title}`, amount: money(event.amount) });
  if ((pb?.transportFare ?? 0) > 0) lines.push({ label: "Transport", amount: money(pb.transportFare) });
  if ((pb?.taxAmount ?? 0) > 0) lines.push({ label: `Tax${pb.taxPercent ? ` (${pb.taxPercent}%)` : ""}`, amount: money(pb.taxAmount) });
  if ((pb?.discount ?? 0) > 0) lines.push({ label: "Discount", amount: `less ${money(pb.discount)}`, less: true });
  if (booking.roomCode) facts.push({ Icon: BedDouble, text: `${booking.roomCode}${roomWord}` });
  if (booking.guestName || booking.guestPhone) facts.push({ Icon: UserRound, text: booking.guestName, small: booking.guestPhone });
  return (
    <Bill title={titleCase(property.title)} kind={property.type ? String(property.type).toLowerCase().replace(/_/g, " ") : null} photo={property.primaryImage} Blank={BedDouble}
      dates={{ from: { label: "Arrive", at: booking.checkIn }, to: { label: "Leave", at: booking.checkOut }, middle: { Icon: Moon, text: nightWord } }}
      facts={facts} lines={lines} total={money(invoice.totalAmount)} paid={paid} />
  );
}
