import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeftRight, ArrowRight, BedDouble, CalendarDays, CalendarRange, Check, ChevronDown, House, type LucideIcon, MapPin, Moon, PenLine, Send, Sofa, UserRound, Wallet, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppText, CalendarRangeSheet, SafeScreen, ScreenHeader } from "../components";
import { Count } from "../components/CostTrip";
import { AskRow, Choose, type Option, SIZES } from "../components/near/Choose";
import { HomeDrawing } from "../components/near/HomeDrawing";
import { getErrorMessage } from "../lib/apiClient";
import type { RootStackParamList } from "../navigation/types";
import { holdHome, type HomeKind, type HomeNeed, homeWords, LONGEST, needBody, needFrom, NOTE_MAX, sendHome } from "../near/homeRequest";
import { placeName } from "../near/nearPlace";
import { many, todayIso, tripDate } from "../nolscope/trip";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "FindHome">;
const KINDS: Array<Option<HomeKind>> = [{ key: "APARTMENT", name: "Apartment" }, { key: "HOUSE", name: "House" }, { key: "HOTEL", name: "Hotel" }];
const FURNITURE: Array<Option<HomeNeed["furnishing"]>> = [{ key: "FURNISHED", name: "Furnished" }, { key: "SEMI", name: "Semi", label: "Semi-furnished" }, { key: "UNFURNISHED", name: "Empty", label: "Unfurnished" }];

