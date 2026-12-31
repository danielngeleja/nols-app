import { CalendarDays, Compass, ShieldCheck, Ticket, UserRound, Users } from "lucide-react";
import Bill, { type BillFact } from "@/components/booking/pay/Bill";
import { eventMoney } from "@/lib/eventStays";

export type TourToPay = {
  bookingCode: string | null; title: string | null; destination: string | null; category: string | null; photo?: string | null; startDate: string | null; endDate?: string | null; travelerCount: number;
  paymentStatus: string; currency: string | null; grossAmount: number; commissionAmount: number; guestName: string | null; guestPhone: string | null; operatorSnapshot: { companyName?: string | null } | null; needsAccount: boolean;
};

export default function TourBill({ booking, paid }: { booking: TourToPay; paid: boolean }) {
  const people = Math.max(1, Number(booking.travelerCount) || 1), total = Number(booking.grossAmount) || 0, fee = Number(booking.commissionAmount) || 0, money = (n: number) => eventMoney(n, booking.currency || "TZS");
  const peopleWord = `${people} ${people === 1 ? "traveller" : "travellers"}`, { startDate, endDate } = booking, days = startDate && endDate ? Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1 : 0;
  const facts: BillFact[] = [{ Icon: Users, text: peopleWord }];
  if (booking.operatorSnapshot?.companyName) facts.push({ Icon: ShieldCheck, text: `By ${booking.operatorSnapshot.companyName}` });
  if (booking.guestName || booking.guestPhone) facts.push({ Icon: UserRound, text: booking.guestName, small: booking.guestPhone });
  if (booking.bookingCode && !paid) facts.push({ Icon: Ticket, text: booking.bookingCode, small: "Booking reference" });
  return (
    <Bill title={booking.title || "Your tour"} kind={[booking.destination, booking.category].filter(Boolean).join(", ")} photo={booking.photo ?? null} direct Blank={Compass}
      dates={startDate ? { from: { label: "Starts", at: startDate }, to: days > 1 && endDate ? { label: "Ends", at: endDate } : null, middle: days > 1 ? { Icon: CalendarDays, text: `${days} days` } : undefined } : undefined}
      facts={facts} total={money(total)} paid={paid}
      lines={[{ label: "Tour", note: peopleWord, amount: money(Math.max(0, total - fee)) }, ...(fee > 0 ? [{ label: "NoLSAF service fee", amount: money(fee) }] : [])]} />
  );
}
