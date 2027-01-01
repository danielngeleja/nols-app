import { useIsFocused } from "@react-navigation/native";
import { ArrowRight, BedDouble, MapPin, Plus, Ticket, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { entryWords, placesLine, toGo } from "../events/eventWords";
import type { EventListItem, ProgrammeShort } from "../events/types";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { SponsorMark } from "./event/SponsorMark";

const MARK = 40;
const LIGHT = 26;

type Props = { event: EventListItem; programme: ProgrammeShort; today: string; onPress: () => void };

/** A sponsored event as the one ticket it is: the bed joined to the entry, and across the tear the days left. The day itself stands on the road above it. */
export function ProgrammeTicket({ event, programme, today, onPress }: Props) {
  const entry = entryWords(programme), left = toGo(event, today), places = programme.places ?? 0;
  const count = /^(\d+) (.+)$/.exec(left ?? ""), both = programme.stage === "SELLING" && places > 0;
  const bed: State = places ? "open" : "soon";
  const makers = programme.backers?.length ? programme.backers : programme.sponsors.map((name) => ({ name, provider: null }));
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      accessibilityLabel={`${event.name}, ${placesLine(event.places)}. ${left ?? "Dates to come"}. ${entry.title}, ${entry.note}. ${places} places to stay.`}
      style={({ pressed }) => [styles.ticket, pressed && styles.pressed]}>
      <View style={styles.main}>
        <View style={styles.top}>
          <View style={styles.flex}>
            <AppText variant="title" weight="extraBold" numberOfLines={2} style={styles.name}>{event.name}</AppText>
            <View style={styles.place}><MapPin color={colors.primary} size={15} /><AppText variant="label" tone="muted" numberOfLines={1}>{placesLine(event.places)}</AppText></View>
          </View>
          {makers[0] ? <SponsorMark backer={makers[0]} /> : null}
        </View>
        <View>
          <View style={styles.pair}>
            <Mark Icon={BedDouble} state={bed} />
            <View style={styles.wire}><Light /><View style={styles.plus}><Plus color={colors.primary} size={13} strokeWidth={3} /></View></View>
            <Mark Icon={Ticket} state={entry.state} />
          </View>
          <View style={styles.pair}>
            <Words title="Your bed" note={places ? `${places} ${places === 1 ? "place" : "places"}` : "joining now"} state={bed} />
            <Words title={entry.title} note={entry.note} state={entry.state} end />
          </View>
        </View>
      </View>
      <View style={styles.stub}>
        <View pointerEvents="none" style={styles.tear}><Svg width="100%" height={2}><Line x1="16" y1="1" x2="100%" y2="1" stroke="#8cc4b5" strokeWidth={2} strokeDasharray="6 6" /></Svg></View>
        <View pointerEvents="none" style={[styles.notch, styles.notchLeft]} /><View pointerEvents="none" style={[styles.notch, styles.notchRight]} />
        {count ? <AppText tone="inverse" weight="extraBold" maxFontSizeMultiplier={1.1} style={styles.number}>{count[1]}</AppText> : null}
        <AppText variant="body" weight="bold" tone="inverse" numberOfLines={2} style={styles.flex}>{count ? count[2] : left ?? "Dates to come"}</AppText>
        <AppText variant="label" weight="bold" numberOfLines={1} style={styles.left}>{both ? "Book both" : "See the event"}</AppText>
        <View style={styles.go}><ArrowRight color={colors.primary} size={18} strokeWidth={2.4} /></View>
      </View>
    </Pressable>
  );
}

type State = "open" | "soon" | "shut";

function Mark({ Icon, state }: { Icon: LucideIcon; state: State }) {
  return (
    <View style={[styles.mark, state === "soon" && styles.markSoon, state === "shut" && styles.markShut]}>
      <Icon color={state === "open" ? colors.white : state === "soon" ? colors.warningText : colors.mutedText} size={20} />
    </View>
  );
}

function Words({ title, note, state, end }: { title: string; note: string; state: State; end?: boolean }) {
  return (
    <View style={[styles.flex, end && styles.end]}>
      <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={state === "soon" && styles.soon}>{title}</AppText>
      <AppText variant="label" weight="semiBold" tone="muted" numberOfLines={1}>{note}</AppText>
    </View>
  );
}

/** A light that runs from the bed to the entry. */
function Light() {
  const still = useReducedMotion(), focused = useIsFocused();
  const go = useRef(new Animated.Value(0)).current;
  const [length, setLength] = useState(0);
  useEffect(() => {
    if (still || !focused || !length) return;
    const run = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(1600)
    ]));
    go.setValue(0);
    run.start();
    return () => { run.stop(); go.setValue(0); };
  }, [focused, go, length, still]);
  return (
    <View pointerEvents="none" onLayout={(e) => setLength(e.nativeEvent.layout.width)} style={styles.line}>
      <Animated.View style={[styles.light, { transform: [{ translateX: go.interpolate({ inputRange: [0, 1], outputRange: [-LIGHT, length] }) }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  ticket: { overflow: "hidden", borderRadius: radius.md, backgroundColor: colors.white },
  pressed: { opacity: 0.85 },
  main: { gap: spacing[4], padding: spacing[4], paddingBottom: spacing[5], borderWidth: 1, borderBottomWidth: 0, borderColor: "#b9ddd1", borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  top: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  name: { letterSpacing: -0.3 },
  place: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  pair: { flexDirection: "row", alignItems: "center" },
  end: { alignItems: "flex-end" },
  wire: { flex: 1, height: 22, marginBottom: 6, alignItems: "center", justifyContent: "center" },
  line: { position: "absolute", top: 10, left: 0, right: 0, height: 2, overflow: "hidden", backgroundColor: "#a9cfc3" },
  light: { width: LIGHT, height: 2, backgroundColor: colors.primary },
  plus: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, marginBottom: 6, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primary },
  markSoon: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  markShut: { borderColor: "#a9cfc3", backgroundColor: "#eef3f1" },
  soon: { color: colors.warningText },
  stub: { minHeight: 66, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[4], paddingVertical: 10, backgroundColor: "#063f3a" },
  tear: { position: "absolute", top: -1, left: 0, right: 16, height: 2 },
  notch: { position: "absolute", top: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.surface },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  number: { fontSize: 34, lineHeight: 40, letterSpacing: -1 },
  left: { color: "#7fe0c8" },
  go: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: colors.white }
});
