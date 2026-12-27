import { BedDouble, CalendarDays, MapPin, Wallet, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { type BarChoice, type BarPart, barWords, RENT_PICKS } from "../properties/longStayBar";
import { rentShort } from "../properties/rentRange";
import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const PARTS: Array<{ part: BarPart; Icon: typeof MapPin; name: string; wide: number }> = [
  { part: "area", Icon: MapPin, name: "Area", wide: 1.15 },
  { part: "beds", Icon: BedDouble, name: "Bedrooms", wide: 1 },
  { part: "months", Icon: CalendarDays, name: "Months", wide: 1 },
  { part: "rent", Icon: Wallet, name: "Monthly rent", wide: 1.1 }
];
const ALL = PARTS.reduce((sum, { wide }) => sum + wide, 0);
const ROW = 44;

type Pick = { key: string; label: string; said?: string; on: boolean; go: () => void; stay?: boolean };

/** One slim bar: area, bedrooms, months and rent. A touched part opens one line of answers, which closes once chosen. */
export function LongStayBar({ choice, places, onChange, onRange }: {
  choice: BarChoice;
  /** Regions that have homes. */
  places: string[];
  onChange: (next: Partial<BarChoice>) => void;
  onRange: () => void;
}) {
  const still = useReducedMotion();
  const [open, setOpen] = useState<BarPart | null>(null);
  const [writing, setWriting] = useState(false);
  const [width, setWidth] = useState(0);
  // The last opened line stays drawn while it folds away.
  const [shown, setShown] = useState<BarPart>("area");
  const fold = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const words = barWords(choice);
  const at = PARTS.findIndex(({ part }) => part === shown);
  const left = PARTS.slice(0, at).reduce((sum, { wide }) => sum + wide, 0) / ALL * width;

  useEffect(() => {
    const move = Animated.parallel([
      Animated.timing(fold, { toValue: open ? 1 : 0, duration: still ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.timing(slide, { toValue: left, duration: still ? 0 : 260, easing: Easing.out(Easing.cubic), useNativeDriver: false })
    ]);
    move.start();
    return () => move.stop();
  }, [fold, left, open, slide, still]);

  function show(part: BarPart | null) {
    if (part !== "area" || !writing) Keyboard.dismiss();
    setOpen(part);
    if (!part) return;
    setShown(part);
    setWriting(part === "area" && Boolean(choice.text));
  }

  const currency = choice.currency ?? "TZS";
  const any = (on: boolean, next: Partial<BarChoice>): Pick => ({ key: "any", label: "Any", on, go: () => onChange(next) });
  const picks: Record<BarPart, Pick[]> = {
    area: [
      any(!choice.region && !choice.text, { region: undefined, text: "" }),
      ...places.map((place) => ({ key: place, label: place, on: !choice.text && choice.region === place, go: () => onChange({ region: place, text: "" }) })),
      { key: "write", label: "Write a place", on: false, stay: true, go: () => setWriting(true) }
    ],
    beds: [any(!choice.beds, { beds: undefined }), ...[1, 2, 3, 4].map((beds) => ({ key: String(beds), label: `${beds}+`, said: `${beds} or more bedrooms`, on: choice.beds === beds, go: () => onChange({ beds }) }))],
    months: [any(!choice.months, { months: undefined }), ...[3, 6, 12, 24].map((months) => ({ key: String(months), label: String(months), said: `${months} months`, on: choice.months === months, go: () => onChange({ months }) }))],
    rent: [
      any(!choice.low && !choice.high && !choice.currency, { low: undefined, high: undefined, currency: undefined }),
      ...RENT_PICKS[currency].map((high) => ({ key: String(high), label: `to ${currency === "USD" ? "$" : ""}${rentShort(high)}`, said: `Up to ${high.toLocaleString("en-US")} ${currency}`, on: !choice.low && choice.high === high, go: () => onChange({ low: undefined, high, currency }) })),
      { key: "range", label: "Range", on: Boolean(choice.low), go: onRange }
    ]
  };

  return (
    <View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.bar}>
        {PARTS.map(({ part, Icon, name, wide }, i) => {
          const { words: said, set } = words[part];
          return (
            <Pressable key={part} accessibilityRole="button" accessibilityLabel={set ? `${name}, ${said}` : name} accessibilityState={{ expanded: open === part }}
              onPress={() => show(open === part ? null : part)} style={({ pressed }) => [styles.part, { flex: wide }, i > 0 && styles.beside, pressed && styles.pressed]}>
              <Icon size={16} color={colors.primary} />
              <AppText variant="label" weight={set ? "semiBold" : "regular"} tone={set ? "primary" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2} style={styles.shrink}>{said}</AppText>
            </Pressable>
          );
        })}
        {width ? <Animated.View pointerEvents="none" style={[styles.under, { width: PARTS[at].wide / ALL * width - 16, opacity: fold, transform: [{ translateX: slide }] }]} /> : null}
      </View>
      <Animated.View accessibilityElementsHidden={!open} importantForAccessibility={open ? "auto" : "no-hide-descendants"} pointerEvents={open ? "auto" : "none"}
        style={[styles.fold, { height: fold.interpolate({ inputRange: [0, 1], outputRange: [0, ROW] }), opacity: fold }]}>
        {shown === "area" && writing ? (
          <View style={styles.write}>
            <TextInput autoFocus={open === "area"} accessibilityLabel="Area or name of the home" placeholder="Area or name, such as Mbezi" placeholderTextColor={colors.softText}
              value={choice.text ?? ""} onChangeText={(text) => onChange({ region: undefined, text })} returnKeyType="search" onSubmitEditing={() => setOpen(null)} style={styles.input} />
            <Pressable accessibilityRole="button" accessibilityLabel="Clear the place" onPress={() => { onChange({ text: "" }); setWriting(false); Keyboard.dismiss(); }} style={styles.clear}><X size={17} color={colors.mutedText} /></Pressable>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.picks}>
            {picks[shown].map(({ key, label, said, on, go, stay }) => (
              <Pressable key={key} accessibilityRole="button" accessibilityLabel={said ?? label} accessibilityState={{ selected: on }} onPress={() => { go(); if (!stay) setOpen(null); }} style={styles.pick}>
                <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} maxFontSizeMultiplier={1.3}>{label}</AppText>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", height: 46, borderWidth: 1.5, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.card },
  part: { minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 5 },
  beside: { borderLeftWidth: 1, borderColor: colors.brand[100] },
  pressed: { opacity: 0.6 },
  shrink: { flexShrink: 1 },
  under: { position: "absolute", left: 8, bottom: -1.5, height: 2.5, borderRadius: 2, backgroundColor: colors.primary },
  fold: { overflow: "hidden" },
  picks: { flexGrow: 1, justifyContent: "space-between", gap: spacing[2] },
  pick: { height: ROW, minWidth: 44, paddingHorizontal: spacing[1], alignItems: "center", justifyContent: "center" },
  write: { height: ROW, flexDirection: "row", alignItems: "center" },
  input: { flex: 1, minWidth: 0, height: ROW, paddingVertical: 0, color: colors.ink, fontSize: 14, fontFamily: fonts.regular },
  clear: { width: 44, height: ROW, alignItems: "center", justifyContent: "center" }
});
