import { useIsFocused } from "@react-navigation/native";
import { ArrowRight, BedDouble, Check } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { nightsInWords, overlaps, type EventMark } from "../../events/eventEntry";
import { fetchEventMark } from "../../events/eventsApi";
import { money } from "../../events/eventWords";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { NightToRun } from "./NightToRun";

type Props = {
  propertyId: number;
  checkIn: string;
  checkOut: string;
  /** The nights to take; without any, the guest only wants to see the dates. */
  onNights: (nights: { checkIn: string; checkOut: string } | null) => void;
  onOpen: (slug: string) => void;
};

/**
 * This place hosts a sponsored event. One small ticket: its name and entry, the road from
 * this place to the finish, and the nights to take. Silent for every other place.
 */
export function EventMarkLine({ propertyId, checkIn, checkOut, onNights, onOpen }: Props) {
  const [mark, setMark] = useState<EventMark | null>(null);
  const still = useReducedMotion(), open = useIsFocused();
  const go = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let mounted = true;
    fetchEventMark(propertyId).then((found) => { if (mounted) setMark(found); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [propertyId]);
  const runs = Boolean(mark) && open && !still;
  useEffect(() => {
    go.setValue(0);
    if (!runs) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(900)
    ]));
    loop.start();
    return () => loop.stop();
  }, [go, runs]);
  if (!mark) return null;

  const nights = mark.checkIn && mark.checkOut ? { checkIn: mark.checkIn, checkOut: mark.checkOut } : null;
  const chosen = Boolean(nights && overlaps({ checkIn, checkOut }, nights));
  const Icon = chosen ? Check : BedDouble;
  return (
    <View style={styles.ticket}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${mark.title}, ${mark.dates}. ${mark.soldOut ? "Entries are sold out" : `Entry ${money(mark.fee)}`}. Open the event.`} onPress={() => onOpen(mark.slug)} style={({ pressed }) => pressed && styles.pressed}>
        <View style={styles.words}>
          <View style={styles.about}>
            <AppText variant="body" weight="extraBold" numberOfLines={2} style={styles.name}>{mark.title}</AppText>
            <AppText variant="label" tone="muted" numberOfLines={1}>{mark.dates}</AppText>
            <AppText variant="label" weight="bold" tone={mark.soldOut ? "muted" : "primary"} numberOfLines={1}>{mark.soldOut ? "Entries sold out" : `Entry ${money(mark.fee)}`}</AppText>
          </View>
          <NightToRun go={runs ? go : null} open={!mark.soldOut} />
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => onNights(chosen ? null : nights)}
        accessibilityLabel={chosen ? "Your nights cover the event. See them" : nights ? `Sleep here ${nightsInWords(nights)}` : "Choose your nights here"}
        style={({ pressed }) => [styles.stub, chosen && styles.stubOn, pressed && styles.pressed]}>
        <View pointerEvents="none" style={[styles.notch, styles.notchLeft]} /><View pointerEvents="none" style={[styles.notch, styles.notchRight]} />
        <Icon color={chosen ? colors.primary : colors.white} size={18} strokeWidth={2.2} />
        <AppText variant="bodySmall" weight="bold" tone={chosen ? "primary" : "inverse"} style={styles.flex}>{chosen ? "Your event nights" : "Sleep here"}</AppText>
        <AppText variant="bodySmall" weight="semiBold" tone={chosen ? "primary" : "inverse"}>{chosen ? nightsInWords({ checkIn, checkOut }) : nights ? nightsInWords(nights) : "Choose nights"}</AppText>
        {chosen ? null : <ArrowRight color={colors.white} size={18} strokeWidth={2.4} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  ticket: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#b9ddd1", backgroundColor: colors.white },
  pressed: { opacity: 0.85 },
  words: { flexDirection: "row", alignItems: "flex-end", gap: spacing[2], paddingLeft: spacing[4], backgroundColor: colors.brand[50] },
  about: { flex: 1, minWidth: 0, alignSelf: "center", paddingVertical: 9 },
  name: { letterSpacing: -0.2 },
  stub: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[4] + 2, backgroundColor: colors.primary },
  stubOn: { backgroundColor: colors.brand[100] },
  notch: { position: "absolute", top: -6, width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: "#b9ddd1", backgroundColor: colors.surface },
  notchLeft: { left: -7 },
  notchRight: { right: -7 }
});
