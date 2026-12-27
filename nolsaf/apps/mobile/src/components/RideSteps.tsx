import { Bus, CalendarDays, Check, ChevronRight, Clock3, type LucideIcon, MapPin, Plane, Search, Ship, TrainFront } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { barDay } from "../properties/stayBar";
import { colors, radius, spacing } from "../theme";
import { ARRIVAL_WAYS, arrivalDays, arrivalTimes, arrivalWay, eatDay, meetSpots, openTimeAt, type PickupCategory, type RankedPickupPoint } from "../transport";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { CalendarRangeSheet } from "./CalendarRangeSheet";
import { PickupPickerSheet } from "./PickupPickerSheet";

const ICONS: Record<PickupCategory, LucideIcon> = { airport: Plane, bus_terminal: Bus, train_station: TrainFront, ferry_port: Ship };
const TIME = 66;
type Step = "where" | "when" | "meet";

export type RidePlan = { placeId: string; day: string; time: string; meet: string; number: string };

type Props = {
  plan: RidePlan;
  onPlan: (plan: RidePlan) => void;
  /** Places a ride can start from, nearest first. */
  places: RankedPickupPoint[];
  /** Whether we know how far the places are. */
  measured: boolean;
  checkIn: string;
  /** The way of arriving opened first. */
  way?: PickupCategory;
};

/** Where, when and where to meet: three steps on one line, one open at a time. */
export function RideSteps({ plan, onPlan, places, measured, checkIn, way: first }: Props) {
  const today = eatDay();
  const place = places.find((point) => point.id === plan.placeId) ?? null;
  const ways = useMemo(() => ARRIVAL_WAYS.filter((way) => places.some((point) => point.category === way.category)), [places]);
  const [wanted, setWanted] = useState<PickupCategory | null>(() => first && places.some((point) => point.category === first) ? first : null);
  const way = arrivalWay(wanted ?? place?.category ?? ways[0]?.category ?? "airport");
  const near = places.filter((point) => point.category === way.category).slice(0, 3);
  const days = useMemo(() => arrivalDays(checkIn, plan.day, today), [checkIn, plan.day, today]);
  const times = arrivalTimes(plan.day);
  const spots = place ? meetSpots(place) : [];

  const [step, setStep] = useState<Step | null>(!place ? "where" : !plan.time ? "when" : !plan.meet ? "meet" : null);
  const [typing, setTyping] = useState(Boolean(place && plan.meet && !spots.includes(plan.meet)));
  const [searching, setSearching] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const strip = useRef<ScrollView>(null);

  useEffect(() => {
    // A new day, or stay dates changed: open the times at the chosen one.
    if (step === "when") strip.current?.scrollTo({ x: openTimeAt(arrivalTimes(plan.day), plan.time) * TIME, animated: false });
    // Not on every touch of a time, or the strip would jump under the finger.
  }, [plan.day, step]);

  useEffect(() => {
    // New stay dates take the time away: ask again.
    if (!plan.time) setStep((open) => open ?? "when");
  }, [plan.time]);

  function choosePlace(id: string) {
    const next = places.find((point) => point.id === id);
    if (!next) return;
    const same = id === plan.placeId;
    onPlan(same ? plan : { ...plan, placeId: id, meet: "", number: next.category === place?.category ? plan.number : "" });
    setWanted(null);
    if (!same) setTyping(false);
    setStep(plan.time ? (same && plan.meet ? null : "meet") : "when");
  }
  function chooseDay(day: string) {
    onPlan({ ...plan, day, time: arrivalTimes(day).includes(plan.time) ? plan.time : "" });
  }
  function chooseTime(time: string) {
    onPlan({ ...plan, time });
    setStep(plan.meet ? null : "meet");
  }

  const PlaceIcon = place ? ICONS[place.category] : MapPin;
  return (
    <View>
      <Row Icon={PlaceIcon} done={Boolean(place)} open={step === "where"} ready onOpen={() => setStep(step === "where" && place ? null : "where")}
        ask="How do you arrive?" answer={place?.shortLabel ?? ""}>
        <View accessibilityRole="radiogroup" style={styles.ways}>
          {ways.map((item) => {
            const Icon = ICONS[item.category];
            const on = item.category === way.category;
            return (
              <Pressable key={item.category} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setWanted(item.category)} style={[styles.way, on && styles.wayOn]}>
                <Icon color={on ? colors.primary : colors.softText} size={18} />
                <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} maxFontSizeMultiplier={1.15}>{item.name}</AppText>
              </Pressable>
            );
          })}
        </View>
        {near.map((point) => (
          <Pressable key={point.id} accessibilityRole="button" accessibilityState={{ selected: point.id === plan.placeId }} onPress={() => choosePlace(point.id)} style={({ pressed }) => [styles.place, pressed && styles.pressed]}>
            <AppText variant="bodySmall" weight={point.id === plan.placeId ? "semiBold" : "regular"} tone={point.id === plan.placeId ? "primary" : "default"} style={styles.flex}>{point.shortLabel}</AppText>
            {measured ? <AppText variant="caption" tone="muted">{Math.max(1, Math.round(point.distanceKm))} km</AppText> : null}
            <ChevronRight color={colors.softText} size={16} />
          </Pressable>
        ))}
        {places.length > near.length ? (
          <Pressable accessibilityRole="button" onPress={() => setSearching(true)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Search color={colors.primary} size={15} />
            <AppText variant="label" weight="semiBold" tone="primary">Search all places</AppText>
          </Pressable>
        ) : null}
      </Row>

      <Row Icon={Clock3} done={Boolean(plan.time)} open={step === "when"} ready={Boolean(place)} onOpen={() => setStep(step === "when" && plan.time ? null : "when")}
        ask={place ? arrivalWay(place.category).ask : "When do you arrive?"} answer={plan.time ? `${barDay(plan.day)}, ${plan.time} EAT` : ""}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {days.map((day) => <Touch key={day} on={day === plan.day} name={day === today ? "Today" : barDay(day)} onPress={() => chooseDay(day)} />)}
          <Pressable accessibilityRole="button" accessibilityLabel="Another day" onPress={() => setCalendar(true)} style={styles.calendar}><CalendarDays color={colors.primary} size={20} /></Pressable>
        </ScrollView>
        {times.length ? (
          <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: openTimeAt(times, plan.time) * TIME, y: 0 }}>
            {times.map((time) => <View key={time} style={styles.time}><Touch on={time === plan.time} name={time} onPress={() => chooseTime(time)} /></View>)}
          </ScrollView>
        ) : <AppText variant="label" tone="muted">It is too late today. Choose another day.</AppText>}
        <AppText variant="caption" tone="muted">Tanzania time (EAT)</AppText>
      </Row>

      <Row Icon={MapPin} done={Boolean(plan.meet.trim())} open={step === "meet"} ready={Boolean(place && plan.time)} last onOpen={() => setStep(step === "meet" && plan.meet.trim() ? null : "meet")}
        ask="Where should the driver wait?" answer={[plan.meet.trim(), plan.number.trim()].filter(Boolean).join(", ")}>
        <View style={styles.spots}>
          {spots.map((spot) => <Touch key={spot} on={!typing && spot === plan.meet} name={spot} onPress={() => { setTyping(false); onPlan({ ...plan, meet: spot }); }} />)}
          <Touch on={typing} name="Somewhere else" onPress={() => { if (!typing) { setTyping(true); onPlan({ ...plan, meet: "" }); } }} />
        </View>
        {typing ? <AppInput label="Where exactly" value={plan.meet} onChangeText={(meet) => onPlan({ ...plan, meet })} placeholder="For example the café by the gate" maxLength={120} /> : null}
        <AppInput label={`${way.number}, if you know it`} value={plan.number} onChangeText={(number) => onPlan({ ...plan, number })} autoCapitalize="characters" autoCorrect={false} maxLength={40} />
        {plan.meet.trim() ? (
          <Pressable accessibilityRole="button" onPress={() => setStep(null)} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
            <Check color={colors.white} size={16} strokeWidth={2.6} />
            <AppText variant="label" weight="semiBold" tone="inverse">Done</AppText>
          </Pressable>
        ) : null}
      </Row>

      <PickupPickerSheet visible={searching} selectedId={plan.placeId || null} points={places} title="Where do you arrive?" subtitle="Places a ride can take you from" onClose={() => setSearching(false)} onSelect={(point) => choosePlace(point.id)} />
      <CalendarRangeSheet visible={calendar} mode="single" title="The day you arrive" checkIn={plan.day} checkOut="" minimumDate={today} onClose={() => setCalendar(false)} onApply={(day) => { setCalendar(false); if (day) chooseDay(day); }} />
    </View>
  );
}

