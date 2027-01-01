import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronRight, House, MapPin, MapPinned, MessageCircle, Search, Send } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, TextInput, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useAuth } from "../auth";
import { AppButton, AppText, ConfirmSheet, LoadProblem, PageLoading, SafeScreen, ScreenHeader, StateView } from "../components";
import { CostStop } from "../components/CostTrip";
import { HomeDrawing } from "../components/near/HomeDrawing";
import { RemoteImage } from "../components/RemoteImage";
import { getErrorMessage } from "../lib/apiClient";
import { useReducedMotion } from "../lib/useReducedMotion";
import type { RootStackParamList } from "../navigation/types";
import { fetchHomeChat, fetchHomeNews, type HomeChat, homeWay, homeWords, plainWords, sayToTeam, type SentPlace, stopLooking } from "../near/homeRequest";
import { fetchPropertyDetail } from "../properties";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "HomeRequest">;
const EVERY = 20_000;
const when = (iso: string) => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? "" : at.toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };

/** The home NoLSAF is asked to find: what was asked, who looks for it, and the places we found, on one line. */
export function HomeRequestScreen({ navigation }: Props) {
  const { token, user } = useAuth(), id = user?.id;
  const [chat, setChat] = useState<HomeChat | null>(null), [failed, setFailed] = useState(false);
  const [words, setWords] = useState(""), [saying, setSaying] = useState(false), [sorry, setSorry] = useState(""), [ending, setEnding] = useState(false), [asking, setAsking] = useState(false);
  const last = useRef(0);
  last.current = chat?.messages[chat.messages.length - 1]?.id ?? 0;

  const load = useCallback(async () => {
    if (!token || !id) return;
    try { setChat(await fetchHomeChat(id, token)); setFailed(false); } catch { setFailed(true); }
  }, [id, token]);
  // While the page is open, what our team writes comes in by itself.
  useFocusEffect(useCallback(() => {
    void load();
    const every = setInterval(() => {
      if (!token || !last.current) return;
      void fetchHomeNews(last.current, token).then(({ status, messages = [] }) => setChat((now) => now && {
        status: status ?? now.status, messages: [...now.messages, ...messages.filter(({ id }) => !now.messages.some((one) => one.id === id))]
      })).catch(() => undefined);
    }, EVERY);
    return () => clearInterval(every);
  }, [load, token]));

  const way = useMemo(() => chat && homeWay(chat), [chat]);
  const look = () => navigation.navigate("PlaceFinder", {});
  async function say() {
    const message = words.trim();
    if (!message || !token || saying) return;
    setSaying(true); setSorry("");
    try { await sayToTeam(message, token); setWords(""); await load(); } catch (problem) { setSorry(getErrorMessage(problem, "Your words were not sent. Try again.")); } finally { setSaying(false); }
  }
  async function end() {
    if (!token) return;
    setEnding(true); setSorry("");
    try { await stopLooking(token); await load(); } catch (problem) { setSorry(getErrorMessage(problem, "The search could not be stopped. Try again.")); } finally { setEnding(false); setAsking(false); }
  }

  if (!way) return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title="Find me a home" onBack={() => navigation.goBack()} />
      {failed ? <LoadProblem what="Your request" onRetry={() => void load()} /> : !chat ? <PageLoading label="Loading your request" /> : <StateView Icon={MapPinned} title="Tell us where you go" message="Name the place you come for. If nothing near it fits, our team looks for you." actionLabel="Show the place" onAction={look} />}
    </SafeScreen>
  );

  const { ask, stage, places, talk, sentAt } = way, found = stage === "FOUND", heard = talk.some(({ who }) => who === "team");
  const facts = ask.facts.filter(({ name }) => name === "Stay" || name === "Budget" || name === "Note");
  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title="Your home" onBack={() => navigation.goBack()} />
      <View style={styles.card}>
        <View style={styles.scene}><HomeDrawing need={ask.need} height={150} /></View>
        <View style={styles.told}>
          <AppText variant="bodySmall" weight="bold">{homeWords(ask.need)}</AppText>
          <View style={styles.line}><MapPin color={colors.primary} size={14} /><AppText variant="label" tone="muted" style={styles.flex}>near {ask.near}</AppText></View>
          {facts.map(({ name, value }) => <AppText key={name} variant="label" tone="muted">{value}</AppText>)}
        </View>
      </View>

      <View>
        <CostStop Icon={Send} title="Sent to NoLSAF" says={when(sentAt) ? `${when(sentAt)} EAT` : "With our team"} state="done" />
        <CostStop Icon={Search} title={stage === "ENDED" ? "The search has ended" : heard ? "We have looked" : "We are looking"} says={found ? "Our team answered" : heard ? "Our team wrote to you" : "You can ask again any time"} state={stage === "LOOKING" ? "open" : "done"}>
          <View style={styles.looking}><Looking /><AppText variant="label" tone="muted" style={styles.flex}>Our team and our partners near there look for you. We tell you here and by email.</AppText></View>
        </CostStop>
        <CostStop last Icon={House} title={found ? places.length === 1 ? "We found a place" : `We found ${places.length} places` : "Your places"} state={found ? "open" : "later"}>
          <View style={styles.card}>{places.map((place, i) => <Found key={place.slug} place={place} first={!i} onOpen={() => navigation.navigate("PropertyDetail", { slug: place.slug, title: place.title, monthly: ask.need.per === "month" || undefined })} />)}</View>
        </CostStop>
      </View>

      {talk.length ? (
        <View style={styles.card}>
          <View style={styles.talkHead}><MessageCircle color={colors.primary} size={17} /><AppText variant="bodySmall" weight="bold">Our words</AppText></View>
          <View style={styles.talk}>
            {talk.map(({ id: key, who, content, timestamp }) => (
              <View key={key} style={[styles.said, who === "you" ? styles.you : who === "team" ? styles.team : styles.twiga]}>
                {who === "you" ? null : <AppText variant="caption" weight="bold" tone={who === "team" ? "inverse" : "primary"}>{who === "team" ? "NoLSAF" : "Twiga"}</AppText>}
                <AppText variant="bodySmall" tone={who === "team" ? "inverse" : "default"}>{plainWords(content)}</AppText>
                <AppText variant="caption" tone={who === "team" ? "inverse" : "muted"} style={styles.time}>{when(timestamp)}</AppText>
              </View>
            ))}
          </View>
          {heard ? (
            <View style={styles.write}>
              <TextInput value={words} onChangeText={setWords} multiline maxLength={1000} placeholder="Write back" accessibilityLabel="Write back to our team" placeholderTextColor={colors.softText} style={styles.input} />
              <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !words.trim() || saying }} disabled={!words.trim() || saying} onPress={() => void say()} style={[styles.send, !words.trim() && styles.sendOff]}>{saying ? <ActivityIndicator color={colors.white} size="small" /> : <Send color={colors.white} size={17} />}</Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
      {sorry ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger">{sorry}</AppText> : null}

      <AppButton title={stage === "LOOKING" ? "See stays near a place" : "Look near another place"} variant="secondary" onPress={look} />
      {chat?.status === "AWAITING_AGENT" && stage === "LOOKING" ? <AppButton title="I do not need it any more" variant="ghost" onPress={() => setAsking(true)} /> : null}
      <ConfirmSheet visible={asking} title="Stop the search?" message="Our team will not look any further. You can ask again any time." confirmLabel="Stop it" cancelLabel="Keep looking" destructive loading={ending} onConfirm={() => void end()} onCancel={() => setAsking(false)} />
    </SafeScreen>
  );
}

/** A place our team sent. Its picture and area come from the stay itself; without them the name still opens it. */
function Found({ place, first, onOpen }: { place: SentPlace; first: boolean; onOpen: () => void }) {
  const [more, setMore] = useState<{ image: string | null; area: string } | null>(null);
  useEffect(() => {
    let here = true;
    fetchPropertyDetail(place.slug).then((stay) => { if (here) setMore({ image: stay.images?.[0] ?? null, area: [...new Set([stay.ward, stay.city || stay.district || stay.regionName].filter(Boolean))].join(", ") }); }).catch(() => undefined);
    return () => { here = false; };
  }, [place.slug]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`See ${place.title}`} onPress={onOpen} style={({ pressed }) => [styles.found, !first && styles.ruled, pressed && styles.pressed]}>
      <RemoteImage uri={more?.image} style={styles.photo} fallback={<House color={colors.primary} size={20} />} />
      <View style={styles.flex}><AppText variant="bodySmall" weight="bold" numberOfLines={2}>{place.title}</AppText>{more?.area ? <AppText variant="label" tone="muted" numberOfLines={1}>{more.area}</AppText> : null}</View>
      <View style={styles.go}><ChevronRight color={colors.white} size={17} /></View>
    </Pressable>
  );
}

