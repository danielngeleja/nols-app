import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, ArrowUpRight, ChevronRight, Clock, MapPin, Mountain, Search, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";

import { useAuth } from "../auth";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import { AppButton, AppText, GuestBottomNav, LoadProblem, PropertyCard, SafeScreen, TourOperatorCard } from "../components";
import { EventPicture } from "../components/EventPicture";
import { PlaceTiles } from "../components/PlaceTiles";
import { RemoteImage } from "../components/RemoteImage";
import { fetchEvents } from "../events/eventsApi";
import { eventDays, placesLine } from "../events/eventWords";
import type { EventListItem } from "../events/types";
import { RootStackParamList } from "../navigation/types";
import { fetchCitySummary, fetchParkSummary, fetchPublicProperties, PublicPropertyCard, useSavedProperties } from "../properties";
import { buildPlaces, litName, matchPlaces, placeNote, samePlace, TOWNS, type Place } from "../properties/places";
import { colors, radius, spacing } from "../theme";
import { FeaturedTourOperator, fetchAllFeaturedTourOperators } from "../tours";
import { stopName } from "../tours/tourStops";

type Props = NativeStackScreenProps<RootStackParamList, "Search">;
type Found = { words: string; items: PublicPropertyCard[]; total: number; page: number };

const RECENT = "nolsaf:recentDestinationSearches";
const PAGE = 12;
const TOURS = 4;
const GAP = 10;

