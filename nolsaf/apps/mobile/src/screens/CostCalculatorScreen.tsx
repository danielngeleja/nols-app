import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, BedDouble, Bus, CalendarDays, Calculator, Car, ChevronDown, Compass, MapPin, Plane, Plus, Printer, RefreshCw, Search, Share2, Ship, Sparkles, TicketsPlane, Users, UsersRound } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, Linking, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppText, CalendarRangeSheet, CustomerBottomNav, LoadProblem, OptionPickerSheet, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { AccountLinks } from "../components/AccountTop";
import { CostResult, CostStop, PlaceActivities, PlaceRow } from "../components/CostTrip";
import { PendingBookingsCart } from "../components/PendingBookingsCart";
import { TripParty } from "../components/TripParty";
import { getErrorMessage } from "../lib/apiClient";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import { createNolScopeEstimate, fetchNolScopeActivities, fetchNolScopeDestinations, type NolScopeActivity, type NolScopeDestination, type NolScopeDestinationInput, type NolScopeEstimateResult } from "../nolscope/api";
import { activityPrice, dayRanges, many, MAX_ACTIVITIES, MAX_PLACES, NATIONALITIES, type Tier, todayIso, tripDate, usd } from "../nolscope/trip";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "CostCalculator">;

const TIERS: Array<{ key: Tier; name: string; says: string }> = [
  { key: "budget", name: "Simple", says: "Guesthouses and practical transport" },
  { key: "standard", name: "Comfort", says: "Mid-range stays and smoother transfers" },
  { key: "luxury", name: "Luxury", says: "Premium lodges and private transfers" }
];
const WAYS = [
  { key: "any", name: "Cheapest", says: "The lowest fare on each leg", Icon: Sparkles },
  { key: "shared-taxi", name: "Shared", says: "Costs less, runs at fixed times", Icon: Users },
  { key: "private-car", name: "Private car", says: "Leaves when you want", Icon: Car },
  { key: "bus", name: "Bus", says: "Between towns, where it runs", Icon: Bus },
  { key: "ferry", name: "Ferry", says: "Where boats go", Icon: Ship },
  { key: "flight", name: "Flight", says: "Where there is an airstrip", Icon: Plane }
];
const FEW = 6;
const COST = 4;

