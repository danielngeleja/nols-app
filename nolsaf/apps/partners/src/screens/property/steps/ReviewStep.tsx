import { AppButton, AppText } from "@nolsaf/native-ui";
import { View } from "react-native";
import { capacityOf, inventoryTotals, propertyHouseRules, propertyReadiness, propertyTypeLabel } from "../propertyContract";
import { longStayTermsForServer } from "../longStayTerms";
import { photoAreaLabel } from "../photoAreas";
import { Section, StepPage } from "../propertyForm";
import type { PropertyDraft } from "../types";

const labelOf = (key: string) => ({ m6: "6 months or longer", m12: "12 months or longer", maxGuestsPerUnit: "Guests per unit", minTermMonths: "Minimum lease months", maxTermMonths: "Maximum lease months", upfrontMonths: "Months paid upfront", monthlyRent: "Monthly rent", securityDepositMonths: "Deposit in months", residencyRules: "Residency rules", freeUnitsPerDay: "Included units per day", perDayTzs: "Estimated daily cost (TZS)" } as Record<string,string>)[key] || key.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());
const display = (value: unknown): string => value == null || value === "" ? "Not specified" : typeof value === "boolean" ? value ? "Yes" : "No" : Array.isArray(value) ? value.map(display).join(", ") : typeof value === "object" ? Object.entries(value).map(([key, item]) => `${labelOf(key)}: ${display(item)}`).join(" · ") : String(value).replaceAll("_", " ");
export function ReviewStep({ draft: d, savedId, saving, onJumpTo, onSubmit }: { draft: PropertyDraft; savedId: number | null; saving: boolean; onJumpTo: (step: number) => void; onSubmit: () => void }) {
  const totals = inventoryTotals(d.roomsSpec); const checks = propertyReadiness(d); const monthly = d.rentalMode === "LONG_STAY";
  const line = (label: string, value: unknown) => <AppText key={label} variant="bodySmall">{labelOf(label)}: {display(value)}</AppText>;
  const section = (step: number, title: string, content: React.ReactNode) => <Section title={title}>{content}<AppButton title="Edit section" variant="ghost" disabled={saving} onPress={() => onJumpTo(step)} /></Section>;
  return <StepPage>
    <AppText variant="titleSm" weight="bold">Review your complete listing</AppText>
    <AppText variant="caption" tone="muted">{savedId ? `Draft ${savedId}` : "Save this draft before submitting"}</AppText>
    <Section title="Readiness">{checks.map(c => <View key={c.step}>{line(`Section ${c.step}`, c.error || "Ready")}{c.error ? <AppButton title="Complete section" variant="ghost" disabled={saving} onPress={() => onJumpTo(c.step)} /> : null}</View>)}</Section>
    {section(1, "Property and location", <>{line("Name", d.title)}{line("Type", d.type === "OTHER" ? d.otherType : propertyTypeLabel(d.type))}{line("Hotel rating", d.hotelStar)}{line("Building", d.buildingType)}{line("Floors", d.totalFloors)}{line("Address", [d.apartment, d.street, d.ward, d.district, d.regionName, d.zip, d.country].filter(Boolean).join(", "))}{line("Coordinates", `${d.latitude}, ${d.longitude}`)}{line("Tourism site", d.tourismSiteName)}{line("Site placement", d.parkPlacement)}</>)}
    {section(2, "Listing setup", <>{line("Rental period", monthly ? "Monthly / long stay" : "Nightly")}{line("Booking style", { ROOM: "By room", ENTIRE_UNIT: "Entire place", UNITS: "Separate self-contained units" }[d.bookingMode])}{line("Event hire included", d.eventHireIncluded)}</>)}
    {section(3, "Rooms, units and bedrooms", <>{line("Inventory", `${totals.units} rooms / units · ${totals.bedrooms} bedrooms · ${totals.guests} guests`)}{d.roomsSpec.map(r => <Section key={r._localId} title={r.type === "Other" ? r.otherType : r.type}>
      {line("Quantity", r.count)}{line("Guests per room / unit", capacityOf(r))}{!monthly ? <>{line("Nightly price (TZS)", r.pricePerNight)}{line("Included guests", r.includedGuests ?? capacityOf(r))}{line("Extra guest fee (TZS)", r.extraGuestFee ?? 0)}</> : null}
      {r.bedrooms?.map((b, i) => line(b.name || `Bedroom ${i + 1}`, `${b.sleeps} guests; ${Object.entries(b.beds).map(([k, n]) => `${n} ${k}`).join(", ")}`))}{line("Beds", Object.entries(r.beds).map(([k, n]) => `${n} ${k}`).join(", "))}{line("Floor distribution", r.floorDistribution || {})}{line("Private bathroom", r.bathroomPrivate)}{line("Bathroom items", r.bathroomItems.join(", "))}{line("Towel colour", r.towelColor)}{line("Smoking allowed", r.smokingAllowed)}{line("Amenities", r.amenities.join(", "))}{line("Description", r.description)}{line("Photos", r.photos.length)}
    </Section>)}{line("Floor uses", d.floorUses)}
      {monthly ? <Section title="Monthly lease terms">{Object.entries(longStayTermsForServer(d.longStay)).map(([key, value]) => line(key, value))}</Section> : null}
    </>)}
    {section(4, "Services and surroundings", <>{Object.entries(d.services).filter(([k]) => k !== "nearbyFacilities").map(([key, value]) => line(key.replace(/([A-Z])/g, " $1"), value))}{d.services.nearbyFacilities.map(f => line(f.name, [f.type, f.ownership, `${f.distanceKm || "—"} km`, f.reachableBy.join(", "), f.url].filter(Boolean).join(" · ")))}</>)}
    {section(5, "Details and living rules", <>{line("Bathrooms", d.totalBathrooms)}{line("Description", d.description)}{line("Group bookings", d.acceptGroupBookings)}{Object.entries(propertyHouseRules(d)).map(([key, value]) => line(key, value))}{line("Payment methods", d.paymentModes.join(", "))}{line("Free cancellation", d.freeCancellation)}</>)}
    {section(6, "Property photos", <>{line("Total", d.photos.length)}{d.photos.map((url, i) => line(`Photo ${i + 1}${i === 0 ? " (cover)" : ""}`, d.photoAreas[url] ? photoAreaLabel(d.photoAreas[url]) : "Unlabelled"))}</>)}
    {d.eventHireIncluded && !monthly ? section(7, "Optional event hire", <>{line("Status", d.eventStatus || "Draft")}{line("Photos", d.eventPhotos.length)}{line("Consent to separate review", d.eventConsent)}{d.eventTerms ? Object.entries(d.eventTerms).map(([key, value]) => line(key, value)) : line("Details", "Not completed")}</>) : null}
    <AppText variant="caption" tone="muted">Confirm the details are accurate. Accommodation and optional event hire have separate approval checks.</AppText>
    <AppButton title="Submit property for review" loading={saving} onPress={onSubmit} />
  </StepPage>;
}
