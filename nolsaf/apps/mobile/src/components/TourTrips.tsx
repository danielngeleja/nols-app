import { useIsFocused } from "@react-navigation/native";
import { ArrowRight, BadgeCheck, Mountain, Star } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Dimensions, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import type { FeaturedTourOperator } from "../tours";
import { stopWords } from "../tours/tourStops";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";
import { TourRoad } from "./TourRoad";

const PHOTO = 172;
const PEEK = 26;
const PHOTOS = 4;
const GO = 46;
const GAP = 4;
/** How long the car stands at a place. */
const STAND = 2800;

type Props = { operators: FeaturedTourOperator[]; loading: boolean; width: number; onOpen: (operator: FeaturedTourOperator) => void };

/** Each operator as a trip: its photos, the places on one line, and what the touched place costs. */
export function TourTrips({ operators, loading, width, onOpen }: Props) {
  const [page, setPage] = useState(0);
  const card = operators.length > 1 ? width - PEEK : width;
  const step = card + spacing[3];
  if (loading) return <View accessibilityLabel="Loading tours" style={styles.wait}><View style={styles.photo} /><View style={styles.waitLine} /></View>;
  return (
    <ScrollView horizontal scrollEnabled={operators.length > 1} showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={step} snapToAlignment="start"
      onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / step))} contentContainerStyle={styles.pages}>
      {operators.map((operator, i) => <Trip key={operator.key} operator={operator} width={card} shown={i === page} onOpen={() => onOpen(operator)} />)}
    </ScrollView>
  );
}

function Trip({ operator, width, shown, onOpen }: { operator: FeaturedTourOperator; width: number; shown: boolean; onOpen: () => void }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const [broken, setBroken] = useState<string[]>([]);
  const photos = operator.cardPhotos.filter((photo) => !broken.includes(photo)).slice(0, PHOTOS);
  const [turn, setTurn] = useState(0);
  const [step, setStep] = useState(0);
  /** A place was touched: the car stays there. */
  const [held, setHeld] = useState(false);
  const block = useRef<View>(null);
  const lean = useRef(new Animated.Value(0)).current;
  const count = operator.stops.length;
  const drives = shown && focused && !still && !held && count > 0;
  const moves = shown && focused && !still && photos.length > 1;

  useEffect(() => {
    if (!moves) return;
    const timer = setInterval(() => setTurn((now) => now + 1), 5000);
    return () => clearInterval(timer);
  }, [moves]);

  useEffect(() => {
    if (!drives) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      // Scrolled away: the car waits until the road is on the screen again.
      block.current?.measureInWindow((_x, y, _w, height) => {
        if (y + height > 0 && y < Dimensions.get("window").height) setStep((at) => (at + 1) % (count + 1));
      });
    }, STAND);
    return () => clearInterval(timer);
  }, [count, drives]);
  // Another tour slid in: this one starts from its first place next time.
  useEffect(() => { if (!shown) { setStep(0); setHeld(false); } }, [shown]);
  const arrived = count > 0 && step === count;
  useEffect(() => {
    const move = Animated.timing(lean, { toValue: arrived ? 4 : 0, duration: still ? 0 : 320, delay: arrived && !still ? 700 : 0, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [arrived, lean, still]);

  const now = photos.length ? photos[turn % photos.length] : null;
  const before = turn > 0 && photos.length > 1 ? photos[(turn - 1) % photos.length] : null;
  const drop = (photo: string) => setBroken((old) => (old.includes(photo) ? old : [...old, photo]));

  const place = operator.stops[Math.min(step, count - 1)];
  const words = place ? stopWords(place) : null;
  const rated = operator.averageRating != null && operator.totalRatings > 0;
  return (
    <View style={{ width }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`See the tours of ${operator.operatorName}`} onPress={onOpen} style={({ pressed }) => [styles.photo, pressed && styles.pressed]}>
        {/* The last photo stays under the new one while it fades in. */}
        {before ? <RemoteImage key={`before-${before}`} uri={before} fadeMs={0} style={StyleSheet.absoluteFill} /> : null}
        <RemoteImage key={`now-${turn}-${now}`} uri={now} fadeMs={700} placeholderColor="transparent" style={StyleSheet.absoluteFill} onFail={() => { if (now) drop(now); }} fallback={before ? null : <Mountain color={colors.brand[300]} size={34} />} />
      </Pressable>

      {count ? (
        <View ref={block} collapsable={false} style={styles.road}>
          <TourRoad places={operator.stops.map((item) => item.name)} step={step} end={GO / 2} gap={GAP} onPlace={(i) => { setHeld(true); setStep(i); }} />
        </View>
      ) : null}

      <View style={styles.foot}>
        <View style={styles.flex}>
          <View style={styles.name}>
            <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} style={styles.shrink}>{operator.operatorName}</AppText>
            <BadgeCheck accessibilityLabel="Approved" color={colors.primary} size={16} />
            {rated ? (
              <View accessible accessibilityLabel={`Rated ${operator.averageRating!.toFixed(1)} out of 5`} style={styles.rating}>
                <Star color={colors.primary} fill={colors.primary} size={12} />
                <AppText variant="label" weight="semiBold">{operator.averageRating!.toFixed(1)}</AppText>
              </View>
            ) : null}
          </View>
          {words ? (
            <AppText accessibilityLiveRegion={held ? "polite" : "none"} variant="label" tone="muted">
              {words.days}{words.days && words.price ? ", " : ""}
              {words.price ? <>from <AppText variant="label" weight="semiBold" tone="primary">{words.price}</AppText> per person</> : words.days ? "" : "Price on request"}
            </AppText>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open the tours of ${operator.operatorName}`} onPress={onOpen} style={({ pressed }) => [styles.go, pressed && styles.pressed]}>
          <Animated.View style={{ transform: [{ translateX: lean }] }}><ArrowRight color={colors.white} size={20} /></Animated.View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.85 },
  pages: { gap: spacing[3] },
  photo: { height: PHOTO, borderRadius: radius.sm, overflow: "hidden", backgroundColor: colors.brand[50] },
  road: { marginTop: spacing[2] },
  foot: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], marginTop: GAP },
  name: { flexDirection: "row", alignItems: "center", gap: 5 },
  rating: { flexDirection: "row", alignItems: "center", gap: 3 },
  go: { width: GO, height: GO, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  wait: { gap: spacing[3] },
  waitLine: { width: "60%", height: 14, borderRadius: 4, backgroundColor: colors.brand[50] }
});
