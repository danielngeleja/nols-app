import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, BedDouble, CalendarDays, Check, Flag, type LucideIcon, Map as MapIcon, Moon, Share2 } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, RefreshControl, ScrollView, Share, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AppText, LoadProblem, PageLoading, StateView } from "../components";
import { EventMap, canMap } from "../components/event/EventMap";
import { EventAbout, EventAnswers, EventBackers, EventTours } from "../components/event/EventMore";
import { EventStayCard } from "../components/event/EventStayCard";
import { EventTicket } from "../components/event/EventTicket";
import { EventPicture } from "../components/EventPicture";
import {
  arrangeStays, closedCities, entryFee, type EventPage, type EventStay, type EventStays, fetchEventPage, fetchEventStays, inWords, NEAR_KM, type Nights, nightsOf
} from "../events";
import { noteEventOpened } from "../events/visit";
import { useReducedMotion } from "../lib/useReducedMotion";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "Event">;
type Order = "TOP" | "PRICE" | "MAP";
type Found = EventStays & { key: string };

/** One event: its ticket with the nights on it, and hanging from it the places to sleep. */
export function EventScreen({ navigation, route }: Props) {
  const { slug, name, by, channel } = route.params, { token } = useAuth();
  const insets = useSafeAreaInsets();
  const [city, setCity] = useState<string | null>(route.params.city ?? null);
  const [page, setPage] = useState<EventPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pulled, setPulled] = useState(false);
  const [nights, setNights] = useState<Nights | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [order, setOrder] = useState<Order>("TOP");
  const [near, setNear] = useState(false);
  const [picked, setPicked] = useState("");
  const newest = useRef(0);
  const cityShown = useRef<string | null>(null);

  const load = useCallback(async () => {
    const turn = ++newest.current;
    setBusy(true);
    try {
      const next = await fetchEventPage(slug, city);
      if (turn !== newest.current) return;
      setPage(next);
      setError(null);
      // Another city has its own days; the same one keeps the nights already chosen.
      const same = cityShown.current === next.city;
      cityShown.current = next.city;
      setNights((now) => (same && now && next.dates && now.checkIn >= next.today ? now : next.dates));
      setAttempt((n) => n + 1);
    } catch (e) {
      if (turn === newest.current) setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      if (turn === newest.current) { setBusy(false); setPulled(false); }
    }
  }, [city, slug]);
  useEffect(() => { void load(); }, [load]);

  // Counted for the partner who shared the link, or for NoLSAF when nobody did. The page never waits for it.
  const ended = page?.event.ended;
  useEffect(() => {
    if (ended === false) void noteEventOpened({ slug, by, channel }, token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [by, ended, slug]);

  const event = page?.event, programme = page?.programme ?? null, off = programme?.stage === "OFF";
  const at = page?.city ?? null, place = event?.places.find((p) => p.slug === at) ?? null;
  const bookable = Boolean(page && event && !event.ended && !off && place && page.dates && !page.roomsOpenOn && nights);
  const key = nights && at ? `${at}:${nights.checkIn}:${nights.checkOut}` : "";

  // Days are touched quickly, so the rooms are asked for a moment after the last touch and only that answer counts.
  useEffect(() => {
    if (!bookable || !nights || !key) return;
    let mounted = true;
    setFailed(false);
    const wait = setTimeout(() => {
      fetchEventStays(slug, nights, at).then((answer) => { if (mounted) setFound({ ...answer, key }); }).catch(() => { if (mounted) setFailed(true); });
    }, 250);
    return () => { mounted = false; clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, bookable, key, slug]);

  const here = found && at && found.key.startsWith(`${at}:`) ? found : null, all = useMemo(() => here?.stays ?? [], [here]);
  const waiting = bookable && !failed && here?.key !== key;
  const nearCount = all.filter((s) => s.km <= NEAR_KM).length, canNarrow = nearCount > 0 && nearCount < all.length;
  const stays = useMemo(() => arrangeStays(all, { near: near && canNarrow, cheap: order === "PRICE" }), [all, canNarrow, near, order]);
  const chosen = stays.find((s) => s.slug === picked) ?? stays[0];
  const farthest = Math.max(1, ...all.map((s) => s.km));

  const share = () => { Share.share({ message: `${event?.name ?? name ?? "An event"} on NoLSAF: ${webOrigin()}/public/events/${encodeURIComponent(slug)}` }).catch(() => undefined); };
  const details = (stay: EventStay, startBooking = false) => navigation.navigate("PropertyDetail", { slug: stay.slug, title: stay.title, startBooking, ...(nights ?? {}), ...(programme?.stage === "SELLING" ? { eventSlug: slug } : {}) });

  const top = (
    <View style={[styles.sky, { paddingTop: insets.top + spacing[2] }]}>
      <View style={styles.bar}>
        <Round Icon={ArrowLeft} label="Go back" onPress={() => navigation.goBack()} />
        {page ? <Round Icon={Share2} label="Share this event" onPress={share} /> : null}
      </View>
      {event ? <View style={styles.scene}><EventPicture name={event.name} story={inWords(event.story)} region={place?.region ?? event.places[0]?.region ?? null} /></View> : null}
    </View>
  );
  if (!page || !event) {
    return <View style={styles.page}>{top}{error ? <LoadProblem what="This event" message={error} onRetry={load} retrying={busy} /> : <View style={styles.first}><PageLoading label="Loading the event" /></View>}</View>;
  }

  const cities = event.places.filter((p) => p.open), closed = event.ended ? null : closedCities(event.places), start = place?.venue || place?.region || "the venue";
  const card = (stay: EventStay, number?: number) => (
    <EventStayCard stay={stay} number={number} on={stay === chosen} nights={nights ? nightsOf(nights) : 1} entry={entryFee(programme, stay)} share={stay.km / farthest} coming={programme?.stage === "COMING"}
      onPick={() => setPicked(stay.slug)} onDetails={() => details(stay)} onBook={() => details(stay, true)} />
  );
  return (
    <View style={styles.page}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + spacing[8] }}
        refreshControl={<RefreshControl refreshing={pulled} progressViewOffset={insets.top} onRefresh={() => { setPulled(true); void load(); }} />}>
        {top}
        <View style={styles.body}>
          <EventTicket page={page} nights={bookable ? nights : null} free={waiting || failed ? null : all.length} onNights={setNights} />

          {bookable && cities.length > 1 ? <Tabs items={cities.map((p) => ({ key: p.slug, label: p.region }))} value={city ?? at ?? ""} onChange={(next) => { setPicked(""); setNear(false); setCity(next); }} style={styles.cities} /> : null}

          {bookable ? <>
            <View style={styles.road} />
            <View style={styles.venue}>
              <View style={styles.flag}><Flag color={colors.white} fill={colors.white} size={14} /></View>
              <View style={styles.flex}>
                <AppText accessibilityRole="header" variant="titleSm" weight="bold" numberOfLines={2}>{programme ? "Places in the event" : `Sleep near ${start}`}</AppText>
                <AppText accessibilityLiveRegion="polite" variant="label" tone="muted" numberOfLines={1}>{failed ? "Rooms not checked" : waiting ? "Checking rooms" : `${all.length} free${programme ? `, measured from ${start}` : ""}`}</AppText>
              </View>
            </View>
            {all.length ? (
              <View style={styles.tools}>
                <Tabs style={styles.flex} value={order} onChange={(next) => setOrder(next as Order)} items={[
                  { key: "TOP", label: all.some((s) => s.rank) ? "Top hosts" : "Nearest" }, ...(all.length > 1 ? [{ key: "PRICE", label: "Lowest price" }] : []),
                  ...(canMap && here?.venue ? [{ key: "MAP", label: "Map", Icon: MapIcon }] : [])
                ]} />
              </View>
            ) : null}
            {all.length && canNarrow ? (
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: near }} onPress={() => setNear(!near)} style={styles.near}>
                <View style={[styles.tick, near && styles.ticked]}>{near ? <Check color={colors.white} size={12} strokeWidth={3} /> : null}</View>
                <AppText variant="label" weight="semiBold" tone={near ? "primary" : "muted"}>Only under {NEAR_KM} km</AppText>
              </Pressable>
            ) : null}
            {programme?.stage === "COMING" && stays.length ? <AppText variant="label" style={styles.soon}>Entries are not open yet. A stay booked today comes without one.</AppText> : null}

            {failed ? <LoadProblem what="Rooms" onRetry={() => setAttempt((n) => n + 1)} slim />
              : !all.length && waiting ? <Looking />
              : !stays.length || !chosen ? <StateView Icon={BedDouble} title={programme && !programme.places ? "The first places are joining" : programme ? "Every place in the event is full" : "No free rooms close by"} message={programme && !programme.places ? "They will show here as they agree." : "Touch other days on the ticket."} />
              : order === "MAP" && here?.venue ? (
                <View style={[styles.stays, waiting && styles.waiting]}>
                  <EventMap event={slug} city={at} stays={stays} venue={here.venue} venueName={start} chosen={chosen} onPick={setPicked} />
                  {card(chosen, stays.indexOf(chosen) + 1)}
                </View>
              ) : (
                <View style={waiting ? styles.waiting : null}>
                  {stays.map((stay) => <View key={stay.slug}><View style={[styles.road, styles.short]} />{card(stay)}</View>)}
                </View>
              )}
          </> : !event.ended && !off ? null : (
            <StateView Icon={off ? CalendarDays : Moon} title={programme?.calledOff ? "This event was called off" : off ? "Places are being prepared" : "This event is over"}
              message={programme?.calledOff ? "Everyone who paid for an entry gets it back in full." : off ? "They will show here as they agree." : undefined} actionLabel="See all events" onAction={() => navigation.navigate("Events")} />
          )}

          <View style={styles.more}>
            {programme?.calledOff ? null : <EventAbout page={page} />}
            <EventBackers backers={off ? [] : programme?.backers ?? []} giving={programme?.calledOff ? null : page.giving ?? null} />
            {event.ended || off ? null : <EventAnswers page={page} />}
            {closed ? <AppText variant="label" tone="muted">{closed}</AppText> : null}
            <EventTours tours={page.tours} edge={spacing[4]} onOpen={(tour) => {
              const [operatorKey, packageId] = tour.key.split(":");
              navigation.navigate("TourPackageDetail", { agentId: 0, operatorKey, packageId: packageId ?? null, operatorName: tour.operator });
            }} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const Round = ({ Icon, label, onPress }: { Icon: LucideIcon; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, pressed && styles.pressed]}><Icon color={colors.ink} size={21} /></Pressable>
);

