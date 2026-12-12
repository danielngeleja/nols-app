import { Bath, BedDouble, Building2, CalendarDays, Car, Check, ChevronDown, ChevronRight, CreditCard, DoorOpen, Download, House, KeyRound, Landmark, Minus, ShieldCheck, Sparkles, Users, X, Zap } from "lucide-react-native";
import { ReactNode, useState } from "react";
import { Image, type ImageSourcePropType, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { LongStayDetails, LongStayInspectionCheck, LongStayInspectionReport, LongStayUtility, PublicPropertyDetail } from "../properties";
import { HouseRules } from "../properties/propertyServices";
import { openLongStayPaymentGuide } from "../properties/longStayApi";
import { NormalizedRoom } from "../properties/roomSpec";
import { colors, radius, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppStack } from "./AppStack";
import { AppText } from "./AppText";
import { AmountText } from "./AmountText";
import { StayPrice } from "./DisplayPrice";
import { RoomAmenities } from "./RoomAmenities";
import { PropertyDescriptionBlock } from "./PropertyDescriptionBlock";
import { SheetModal, useSheetBottomInset } from "./SheetModal";
import visaLogo from "../../assets/payments/visa.png";
import mastercardLogo from "../../assets/payments/mastercard.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import mixxLogo from "../../assets/payments/mixx.png";
import airtelLogo from "../../assets/payments/airtel.png";
import halopesaLogo from "../../assets/payments/halopesa.png";

const groups = [
  { title: "Real and as listed", keys: ["MATCHES_LISTING", "LOCATION", "RIGHT_TO_LET"] },
  { title: "Everyday essentials", keys: ["WATER", "POWER", "SANITATION"] },
  { title: "Safe and sound", keys: ["SECURITY", "STRUCTURE", "SAFETY"] },
  { title: "Living comfort", keys: ["ACCESS", "FURNISHING", "UTILITIES_AS_LISTED"] }
];
const groupedKeys = new Set(groups.flatMap((group) => group.keys));
const statuses: Record<LongStayInspectionReport["status"], string> = {
  PENDING: "Visit pending",
  IN_REVIEW: "Report in review",
  FOLLOW_UP: "Follow-up needed",
  EXPIRED: "Inspection expired",
  PASSED: "Passed inspection"
};
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const furnishingLabels: Record<string, string> = {
  FURNISHED: "Furnished",
  SEMI: "Semi-furnished",
  UNFURNISHED: "Unfurnished"
};
const utilities: Record<LongStayUtility, string> = {
  water: "Water",
  electricity: "Electricity",
  internet: "Internet",
  security: "Security",
  serviceCharge: "Service charge"
};
const offerGroups = [
  { title: "Shared facilities", Icon: Building2, tint: "#eef1fb", ink: "#45568a", labels: [["Swimming pool", "Pool"], ["Gym"], ["Children’s play area"], ["Sports court", "Sports & games", "Sports and games"]] },
  { title: "Tenant services", Icon: Sparkles, tint: "#f9f1e3", ink: colors.warningText, labels: [["24-hour guard", "24h security", "Guard on duty, 24 hours", "Security guard"], ["Cleaning service"], ["Laundry service", "Laundry"]] },
  { title: "Safety", Icon: ShieldCheck, tint: "#edf4f7", ink: "#365c72", labels: [["First aid kit", "First aid"], ["Fire extinguisher"], ["CCTV"], ["Smoke alarm"]] }
];
const inspectionSteps = [
  { title: "Home visit", Icon: House },
  { title: "NoLSAF review", Icon: ShieldCheck },
  { title: "Reservations", Icon: KeyRound }
];
const inspectionProgress = {
  PENDING: { active: 0, heading: "An in-person visit comes first", detail: "A NoLSAF Sales Partner checks that the home matches the listing. Reservations can open after the home passes." },
  IN_REVIEW: { active: 1, heading: "NoLSAF is reviewing the visit", detail: "The home has been visited. NoLSAF checks the photos and checklist before publishing the report." },
  FOLLOW_UP: { active: 1, heading: "The home needs a follow-up", detail: "NoLSAF needs another check before this home can open for reservations." },
  EXPIRED: { active: 0, heading: "The home needs a fresh inspection", detail: "Reservations can reopen once the home passes a new in-person check." },
} satisfies Record<Exclude<LongStayInspectionReport["status"], "PASSED">, { active: number; heading: string; detail: string }>;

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
  reservationAction,
  enquiryActions,
  location,
  reviews
}: {
  property: PublicPropertyDetail;
  room?: NormalizedRoom;
  amenities: string[];
  includedServices: string[];
  houseRules: HouseRules | null;
  reservationAction: ReactNode;
  enquiryActions?: ReactNode;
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
  const furnishing = terms?.furnished ? furnishingLabels[terms.furnished] : null;
  const bedrooms = room?.bedrooms ?? [];
  const bedroomCount = property.totalBedrooms || bedrooms.length;
  const bathroomCount = property.totalBathrooms;
  const occupancy = terms?.residencyRules?.maxOccupants ?? (room?.maxGuestsPerUnit || property.maxGuests);
  const allAmenities = [...new Set([...amenities, ...includedServices, ...(room?.amenities ?? [])])];

  return (
    <AppStack gap={4}>
      {terms && terms.monthlyRent > 0 ? (
        <AppCard>
          <AppStack gap={3}>
            <View style={styles.between}>
              <AppText variant="titleSm" weight="bold" accessibilityRole="header">Lease terms</AppText>
              <View style={[styles.leaseBadge, availableNow && styles.leaseBadgeAvailable]}>
                {availableNow ? <View style={styles.leaseDot} /> : null}
                <AppText variant="caption" weight="semiBold" tone={availableNow ? "primary" : "muted"}>{availability}</AppText>
              </View>
            </View>
            <View style={[styles.between, styles.leasePrice]}>
              <View style={styles.flex}>
                <StayPrice amount={terms.monthlyRent} currency={terms.currency} showSettlementNote={false} variant="display" weight="extraBold" tone="primary" />
              </View>
              <AppText variant="caption" tone="muted">per month</AppText>
            </View>
            <View style={styles.leaseRow}>
              <CalendarDays size={16} color={colors.primary} />
              <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                {terms.maxTermMonths && terms.maxTermMonths > terms.minTermMonths
                  ? `${terms.minTermMonths}–${months(terms.maxTermMonths)}`
                  : `${months(terms.minTermMonths)} minimum`}
              </AppText>
              {furnishing ? <AppText variant="caption" weight="semiBold" tone="primary">{furnishing}</AppText> : null}
            </View>
            {terms.upfrontMonths > 0 || terms.depositAmount != null ? <MoveInCosts terms={terms} propertySlug={property.slug} /> : null}
            {reservationAction}
            {enquiryActions}
          </AppStack>
        </AppCard>
      ) : null}
      {report ? <InspectionSection key={property.id} report={report} /> : null}
      <AppCard style={styles.layoutCard}>
        <View style={styles.layoutTop}>
          <View style={styles.heading}>
            <View style={styles.icon}><House size={19} color={colors.primary} /></View>
            <AppStack gap={1} style={styles.flex}>
              <AppText variant="titleSm" weight="bold" accessibilityRole="header">
                {property.type === "APARTMENT" ? "Entire apartment" : "Entire home"}
              </AppText>
            </AppStack>
          </View>
          {bedroomCount || bathroomCount || occupancy ? (
            <View style={styles.facts}>
              {bedroomCount ? <LayoutFact Icon={BedDouble} label={bedroomCount === 1 ? "Bedroom" : "Bedrooms"} value={String(bedroomCount)} /> : null}
              {bathroomCount ? <LayoutFact Icon={Bath} label={bathroomCount === 1 ? "Bathroom" : "Bathrooms"} value={String(bathroomCount)} /> : null}
              {occupancy ? <LayoutFact Icon={Users} label={occupancy === 1 ? "Resident" : "Residents"} value={`Up to ${occupancy}`} /> : null}
            </View>
          ) : null}
        </View>
        {bedrooms.length ? (
          <View style={styles.bedrooms}>
            <AppText variant="bodySmall" weight="bold">Bedroom layout</AppText>
            <View style={styles.roomGrid}>
              {bedrooms.map((bedroom, index) => (
                <View key={index} style={styles.room}>
                  <View style={styles.heading}>
                    <DoorOpen size={16} color={colors.primary} />
                    <AppText variant="bodySmall" weight="bold" style={styles.flex}>{bedroom.name}</AppText>
                  </View>
                  {bedroom.bedsSummary ? (
                    <AppText variant="caption" tone="muted" style={styles.roomBeds}>{bedroom.bedsSummary}</AppText>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}
        <RoomAmenities presentation="home" items={allAmenities} bathItems={room?.bathItems} bathPrivate={room?.bathPrivate} />
      </AppCard>

      {description ? <PropertyDescriptionBlock key={property.id} title="The home" description={description} /> : null}
      <HomeOfferings amenities={allAmenities} includedServices={includedServices} safety={houseRules?.safetyMeasures} />
      {terms ? <LeasePolicies terms={terms} houseRules={houseRules} /> : null}
      {terms ? <PaymentMethods terms={terms} /> : null}
      {reviews}
      {location}
    </AppStack>
  );
}

function Amount({ amount, currency }: { amount: number; currency: string }) {
  return <StayPrice amount={amount} currency={currency} showSettlementNote={false} variant="bodySmall" weight="bold" />;
}

function MoveInCosts({ terms, propertySlug }: { terms: LongStayDetails; propertySlug: string }) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [guideError, setGuideError] = useState(false);
  const bottomInset = useSheetBottomInset(spacing[3]);
  const closeBreakdown = () => setShowBreakdown(false);
  const quote = terms.minimumLeasePrice;
  const discount = terms.minTermMonths >= 12 ? terms.discounts?.m12 ?? terms.discounts?.m6
    : terms.minTermMonths >= 6 ? terms.discounts?.m6 : 0;
  const scale = terms.currency.toUpperCase() === "TZS" ? 1 : 100;
  const monthlyMinor = Math.round(terms.monthlyRent * scale);
  const firstMonth = quote?.monthlyRent ?? Math.round(monthlyMinor * (100 - (discount ?? 0)) / 100) / scale;
  const upfrontMonths = quote?.upfrontMonths ?? terms.upfrontMonths;
  const balance = quote?.balanceDue ?? Math.round(firstMonth * scale) * Math.max(0, upfrontMonths - 1) / scale;
  const deposit = terms.depositAmount;
  const landlordTotal = deposit != null ? (Math.round(balance * scale) + Math.round(deposit * scale)) / scale : null;
  const total = upfrontMonths > 0 && landlordTotal != null
    ? (Math.round((quote?.bookingAmount ?? firstMonth) * scale) + Math.round(landlordTotal * scale)) / scale : null;
  const totalLabel = quote ? "Total through move-in" : "Rent and deposit through move-in";
  const laterMonths = terms.minTermMonths - upfrontMonths;
  async function downloadPaymentGuide() {
    setDownloading(true);
    setGuideError(false);
    try {
      await openLongStayPaymentGuide(propertySlug);
    } catch {
      setGuideError(true);
    } finally {
      setDownloading(false);
    }
  }
  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.costs, pressed && styles.breakdownPressed]}
        onPress={() => setShowBreakdown(true)}
        accessibilityRole="button"
        accessibilityHint="Shows the move-in costs and how payments are handled"
      >
        {total != null ? (
          <View style={[styles.between, styles.costTotal]}>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">{totalLabel}</AppText>
              <AppText variant="caption" tone="muted">{quote ? `For a ${terms.minTermMonths}-month lease` : "Plus the NoLSAF service fee"}</AppText>
            </View>
            <AmountText amount={total} currency={terms.currency} variant="body" />
          </View>
        ) : null}
        <View style={[styles.breakdownLink, total != null && styles.breakdownDivider]}>
          <AppText variant="bodySmall" weight="bold" tone="primary">View price breakdown</AppText>
          <ChevronRight color={colors.primary} size={18} />
        </View>
      </Pressable>
      <SheetModal visible={showBreakdown} onRequestClose={closeBreakdown}>
        <View style={styles.sheetOverlay}>
          <Pressable style={styles.sheetBackdrop} onPress={closeBreakdown} accessible={false} />
          <View style={[styles.priceSheet, { paddingBottom: bottomInset }]} accessibilityViewIsModal>
            <View style={styles.sheetHeader}>
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold" accessibilityRole="header">Price breakdown</AppText>
                <AppText variant="caption" tone="muted">Based on a {terms.minTermMonths}-month lease</AppText>
              </View>
              <Pressable style={styles.sheetClose} onPress={closeBreakdown} accessibilityRole="button" accessibilityLabel="Close price breakdown">
                <X size={19} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody}>
              <View style={styles.bookingPayment}>
                <PaymentStage Icon={CreditCard} title="Booking payment" detail="Pay NoLSAF once by card after both parties sign" />
                <View style={styles.paymentAmount}>
                  <AmountText amount={quote?.bookingAmount ?? firstMonth} currency={terms.currency} variant="title" tone="primary" />
                  <AppText variant="bodySmall" tone="muted">{quote ? "Includes the first month’s rent and the one-time service fee." : "First month’s rent. The one-time service fee is added at reservation."}</AppText>
                </View>
              </View>
              {balance > 0 || (deposit ?? 0) > 0 ? (
                <View style={styles.landlordPayment}>
                  <PaymentStage Icon={KeyRound} title="Move-in payment" detail="Pay the landlord after walking through the home" />
                  {landlordTotal != null ? <AmountText amount={landlordTotal} currency={terms.currency} variant="titleSm" /> : null}
                  {balance > 0 ? <CostLine label={`Remaining upfront rent · ${months(upfrontMonths - 1)}`} amount={balance} currency={terms.currency} /> : null}
                  {deposit != null && deposit > 0 ? (
                    <>
                      <CostLine label="Refundable security deposit" amount={deposit} currency={terms.currency} />
                      <AppText variant="caption" tone="muted">The landlord returns it within 14 days after you hand back the home and may deduct documented damage beyond normal wear and tear.</AppText>
                    </>
                  ) : null}
                </View>
              ) : null}
              {total != null ? (
                <View style={styles.sheetTotal}>
                  <View style={styles.flex}>
                    <AppText variant="bodySmall" weight="bold">{totalLabel}</AppText>
                    <AppText variant="caption" tone="muted">{quote ? "Booking and move-in payments combined" : "Plus the NoLSAF service fee"}</AppText>
                  </View>
                  <AmountText amount={total} currency={terms.currency} variant="titleSm" tone="primary" />
                </View>
              ) : null}
              {laterMonths > 0 ? <AppText variant="caption" tone="muted">{months(laterMonths)} of rent remain payable monthly after the prepaid period.</AppText> : null}
              <View style={styles.protectionBox}>
                <PaymentStage Icon={ShieldCheck} title="How NoLSAF protects your booking" detail="Keep your booking and card payment in the app." />
                <View style={styles.protectionDetails}>
                  <ProtectionPoint title="A home checked in person" detail="Reservations can open after the home passes inspection." />
                  <ProtectionPoint title="A record of what you agreed" detail="Your signed lease, receipt and move-in photos stay with your booking." />
                  <ProtectionPoint title="Help if something is wrong" detail="Report a problem in the app. A move-in dispute can pause release of the first month’s rent." />
                </View>
              </View>
            </ScrollView>
            {quote && propertySlug ? (
              <View style={styles.guideFooter}>
                {guideError ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">Could not download the guide. Try again.</AppText> : null}
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: downloading, busy: downloading }} disabled={downloading}
                  style={styles.guideButton} onPress={() => void downloadPaymentGuide()}>
                  <Download size={18} color={colors.card} />
                  <AppText variant="bodySmall" weight="bold" tone="inverse">{downloading ? "Opening payment guide…" : "Download payment guide PDF"}</AppText>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </SheetModal>
    </>
  );
}

function CostLine({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <View style={[styles.between, styles.fieldRow]}>
      <AppText variant="bodySmall" tone="muted" style={styles.flex}>{label}</AppText>
      <AmountText amount={amount} currency={currency} variant="bodySmall" />
    </View>
  );
}

function PaymentStage({ Icon, title, detail }: { Icon: typeof House; title: string; detail: string }) {
  return (
    <View style={styles.heading}>
      <View style={styles.icon}><Icon size={17} color={colors.primary} /></View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">{title}</AppText>
        <AppText variant="caption" tone="muted">{detail}</AppText>
      </View>
    </View>
  );
}

function ProtectionPoint({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={styles.protectionPoint}>
      <Check size={15} color={colors.primary} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
        <AppText variant="caption" tone="muted">{detail}</AppText>
      </View>
    </View>
  );
}

function SectionHeading({ Icon, title }: { Icon: typeof House; title: string }) {
  return (
    <View style={styles.heading}>
      <View style={styles.icon}><Icon size={17} color={colors.primary} /></View>
      <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.flex}>{title}</AppText>
    </View>
  );
}

function HomeOfferings({ amenities, includedServices, safety = [] }: { amenities: string[]; includedServices: string[]; safety?: string[] }) {
  const key = (label: string) => label.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const available = new Set([...amenities, ...safety].map(key));
  const parkingPattern = /^(?:(?:open|covered|free|paid) )?parking(?:\b|$)/i;
  const includedParking = includedServices.find((label) => parkingPattern.test(label));
  const parking = includedParking ?? amenities.find((label) => parkingPattern.test(label));
  const rows = offerGroups.map(({ title, Icon, tint, ink, labels }) => ({
    title, Icon, tint, ink, items: labels.filter((aliases) => aliases.some((label) => available.has(key(label)))).map(([label]) => label)
  })).filter(({ items }) => items.length);
  if (parking) rows.unshift({ title: "Parking", Icon: Car, tint: colors.brand[50], ink: colors.primary, items: [includedParking || /^free parking/i.test(parking) ? "Included in rent" : parking] });
  if (!rows.length) return null;
  return (
    <AppCard>
      <SectionHeading Icon={House} title="What this home offers" />
      {rows.map(({ title, Icon, tint, ink, items }) => (
        <View key={title} style={styles.offerRow}>
          <View style={[styles.icon, { backgroundColor: tint }]}><Icon size={18} color={ink} /></View>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold">{title}</AppText>
            <AppText variant="bodySmall" tone="muted" style={styles.offerDetails}>{items.join(" · ")}</AppText>
          </View>
        </View>
      ))}
    </AppCard>
  );
}

function LeasePolicies({ terms, houseRules }: { terms: LongStayDetails; houseRules: HouseRules | null }) {
  const utilityKeys = Object.keys(utilities) as LongStayUtility[];
  const included = utilityKeys.filter((key) => terms.utilities?.[key] === "INCLUDED");
  const paid = utilityKeys.filter((key) => terms.utilities?.[key] === "TENANT");
  const pets = terms.residencyRules?.petsAllowed ?? houseRules?.pets;
  const livingRules = [
    terms.noticePeriodDays ? ["Lease notice", `${terms.noticePeriodDays} days`] : null,
    terms.residencyRules?.maxOccupants ? ["Occupancy", `Up to ${terms.residencyRules.maxOccupants}`] : null,
    pets != null ? ["Pets", pets ? "Allowed" : "Not allowed"] : null
  ];
  const hasHouseRules = houseRules && (houseRules.other || houseRules.petsNote || houseRules.smoking != null || houseRules.safetyMeasures?.length);
  return (
    <>
      {included.length || paid.length ? (
        <AppCard>
          <SectionHeading Icon={Zap} title="Utilities and bills" />
          {included.length ? (
            <View style={styles.detailRow}>
              <Check size={17} color={colors.primary} />
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" tone="primary">Included in rent</AppText>
                <AppText variant="bodySmall" tone="muted">{included.map((key) => utilities[key]).join(" · ")}</AppText>
              </View>
            </View>
          ) : null}
          {paid.length ? (
            <View style={styles.detailRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">Paid separately</AppText>
                {paid.map((key) => {
                  const estimate = terms.billEstimates?.[key];
                  return (
                    <View key={key} style={[styles.between, styles.fieldRow]}>
                      <AppText variant="bodySmall" tone="muted" style={styles.flex}>{utilities[key]}</AppText>
                      {estimate != null ? (
                        <View style={styles.estimate}>
                          <Amount amount={estimate} currency={terms.currency} />
                          <AppText variant="caption" tone="muted">est. per month</AppText>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
        </AppCard>
      ) : null}
      {livingRules.some(Boolean) || hasHouseRules ? (
        <AppCard>
          <SectionHeading Icon={Users} title="Living rules" />
          {livingRules.map((rule) => rule ? (
            <View key={rule[0]} style={[styles.between, styles.fieldRow]}>
              <AppText variant="bodySmall" tone="muted">{rule[0]}</AppText>
              <AppText variant="bodySmall" weight="semiBold">{rule[1]}</AppText>
            </View>
          ) : null)}
          {hasHouseRules ? (
            <View style={styles.houseRules}>
              <AppText variant="bodySmall" weight="bold">House rules</AppText>
              {houseRules.smoking != null ? <AppText variant="bodySmall" tone="muted">{houseRules.smoking ? "No smoking" : "Smoking allowed"}</AppText> : null}
              {houseRules.petsNote ? <AppText variant="bodySmall" tone="muted">{houseRules.petsNote}</AppText> : null}
              {houseRules.other ? <AppText variant="bodySmall" tone="muted">{houseRules.other}</AppText> : null}
              {houseRules.safetyMeasures?.length ? <AppText variant="bodySmall" tone="muted">{houseRules.safetyMeasures.join(" · ")}</AppText> : null}
            </View>
          ) : null}
        </AppCard>
      ) : null}
    </>
  );
}

function PaymentMethods({ terms }: { terms: LongStayDetails }) {
  return (
    <AppCard>
      <SectionHeading Icon={CreditCard} title="Payment methods" />
      <View style={styles.paymentMethodGroup}>
        <View style={styles.between}>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold">Card through NoLSAF</AppText>
            <AppText variant="caption" tone="muted">One booking payment after signing</AppText>
          </View>
          <View style={styles.paymentLogos}>
            <PaymentLogo source={visaLogo} name="Visa" />
            <PaymentLogo source={mastercardLogo} name="Mastercard" />
          </View>
        </View>
      </View>
      {terms.upfrontMonths > 1 || (terms.depositAmount ?? 0) > 0 ? (
        <View style={styles.paymentMethodGroup}>
          <View style={styles.between}>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">Pay the landlord at move-in</AppText>
              <AppText variant="caption" tone="muted">Bank transfer or mobile money, as agreed in your lease</AppText>
            </View>
            <View style={styles.paymentLogo} accessible accessibilityLabel="Bank transfer"><Landmark size={20} color={colors.primary} /></View>
          </View>
          <View style={styles.paymentLogos}>
            <PaymentLogo source={mpesaLogo} name="M-Pesa" />
            <PaymentLogo source={mixxLogo} name="Mixx by Yas" />
            <PaymentLogo source={airtelLogo} name="Airtel Money" />
            <PaymentLogo source={halopesaLogo} name="HaloPesa" />
          </View>
          <AppText variant="caption" tone="muted">Mobile money providers depend on your landlord’s payment instructions.</AppText>
        </View>
      ) : null}
    </AppCard>
  );
}

function PaymentLogo({ source, name }: { source: ImageSourcePropType; name: string }) {
  return (
    <View style={styles.paymentLogo} accessible accessibilityLabel={name}>
      <Image source={source} style={styles.paymentLogoImage} resizeMode="contain" />
    </View>
  );
}

function LayoutFact({ Icon, label, value }: { Icon: typeof House; label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <AppText variant="body" weight="bold">{value}</AppText>
      <View style={styles.factLabel}><Icon size={13} color={colors.primary} /><AppText variant="caption" tone="muted" style={styles.flex}>{label}</AppText></View>
    </View>
  );
}

function InspectionProgress({ status }: { status: Exclude<LongStayInspectionReport["status"], "PASSED"> }) {
  const { active, heading, detail } = inspectionProgress[status];
  const needsAttention = status === "FOLLOW_UP" || status === "EXPIRED";
  return (
    <View style={styles.inspectionProgress}>
      <View style={styles.inspectionRoute}>
        {inspectionSteps.map(({ title, Icon }, index) => {
          const current = index === active;
          const done = index < active;
          const attention = current && needsAttention;
          const Marker = done ? Check : Icon;
          const state = done ? "complete" : attention ? "needs attention" : current ? "current stage" : "upcoming";
          return (
            <View key={title} style={styles.inspectionStop} accessible accessibilityLabel={`${title}, ${state}`}>
              <View style={styles.inspectionTrack}>
                <View style={[styles.inspectionLine, index === 0 ? styles.inspectionLineHidden : index <= active && styles.inspectionLineReached]} />
                <View style={[styles.inspectionHalo, current && styles.inspectionHaloCurrent, attention && styles.inspectionAttentionHalo]}>
                  <View style={[styles.inspectionMarker, done && styles.inspectionMarkerDone, current && styles.inspectionMarkerCurrent, attention && styles.inspectionMarkerAttention]}>
                    <Marker size={21} color={attention ? colors.warningText : current ? colors.card : done ? colors.primary : colors.softText} />
                  </View>
                </View>
                <View style={[styles.inspectionLine, index === inspectionSteps.length - 1 ? styles.inspectionLineHidden : done && styles.inspectionLineReached]} />
              </View>
              <AppText variant="caption" weight={current || done ? "bold" : "semiBold"} style={styles.inspectionStopLabel}
                tone={attention ? "warning" : current || done ? "primary" : "muted"}>{title}</AppText>
            </View>
          );
        })}
      </View>
      <View style={styles.inspectionNext}>
        <AppText variant="bodySmall" weight="bold">{heading}</AppText>
        <AppText variant="caption" tone="muted">{detail}</AppText>
      </View>
    </View>
  );
}

function InspectionSection({ report }: { report: LongStayInspectionReport }) {
  const [expanded, setExpanded] = useState(false);
  const passed = report.status === "PASSED";
  const applicable = report.checks.filter((item) => item.result !== "NA").length;
  const confirmed = report.checks.filter((item) => item.result === "PASS").length;
  const hasRecorded = report.checks.some((item) => item.result === "PASS" || item.result === "FAIL");
  const score = passed && applicable > 0 && hasRecorded ? Math.round(confirmed / applicable * 100) : null;
  const hasOptionalMiss = report.checks.some((item) => !item.required && item.result === "FAIL");
  const dated = [["Visited", report.visitedOn], ["Reviewed", report.reviewedOn], ["Valid through", report.validUntil]] as const;
  const checksByGroup = groups.map(({ title, keys }) => ({ title, checks: report.checks.filter((item) => keys.includes(item.key)) }));
  const otherChecks = report.checks.filter((item) => !groupedKeys.has(item.key));

  return (
    <AppCard>
      <AppStack gap={3}>
        <View style={styles.between}>
          <View style={[styles.heading, styles.flex]}>
            <View style={styles.icon}><ShieldCheck size={19} color={colors.primary} /></View>
            <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.flex}>
              {passed ? "Inspected in person" : "Home inspection"}
            </AppText>
          </View>
          {passed ? <AppText variant="caption" weight="bold" tone="primary">{statuses.PASSED}</AppText> : (
            <View style={[styles.inspectionStatus, (report.status === "FOLLOW_UP" || report.status === "EXPIRED") && styles.inspectionStatusAttention]}>
              <AppText variant="caption" weight="semiBold" tone={report.status === "FOLLOW_UP" || report.status === "EXPIRED" ? "warning" : "primary"}>
                {statuses[report.status]}
              </AppText>
            </View>
          )}
        </View>
        {report.status !== "PASSED" ? <InspectionProgress status={report.status} /> : null}
        {score != null ? (
          <View style={styles.heading}>
            <ScoreDial score={score} />
            <AppStack gap={1} style={styles.flex}>
              <AppText variant="caption" tone="muted">Inspection score</AppText>
              <AppText variant="body" weight="bold" tone="primary">{score === 100 ? "Excellent" : score >= 90 ? "Very good" : score >= 75 ? "Good" : "Fair"}</AppText>
              <AppText variant="caption" tone="muted">{confirmed} of {applicable} checks passed.</AppText>
            </AppStack>
          </View>
        ) : null}
        {dated.some(([, value]) => Boolean(value)) ? (
          <View style={styles.dates}>
            {dated.map(([label, value]) => value ? (
              <View key={label}>
                <AppText variant="caption" tone="muted">{label}</AppText>
                <AppText variant="caption" weight="bold">{formatDate(value)}</AppText>
              </View>
            ) : null)}
          </View>
        ) : null}
        {passed && report.checks.length ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.reportToggle} onPress={() => setExpanded(!expanded)}>
            <AppText variant="bodySmall" tone="primary" weight="bold">{expanded ? "Hide inspection report" : "View inspection report"}</AppText>
            <ChevronDown size={17} color={colors.primary} style={expanded ? styles.rotated : undefined} />
          </Pressable>
        ) : null}
        {expanded ? (
          <AppStack gap={2}>
            {hasOptionalMiss ? (
              <View style={styles.warning}>
                <AppText variant="caption" weight="bold">Some optional checks were not met. Every required check passed.</AppText>
              </View>
            ) : null}
            {checksByGroup.map(({ title, checks }) => checks.length ? <CheckGroup key={title} title={title} checks={checks} /> : null)}
            {otherChecks.length ? <CheckGroup title="Other checks" checks={otherChecks} /> : null}
          </AppStack>
        ) : null}
      </AppStack>
    </AppCard>
  );
}

function ScoreDial({ score }: { score: number }) {
  const circumference = 2 * Math.PI * 29;
  return (
    <View style={styles.dial} accessible accessibilityLabel={`Inspection score ${score} out of 100`}>
      <Svg width={70} height={70} viewBox="0 0 70 70" style={StyleSheet.absoluteFill}>
        <Circle cx={35} cy={35} r={29} fill="none" stroke={colors.brand[100]} strokeWidth={6} />
        <Circle cx={35} cy={35} r={29} fill="none" stroke={colors.primary} strokeWidth={6}
          strokeDasharray={[circumference, circumference]} strokeDashoffset={circumference * (1 - score / 100)}
          strokeLinecap="round" rotation={-90} originX={35} originY={35} />
      </Svg>
      <AppText variant="bodySmall" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={styles.dialScore}>
        {`${score}/100`}
      </AppText>
    </View>
  );
}

function CheckGroup({ title, checks }: { title: string; checks: LongStayInspectionCheck[] }) {
  const applicable = checks.filter((item) => item.result !== "NA");
  const passed = applicable.filter((item) => item.result === "PASS").length;
  return (
    <View style={styles.checkGroup}>
      <View style={styles.between}>
        <AppText variant="bodySmall" weight="bold">{title}</AppText>
        {applicable.length ? <AppText variant="caption" weight="bold" tone="primary">{passed}/{applicable.length}</AppText> : null}
      </View>
      <View style={styles.segments} importantForAccessibility="no-hide-descendants">
        {checks.map((check) => <View key={check.key} style={[styles.segment, check.result === "PASS" ? styles.pass : check.result === "FAIL" ? styles.fail : null]} />)}
      </View>
      {checks.map((check) => {
        const Icon = check.result === "PASS" ? Check : check.result === "FAIL" ? X : Minus;
        const tint = check.result === "PASS" ? colors.primary : check.result === "FAIL" ? colors.warning : colors.softText;
        const outcome = check.result === "PASS" ? "Passed" : check.result === "FAIL" ? "Not met" : check.result === "NA" ? "Not applicable" : "Not recorded";
        return (
          <View key={check.key} style={styles.check} accessible accessibilityLabel={`${outcome}. ${check.label}${check.required ? "" : " (optional)"}`}>
            <Icon size={15} color={tint} />
            <AppText variant="caption" tone="muted" style={styles.flex}>{check.label}{check.required ? "" : " · optional"}</AppText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  leaseBadge: { flexDirection: "row", alignItems: "center", gap: spacing[1], backgroundColor: colors.surface, paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radius.full },
  leaseBadgeAvailable: { backgroundColor: colors.brand[50] },
  leaseDot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: colors.primary },
  leasePrice: { flexWrap: "nowrap", alignItems: "baseline" },
  leaseRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  costs: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: "hidden" },
  costTotal: { padding: spacing[3], backgroundColor: colors.surface },
  breakdownPressed: { opacity: 0.72 },
  breakdownLink: { minHeight: 46, paddingHorizontal: spacing[3], flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  breakdownDivider: { borderTopWidth: 1, borderColor: colors.border },
  sheetOverlay: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2, 6, 23, 0.45)" },
  priceSheet: { maxHeight: "88%", borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, backgroundColor: colors.card, overflow: "hidden" },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], paddingHorizontal: spacing[4], borderBottomWidth: 1, borderColor: colors.border },
  sheetClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sheetBody: { padding: spacing[4], gap: spacing[3] },
  paymentMethodGroup: { borderTopWidth: 1, borderColor: colors.border, marginTop: spacing[3], paddingTop: spacing[3], gap: spacing[2] },
  paymentLogos: { flexDirection: "row", flexWrap: "wrap", gap: spacing[1] },
  paymentLogo: { width: 42, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  paymentLogoImage: { width: 30, height: 23 },
  sheetTotal: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing[3] },
  bookingPayment: { padding: spacing[3], gap: spacing[3], backgroundColor: colors.brand[50], borderRadius: radius.sm },
  paymentAmount: { gap: spacing[1], borderTopWidth: 1, borderColor: colors.brand[100], paddingTop: spacing[2] },
  landlordPayment: { padding: spacing[3], gap: spacing[2], borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  guideFooter: { paddingTop: spacing[2], paddingHorizontal: spacing[4], gap: spacing[2], borderTopWidth: 1, borderColor: colors.border },
  guideButton: { minHeight: 46, paddingHorizontal: spacing[3], paddingVertical: spacing[2], flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], backgroundColor: colors.primary, borderRadius: radius.sm },
  protectionBox: { padding: spacing[3], borderRadius: radius.sm, backgroundColor: colors.brand[50], gap: spacing[3] },
  protectionDetails: { gap: spacing[2] },
  protectionPoint: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] },
  offerRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], paddingTop: spacing[3], marginTop: spacing[3], borderTopWidth: 1, borderColor: colors.border },
  offerDetails: { marginTop: spacing[1] },
  detailRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], paddingTop: spacing[2], marginTop: spacing[2], borderTopWidth: 1, borderColor: colors.border },
  fieldRow: { paddingVertical: spacing[1], gap: spacing[2] },
  estimate: { alignItems: "flex-end" },
  houseRules: { paddingTop: spacing[2], marginTop: spacing[2], borderTopWidth: 1, borderColor: colors.border, gap: spacing[1] },
  inspectionStatus: { flexShrink: 1, backgroundColor: colors.brand[50], borderRadius: radius.sm, paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  inspectionStatusAttention: { backgroundColor: colors.warningSurface },
  inspectionProgress: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: "hidden" },
  inspectionRoute: { flexDirection: "row", paddingTop: spacing[3], paddingBottom: spacing[3] },
  inspectionStop: { flex: 1, minWidth: 0, alignItems: "center", gap: spacing[1] },
  inspectionTrack: { width: "100%", flexDirection: "row", alignItems: "center" },
  inspectionLine: { flex: 1, height: 2, backgroundColor: colors.border },
  inspectionLineReached: { backgroundColor: colors.primary },
  inspectionLineHidden: { opacity: 0 },
  inspectionHalo: { width: 52, height: 52, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  inspectionHaloCurrent: { backgroundColor: colors.brand[100] },
  inspectionAttentionHalo: { backgroundColor: colors.warningSurface },
  inspectionMarker: { width: 42, height: 42, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  inspectionMarkerDone: { backgroundColor: colors.brand[50], borderColor: colors.brand[100] },
  inspectionMarkerCurrent: { backgroundColor: colors.primary, borderColor: colors.primary },
  inspectionMarkerAttention: { backgroundColor: colors.warningSurface, borderColor: colors.warning },
  inspectionStopLabel: { textAlign: "center", paddingHorizontal: spacing[1] },
  inspectionNext: { gap: spacing[1], borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  heading: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  between: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  icon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  layoutCard: { padding: 0, overflow: "hidden" },
  layoutTop: { padding: spacing[3], gap: spacing[2] },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: spacing[3], borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing[2] },
  fact: { flex: 1, minWidth: 76 },
  factLabel: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  bedrooms: { padding: spacing[3], backgroundColor: colors.brand[50], borderTopWidth: 1, borderColor: colors.border, gap: spacing[2] },
  roomGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  room: { flexGrow: 1, flexBasis: "46%", minWidth: 105, padding: spacing[2], borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, gap: spacing[1] },
  roomBeds: { borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing[1] },
  dial: { width: 70, height: 70, alignItems: "center", justifyContent: "center" },
  dialScore: { width: 48, textAlign: "center", fontVariant: ["tabular-nums"] },
  dates: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing[2], padding: spacing[2], backgroundColor: colors.brand[50], borderRadius: radius.sm },
  reportToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: colors.border },
  rotated: { transform: [{ rotate: "180deg" }] },
  warning: { padding: spacing[2], borderRadius: radius.sm, backgroundColor: "#fff8e6" },
  checkGroup: { padding: spacing[2], borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, gap: spacing[1] },
  segments: { flexDirection: "row", gap: spacing[1], paddingVertical: spacing[1] },
  segment: { flex: 1, height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  pass: { backgroundColor: colors.primary },
  fail: { backgroundColor: colors.warning },
  check: { flexDirection: "row", alignItems: "flex-start", gap: spacing[1] }
});