function Row({ Icon, done, open, ready, last, ask, answer, onOpen, children }: {
  Icon: LucideIcon; done: boolean; open: boolean; ready: boolean; last?: boolean; ask: string; answer: string; onOpen: () => void; children: React.ReactNode;
}) {
  return (
    <View style={!last && styles.step}>
      {last ? null : <View style={[styles.line, done && styles.lineOn]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={answer ? `${ask} ${answer}. Change` : ask} accessibilityState={{ expanded: open, disabled: !ready }} disabled={!ready} onPress={onOpen} style={styles.head}>
        <View style={[styles.mark, (done || open) && styles.markOn]}><Icon color={done || open ? colors.white : colors.softText} size={15} /></View>
        <View style={styles.flex}>
          {answer && !open
            ? <AppText variant="bodySmall" weight="semiBold">{answer}</AppText>
            : <AppText variant="bodySmall" weight={open ? "semiBold" : "regular"} tone={open ? "default" : "soft"}>{ask}</AppText>}
        </View>
        {answer && !open ? <AppText variant="label" weight="semiBold" tone="primary">Change</AppText> : null}
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

function Touch({ on, name, onPress }: { on: boolean; name: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [styles.touch, on && styles.touchOn, pressed && !on && styles.pressed]}>
      <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "inverse" : "default"} maxFontSizeMultiplier={1.15}>{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  step: { paddingBottom: spacing[2] },
  line: { position: "absolute", left: 14, top: 36, bottom: -8, width: 2, backgroundColor: colors.brand[100] },
  lineOn: { backgroundColor: colors.primary },
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  mark: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  markOn: { backgroundColor: colors.primary },
  body: { marginLeft: 30 + spacing[3], gap: spacing[2], paddingBottom: spacing[2] },
  ways: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.brand[100] },
  way: { flex: 1, minHeight: 50, alignItems: "center", justifyContent: "center", gap: 3, borderBottomWidth: 2, borderColor: "transparent", marginBottom: -1 },
  wayOn: { borderColor: colors.primary },
  place: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  link: { minHeight: 44, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6 },
  strip: { gap: 6, alignItems: "center" },
  time: { width: TIME, paddingRight: 6 },
  calendar: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  spots: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  touch: { minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing[2], borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  touchOn: { backgroundColor: colors.primary },
  done: { minHeight: 44, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[4], borderRadius: radius.md, backgroundColor: colors.primary }
});