/** What a trip costs. One line runs from the first question to the price, and every answer stays on it. */
export function CostCalculatorScreen({ navigation }: Props) {
  const { token, status } = useAuth();
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [picker, setPicker] = useState<"date" | "passport" | null>(null);
  const [passport, setPassport] = useState("");
  const [startDate, setStartDate] = useState(() => todayIso());
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [query, setQuery] = useState("");
  const [allPlaces, setAllPlaces] = useState(false);
  const [places, setPlaces] = useState<NolScopeDestination[]>([]);
  const [route, setRoute] = useState<NolScopeDestinationInput[]>([]);
  const [activities, setActivities] = useState<NolScopeActivity[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [tier, setTier] = useState<Tier>("standard");
  const [way, setWay] = useState("any");
  const [result, setResult] = useState<NolScopeEstimateResult | null>(null);
  const [placesLoad, setPlacesLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [placesTry, setPlacesTry] = useState(0);
  const [activitiesLoad, setActivitiesLoad] = useState<"loading" | "ready" | "failed">("ready");
  const [activitiesTry, setActivitiesTry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const scrollRef = useRef<ScrollView>(null);
  const run = useRef(0);
  const routeKey = route.map(({ code }) => code).sort().join(",");

  useEffect(() => { scrollRef.current?.scrollTo({ y: 0, animated: false }); }, [step]);

  useEffect(() => {
    let here = true;
    setPlacesLoad("loading");
    fetchNolScopeDestinations().then((items) => { if (here) { setPlaces([...items].sort((a, b) => b.popularity - a.popularity)); setPlacesLoad("ready"); } }).catch(() => { if (here) setPlacesLoad("failed"); });
    return () => { here = false; };
  }, [placesTry]);

  useEffect(() => {
    if (!routeKey) {
      setActivities([]);
      setChosen([]);
      setActivitiesLoad("ready");
      return;
    }
    let here = true;
    setActivitiesLoad("loading");
    void Promise.allSettled(routeKey.split(",").map(fetchNolScopeActivities)).then((groups) => {
      if (!here) return;
      const seen = new Map<string, NolScopeActivity>(), failed = groups.some(({ status: got }) => got === "rejected");
      for (const group of groups) if (group.status === "fulfilled") for (const item of group.value) seen.set(item.code, { ...item, destinationCodes: [...new Set([...(seen.get(item.code)?.destinationCodes ?? []), ...(item.destinationCodes ?? [])])] });
      setActivities([...seen.values()]);
      if (!failed) setChosen((now) => now.filter((code) => seen.has(code)));
      setActivitiesLoad(failed ? "failed" : "ready");
    });
    return () => { here = false; };
  }, [routeKey, activitiesTry]);

  // A cost belongs to the answers it was worked out from.
  useEffect(() => setResult(null), [passport, startDate, adults, children, route, chosen, tier, way]);

  const nameOf = useCallback((code: string) => places.find((place) => place.code === code)?.name ?? code, [places]);
  const ranges = useMemo(() => dayRanges(route), [route]);
  const days = route.reduce((sum, item) => sum + item.days, 0);
  // Each one counts once, even when it is listed at two places.
  const picked = activities.filter(({ code }) => chosen.includes(code));
  const pickedCost = picked.reduce((sum, one) => sum + activityPrice(one, adults), 0);
  const found = useMemo(() => {
    const words = query.trim().toLowerCase(), taken = new Set(route.map(({ code }) => code));
    return places.filter((place) => !taken.has(place.code) && (!words || [place.name, place.country, place.destinationType.replace(/-/g, " "), place.description ?? ""].some((value) => value.toLowerCase().includes(words))));
  }, [places, query, route]);
  const listed = allPlaces || query.trim() ? found : found.slice(0, FEW);

  const go = (next: number) => { setWrong(""); setStep(next); setReached((most) => Math.max(most, next)); };
  const back = useCallback(() => {
    if (busy) return true;
    if (step === 0) return false;
    setWrong("");
    setStep(step - 1);
    return true;
  }, [busy, step]);
  // The phone's own back button goes one stop back too, so no answer is lost.
  useFocusEffect(useCallback(() => { const sub = BackHandler.addEventListener("hardwareBackPress", back); return () => sub.remove(); }, [back]));

  /** The first thing still missing, whichever stop is open. */
  const missing = !passport ? 0 : startDate < todayIso() ? 0 : !route.length ? 1 : null;
  async function estimate() {
    if (busy) return;
    if (missing !== null) return go(missing);
    const mine = ++run.current;
    go(COST);
    setBusy(true);
    setResult(null);
    try {
      const answer = await createNolScopeEstimate({ nationality: passport, destinations: route, startDate, travelers: { adults, children }, transportPreference: way, activities: picked.map(({ code }) => code), tier }, token);
      if (mine === run.current) setResult(answer);
    } catch (problem) {
      if (mine === run.current) { setStep(3); setWrong(getErrorMessage(problem, "The cost could not be worked out. Try again.")); }
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }

  function restart() {
    setStep(0); setReached(0); setResult(null); setChosen([]); setRoute([]); setTier("standard"); setWay("any"); setQuery(""); setAllPlaces(false); setWrong("");
  }
  const add = ({ code, avgStayDays }: NolScopeDestination) => {
    setRoute((now) => (now.length >= MAX_PLACES || now.some((item) => item.code === code) ? now : [...now, { code, days: Math.min(30, Math.max(1, Math.round(Number(avgStayDays)) || 2)) }]));
    setQuery("");
  };
  const move = (at: number, by: -1 | 1) => setRoute((now) => { const next = [...now]; if (!next[at + by]) return now; [next[at], next[at + by]] = [next[at + by], next[at]]; return next; });
  const toggle = (code: string) => setChosen((now) => (now.includes(code) ? now.filter((one) => one !== code) : now.length < MAX_ACTIVITIES ? [...now, code] : now));

  const people = adults + children, passportName = NATIONALITIES.find(({ code }) => code === passport)?.label;
  const past = startDate < todayIso();
  const tierNow = TIERS.find(({ key }) => key === tier)!, wayNow = WAYS.find(({ key }) => key === way)!;
  /** An open stop, one that was answered, or one still ahead. */
  const stop = (at: number) => ({ state: at === step ? "open" as const : at < step || at < reached ? "done" as const : "later" as const, onOpen: at !== step && at <= reached && !busy ? () => go(at) : undefined });

  // The button says what is needed next, and does it.
  const again = reached === COST && step < 3 && missing === null;
  const next = step === 0 ? (!passport ? { title: "Choose your passport", go: () => setPicker("passport") } : past ? { title: "Choose a new date", go: () => setPicker("date") } : { title: "Where will you go?", go: () => go(1) })
    : step === 1 ? { title: route.length ? "What will you do there?" : "Add a place to go on", go: () => go(2), off: !route.length }
    : step === 2 ? { title: picked.length ? "How will you travel?" : "Go on without activities", go: () => go(3), off: activitiesLoad === "loading" }
    : { title: "Show me the cost", go: () => void estimate(), off: activitiesLoad === "loading" };

  const legs = (result?.breakdown.transport.detail ?? []).filter((leg) => leg.status === "no-data").map((leg) => `${nameOf(leg.from)} to ${nameOf(leg.to)}`);
  const checked = result?.dataFreshness?.lastUpdatedAt ? new Date(result.dataFreshness.lastUpdatedAt) : null;
  const report = result?.reference ? `${webOrigin()}/public/nolscope/report/${encodeURIComponent(result.reference)}` : null;

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.page} scrollRef={scrollRef}>
        <ScreenHeader title="What will it cost?" onBack={busy ? undefined : () => { if (!back()) navigation.goBack(); }} action={status === "authenticated" ? <PendingBookingsCart inline /> : undefined} />
        {wrong ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger">{wrong}</AppText> : null}

        <View>
          <CostStop {...stop(0)} Icon={CalendarDays} title="Who and when" says={[tripDate(startDate), many(people, "person", "people"), passportName].filter(Boolean).join(", ")} end={<AppText variant="label" weight="bold" tone="primary">{many(people, "person", "people")}</AppText>}>
            <TripParty date={startDate} past={past} onDate={() => setPicker("date")} passport={NATIONALITIES.find(({ code }) => code === passport) ?? null} onPassport={() => setPicker("passport")} adults={adults} children={children} onAdults={setAdults} onChildren={setChildren} />
            <AppText variant="label" tone="muted">Park and visa fees follow your passport.</AppText>
          </CostStop>

          <CostStop {...stop(1)} Icon={MapPin} title="Where you go" says={route.length ? `${route.map(({ code }) => nameOf(code)).join(", ")}, ${many(days, "day")}` : "No place yet"} end={days ? <AppText variant="label" weight="bold" tone="primary">{many(days, "day")}</AppText> : null}>
            {route.length ? (
              <View style={styles.card}>
                {route.map((item, at) => <PlaceRow key={item.code} name={nameOf(item.code)} when={ranges[at]} days={item.days} at={at} of={route.length} onMove={(by) => move(at, by)} onRemove={() => setRoute((now) => now.filter(({ code }) => code !== item.code))}
                  onDays={(next) => setRoute((now) => now.map((one) => (one.code === item.code ? { ...one, days: Math.max(1, Math.min(30, next)) } : one)))} />)}
              </View>
            ) : null}
            {route.length >= MAX_PLACES ? <AppText variant="label" tone="muted">That is the most, {MAX_PLACES} places.</AppText> : placesLoad === "loading" ? <PageLoading inline label="Loading places" /> : placesLoad === "failed" ? <LoadProblem slim what="Places" onRetry={() => setPlacesTry((now) => now + 1)} /> : (
              <View style={styles.card}>
                <View style={styles.find}><Search color={colors.primary} size={18} /><TextInput value={query} onChangeText={setQuery} placeholder={route.length ? "Add another place" : "Find a park, town or beach"} accessibilityLabel="Find a place" placeholderTextColor={colors.softText} autoCorrect={false} returnKeyType="search" style={styles.findText} /></View>
                {listed.map((place) => (
                  <Pressable key={place.code} accessibilityRole="button" accessibilityLabel={`Add ${place.name}`} onPress={() => add(place)} style={({ pressed }) => [styles.place, pressed && styles.pressed]}>
                    <View style={styles.flex}>
                      <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>{place.name}</AppText>
                      <AppText variant="label" tone="muted" numberOfLines={1}>{[place.country, place.avgStayDays ? `usually ${many(place.avgStayDays, "day")}` : null].filter(Boolean).join(", ")}</AppText>
                    </View>
                    <View style={styles.plus}><Plus color={colors.primary} size={17} strokeWidth={2.5} /></View>
                  </Pressable>
                ))}
                {!listed.length ? <View style={styles.place}><AppText variant="label" tone="muted">{query.trim() ? "No place has that name" : "You have every place we know"}</AppText></View> : null}
                {found.length > listed.length ? <Pressable accessibilityRole="button" onPress={() => setAllPlaces(true)} style={({ pressed }) => [styles.place, styles.middle, pressed && styles.pressed]}><AppText variant="label" weight="bold" tone="primary">{many(found.length - listed.length, "more place", "more places")}</AppText><ChevronDown color={colors.primary} size={16} /></Pressable> : null}
              </View>
            )}
          </CostStop>

          <CostStop {...stop(2)} Icon={Compass} title="What you do" says={picked.length ? `${many(picked.length, "activity", "activities")}, about ${usd(pickedCost)}` : "Nothing added"} end={<AppText variant="label" weight={picked.length ? "bold" : "regular"} tone={picked.length ? "primary" : "muted"}>{picked.length ? `About ${usd(pickedCost)}` : "Optional"}</AppText>}>
            {activitiesLoad === "loading" ? <PageLoading inline label="Loading activities" /> : route.map(({ code }, at) => (
              <PlaceActivities key={code} name={nameOf(code)} when={ranges[at]} adults={adults} chosen={chosen} full={chosen.length >= MAX_ACTIVITIES} onToggle={toggle} activities={activities.filter((one) => (one.destinationCodes ?? []).includes(code))} />
            ))}
            {activitiesLoad === "failed" ? <LoadProblem slim what="Some activities" onRetry={() => setActivitiesTry((now) => now + 1)} /> : null}
          </CostStop>

          <CostStop {...stop(3)} Icon={BedDouble} title="How you travel" says={`${tierNow.name}, ${wayNow.name.toLowerCase()}`}>
            <View style={styles.card}>
              <View style={styles.levels}>
                {TIERS.map(({ key, name }, i) => {
                  const on = key === tier;
                  return (
                    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setTier(key)} style={[styles.level, i > 0 && styles.levelLine, on && styles.chosen]}>
                      <View style={styles.beds}>{Array.from({ length: i + 1 }, (_, bed) => <BedDouble key={bed} color={on ? colors.white : colors.primary} size={16} />)}</View>
                      <AppText variant="label" weight="bold" tone={on ? "inverse" : "default"} numberOfLines={1} adjustsFontSizeToFit>{name}</AppText>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.note}><AppText variant="label" tone="muted">{tierNow.says}</AppText></View>
            </View>
            <View style={styles.card}>
              <View style={styles.ways}>
                {WAYS.map(({ key, name, Icon }, i) => {
                  const on = key === way;
                  return (
                    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setWay(key)} style={[styles.way, i % 3 > 0 && styles.levelLine, i > 2 && styles.wayBelow, on && styles.chosen]}>
                      <Icon color={on ? colors.white : colors.primary} size={20} />
                      <AppText variant="label" weight="semiBold" tone={on ? "inverse" : "default"} numberOfLines={1} adjustsFontSizeToFit>{name}</AppText>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.note}><AppText variant="label" tone="muted">{wayNow.says}{way === "any" ? "" : ". Where it does not run, the lowest fare is used"}</AppText></View>
            </View>
          </CostStop>

          <CostStop last state={step === COST ? "open" : "later"} onOpen={result && step !== COST && !busy ? () => go(COST) : undefined} Icon={Calculator} title={step === COST ? "Your cost" : result ? `Your cost was ${usd(result.totalAvg)}` : "Your cost"}
            end={result ? <Pressable accessibilityRole="button" onPress={restart} hitSlop={8} style={styles.anew}><RefreshCw color={colors.primary} size={15} /><AppText variant="label" weight="bold" tone="primary">New trip</AppText></Pressable> : null}>
            {busy ? <View style={styles.wait}><PageLoading inline label="Working out your cost" /><AppText variant="label" tone="muted">Working out {many(days, "day")} for {many(people, "person", "people")}</AppText></View> : null}
          </CostStop>
        </View>

        {step === COST && result ? (
          <View style={styles.result}>
            <CostResult result={result} missing={legs} fresh={checked && !Number.isNaN(checked.getTime()) ? checked.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : ""} />
            <AppButton title={route.length ? `Find a stay in ${nameOf(route[0].code)}` : "Find a stay"} onPress={() => navigation.navigate("Search", { destination: route.length ? nameOf(route[0].code) : "", filter: "stays" })} />
            <AccountLinks links={[
              ...(report ? [
                { Icon: Printer, title: "Print it", onPress: () => void Linking.openURL(`${report}?print=1`).catch(() => Alert.alert("Print", "Your estimate could not be opened.")) },
                { Icon: Share2, title: "Share it", onPress: () => void Share.share({ message: `My trip estimate from NoLSAF: ${report}`, url: report }).catch(() => undefined) }
              ] : []),
              { Icon: TicketsPlane, title: "See tours", onPress: () => navigation.navigate("TourPackages") },
              { Icon: UsersRound, title: "Group stay", onPress: () => navigation.navigate("GroupStayRequest") }
            ]} />
          </View>
        ) : null}
      </SafeScreen>

      {step < COST ? (
        <View style={styles.foot}>
          {again ? <AppButton title="Show the new cost" compact style={styles.flex} disabled={activitiesLoad === "loading"} onPress={() => void estimate()} /> : (
            <AppButton title={next.title} compact style={styles.flex} disabled={next.off} icon={next.off ? undefined : <ArrowRight color={colors.white} size={17} />} onPress={next.go} />
          )}
        </View>
      ) : null}

      <OptionPickerSheet visible={picker === "passport"} title="Your passport" options={NATIONALITIES.map(({ code, label }) => ({ value: code, label, description: code === "XX" ? "Priced at the general visitor rate" : undefined }))} value={passport} onSelect={(value) => { setPassport(value); setPicker(null); }} onClose={() => setPicker(null)} />
      <CalendarRangeSheet visible={picker === "date"} checkIn={startDate} checkOut={startDate} mode="single" title="The day you leave" minimumDate={todayIso()} onClose={() => setPicker(null)} onApply={(date) => { setStartDate(date); setPicker(null); }} />
      <CustomerBottomNav active="CostCalculator" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  page: { gap: spacing[5], paddingBottom: spacing[6] },
  pressed: { opacity: 0.6 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  find: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[3], backgroundColor: "#eef8f5" },
  findText: { flex: 1, minWidth: 0, minHeight: 48, padding: 0, color: colors.ink, fontFamily: fonts.regular, fontSize: 15 },
  place: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[3], paddingVertical: 7, borderTopWidth: 1, borderColor: "#dfebe7" },
  middle: { justifyContent: "center", minHeight: 46 },
  plus: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#a9cfc3" },
  levels: { flexDirection: "row" },
  level: { flex: 1, minWidth: 0, minHeight: 66, alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 4 },
  levelLine: { borderLeftWidth: 1, borderColor: "#dfebe7" },
  chosen: { backgroundColor: colors.primary },
  beds: { flexDirection: "row", gap: 2 },
  ways: { flexDirection: "row", flexWrap: "wrap" },
  way: { width: "33.33%", minHeight: 66, alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 4 },
  wayBelow: { borderTopWidth: 1, borderTopColor: "#dfebe7" },
  note: { borderTopWidth: 1, borderColor: "#dfebe7", paddingHorizontal: spacing[3], paddingVertical: 9, backgroundColor: "#f7fbfa" },
  anew: { flexDirection: "row", alignItems: "center", gap: 6 },
  wait: { alignItems: "center", gap: spacing[2], paddingVertical: spacing[4] },
  result: { gap: spacing[4], marginTop: -spacing[2] },
  foot: { flexDirection: "row", borderTopWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white, paddingHorizontal: spacing[4], paddingVertical: spacing[2] }
});
