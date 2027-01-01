import { Building2, Check, Droplets, Equal, House, Receipt, ShieldCheck, Users, Wifi, Zap } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { LongStayDetails, LongStayUtility } from "../properties";
import { monthCost } from "../properties/leaseMoments";
import type { HouseRules } from "../properties/propertyServices";
import type { NormalizedRoom } from "../properties/roomSpec";
import { colors, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";
import { BedroomPlan } from "./BedroomPlan";
import { StayPrice } from "./DisplayPrice";
import { RoomAmenities } from "./RoomAmenities";

const BILL_ICONS: Record<LongStayUtility, typeof House> = { water: Droplets, electricity: Zap, internet: Wifi, security: ShieldCheck, serviceCharge: Receipt };
// Each name with the other ways owners write it.
const BUILDING = [["Pool", "Swimming pool"], ["Gym"], ["Children’s play area"], ["Sports court", "Sports & games", "Sports and games"], ["Laundry", "Laundry service"], ["Cleaning", "Cleaning service"], ["Guard day and night", "24-hour guard", "24h security", "Guard on duty, 24 hours"], ["Security guard"]];
const SAFETY = [["First aid kit", "First aid"], ["Fire extinguisher"], ["CCTV"], ["Smoke alarm"]];
const PARKING = /^(?:(?:open|covered|free|paid) )?parking(?:\b|$)/i;
const NODE = 30;
const key = (label: string) => label.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const count = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;
const sentence = (words: string[]) => { const text = words.join(", "); return text.charAt(0).toUpperCase() + text.slice(1); };

/** The home from above, then one line that adds up what a month there costs. */
export function HomeMonth({ terms, room, bathrooms, bedroomCount, people, amenities, includedServices, houseRules, ownBeds }: {
  terms?: LongStayDetails | null;
  room?: NormalizedRoom;
  bathrooms: number | null | undefined;
  bedroomCount: number;
  people: number | null | undefined;
  amenities: string[];
  includedServices: string[];
  houseRules: HouseRules | null;
  /** The bedrooms the tenant brings a bed to. */
  ownBeds?: boolean[];
}) {
  const bedrooms = (room?.bedrooms ?? []).map((bedroom, i) => ({ ...bedroom, ownBed: ownBeds?.[i] }));
  const facts = [bedroomCount ? count(bedroomCount, "bedroom") : "", bathrooms ? count(bathrooms, "bathroom") : "", people ? `up to ${people} ${people === 1 ? "person" : "people"}` : ""].filter(Boolean);
  const measures = houseRules?.safetyMeasures ?? [];
  const has = new Set([...amenities, ...measures].map(key));
  const found = (names: string[][]) => names.filter((ways) => ways.some((way) => has.has(key(way)))).map(([name]) => name);
  const parkingInside = includedServices.some((label) => PARKING.test(label)) || amenities.some((label) => /^free parking/i.test(label));
  const parking = parkingInside ? undefined : amenities.find((label) => PARKING.test(label));
  const building = [...(parking ? [parking] : []), ...found(BUILDING)];
  const told = new Set(SAFETY.flat().map(key));
  const safety = [...found(SAFETY), ...measures.filter((label) => !told.has(key(label)))];
  const pets = terms?.residencyRules?.petsAllowed ?? houseRules?.pets;
  const rules = sentence([
    pets != null ? (pets ? "pets are welcome" : "no pets") : "",
    houseRules?.smoking != null ? (houseRules.smoking ? "no smoking" : "smoking is allowed") : "",
    terms?.noticePeriodDays ? `${count(terms.noticePeriodDays, "day")}’ notice to leave` : ""
  ].filter(Boolean));
  const notes = [houseRules?.petsNote, houseRules?.other].filter((note): note is string => Boolean(note?.trim()));
  const cost = terms && terms.monthlyRent > 0 ? monthCost(terms) : null;
  const inside = [...(cost?.inside ?? []), ...(parkingInside ? ["Parking"] : [])];
  return (
    <AppCard>
      <AppText variant="titleSm" weight="bold" accessibilityRole="header">A month in this home</AppText>
      {bedrooms.length ? <View style={styles.plan}><BedroomPlan bedrooms={bedrooms} /></View> : null}
      {facts.length ? <AppText variant="label" tone="muted" style={styles.facts}>{sentence(facts)}</AppText> : null}
      <RoomAmenities presentation="home" items={[...new Set(amenities)]} bathItems={room?.bathItems} bathPrivate={room?.bathPrivate} />
      {terms && cost && (inside.length || cost.extras.length) ? (
        <View style={styles.sum}>
          <Stop Icon={House} title="Rent" first last={false} end={<Price amount={cost.rent} currency={terms.currency} />} />
          {inside.length ? <Stop Icon={Check} title="Already inside it" detail={inside.join(", ")} last={!cost.extras.length} /> : null}
          {cost.extras.map((bill, i) => (
            <Stop key={bill.key} Icon={BILL_ICONS[bill.key]} open title={bill.name} last={cost.total == null && i === cost.extras.length - 1}
              detail={bill.amount == null ? "You pay it yourself, ask us how much" : "You pay it yourself, about"}
              end={bill.amount != null ? <Price plus amount={bill.amount} currency={terms.currency} /> : undefined} />
          ))}
          {cost.total != null ? <Stop Icon={Equal} title={cost.complete ? "Your real month" : "With the bills we know"} last end={<Price strong amount={cost.total} currency={terms.currency} />} /> : null}
        </View>
      ) : null}
      {building.length ? <Fact Icon={Building2} title="In the building" words={building.join(", ")} /> : null}
      {safety.length ? <Fact Icon={ShieldCheck} title="For your safety" words={safety.join(", ")} /> : null}
      {rules || notes.length ? <Fact Icon={Users} title="To live here" words={[rules, ...notes].filter(Boolean).join("\n")} /> : null}
    </AppCard>
  );
}

function Price({ amount, currency, plus, strong }: { amount: number; currency: string; plus?: boolean; strong?: boolean }) {
  return (
    <View style={styles.price}>
      {plus ? <AppText variant="bodySmall" weight="semiBold" tone="muted">+</AppText> : null}
      <StayPrice amount={amount} currency={currency} showSettlementNote={false} variant={strong ? "titleSm" : "bodySmall"} weight={strong ? "bold" : "semiBold"} tone={strong ? "primary" : "default"} />
    </View>
  );
}

/** One stop on the line. Bills paid apart from the rent are open rings. */
function Stop({ Icon, title, detail, end, open, first, last }: { Icon: typeof House; title: string; detail?: string; end?: ReactNode; open?: boolean; first?: boolean; last: boolean }) {
  return (
    <View style={styles.stop}>
      <View pointerEvents="none" style={[styles.line, first && styles.lineFirst, last && styles.lineLast]} />
      <View style={[styles.node, open && styles.nodeOpen]}><Icon size={15} color={open ? colors.primary : colors.white} /></View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight={open ? "regular" : "semiBold"}>{title}</AppText>
        {detail ? <AppText variant="caption" tone="muted">{detail}</AppText> : null}
      </View>
      {end}
    </View>
  );
}

function Fact({ Icon, title, words }: { Icon: typeof House; title: string; words: string }) {
  return (
    <View style={styles.fact}>
      <Icon size={20} color={colors.primary} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
        <AppText variant="label" tone="muted">{words}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  plan: { marginTop: spacing[3] },
  facts: { marginTop: spacing[2] },
  sum: { marginTop: spacing[2] },
  stop: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], minHeight: 48 },
  line: { position: "absolute", left: NODE / 2 - 1, top: 0, bottom: 0, width: 2, backgroundColor: colors.brand[100] },
  lineFirst: { top: "50%" },
  lineLast: { bottom: "50%" },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  nodeOpen: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.brand[400] },
  price: { flexShrink: 0, maxWidth: "52%", flexDirection: "row", alignItems: "center", gap: spacing[1] },
  fact: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], paddingTop: spacing[3], marginTop: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] }
});
