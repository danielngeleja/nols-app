import { ShieldCheck } from "lucide-react-native";
import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PublicPropertyDetail } from "../properties";
import type { HomeFurnishing } from "../properties/furnishing";
import { HouseRules } from "../properties/propertyServices";
import { NormalizedRoom } from "../properties/roomSpec";
import { colors, radius, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppStack } from "./AppStack";
import { AppText } from "./AppText";
import { StayPrice } from "./DisplayPrice";
import { HomeFurniture } from "./HomeFurniture";
import { HomeMonth } from "./HomeMonth";
import { InspectionSeal } from "./InspectionSeal";
import { LeaseBreakdown } from "./LeaseBreakdown";
import { LeaseMoments } from "./LeaseMoments";
import { PropertyDescriptionBlock } from "./PropertyDescriptionBlock";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date);
}

function months(value: number) {
  return `${value} ${value === 1 ? "month" : "months"}`;
}

export function LongStayPropertyContent({
  property,
  room,
  amenities,
  includedServices,
  houseRules,
  roomCode = null,
  furnishing,
  unitPicker,
  reservationAction,
  enquiryActions,
  closedNote,
  location,
  reviews
}: {
  property: PublicPropertyDetail;
  room?: NormalizedRoom;
  amenities: string[];
  includedServices: string[];
  houseRules: HouseRules | null;
  roomCode?: string | null;
  /** What the home comes with, when the owner said it. */
  furnishing?: HomeFurnishing | null;
  /** Where the home lets several unit types by the month. */
  unitPicker?: ReactNode;
  reservationAction: ReactNode;
  enquiryActions?: ReactNode;
  /** Why nobody can ask, visit or book yet. */
  closedNote?: { title: string; detail: string } | null;
  location?: ReactNode;
  reviews: ReactNode;
}) {
  const terms = property.longStay;
  const description = property.description?.trim();
  const report = terms?.inspectionReport;
  const inspectionComplete = report?.status === "PASSED";
  const availableNow = terms?.open && terms.availableNow && !terms.reserved;
  const availability = terms?.reserved ? "Reserved" : availableNow ? "Available now" :
    report && !inspectionComplete ? "Opens after inspection" :
    !terms?.open ? "Reservations unavailable" :
    terms.availableFrom ? `Available from ${formatDate(terms.availableFrom)}` : "Availability on request";
  const lower = terms?.minimumLeasePrice && terms.minimumLeasePrice.monthlyRent < terms.monthlyRent ? terms.minimumLeasePrice.monthlyRent : null;
  const bedrooms = room?.bedrooms ?? [];
  const bedroomCount = property.totalBedrooms || bedrooms.length;
  const occupancy = terms?.residencyRules?.maxOccupants ?? (room?.maxGuestsPerUnit || property.maxGuests);
  const allAmenities = [...new Set([...amenities, ...includedServices, ...(room?.amenities ?? [])])];

  return (
    <AppStack gap={4}>
      {terms && terms.monthlyRent > 0 ? (
        <AppCard>
          <AppStack gap={3}>
            <View style={styles.between}>
              <AppText variant="titleSm" weight="bold" accessibilityRole="header">Rent this home</AppText>
              <View style={styles.availability}>
                {availableNow ? <View style={styles.leaseDot} /> : null}
                <AppText variant="label" weight={availableNow ? "semiBold" : "regular"} tone={availableNow ? "primary" : "muted"}>{availability}</AppText>
              </View>
            </View>
            {unitPicker}
            <View>
              <View style={styles.rent}>
                <StayPrice amount={terms.monthlyRent} currency={terms.currency} showSettlementNote={false} variant="title" weight="extraBold" tone="primary" containerStyle={styles.shrink} />
                <AppText variant="label" tone="muted">a month</AppText>
              </View>
              <AppText variant="label" tone="muted">
                {terms.maxTermMonths && terms.maxTermMonths > terms.minTermMonths
                  ? `${terms.minTermMonths} to ${months(terms.maxTermMonths)}`
                  : `${months(terms.minTermMonths)} or more`}
              </AppText>
              {lower ? <AppText variant="label" weight="semiBold" tone="primary">{lower.toLocaleString("en-US")} {terms.currency} a month for a {terms.minTermMonths}-month lease</AppText> : null}
            </View>
            {terms.upfrontMonths > 0 || terms.depositAmount != null ? (
              <View>
                <LeaseMoments terms={terms} />
                <LeaseBreakdown key={roomCode ?? "home"} terms={terms} propertySlug={property.slug} roomCode={roomCode} />
              </View>
            ) : null}
            {reservationAction}
            {enquiryActions}
            {closedNote ? (
              <View style={styles.closed}>
                <ShieldCheck size={22} color={colors.primary} />
                <View style={styles.flex}>
                  <AppText variant="label" weight="semiBold">{closedNote.title}</AppText>
                  <AppText variant="label" tone="muted">{closedNote.detail}</AppText>
                </View>
              </View>
            ) : null}
          </AppStack>
        </AppCard>
      ) : null}
      {furnishing ? <HomeFurniture key={`comes-${roomCode ?? "home"}`} furnishing={furnishing} /> : null}
      {report ? <InspectionSeal key={`check-${property.id}`} report={report} /> : null}
      <HomeMonth terms={terms} room={room} bathrooms={property.totalBathrooms} bedroomCount={bedroomCount} people={occupancy}
        amenities={allAmenities} includedServices={includedServices} houseRules={houseRules} ownBeds={furnishing?.ownBeds} />
      {description ? <PropertyDescriptionBlock key={`words-${property.id}`} description={description} /> : null}
      {reviews}
      {location}
    </AppStack>
  );
}

const styles = StyleSheet.create({
  availability: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: spacing[1] },
  rent: { flexDirection: "row", alignItems: "baseline", gap: spacing[2] },
  shrink: { flexShrink: 1 },
  closed: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100], paddingTop: spacing[3] },
  leaseDot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: colors.primary },
  flex: { flex: 1, minWidth: 0 },
  between: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
});
