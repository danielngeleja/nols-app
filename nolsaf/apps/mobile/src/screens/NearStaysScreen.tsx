import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, Car, ChevronRight, House, SearchX } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Polyline } from "react-native-svg";

import { AppText, LoadProblem } from "../components";
import { AskDock } from "../components/near/AskDock";
import { LiveMap, type MapHandle, type MapMark } from "../components/near/LiveMap";
import { GoalMark, PriceMark, TownMark } from "../components/near/marks";
import { MapCredit } from "../components/MapCredit";
import { RemoteImage } from "../components/RemoteImage";
import { tidyTitle } from "../cancellations/words";
import type { RootStackParamList } from "../navigation/types";
import { bunch, type MapView, placeOn, type Size, viewOf } from "../near/mapView";
import { ANY_SIZE, bedrooms, type Drive, fetchNearDrive, fetchNearStays, fullPrice, keepAsk, kmWords, type NearAsk, type NearStay, type NearStays, pinPrice, SPOT_NAME } from "../near/nearPlace";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "NearStays">;
const CARD = 100;

/** The stays around the place, on a map that keeps the page. One strip under it holds the stay, the choices, and our team when nothing fits. */
export function NearStaysScreen({ navigation, route }: Props) {
  const { width } = useWindowDimensions(), dates = route.params.dates ?? null;
  const [ask, setAsk] = useState<NearAsk>(route.params.ask), { place, per, size: beds } = ask;
  const [answer, setAnswer] = useState<{ ask: NearAsk; near: NearStays } | null>(null), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  const [size, setSize] = useState<Size | null>(null);
  const [at, setAt] = useState(0), [touched, setTouched] = useState(false);
  const [drives, setDrives] = useState<Record<string, Drive | null>>({});
  const map = useRef<MapHandle>(null), cards = useRef<FlatList<NearStay>>(null);

  useEffect(() => {
    let here = true;
    setFailed(false);
    fetchNearStays(ask, dates).then((near) => { if (!here) return; setAnswer({ ask, near }); setAt(0); setTouched(false); cards.current?.scrollToOffset({ offset: 0, animated: false }); void keepAsk(ask); }).catch(() => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [again, ask, dates]);

  const busy = !failed && answer?.ask !== ask, stays = useMemo(() => answer?.near.stays ?? [], [answer]);
  const chosen = stays[at] as NearStay | undefined, drive = chosen ? drives[chosen.slug] : undefined, near = answer?.near;

  // The road is asked for once for each stay; without it a dotted line stands.
  useEffect(() => {
    if (!chosen || drive !== undefined || chosen.km === 0) return;
    let here = true;
    const soon = setTimeout(() => { fetchNearDrive(chosen.slug, place).catch(() => null).then((found) => { if (here) setDrives((all) => ({ ...all, [chosen.slug]: found })); }); }, 250);
    return () => { here = false; clearTimeout(soon); };
  }, [chosen, drive, place]);

  const pick = useCallback((i: number, fromCards?: boolean) => { setAt(i); setTouched(true); if (!fromCards) cards.current?.scrollToOffset({ offset: i * width, animated: true }); }, [width]);
  const look = useMemo(() => {
    const points = !chosen ? [place.at] : touched ? [place.at, chosen.at, ...(drive?.line ?? [])] : [place.at, ...stays.map((stay) => stay.at)];
    return { key: `${place.at}|${touched ? chosen?.slug : stays.map(({ slug }) => slug).join()}`, points, closest: points.length > 1 ? 15.5 : 13, edge: Math.min(76, width / 5) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the road arriving late does not move the map again
  }, [chosen, place.at, stays, touched, width]);
  const marks = useCallback((view: MapView): MapMark[] => {
    if (!size) return [];
    const mine = chosen && placeOn(chosen.at, view, size);
    const others = stays.filter((stay) => stay !== chosen).filter((stay) => { const p = placeOn(stay.at, view, size); return !mine || Math.hypot(p.x - mine.x, p.y - mine.y) > 30; });
    return [
      ...bunch(others, view, size, 40).map(({ at, all }): MapMark => all.length > 1
        ? { key: all.map(({ slug }) => slug).join(), at, node: <TownMark count={all.length} on={false} />, onPress: () => map.current?.fly(viewOf(all.map((one) => one.at), size, 70, Math.min(16, view.zoom + 3))) }
        : { key: all[0].slug, at, node: <PriceMark price={pinPrice(all[0].total, all[0].currency)} on={false} />, onPress: () => pick(stays.indexOf(all[0])), reach: 30 }),
      { key: "goal", at: place.at, node: <GoalMark />, reach: 14 },
      ...(chosen ? [{ key: `${chosen.slug} on`, at: chosen.at, node: <PriceMark price={pinPrice(chosen.total, chosen.currency)} on />, reach: 24 }] : [])
    ];
  }, [chosen, pick, place.at, size, stays]);
  const road = useCallback((view: MapView) => {
    if (!size || !chosen) return null;
    const points = (drive?.line.length ? drive.line : [chosen.at, place.at]).map((one) => { const p = placeOn(one, view, size); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" ");
    return (
      <Svg width={size.width} height={size.height}>
        <Polyline points={points} fill="none" stroke="#ffffff" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
        <Polyline points={points} fill="none" stroke={colors.primary} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={drive ? undefined : "2 9"} />
      </Svg>
    );
  }, [chosen, drive, place.at, size]);

  const word = per === "month" ? "home" : "stay", name = place.name === SPOT_NAME ? "Around your spot" : place.name;
  const open = (stay: NearStay) => navigation.navigate("PropertyDetail", { slug: stay.slug, title: stay.title, monthly: per === "month" || undefined, ...(per === "night" ? dates : null) });

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change the place" onPress={() => navigation.goBack()} hitSlop={6} style={styles.back}><ArrowLeft color={colors.ink} size={20} /></Pressable>
        <View style={styles.flex}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold" numberOfLines={1}>{name}</AppText>
          <AppText accessibilityLiveRegion="polite" variant="label" tone="muted" numberOfLines={1}>{busy ? "Looking around it" : near?.stays.length ? `${near.stays.length} ${word}${near.stays.length === 1 ? "" : "s"} within ${near.within} km` : place.area || `No ${word}s here yet`}</AppText>
        </View>
        {busy && answer ? <ActivityIndicator color={colors.primary} /> : null}
      </View>

      <View style={styles.map} onLayout={({ nativeEvent: { layout } }) => { const next = { width: Math.round(layout.width), height: Math.round(layout.height) }; setSize((was) => (was?.width === next.width && was.height === next.height ? was : next)); }}>
        {size?.height ? <LiveMap ref={map} size={size} look={look} marks={marks} road={road} /> : null}
      </View>

      <View style={styles.strip}>
        <View style={styles.cards}>
          {failed ? <LoadProblem slim what={`The ${word}s`} onRetry={() => setAgain((n) => n + 1)} /> : !answer ? <View style={styles.none}><ActivityIndicator color={colors.primary} /></View> : stays.length ? (
            <FlatList ref={cards} data={stays} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(stay) => stay.slug} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} style={busy && styles.old} initialNumToRender={2} windowSize={3}
              onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / width); if (i !== at && stays[i]) pick(i, true); }}
              renderItem={({ item, index }) => {
                const way = drives[item.slug];
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}, ${kmWords(item)}, ${fullPrice(item.total, item.currency)} a ${per}`} onPress={() => open(item)} style={({ pressed }) => [styles.stay, { width }, pressed && styles.pressed]}>
                    <RemoteImage uri={item.image} style={styles.photo} fallback={<House color={colors.primary} size={24} />} />
                    <View style={styles.flex}>
                      <View style={styles.line}><AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.flex}>{tidyTitle(item.title)}</AppText>{stays.length > 1 ? <AppText variant="caption" tone="muted">{index + 1} of {stays.length}</AppText> : null}</View>
                      <View style={styles.line}><Car color={colors.primary} size={15} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.flex}>{way ? `${way.minutes} min drive, ${way.km} km` : kmWords(item)}</AppText></View>
                      <AppText variant="bodySmall" weight="extraBold" tone="primary" numberOfLines={1}>{fullPrice(item.total, item.currency)}<AppText variant="label" tone="muted"> a {per}</AppText></AppText>
                    </View>
                    <View style={styles.go}><ChevronRight color={colors.white} size={18} /></View>
                  </Pressable>
                );
              }} />
          ) : (
            <View style={styles.none}>
              <SearchX color={colors.warningText} size={22} />
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">No {word}s{beds ? ` with ${bedrooms(beds)}` : ""} here yet</AppText>
                {near?.otherSizes ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setAsk({ ...ask, size: ANY_SIZE })}><AppText variant="label" weight="bold" tone="primary">See {near.otherSizes} of other sizes</AppText></Pressable> : <AppText variant="label" tone="muted">Our team can look for you</AppText>}
              </View>
            </View>
          )}
        </View>
        <AskDock ask={ask} onAsk={setAsk} onFind={() => navigation.navigate("FindHome", { ask, dates })} />
        <MapCredit />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.white },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  old: { opacity: 0.4 },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  back: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  map: { flex: 1, minHeight: 160, overflow: "hidden", borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#c6ddd5", backgroundColor: "#e6f0ed" },
  strip: { gap: 10, paddingHorizontal: spacing[4], paddingBottom: spacing[2] },
  cards: { height: CARD, justifyContent: "center", marginHorizontal: -spacing[4], borderBottomWidth: 1, borderColor: "#dfebe7" },
  stay: { height: CARD, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4] },
  photo: { width: 76, height: 76, borderRadius: radius.sm },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  go: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  none: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[3], paddingHorizontal: spacing[4] }
});
