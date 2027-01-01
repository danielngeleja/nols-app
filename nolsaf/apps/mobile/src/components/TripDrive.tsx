import { useIsFocused } from "@react-navigation/native";
import { ArrowRight } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import type { TripScene } from "../tours/tripScene";
import { AppText } from "./AppText";
import { GROUND, LAND, TALL, TripCar, TripHills, TripPlace, TripSky, TripWheel } from "./TripScenery";

/** How much slower than the road the far hills pass. */
const FAR = 0.3;
const TAB = 112;
const WHEEL = 24;

export type TripChoice = {
  title: string; scene: TripScene; days: number | null; nights: number | null; /** The length in the operator's words, when it is not a number of days. */ length?: string;
  price: string | null; /** What is included, in a few words. */ packed: string; /** What sets it apart, such as the lowest price. */ badge?: string;
};
const daysOf = ({ days, length }: TripChoice) => (days ? `${days} ${days === 1 ? "day" : "days"}` : length ?? "");

/** Every trip is a place along one road. Swipe, or touch a price, and the car drives there; the chosen price opens into that trip. */
export function TripDrive({ trips, onOpen }: { trips: TripChoice[]; onOpen: (index: number) => void }) {
  const still = useReducedMotion(), focused = useIsFocused();
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState(0);
  const road = useRef<ScrollView | null>(null), tabs = useRef<ScrollView | null>(null);
  const x = useRef(new Animated.Value(0)).current, enter = useRef(new Animated.Value(0)).current;
  const idle = useRef(new Animated.Value(0)).current, sky = useRef(new Animated.Value(0)).current, words = useRef(new Animated.Value(1)).current;
  const many = trips.length, now = Math.min(at, many - 1), trip = trips[now];
  const tab = width ? Math.max(TAB, width / many) : TAB;
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
    useNativeDriver: true,
    listener: (event: { nativeEvent: { contentOffset: { x: number } } }) => { if (width) setAt(Math.max(0, Math.min(many - 1, Math.round(event.nativeEvent.contentOffset.x / width)))); }
  }), [many, width, x]);

  // The car arrives once, when the picture is first seen.
  useEffect(() => {
    if (!width) return;
    if (still) enter.setValue(1);
    else Animated.timing(enter, { toValue: 1, duration: 1100, delay: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [enter, still, width]);
  useEffect(() => {
    if (still || !focused) return;
    const run = Animated.parallel([
      Animated.loop(Animated.sequence([0, 1].map((side) => Animated.timing(idle, { toValue: 1 - side, duration: 420, easing: Easing.inOut(Easing.sin), useNativeDriver: true })))),
      Animated.loop(Animated.sequence([0, 1].map((side) => Animated.timing(sky, { toValue: 1 - side, duration: 14000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }))))
    ]);
    run.start();
    return () => run.stop();
  }, [focused, idle, sky, still]);
  useEffect(() => {
    tabs.current?.scrollTo({ x: Math.max(0, now * tab - (width - tab) / 2), animated: true });
    if (still) return words.setValue(1);
    words.setValue(0);
    const show = Animated.timing(words, { toValue: 1, duration: 260, useNativeDriver: true });
    show.start();
    return () => show.stop();
  }, [now, still, tab, width, words]);

  if (!trip) return null;
  const whole = width * many, drive = (index: number) => road.current?.scrollTo({ x: index * width, animated: !still });
  const along = (rate: number) => Animated.multiply(x, -rate);
  // A wheel turns once for every length of its own edge, on the way in and from trip to trip.
  const turn = Animated.add(Animated.divide(x, Math.PI * WHEEL), enter.interpolate({ inputRange: [0, 1], outputRange: [-2, 0] })).interpolate({ inputRange: [-2, 0, 100], outputRange: ["-720deg", "0deg", "36000deg"] });
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.whole}>
      <View style={styles.picture}>
        {width ? (
          <>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={StyleSheet.absoluteFill}><TripSky width={width} /></View>
              {/* The sun sinks a little with every trip. */}
              <Animated.View style={[styles.glow, { left: width * 0.56, transform: [{ translateX: along(0.06) }, { translateY: x.interpolate({ inputRange: [0, Math.max(1, whole)], outputRange: [0, 46] }) }] }]}><View style={styles.sun} /></Animated.View>
              <Animated.View style={[styles.cloud, { left: width * 0.5, top: 44, transform: [{ translateX: sky.interpolate({ inputRange: [0, 1], outputRange: [-30, 60] }) }] }]} />
              <Animated.View style={[styles.cloud, styles.cloudSmall, { left: width * 0.3, top: 92, transform: [{ translateX: sky.interpolate({ inputRange: [0, 1], outputRange: [40, -30] }) }] }]} />
              <Animated.View style={[styles.layer, { transform: [{ translateX: along(FAR) }] }]}><TripHills width={width + width * (many - 1) * FAR + 260} /></Animated.View>
              <Animated.View style={[styles.layer, styles.row, { transform: [{ translateX: along(1) }] }]}>
                {trips.map(({ scene }, i) => <View key={i} style={{ width, height: TALL }}>{Math.abs(i - now) <= 1 ? <TripPlace scene={scene} width={width} /> : null}</View>)}
              </Animated.View>
              <View style={styles.land} />
              <Animated.View style={[styles.layer, styles.row, styles.marks, { transform: [{ translateX: along(1) }] }]}>
                {Array.from({ length: Math.ceil(whole / 46) + 2 }, (_, i) => <View key={i} style={styles.mark} />)}
              </Animated.View>
              <Animated.View style={[styles.car, { transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [-150, 0] }) }] }]}>
                <Animated.View style={{ transform: [{ translateY: idle.interpolate({ inputRange: [0, 1], outputRange: [0, 1.6] }) }] }}><TripCar /></Animated.View>
                {[15, 76].map((left) => <Animated.View key={left} style={[styles.wheel, { left, transform: [{ rotate: turn }] }]}><TripWheel /></Animated.View>)}
              </Animated.View>
            </View>
            <Animated.ScrollView ref={road} horizontal pagingEnabled scrollEnabled={many > 1} showsHorizontalScrollIndicator={false} overScrollMode="never" bounces={false} scrollEventThrottle={16} onScroll={onScroll} style={StyleSheet.absoluteFill}>
              {trips.map((each, i) => (
                <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${[each.title, daysOf(each), each.price ? `${each.price} per person` : "price on request", each.badge].filter(Boolean).join(", ")}. See this trip`} onPress={() => onOpen(i)} style={[styles.page, { width }]}>
                  <View style={styles.flex}>
                    {each.days ? <View style={styles.days}><AppText variant="display" weight="extraBold" tone="inverse" maxFontSizeMultiplier={1} style={styles.number}>{each.days}</AppText><AppText variant="titleSm" weight="bold" tone="inverse" maxFontSizeMultiplier={1.1}>{each.days === 1 ? "day" : "days"}</AppText></View>
                      : each.length ? <AppText variant="titleSm" weight="bold" tone="inverse" numberOfLines={2}>{each.length}</AppText> : null}
                    {each.nights ? <AppText variant="bodySmall" tone="inverse" maxFontSizeMultiplier={1.1}>{each.nights} {each.nights === 1 ? "night" : "nights"}</AppText> : null}
                  </View>
                  {each.badge ? <AppText variant="bodySmall" weight="bold" tone="inverse" style={styles.badge}>{each.badge}</AppText> : null}
                </Pressable>
              ))}
            </Animated.ScrollView>
          </>
        ) : null}
      </View>
      {many > 1 && width ? (
        <ScrollView ref={tabs} horizontal showsHorizontalScrollIndicator={false} scrollEnabled={tab * many > width + 1} bounces={false} style={styles.tabs}>
          <View style={styles.row}>
            <Animated.View style={[styles.open, { width: tab, transform: [{ translateX: Animated.multiply(x, tab / width) }] }]} />
            {trips.map((each, i) => (
              <Pressable key={i} accessibilityRole="tab" accessibilityState={{ selected: i === now }} accessibilityLabel={`${each.title}, ${daysOf(each)}, ${each.price ?? "price on request"}`} onPress={() => drive(i)} style={[styles.tab, { width: tab }]}>
                {i > 0 && i !== now && i - 1 !== now ? <View style={styles.divide} /> : null}
                <AppText variant="bodySmall" weight="extraBold" tone={i === now ? "primary" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{each.price ?? "On request"}</AppText>
                <AppText variant="label" tone="muted" numberOfLines={1}>{daysOf(each)}</AppText>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`See ${trip.title}`} onPress={() => onOpen(now)} style={({ pressed }) => [styles.foot, pressed && styles.pressed]}>
        <Animated.View style={[styles.flex, { opacity: words }]}>
          <AppText variant="titleSm" weight="bold" numberOfLines={2}>{trip.title}</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{many === 1 && trip.price ? `${trip.price} per person` : trip.packed || daysOf(trip)}</AppText>
        </Animated.View>
        <View style={styles.door}><ArrowRight color={colors.white} size={21} strokeWidth={2.4} /></View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  row: { flexDirection: "row" },
  // From one side of the phone to the other: a road does not end at a margin.
  whole: { marginHorizontal: -spacing[4], overflow: "hidden", backgroundColor: colors.card },
  picture: { height: TALL, overflow: "hidden", backgroundColor: colors.primary },
  layer: { position: "absolute", left: 0, top: 0 },
  glow: { position: "absolute", top: 62, width: 92, height: 92, borderRadius: 46, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(238,250,247,0.18)" },
  sun: { width: 62, height: 62, borderRadius: 31, backgroundColor: "#e3f6f1" },
  cloud: { position: "absolute", width: 78, height: 9, borderRadius: 5, backgroundColor: "rgba(238,250,247,0.28)" },
  cloudSmall: { width: 46, height: 7 },
  land: { position: "absolute", left: 0, right: 0, top: GROUND, bottom: 0, backgroundColor: LAND },
  marks: { top: GROUND + 30, left: -20, gap: 22 },
  mark: { width: 24, height: 3, borderRadius: 2, backgroundColor: "rgba(185,226,216,0.5)" },
  car: { position: "absolute", left: spacing[4], top: GROUND - 32, width: 170, height: 62 },
  wheel: { position: "absolute", top: 36, width: WHEEL, height: WHEEL },
  page: { height: TALL, flexDirection: "row", alignItems: "flex-start", paddingHorizontal: spacing[4], paddingTop: 14 },
  days: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  number: { letterSpacing: -1 },
  badge: { marginTop: 8 },
  tabs: { flexGrow: 0, backgroundColor: colors.brand[50] },
  open: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.card },
  tab: { minHeight: 54, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  divide: { position: "absolute", left: 0, top: 13, bottom: 13, width: 1.5, backgroundColor: colors.brand[200] },
  foot: { minHeight: 82, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: 12 },
  door: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
