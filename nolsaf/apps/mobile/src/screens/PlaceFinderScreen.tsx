import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, ArrowRight, ChevronRight, GraduationCap, HeartPulse, type LucideIcon, MapPin, MapPinned, Plane, Search, Ticket, Trophy, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText, LoadProblem, PageLoading } from "../components";
import { LiveMap, type MapHandle, type MapMark, NEAR } from "../components/near/LiveMap";
import { KIND_ICONS, PlaceMark, type Side, SpotMark, TownMark } from "../components/near/marks";
import { MapCredit } from "../components/MapCredit";
import { useReducedMotion } from "../lib/useReducedMotion";
import type { RootStackParamList } from "../navigation/types";
import { bunch, type MapView, placeOn, type Point, viewOf } from "../near/mapView";
import { ANY_SIZE, fetchKnownPlaces, findPlaces, type NearPlace, placeKey, SPOT_NAME, townsOf } from "../near/nearPlace";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "PlaceFinder">;

const KINDS: Array<{ key: string; name: string; Icon: LucideIcon }> = [
  { key: "university", name: "University", Icon: GraduationCap }, { key: "hospital", name: "Hospital", Icon: HeartPulse }, { key: "airport", name: "Airport", Icon: Plane }, { key: "venue", name: "Stadium", Icon: Trophy }
];
/** Names that would lie on a neighbour's go to another side of their dot. */
const SIDES: Record<string, Side> = { Arusha: "left", Dodoma: "left", Morogoro: "down", Zanzibar: "up", "Dar es Salaam": "down" };
/** How many places of a town stand in the list before the town is opened. */
const FIRST = 3;
/** From here in, a touch means that very spot; before it, a touch means closer. */
const EXACT = 10.5, SMALL = 128;