/** Names on one line; the green line stands under the one chosen. */
function Tabs({ items, value, onChange, style }: { items: { key: string; label: string; Icon?: LucideIcon }[]; value: string; onChange: (key: string) => void; style?: object }) {
  return (
    <View style={[styles.tabs, style]}>
      {items.map(({ key, label, Icon }) => {
        const on = key === value;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(key)} style={[styles.tab, on && styles.tabOn]}>
            {Icon ? <Icon color={on ? colors.primary : colors.softText} size={16} /> : null}
            <AppText variant="bodySmall" weight={on ? "bold" : "semiBold"} tone={on ? "primary" : "muted"} numberOfLines={1} style={styles.shrink}>{label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Rooms being checked: the shape of the cards to come, breathing. */
function Looking() {
  const still = useReducedMotion(), breath = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) return;
    const half = (toValue: number) => Animated.timing(breath, { toValue, duration: 750, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const run = Animated.loop(Animated.sequence([half(0.45), half(1)]));
    run.start();
    return () => run.stop();
  }, [breath, still]);
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel="Checking rooms" style={{ opacity: breath }}>
      {[0, 1].map((n) => (
        <View key={n}>
          <View style={[styles.road, styles.short]} />
          <View style={styles.ghost}><View style={styles.ghostPhoto} /><View style={styles.ghostWords}><View style={[styles.ghostLine, { width: "78%" }]} /><View style={[styles.ghostLine, { width: "52%" }]} /><View style={[styles.ghostLine, { width: "34%" }]} /></View></View>
        </View>
      ))}
    </Animated.View>
  );
}

const FLAG = 34;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  page: { flex: 1, backgroundColor: colors.surface },
  first: { paddingTop: spacing[8] },
  sky: { backgroundColor: "#e2f2ed" },
  bar: { zIndex: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: spacing[4] },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  // The city rises between the two buttons.
  scene: { aspectRatio: 460 / 176, marginTop: -26 },
  body: { marginTop: -30, paddingHorizontal: spacing[4] },
  cities: { marginTop: spacing[4] },
  road: { width: 2, height: 24, marginLeft: spacing[4] + FLAG / 2 - 1, backgroundColor: "#a9cfc3" },
  short: { height: 14 },
  venue: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingLeft: spacing[4] },
  flag: { width: FLAG, height: FLAG, borderRadius: FLAG / 2, alignItems: "center", justifyContent: "center", backgroundColor: "#063f3a" },
  tools: { flexDirection: "row", marginTop: spacing[3] },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: "#cfe3dc" },
  tab: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 4, borderBottomWidth: 2, borderColor: "transparent", marginBottom: -1 },
  tabOn: { borderColor: colors.primary },
  near: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  tick: { width: 20, height: 20, borderRadius: radius.xs, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#8cc4b5", backgroundColor: colors.white },
  ticked: { borderColor: colors.primary, backgroundColor: colors.primary },
  soon: { marginTop: spacing[3], color: colors.warningText },
  stays: { gap: spacing[3], marginTop: spacing[4] },
  waiting: { opacity: 0.5 },
  more: { gap: spacing[8], marginTop: spacing[8] },
  ghost: { flexDirection: "row", gap: spacing[3], padding: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  ghostPhoto: { width: 104, height: 96, borderRadius: radius.sm, backgroundColor: "#dfebe7" },
  ghostWords: { flex: 1, justifyContent: "center", gap: spacing[3] },
  ghostLine: { height: 11, borderRadius: 4, backgroundColor: "#dfebe7" }
});
