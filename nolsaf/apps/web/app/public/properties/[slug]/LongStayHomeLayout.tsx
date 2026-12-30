"use client";

import { Bath, BedDouble, BedSingle, Building2, Check, ChevronRight, DoorOpen, House, Users } from "lucide-react";

type Home = {
  roomType: string;
  roomCode?: string;
  roomsCount: number | null;
  /** Monthly add-on: how many of these may be let by the month at once. */
  monthlyCount?: number;
  bookingMode: "ROOM" | "ENTIRE_UNIT";
  unitStyle: "UNIT" | null;
  bedrooms: Array<{ name: string; bedsSummary: string }>;
  bedsSummary: string;
  bathPrivate?: string;
  description: string;
  amenities: string[];
  bathItems: string[];
};

export function bedroomBedsLabel(summary: string): string {
  if (!summary || summary === "-") return "Beds not listed";
  return summary.split(",").map((part) => {
    const match = part.trim().match(/^(\d+)\s+(Twin|Full|Queen|King)$/i);
    if (!match) return part.trim();
    return `${match[1]} ${match[2].toLowerCase()} ${Number(match[1]) === 1 ? "bed" : "beds"}`;
  }).join(" · ");
}


function BedroomBeds({ summary, furnishing }: { summary: string; furnishing?: string | null }) {
  const beds = summary.split(",").map((item) => item.trim()).filter((item) => item && item !== "-");
  if (!beds.length) return <p className="m-0 py-1 text-[13px] text-slate-600">{furnishing === "UNFURNISHED" || furnishing === "SEMI" ? "No bed supplied — bring your own" : "Beds not listed"}</p>;

  return (
    <ul className="m-0 list-none p-0">
      {beds.map((bed, index) => {
        const match = bed.match(/^(\d+)\s+(Twin|Full|Queen|King)$/i);
        const count = match?.[1];
        const type = match?.[2].toLowerCase();
        const Icon = type === "twin" ? BedSingle : BedDouble;
        return (
          <li key={index} className="relative flex min-w-0 items-center gap-1.5 pl-6 pt-1.5 text-[12.5px] leading-5 text-slate-700">
            <span aria-hidden className="absolute left-[7px] top-0 h-4 w-3 rounded-bl-md border-0 border-b border-l border-solid border-[#87bfb4]" />
            {index < beds.length - 1 && <span aria-hidden className="absolute bottom-0 left-[7px] top-0 w-px bg-[#87bfb4]" />}
            <Icon className="size-[17px] shrink-0 text-[#39796d]" aria-hidden />
            <span className="min-w-0 break-words">{type ? <><span className="capitalize">{type}</span> bed</> : bed}</span>
            {count ? (
              <span className="ml-auto shrink-0 rounded-md bg-[#edf5f1] px-1.5 text-xs font-semibold text-[#28645a] tabular-nums">
                <span aria-hidden>×{count}</span>
                <span className="sr-only">Quantity {count}</span>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export default function LongStayHomeLayout({ homes, totalBedrooms, totalBathrooms, maxOccupants, furnishing }: {
  homes: Home[];
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  maxOccupants?: number;
  furnishing?: string | null;
}) {
  if (!homes.length) return null;

  return (
    <section id="roomsSection" aria-labelledby="home-layout-title" className="scroll-mt-24">
      <header className="mb-2.5 flex items-center gap-2">
        <House className="size-5 shrink-0 text-[#02665e]" aria-hidden />
        <h2 id="home-layout-title" className="m-0 text-lg font-semibold tracking-tight text-slate-950">{homes.length === 1 && homes[0].monthlyCount ? "Monthly stay" : "Home layout"}</h2>
      </header>
      <p className="mb-3 mt-0 text-[13px] leading-5 text-slate-600">{furnishing === "UNFURNISHED" ? "Unfurnished · No beds supplied. Bring your own furniture; any fixed fittings are listed below." : furnishing === "SEMI" ? "Semi-furnished · Only the beds and items shown below are supplied." : "Furnished · Beds and listed furniture are supplied."}</p>
      <div className="space-y-3">
        {homes.map((home, index) => {
          const entireHome = home.bookingMode === "ENTIRE_UNIT" && home.unitStyle !== "UNIT";
          const title = entireHome && !/^entire\b/i.test(home.roomType) ? `Entire ${home.roomType}` : home.roomType;
          const singleHome = homes.length === 1;
          const bedrooms = home.bedrooms.length || (singleHome ? totalBedrooms : null);
          const bathrooms = singleHome ? totalBathrooms : null;
          const bathroomAccess = home.bathPrivate === "yes" ? "Private" : home.bathPrivate === "no" ? "Shared" : "";
          const specs = [
            bedrooms && bedrooms > 0 ? { label: "Bedrooms", value: bedrooms, Icon: BedDouble } : null,
            bathrooms && bathrooms > 0
              ? { label: "Bathrooms", value: bathrooms, detail: bathroomAccess, Icon: Bath }
              : bathroomAccess ? { label: "Bathroom", value: bathroomAccess, Icon: Bath } : null,
            singleHome && maxOccupants && maxOccupants > 0 ? { label: "Occupants", value: `Up to ${maxOccupants}`, Icon: Users } : null,
          ];
          const bedLayout = home.bedrooms.length > 0;
          const hasBeds = home.bedsSummary && home.bedsSummary !== "-";
          const hasAmenities = home.amenities.length > 0 || home.bathItems.length > 0;

          return (
            <article key={`${home.roomCode ?? home.roomType}-${index}`} className="stay-edge overflow-hidden rounded-xl border border-solid border-[#d5e5df] bg-white">
              <div className="px-3 py-2.5 sm:px-4 sm:py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="m-0 break-words text-base font-semibold leading-snug tracking-tight text-slate-950">{title}</h3>
                  </div>
                  {hasAmenities ? (
                    <a
                      href="#property-offers"
                      onClick={(event) => {
                        const unit = document.getElementById(`offers-unit-${index}`);
                        if (unit instanceof HTMLDetailsElement) {
                          unit.open = true;
                          event.preventDefault();
                          unit.scrollIntoView({ block: "start" });
                          unit.querySelector("summary")?.focus({ preventScroll: true });
                        }
                      }}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-1 text-xs sm:bg-[#edf8f4] sm:px-2.5 font-semibold text-[#28645a] no-underline hover:bg-[#e7f2ed] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#39796d]"
                    >
                      <span className="hidden sm:inline">View</span> Amenities <ChevronRight className="size-4" aria-hidden />
                    </a>
                  ) : null}
                </div>
                {home.roomsCount && home.roomsCount > 1 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg bg-[#eff8f5] px-2.5 py-2">
                    <div className="flex items-center gap-2 text-[#025e56]">
                      {(!home.monthlyCount || home.roomsCount > 12) && <Building2 className="size-4 shrink-0 text-[#02665e]" aria-hidden />}
                      <span className="text-xs font-medium tabular-nums sm:text-[13px]">
                        {home.monthlyCount ? <>Up to <strong>{home.monthlyCount} of {home.roomsCount}</strong></> : home.roomsCount}
                        {home.unitStyle === "UNIT" || home.bookingMode !== "ROOM" ? " units" : " rooms"}
                        {home.monthlyCount ? " offered monthly" : " of this type"}
                      </span>
                    </div>
                    {home.monthlyCount && home.roomsCount <= 12 ? (
                      <span aria-hidden className="order-first flex gap-0.5">
                        {Array.from({ length: home.roomsCount }, (_, i) => (
                          <span key={i} className={i < (home.monthlyCount ?? 0)
                            ? "h-3 w-2 rounded-sm bg-[#02766b]"
                            : "h-3 w-2 rounded-sm bg-[#cee4de]"} />
                        ))}
                      </span>
                    ) : null}
                    {home.unitStyle === "UNIT" && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 sm:ml-auto">
                        <Check className="size-4 text-[#02665e]" aria-hidden />All bedrooms included
                      </span>
                    )}
                  </div>
                ) : null}
                {specs.some(Boolean) ? (
                  <dl className="m-0 mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,76px),1fr))] gap-x-1 gap-y-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,125px),1fr))] sm:gap-x-3">
                    {specs.map((spec) => spec && (
                      <div key={spec.label} className="relative flex min-w-0 flex-col items-center border-0 border-l border-solid border-[#dbe9e5] first:border-0 pt-5 sm:pt-0 sm:items-start sm:justify-center sm:pl-9">
                        <dt className="order-2 text-center text-[11.5px] leading-4 text-slate-600 sm:text-left">
                          <spec.Icon className="absolute left-1/2 top-0 size-4 -translate-x-1/2 text-[#02665e] sm:translate-x-0 sm:absolute sm:left-2 sm:top-1/2 sm:mb-0 sm:size-[18px] sm:-translate-y-1/2" aria-hidden />{spec.label}
                        </dt>
                        <dd className="order-1 m-0 text-center text-sm font-semibold leading-5 tabular-nums text-slate-950 sm:text-left">
                          {spec.value}
                          {spec.detail ? <span className="ml-1 text-xs font-medium text-slate-600"> {spec.detail}</span> : null}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
              {bedLayout || hasBeds || furnishing === "UNFURNISHED" || furnishing === "SEMI" ? (
                <div className="min-w-0 border-0 border-t border-solid border-[#dce7e3] bg-gradient-to-b from-[#f1f9f7] to-[#f8fafc] px-3 py-2.5 sm:px-4 sm:py-3">
                  <h4 className="m-0 mb-2 text-[11px] font-bold uppercase tracking-[0.09em] text-[#28645a]">{bedLayout ? "Bedroom layout and supplied beds" : "Beds supplied with this home"}</h4>
                  {bedLayout ? (
                    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] items-stretch gap-2 p-0">
                      {home.bedrooms.map((bedroom, bedroomIndex) => (
                        <li key={bedroomIndex} className="min-w-0 rounded-lg bg-white px-3 py-2.5 ring-1 ring-inset ring-[#dcebe6] only:max-w-sm">
                          <div className="flex min-w-0 items-center gap-2">
                            <DoorOpen className="size-4 shrink-0 text-[#02665e]" aria-hidden />
                            <h5 className="m-0 min-w-0 break-words text-sm font-semibold text-slate-950">{bedroom.name}</h5>
                          </div>
                          <BedroomBeds summary={bedroom.bedsSummary} furnishing={furnishing} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="max-w-sm rounded-md border border-solid border-[#d8e7e0] bg-white px-3">
                      <BedroomBeds summary={home.bedsSummary} furnishing={furnishing} />
                    </div>
                  )}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