/** For people who know the place they come for, but not our regions and districts. The map and the list always show the same. */
export function PlaceFinderScreen({ navigation, route }: Props) {
  const { width, height } = useWindowDimensions(), still = useReducedMotion();
  const { per = "night", dates = null } = route.params ?? {};
  const [words, setWords] = useState(""), [writing, setWriting] = useState(false), [kind, setKind] = useState(""), [town, setTown] = useState(""), [lit, setLit] = useState("");
  const [known, setKnown] = useState<NearPlace[] | null>(null), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  const [found, setFound] = useState<{ places: NearPlace[]; failed?: boolean } | null>(null), [looking, setLooking] = useState(false);
  const [spot, setSpot] = useState<Point | null>(null);
  const map = useRef<MapHandle>(null), list = useRef<ScrollView>(null), box = useRef<TextInput>(null), tops = useRef<Record<string, number>>({});
  /** Where the page last sent the map. A town the visitor came to by hand is left as they hold it. */
  const [aim, setAim] = useState<{ turn: number; points: Point[] }>({ turn: 0, points: [] });

  useEffect(() => {
    let here = true;
    setFailed(false);
    fetchKnownPlaces().then((places) => { if (here) setKnown(places); }).catch(() => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [again]);

  const text = words.trim(), typed = text.length > 1;
  useEffect(() => {
    if (!typed) { setFound(null); setLooking(false); return; }
    let here = true;
    setLooking(true);
    const soon = setTimeout(() => {
      findPlaces(text).then((places) => { if (here) setFound({ places }); }).catch(() => { if (here) setFound({ places: [], failed: true }); }).finally(() => { if (here) setLooking(false); });
    }, 320);
    return () => { here = false; clearTimeout(soon); };
  }, [again, text, typed]);

  const towns = useMemo(() => townsOf((known ?? []).filter((one) => !kind || one.kind === kind)), [known, kind]);
  const open = towns.find(({ name }) => name === town) ?? null, results = typed && found?.places.length ? found.places : null;

  // The map gives its room to the answers while a name is written, and takes it back after.
  const full = Math.round(Math.min(width * 0.94, height * 0.44)), size = useMemo(() => ({ width, height: full }), [width, full]);
  const small = writing || typed, tall = useRef(new Animated.Value(full)).current;
  useEffect(() => {
    const move = Animated.timing(tall, { toValue: small ? SMALL : full, duration: still ? 0 : 240, easing: Easing.inOut(Easing.quad), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [full, small, still, tall]);

  const goTown = useCallback((name: string) => {
    setAim(({ turn }) => ({ turn: turn + 1, points: towns.find((one) => one.name === name)?.places.map(({ at }) => at) ?? [] }));
    setTown(name); setLit(""); setSpot(null);
    list.current?.scrollTo({ y: 0, animated: false });
  }, [towns]);
  const choose = useCallback((place: NearPlace) => { Keyboard.dismiss(); navigation.navigate("NearStays", { ask: { place, per, size: ANY_SIZE }, dates }); }, [dates, navigation, per]);
  const clear = () => { setWords(""); box.current?.blur(); };

  const marks = useCallback((view: MapView): MapMark[] => {
    const places = results ?? (view.zoom >= NEAR ? towns.flatMap((one) => one.places) : null);
    const dots = (places ?? []).map(({ at }) => placeOn(at, view, size));
    /** The name goes left near the edge, or where a neighbour stands in its way on the right. */
    const side = (at: Point): Side => { const { x, y } = placeOn(at, view, size); return x > size.width * 0.6 || dots.some((dot) => dot.x - x > 4 && dot.x - x < 80 && Math.abs(dot.y - y) < 24) ? "left" : "right"; };
    const shown: MapMark[] = places
      ? bunch(places, view, size, 30).map(({ at, all }) => all.length > 1
        ? { key: all.map(placeKey).join(), at, node: <TownMark count={all.length} on={false} />, onPress: () => map.current?.fly(viewOf(all.map((one) => one.at), size, Math.min(90, size.width / 5), 15.5)) }
        : { key: placeKey(all[0]), at, node: <PlaceMark kind={all[0].kind} name={all[0].short ?? all[0].name} side={side(at)} on={Boolean(results) || view.zoom > 9} />, onPress: () => choose(all[0]) })
      : towns.map(({ name, at, places: all }) => ({ key: name, at, node: <TownMark count={all.length} name={name} side={SIDES[name]} on={lit === name} />, onPress: () => goTown(name) }));
    return spot ? [...shown, { key: "spot", at: spot, node: <SpotMark />, onPress: () => choose({ name: SPOT_NAME, area: "", kind: "place", at: spot }) }] : shown;
  }, [choose, goTown, lit, results, size, spot, towns]);

  const look = useMemo(() => ({ key: `${results ? `found ${results.map(placeKey).join()}` : aim.turn} ${small}`, points: results?.map(({ at }) => at) ?? aim.points, closest: 13, ...(small ? { tall: SMALL, edge: 34 } : null) }), [aim, results, small]);
  /** The list follows the hand: the town in the middle opens, or the whole country again. */
  const onRest = (view: MapView) => {
    if (results) return;
    const middle = towns.map(({ name, at }) => { const p = placeOn(at, view, size); return { name, off: Math.hypot(p.x - size.width / 2, p.y - size.height / 2) }; }).sort((a, b) => a.off - b.off)[0];
    const name = view.zoom >= NEAR && middle && middle.off < size.width * 1.5 ? middle.name : "";
    if (name !== town) { setTown(name); setLit(""); }
  };
  /** The town being read is the one lit on the map. */
  const reading = (y: number) => {
    if (typed || town) return;
    const now = towns.filter(({ name }) => (tops.current[name] ?? 1e9) <= y + 40).pop()?.name ?? "";
    if (y > 8 ? now !== lit : lit) setLit(y > 8 ? now : "");
  };

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} hitSlop={6} style={styles.back}><ArrowLeft color={colors.ink} size={20} /></Pressable>
        <AppText accessibilityRole="header" variant="title" weight="bold" numberOfLines={1} adjustsFontSizeToFit style={styles.flex}>Where are you going?</AppText>
      </View>

      <Animated.View style={[styles.window, { height: tall }]}>
        <Animated.View style={{ marginTop: tall.interpolate({ inputRange: [0, full], outputRange: [-full / 2, 0] }) }}>
          <LiveMap ref={map} size={size} look={look} marks={marks} onRest={onRest} calm={small}
            onSpot={(at, view) => { if (view.zoom < EXACT) return false; setSpot(at); list.current?.scrollTo({ y: 0 }); return true; }} />
        </Animated.View>
        {(town || spot) && !small ? <Pressable accessibilityRole="button" onPress={() => goTown("")} style={({ pressed }) => [styles.whole, pressed && styles.pressed]}><MapPinned color={colors.primary} size={15} /><AppText variant="label" weight="bold" tone="primary">All Tanzania</AppText></Pressable> : null}
      </Animated.View>

      <View style={styles.hunt}>
        <View style={styles.box}>
          {looking ? <ActivityIndicator color={colors.primary} size="small" /> : <Search color={colors.primary} size={18} />}
          <TextInput ref={box} value={words} onChangeText={setWords} onFocus={() => setWriting(true)} onBlur={() => setWriting(false)} maxLength={120} autoCorrect={false} returnKeyType="search" placeholder="Name the place" accessibilityLabel="The place you are coming for" placeholderTextColor={colors.softText} style={styles.input}
            onSubmitEditing={() => { if (!looking && found?.places[0]) choose(found.places[0]); }} />
          {small ? <Pressable accessibilityRole="button" accessibilityLabel="Stop searching" hitSlop={8} onPress={clear}><X color={colors.mutedText} size={18} /></Pressable> : null}
        </View>
        {small ? null : (
          <View accessibilityRole="radiogroup" accessibilityLabel="What brings you" style={styles.kinds}>
            {KINDS.map(({ key, name, Icon }) => {
              const on = kind === key;
              return <Pressable key={key} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: on }} onPress={() => { setKind(on ? "" : key); goTown(""); }} style={[styles.kind, styles.line, on && styles.on]}><Icon color={on ? colors.white : colors.primary} size={18} /><AppText variant="caption" weight="semiBold" tone={on ? "inverse" : "default"} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{name}</AppText></Pressable>;
            })}
            <Pressable accessibilityRole="button" accessibilityLabel="An event" onPress={() => navigation.navigate("Events")} style={styles.kind}><Ticket color={colors.primary} size={18} /><AppText variant="caption" weight="semiBold" numberOfLines={1}>Event</AppText></Pressable>
          </View>
        )}
      </View>

      <ScrollView ref={list} style={styles.flex} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} scrollEventThrottle={100} onScroll={(e) => reading(e.nativeEvent.contentOffset.y)} contentContainerStyle={[styles.list, small && styles.listOver]}>
        {spot && !typed ? (
          <Pressable accessibilityRole="button" onPress={() => choose({ name: SPOT_NAME, area: "", kind: "place", at: spot })} style={({ pressed }) => [styles.spot, pressed && styles.pressed]}>
            <MapPin color={colors.white} size={18} /><AppText variant="bodySmall" weight="bold" tone="inverse" style={styles.flex}>Look around your spot</AppText><ArrowRight color={colors.white} size={18} />
          </Pressable>
        ) : null}
        {typed ? (
          found?.places.length ? <View style={looking && styles.old}><Places places={found.places} area onChoose={choose} /></View>
            : found && !looking ? found.failed ? <LoadProblem slim what="Places" onRetry={() => setAgain((n) => n + 1)} /> : <AppText variant="bodySmall" tone="muted" style={styles.sorry}>We do not know that name. Write the nearest town, then touch your spot on the map.</AppText>
            : null
        ) : failed ? <LoadProblem slim what="Places" onRetry={() => setAgain((n) => n + 1)} /> : !known ? <PageLoading inline label="Loading places" /> : (open ? [open] : towns).map(({ name, places }) => {
          const some = open || places.length <= FIRST + 1 ? places : places.slice(0, FIRST), whole = some.length === places.length, on = lit === name;
          return (
            <View key={name} onLayout={(e) => { tops.current[name] = e.nativeEvent.layout.y; }}>
              <Pressable accessibilityRole={whole ? "header" : "button"} accessibilityLabel={whole ? name : `${name}, all ${places.length} places`} disabled={whole} onPress={() => goTown(name)} style={styles.town}>
                <View style={[styles.townDot, on && styles.on]} />
                <AppText variant="bodySmall" weight="bold" tone={on ? "primary" : "default"} style={styles.flex}>{name}</AppText>
                {whole ? null : <><AppText variant="label" weight="bold" tone="primary">All {places.length}</AppText><ChevronRight color={colors.primary} size={16} /></>}
              </Pressable>
              <Places places={some} onChoose={choose} />
            </View>
          );
        })}
        {known && !small ? <View style={styles.credit}><MapCredit /></View> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Places on the line of their town: the letters each goes by where it has them, and its name. */
function Places({ places, area, onChoose }: { places: NearPlace[]; area?: boolean; onChoose: (place: NearPlace) => void }) {
  return (
    <View>
      {places.map((place, i) => {
        const Icon = KIND_ICONS[place.kind] ?? MapPin, key = placeKey(place), last = i === places.length - 1;
        return (
          <Pressable key={key} accessibilityRole="button" accessibilityLabel={[place.name, place.area].filter(Boolean).join(", ")} onPress={() => onChoose(place)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.rail}>
              {area && i === 0 ? null : <View style={[styles.wire, styles.up]} />}
              {last ? null : <View style={[styles.wire, styles.down]} />}
              <View style={styles.badge}>{place.short ? <AppText variant="caption" weight="extraBold" tone="primary" maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit style={styles.letters}>{place.short}</AppText> : <Icon color={colors.primary} size={16} />}</View>
            </View>
            <View style={[styles.flex, styles.rowWords, !last && styles.ruled]}>
              <View style={styles.flex}><AppText variant="bodySmall" weight="semiBold" numberOfLines={2}>{place.name}</AppText>{area && place.area ? <AppText variant="label" tone="muted" numberOfLines={1}>{place.area}</AppText> : null}</View>
              <ChevronRight color="#8fa9a0" size={17} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  back: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  window: { overflow: "hidden", borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#c6ddd5" },
  whole: { position: "absolute", left: 10, top: 10, minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  hunt: { borderBottomWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  box: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[4] },
  input: { flex: 1, minWidth: 0, minHeight: 50, padding: 0, color: colors.ink, fontFamily: fonts.regular, fontSize: 16 },
  kinds: { flexDirection: "row", borderTopWidth: 1, borderColor: "#dfebe7" },
  kind: { flex: 1, minWidth: 0, minHeight: 54, alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 2 },
  line: { borderRightWidth: 1, borderColor: "#dfebe7" },
  list: { paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[8] },
  listOver: { paddingBottom: 340 },
  old: { opacity: 0.45 },
  sorry: { paddingVertical: spacing[4] },
  spot: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10, marginVertical: spacing[2], paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.primary },
  town: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingTop: 6 },
  townDot: { width: 12, height: 12, borderRadius: 6, marginHorizontal: 17, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.white },
  row: { minHeight: 54, flexDirection: "row", gap: spacing[3] },
  rail: { width: 46, alignItems: "center", justifyContent: "center" },
  wire: { position: "absolute", left: 22, width: 2, height: "50%", backgroundColor: "#cfe0da" },
  up: { top: 0 },
  down: { bottom: 0 },
  badge: { width: 46, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 2, borderWidth: 1.5, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  letters: { fontSize: 11 },
  rowWords: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingVertical: 8 },
  ruled: { borderBottomWidth: 1, borderColor: "#e6efec" },
  credit: { paddingTop: spacing[4] }
});