/** Streets with homes on them, and a glass that goes from one to the next. */
function Looking() {
  const still = useReducedMotion(), go = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const run = Animated.loop(Animated.sequence([1, 2, 3, 4].flatMap((to) => [Animated.timing(go, { toValue: to, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }), Animated.delay(700)])));
    run.start();
    return () => run.stop();
  }, [go, still]);
  const home = (x: number, y: number) => <Path key={x} d={`M${x - 9} ${y}l9-8 9 8v11h-18z`} fill="#fff" stroke="#02665e" strokeWidth={1.8} strokeLinejoin="round" />;
  const way = (points: number[]) => go.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: points });
  return (
    <View style={styles.streets}>
      <Svg width={96} height={72} viewBox="0 0 96 72"><Path d="M0 0h96v72H0z" fill="#c3e5db" /><Path d="M0 40h96M32 0v72M66 0v72" stroke="#fff" strokeWidth={5} />{home(16, 22)}{home(49, 20)}{home(81, 55)}{home(48, 57)}</Svg>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: way([0, 33, 65, 32, 0]) }, { translateY: way([0, -2, 33, 35, 0]) }] }]}>
        <Svg width={96} height={72} viewBox="0 0 96 72"><Circle cx={16} cy={22} r={13} fill="#f4b740" fillOpacity={0.3} stroke="#063f3a" strokeWidth={3} /><Path d="m25.5 31.5 8 8" stroke="#063f3a" strokeWidth={4.5} strokeLinecap="round" /></Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  page: { gap: spacing[5], paddingBottom: spacing[8] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  scene: { backgroundColor: "#dff1ea" },
  told: { gap: 3, padding: spacing[3] },
  line: { flexDirection: "row", alignItems: "center", gap: 5 },
  looking: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  streets: { width: 96, height: 72, overflow: "hidden", borderRadius: radius.sm },
  found: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  photo: { width: 56, height: 56, borderRadius: radius.sm },
  go: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  talkHead: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: spacing[3], backgroundColor: "#eef8f5" },
  talk: { gap: 10, padding: spacing[3] },
  said: { maxWidth: "88%", gap: 2, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 9 },
  you: { alignSelf: "flex-end", borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  team: { alignSelf: "flex-start", backgroundColor: colors.primary },
  twiga: { alignSelf: "flex-start", backgroundColor: "#eef8f5" },
  time: { alignSelf: "flex-end" },
  write: { flexDirection: "row", alignItems: "flex-end", gap: 8, padding: spacing[2], borderTopWidth: 1, borderColor: "#dfebe7" },
  input: { flex: 1, minWidth: 0, minHeight: 42, maxHeight: 110, paddingHorizontal: 10, paddingVertical: 10, color: colors.ink, fontFamily: fonts.regular, fontSize: 15 },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  sendOff: { backgroundColor: "#b6c5c0" }
});