/** "Where are you going?": a wall of places to touch, and answers that come while the guest types. */
export function PlacesSearch({ navigation, route }: Props) {
  const { status, user, token } = useAuth();
  const { width } = useWindowDimensions();
  const signedIn = status === "authenticated";
  const recentKey = `${RECENT}:${signedIn && user ? user.id : "guest"}`;
  const [typed, setTyped] = useState(route.params?.destination ?? "");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [guides, setGuides] = useState<FeaturedTourOperator[]>([]);
  const [events, setEvents] = useState<EventListItem[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [commission, setCommission] = useState(0);
  const { savedIds, toggleSave } = useSavedProperties(token);
  const turn = useRef(0), box = useRef<TextInput>(null);
  const words = typed.trim(), asking = words.length > 1;

  const loadPlaces = useCallback(async () => {
    setOffline(false);
    setPlaces(null);
    const [towns, parks, tours] = await Promise.all([fetchCitySummary(TOWNS), fetchParkSummary(12), fetchAllFeaturedTourOperators().catch(() => [])]);
    const all = buildPlaces(towns, parks, tours);
    setGuides(tours);
    setPlaces(all);
    setOffline(!all.length && towns.every((town) => town.count == null));
  }, []);
  useEffect(() => {
    void loadPlaces();
    fetchSystemCommission().then(setCommission).catch(() => undefined);
    fetchEvents().then(setEvents).catch(() => undefined);
  }, [loadPlaces]);
  useEffect(() => {
    setRecent([]);
    AsyncStorage.getItem(recentKey).then((raw) => {
      const kept = raw ? JSON.parse(raw) : null;
      if (Array.isArray(kept)) setRecent(kept.filter((one) => typeof one === "string"));
    }).catch(() => undefined);
  }, [recentKey]);

  const ask = useCallback(async (about: string, page = 1) => {
    // Letters come quickly; only the answer to the last ones counts.
    const mine = ++turn.current;
    setFailed(false);
    if (page > 1) setMore(true);
    try {
      const answer = await fetchPublicProperties({ q: about, city: route.params?.city, types: route.params?.propertyType, page, pageSize: PAGE, sort: "newest" });
      if (mine !== turn.current) return;
      setFound((old) => ({ words: about, page, total: answer.total ?? answer.items?.length ?? 0, items: page > 1 && old ? [...old.items, ...(answer.items ?? []).filter((item) => !old.items.some((one) => one.id === item.id))] : answer.items ?? [] }));
    } catch {
      if (mine === turn.current) setFailed(true);
    } finally {
      if (mine === turn.current) setMore(false);
    }
  }, [route.params?.city, route.params?.propertyType]);
  useEffect(() => {
    if (!asking) {
      turn.current += 1;
      setFound(null);
      setFailed(false);
      return;
    }
    const wait = setTimeout(() => void ask(words), 320);
    return () => clearTimeout(wait);
  }, [ask, asking, words]);

  function keep(name: string) {
    if (name.trim().length < 2) return;
    setRecent((old) => {
      const next = [name.trim(), ...old.filter((one) => !samePlace(one, name))].slice(0, 6);
      AsyncStorage.setItem(recentKey, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  }
  function choose(name: string) {
    setTyped(name);
    keep(name);
    Keyboard.dismiss();
  }
  function forget() {
    setRecent([]);
    AsyncStorage.removeItem(recentKey).catch(() => undefined);
  }

  const near = useMemo(() => matchPlaces(places ?? [], words).filter((place) => !samePlace(place.name, words)), [places, words]);
  const tours = useMemo(() => {
    const about = stopName(words).toLowerCase();
    return asking && about ? guides.filter((guide) => guide.searchBag.includes(about)) : [];
  }, [asking, guides, words]);
  const shownEvents = useMemo(() => {
    const about = words.toLowerCase();
    return asking ? events.filter((event) => `${event.name} ${event.places.map((place) => place.region).join(" ")}`.toLowerCase().includes(about)).slice(0, 2) : events.slice(0, 2);
  }, [asking, events, words]);
  const ready = found?.words === words ? found : null;
  const columns = width >= 600 ? 3 : 2;
  const card = Math.floor((width - spacing[4] * 2 - GAP * (columns - 1)) / columns);
  const nothing = Boolean(ready && !ready.items.length && !tours.length && !shownEvents.length);

  const eventRows = shownEvents.map((event) => (
    <Row key={event.slug} onPress={() => { Keyboard.dismiss(); navigation.navigate("Event", { slug: event.slug }); }} say={`${event.name}, ${eventDays(event)}`}
      picture={<EventPicture name={event.name} story={event.story} region={event.places[0]?.region ?? null} />} name={event.name} typed={words} note={`${eventDays(event)} · ${placesLine(event.places)}`} />
  ));

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><ArrowLeft color={colors.ink} size={22} /></Pressable>
          <View style={styles.line} />
          <Search color={colors.primary} size={19} strokeWidth={2.3} />
          <TextInput ref={box} value={typed} onChangeText={setTyped} placeholder="Town, park, event or stay" placeholderTextColor={colors.softText} accessibilityLabel="Where are you going?"
            autoFocus={Boolean(route.params?.typing)} autoCorrect={false} returnKeyType="search" onSubmitEditing={() => keep(words)} style={styles.input} />
          {typed ? <Pressable accessibilityRole="button" accessibilityLabel="Clear" hitSlop={6} onPress={() => { setTyped(""); box.current?.focus(); }} style={styles.clear}><X color={colors.mutedText} size={17} strokeWidth={2.4} /></Pressable> : null}
        </View>

        {!asking ? (
          <View style={styles.part}>
            {recent.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.edge} contentContainerStyle={styles.recent}>
                {recent.map((name) => (
                  <Pressable key={name} accessibilityRole="button" accessibilityLabel={`Search ${name} again`} onPress={() => choose(name)} style={({ pressed }) => [styles.again, pressed && styles.pressed]}>
                    <Clock color={colors.primary} size={14} /><AppText variant="label" weight="semiBold">{name}</AppText>
                  </Pressable>
                ))}
                <Pressable accessibilityRole="button" accessibilityLabel="Clear recent searches" onPress={forget} style={styles.forget}><AppText variant="label" weight="semiBold" tone="muted">Clear</AppText></Pressable>
              </ScrollView>
            ) : null}
            <AppText accessibilityRole="header" variant="title" weight="extraBold" style={styles.title}>Where are you going?</AppText>
            {offline ? <LoadProblem what="Places" message="Check your connection and try again." onRetry={loadPlaces} /> : <PlaceTiles places={places} onOpen={(place) => choose(place.name)} />}
            {eventRows.length ? <View>{eventRows}</View> : null}
            <Row onPress={() => navigation.navigate("PlaceFinder", {})} say="Not sure where? Find the place on the map" picture={<View style={styles.pin}><MapPin color={colors.white} size={22} /></View>} name="Not sure where?" typed="" note="Find the place on the map" />
          </View>
        ) : (
          <View style={styles.part}>
            {near.length || eventRows.length ? (
              <View>
                {near.map((place) => (
                  <Row key={place.key} onPress={() => choose(place.name)} say={`${place.name}, ${placeNote(place)}`} fill name={place.name} typed={words} note={placeNote(place)}
                    picture={<RemoteImage uri={place.image} style={styles.fill} placeholderColor={colors.brand[100]} fallback={place.kind === "park" ? <Mountain color={colors.primary} size={20} /> : <MapPin color={colors.primary} size={20} />} />} />
                ))}
                {eventRows}
              </View>
            ) : null}

            {failed ? <LoadProblem what="Your search" message="Check your connection and try again." onRetry={() => ask(words)} /> : !ready ? (
              <View accessibilityLabel="Searching" style={styles.part}>
                <View style={styles.waitTitle} />
                <View style={styles.grid}>{Array.from({ length: columns * 2 }, (_, i) => <View key={i} style={[styles.waitCard, { width: card }]}><View style={styles.waitPhoto} /><View style={styles.waitLine} /><View style={[styles.waitLine, styles.waitShort]} /></View>)}</View>
              </View>
            ) : nothing ? (
              <View style={styles.none}>
                <AppText variant="titleSm" weight="bold" style={styles.center}>{`Nothing in “${words}” yet`}</AppText>
                <AppButton title="Show it on the map" icon={<MapPin color={colors.white} size={18} />} onPress={() => navigation.navigate("PlaceFinder", {})} />
                {places?.length ? <View style={styles.instead}><AppText variant="bodySmall" weight="bold">Ready to book now</AppText><PlaceTiles places={places.slice(0, 3)} onOpen={(place) => choose(place.name)} /></View> : null}
              </View>
            ) : (
              <>
                {ready.items.length ? (
                  <View style={styles.block}>
                    <Count name={ready.total === 1 ? "stay" : "stays"} count={ready.total} />
                    <View style={styles.grid}>
                      {ready.items.map((stay) => (
                        <View key={stay.id} style={{ width: card }}>
                          <PropertyCard property={stay} tile systemCommission={commission} saved={savedIds.has(stay.id)} onToggleSave={signedIn ? () => toggleSave(stay.id) : undefined}
                            onPress={() => { keep(words); navigation.push("PropertyDetail", { id: stay.id, slug: stay.slug, title: stay.title }); }} />
                        </View>
                      ))}
                    </View>
                    {ready.items.length < ready.total ? <AppButton title="Show more stays" variant="secondary" loading={more} onPress={() => ask(words, ready.page + 1)} /> : null}
                  </View>
                ) : null}
                {tours.length ? (
                  <View style={styles.block}>
                    <Count name={tours.length === 1 ? "tour operator" : "tour operators"} count={tours.length} />
                    {tours.slice(0, TOURS).map((guide) => <TourOperatorCard key={guide.key} item={guide} onPress={() => { keep(words); navigation.push("TourOperator", { agentId: guide.agentId, operatorKey: guide.operatorKey, operatorName: guide.operatorName }); }} />)}
                    {tours.length > TOURS ? <AppButton title="See all tours" variant="secondary" onPress={() => navigation.navigate("TourPackages")} /> : null}
                  </View>
                ) : null}
              </>
            )}
          </View>
        )}
      </SafeScreen>
      {signedIn ? null : <GuestBottomNav active="Search" />}
    </View>
  );
}

function Count({ name, count }: { name: string; count: number }) {
  return <View accessible accessibilityRole="header" accessibilityLabel={`${count} ${name}`} style={styles.count}><AppText variant="title" weight="extraBold" tone="primary">{count}</AppText><AppText variant="body" weight="bold">{name}</AppText></View>;
}

/** One answer: a small picture, the name with the letters typed in green, and what is there. `fill` puts the name in the box. */
function Row({ picture, name, typed, note, say, fill, onPress }: { picture: React.ReactNode; name: string; typed: string; note: string; say: string; fill?: boolean; onPress: () => void }) {
  const [before, hit, after] = litName(name, typed);
  const Icon = fill ? ArrowUpRight : ChevronRight;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={say} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.picture}>{picture}</View>
      <View style={styles.rowWords}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{before}<AppText variant="bodySmall" weight="bold" tone="primary">{hit}</AppText>{after}</AppText>
        <AppText variant="label" tone="muted" numberOfLines={1}>{note}</AppText>
      </View>
      <Icon color={colors.primary} size={19} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  screen: { gap: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[6] },
  pressed: { opacity: 0.72 },
  bar: { minHeight: 54, flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.md, backgroundColor: colors.white },
  back: { width: 48, height: 50, alignItems: "center", justifyContent: "center" },
  line: { width: 1, height: 26, marginRight: spacing[3], backgroundColor: colors.brand[100] },
  input: { flex: 1, minWidth: 0, height: 50, paddingHorizontal: 10, paddingVertical: 0, color: colors.ink, fontSize: 16 },
  clear: { width: 44, height: 50, alignItems: "center", justifyContent: "center" },
  part: { gap: spacing[4] },
  title: { letterSpacing: -0.4 },
  edge: { marginHorizontal: -spacing[4] },
  recent: { alignItems: "center", gap: 8, paddingHorizontal: spacing[4] },
  again: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  forget: { minHeight: 38, justifyContent: "center", paddingHorizontal: 8 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing[3], borderBottomWidth: 1, borderColor: colors.brand[50] },
  picture: { width: 58, height: 46, overflow: "hidden", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  rowWords: { flex: 1, minWidth: 0 },
  fill: { width: "100%", height: "100%" },
  pin: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  block: { gap: spacing[3] },
  count: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  waitTitle: { width: 96, height: 20, borderRadius: 5, backgroundColor: colors.brand[50] },
  waitCard: { gap: 8, paddingBottom: 6 },
  waitPhoto: { height: 128, borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  waitLine: { width: "78%", height: 11, borderRadius: 4, backgroundColor: colors.brand[50] },
  waitShort: { width: "48%" },
  none: { gap: spacing[4], paddingTop: spacing[4] },
  center: { textAlign: "center" },
  instead: { gap: spacing[2], marginTop: spacing[3] }
});
