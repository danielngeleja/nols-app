import Link from "next/link";
import { BedDouble, CalendarRange, PartyPopper } from "lucide-react";

const bookingTypes = [
  { key: "nightly", label: "Short stays", href: "/account/bookings", Icon: BedDouble },
  { key: "long", label: "Long stays", href: "/account/bookings/long-stays", Icon: CalendarRange },
  { key: "events", label: "Events", href: "/account/event-requests", Icon: PartyPopper },
] as const;

export default function BookingTypeNav({ current }: { current: typeof bookingTypes[number]["key"] }) {
  return (
    <nav aria-label="Booking type" className="inline-flex max-w-full gap-0.5 rounded-lg bg-[#e6f1ed] p-[3px]">
      {bookingTypes.filter(item => item.key !== "events" || process.env.NEXT_PUBLIC_EVENT_HIRE_REQUESTS_ENABLED === "true").map(({ key, label, href, Icon }) => (
        <Link key={key} href={href} aria-current={current === key ? "page" : undefined}
          className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-semibold no-underline transition-colors hover:no-underline ${current === key ? "bg-white text-[#02665e] shadow-sm" : "text-[#566b65] hover:text-[#02665e]"}`}>
          <Icon className="size-4 shrink-0" aria-hidden />{label}
        </Link>
      ))}
    </nav>
  );
}