/** "Find one for me": a home that draws itself from the answers, sent to our team. Without an account it waits on this phone. */
export function FindHomeScreen({ navigation, route }: Props) {
  const { ask, dates = null } = route.params, { status, token } = useAuth();
  const [need, setNeed] = useState<HomeNeed>(() => needFrom(ask, dates));
  const [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [sorry, setSorry] = useState(""), [held, setHeld] = useState(false);
  const page = useRef<ScrollView>(null), month = need.per === "month";
  const put = (more: Partial<HomeNeed>) => { setNeed((now) => ({ ...now, ...more })); setSorry(""); };

  async function send() {
    if (busy) return;
    setBusy(true); setSorry("");
    const body = needBody(ask, need);
    try {
      if (status === "authenticated" && token) {
        await sendHome(body, token);
        navigation.replace("HomeRequest");
      } else {
        await holdHome(body);
        setHeld(true);
        page.current?.scrollTo({ y: 0, animated: false });
      }
    } catch (problem) { setSorry(getErrorMessage(problem, "Your request could not be sent. Try again in a moment.")); }
    finally { setBusy(false); }
  }

  const said = (
    <View style={styles.scene}>
      <HomeDrawing need={need} height={held ? 150 : 172} />
      <View style={styles.told}>
        <AppText variant="bodySmall" weight="bold" style={styles.middle}>{homeWords(need)}</AppText>
        <View style={styles.near}><MapPin color={colors.primary} size={14} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.shrink}>near {placeName(ask.place)}</AppText></View>
      </View>
    </View>
  );

  if (held) {
    const stops: Array<{ Icon: LucideIcon; name: string; on: boolean }> = [{ Icon: Check, name: "Request kept", on: true }, { Icon: UserRound, name: "Your account", on: false }, { Icon: Send, name: "Our team", on: false }];
    return (
      <SafeScreen contentStyle={styles.page} scrollRef={page}>
        <ScreenHeader title="One step left" onBack={() => setHeld(false)} />
        <View style={styles.card}>
          {said}
          <View style={styles.stops}>
            {stops.map(({ Icon, name, on }, i) => (
              <View key={name} style={styles.stop}>
                {i ? <View style={[styles.wire, styles.left]} /> : null}{i < 2 ? <View style={[styles.wire, styles.right]} /> : null}
                <View style={[styles.node, on && styles.nodeOn, i === 1 && styles.nodeNow]}><Icon color={on ? colors.white : i === 1 ? colors.primary : "#8fa9a0"} size={18} strokeWidth={on ? 3 : 2} /></View>
                <AppText variant="caption" weight="semiBold" tone={i === 2 ? "soft" : "default"} style={styles.middle}>{name}</AppText>
              </View>
            ))}
          </View>
        </View>
        <AppText variant="bodySmall" tone="muted" style={styles.middle}>Our team must know who to answer. Once you are in, we send it for you.</AppText>
        <View style={styles.join}>
          <AppButton title="Create my free account" onPress={() => navigation.navigate("Register")} />
          <AppButton title="I have an account" variant="secondary" onPress={() => navigation.navigate("Login")} />
        </View>
      </SafeScreen>
    );
  }

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.page} scrollRef={page}>
        <ScreenHeader title="Find one for me" onBack={() => navigation.goBack()} />
        <View style={styles.card}>
          {said}
          <AskRow Icon={House} name="Kind"><Choose label="What kind of place" none="" options={month ? KINDS.slice(0, 2) : KINDS} value={need.kind} onChoose={(kind) => put({ kind })} /></AskRow>
          <AskRow Icon={BedDouble} name="Bedrooms"><Choose label="Bedrooms" options={SIZES} value={need.bedrooms} onChoose={(bedrooms) => put({ bedrooms })} /></AskRow>
          <AskRow Icon={month ? CalendarRange : Moon} name="Pay by"><Choose label="Pay by" options={[{ key: "night", name: "Night" }, { key: "month", name: "Month" }]} value={need.per}
            onChoose={(per) => put(per === "month" ? { per, length: 6, budget: "", kind: need.kind === "HOTEL" ? "" : need.kind } : { per, length: 3, budget: "", furnishing: "" })} /></AskRow>
          {month ? <AskRow Icon={Sofa} name="Furniture"><Choose label="Furniture" none="" options={FURNITURE} value={need.furnishing} onChoose={(furnishing) => put({ furnishing })} /></AskRow> : null}
          <AskRow Icon={CalendarDays} name="How long"><View style={styles.line}><Count label={`${need.per}s`} value={need.length} min={1} max={LONGEST[need.per]} unit={need.per} onChange={(length) => put({ length })} /></View></AskRow>
          <AskRow Icon={CalendarDays} name="From">
            <View style={styles.field}>
              <Pressable accessibilityRole="button" accessibilityLabel={need.from ? `From ${tripDate(need.from, true)}. Change` : "Choose the day you come"} onPress={() => setPicking(true)} style={[styles.line, styles.flex]}>
                <AppText variant="bodySmall" weight={need.from ? "bold" : "regular"} tone={need.from ? "default" : "soft"} style={styles.flex}>{need.from ? tripDate(need.from, true) : "Not sure yet"}</AppText>
                {need.from ? null : <ChevronDown color={colors.primary} size={17} />}
              </Pressable>
              {need.from ? <Pressable accessibilityRole="button" accessibilityLabel="Clear the date" hitSlop={8} onPress={() => put({ from: "" })}><X color={colors.mutedText} size={17} /></Pressable> : null}
            </View>
          </AskRow>
          <AskRow Icon={Wallet} name="Budget">
            <View style={styles.field}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Money in ${need.currency === "TZS" ? "shillings" : "US dollars"}. Change`} hitSlop={6} onPress={() => put({ currency: need.currency === "TZS" ? "USD" : "TZS", budget: "" })} style={styles.money}><AppText variant="label" weight="bold" tone="primary">{need.currency === "TZS" ? "TSh" : "US$"}</AppText><ArrowLeftRight color={colors.primary} size={13} /></Pressable>
              <TextInput value={need.budget ? Number(need.budget).toLocaleString("en-US") : ""} onChangeText={(text) => put({ budget: text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9) })} keyboardType="number-pad" accessibilityLabel={`The most you can pay a ${need.per}`} placeholder={`Most a ${need.per}`} placeholderTextColor={colors.softText} style={styles.input} />
            </View>
          </AskRow>
          <AskRow Icon={PenLine} name="Also"><View style={styles.field}><TextInput value={need.note} onChangeText={(note) => put({ note })} maxLength={NOTE_MAX} accessibilityLabel="Anything else" placeholder="Parking, near a school" placeholderTextColor={colors.softText} style={styles.input} /></View></AskRow>
        </View>
        {sorry ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger">{sorry}</AppText> : null}
        <AppButton title="Send to NoLSAF" loading={busy} icon={<ArrowRight color={colors.white} size={18} />} onPress={() => void send()} />
        <AppText variant="label" tone="muted" style={styles.middle}>{many(need.length, need.per)}{need.from ? ` from ${tripDate(need.from)}` : ""}. Asking costs nothing.</AppText>
      </SafeScreen>
      <CalendarRangeSheet visible={picking} checkIn={need.from} checkOut={need.from} mode="single" title="The day you come" minimumDate={todayIso()} onClose={() => setPicking(false)} onApply={(from) => { put({ from }); setPicking(false); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  middle: { textAlign: "center" },
  page: { gap: spacing[4], paddingBottom: spacing[8] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  scene: { backgroundColor: "#dff1ea" },
  told: { gap: 2, paddingHorizontal: spacing[3], paddingVertical: 10, backgroundColor: colors.white },
  near: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  field: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3" },
  money: { flexDirection: "row", alignItems: "center", gap: 5, paddingRight: 9, borderRightWidth: 1, borderColor: "#d3e4de" },
  input: { flex: 1, minWidth: 0, minHeight: 40, padding: 0, color: colors.ink, fontFamily: fonts.regular, fontSize: 15 },
  stops: { flexDirection: "row", paddingVertical: spacing[4], borderTopWidth: 1, borderColor: "#dfebe7" },
  stop: { flex: 1, alignItems: "center", gap: 6 },
  wire: { position: "absolute", top: 18, height: 2, width: "50%", backgroundColor: "#cfe0da" },
  left: { left: 0 },
  right: { right: 0 },
  node: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#cfe0da", backgroundColor: colors.white },
  nodeOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  nodeNow: { borderColor: colors.primary, backgroundColor: "#dff2ec" },
  join: { gap: spacing[3] }
});
