import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Ban, Check, ChevronRight, FileText, Hourglass, Mail, MessageCircleQuestion, Undo2, Wallet } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { CANCELLATION_EMAIL, cancelDates, cancelDay, cancelMoment, cancelStage, cancelStatus, cancelWord, type CancelRow, fetchCancellations, fetchStaysToCancel, refundParts, type StayToCancel, tidyTitle, tzs } from "../cancellations";
import { AppText, LoadProblem, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { RefundRule } from "../components/Refund";
import { getErrorMessage } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyCancellations">;

/** Every stay that can still be cancelled, with the money that comes back, and the requests already made. */
export function MyCancellationsScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [found, setFound] = useState<{ stays: StayToCancel[]; rows: CancelRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return setError("Please sign in to see your stays.");
    try {
      const [stays, rows] = await Promise.all([fetchStaysToCancel(token), fetchCancellations(token)]);
      setFound({ stays: stays.items ?? [], rows: rows.items ?? [] });
      setError(null);
    } catch (problem) {
      setError(getErrorMessage(problem, "Your stays could not be read."));
    }
  }, [token]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const open = (id: number | string) => navigation.navigate("CancellationDetail", { id });
  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title="Cancel a stay" onBack={() => navigation.goBack()} />
      {!found ? (error ? <LoadProblem what="Your stays" message={error} onRetry={load} /> : <View style={styles.wait}><PageLoading label="Loading your stays" /></View>) : (
        <>
          {found.stays.length ? (
            <View style={styles.card}>
              {found.stays.map((stay, i) => <StayRow key={stay.reference} stay={stay} first={!i} onPress={() => (stay.open ? open(stay.open.reference) : navigation.navigate("CancelBooking", { reference: stay.reference, propertyTitle: stay.title }))} />)}
            </View>
          ) : (
            <View style={[styles.card, styles.pad]}>
              <AppText accessibilityRole="header" variant="titleSm" weight="bold">You have nothing to cancel</AppText>
              <AppText variant="label" tone="muted" style={styles.lead}>Once you pay for a stay, you see here how much comes back.</AppText>
              <RefundRule />
            </View>
          )}

          {found.rows.length ? (
            <View style={styles.section}>
              <AppText accessibilityRole="header" variant="titleSm" weight="bold">Your requests</AppText>
              <View style={styles.card}>{found.rows.map((row, i) => <RequestRow key={row.id} row={row} first={!i} onPress={() => open(row.reference ?? row.id)} />)}</View>
            </View>
          ) : null}

          <View style={styles.foot}>
            <View style={styles.way}><Wallet color={colors.primary} size={18} /><AppText variant="label" tone="muted" style={styles.flex}>Refunds go back the way you paid, in 5 to 10 business days.</AppText></View>
            <View style={styles.links}>
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate("Policy", { policy: "cancellation" })} style={styles.link}><FileText color={colors.primary} size={17} /><AppText variant="label" weight="bold" tone="primary">Full policy</AppText></Pressable>
              <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`mailto:${CANCELLATION_EMAIL}`).catch(() => undefined)} style={styles.link}><Mail color={colors.primary} size={17} /><AppText variant="label" weight="bold" tone="primary">Write to us</AppText></Pressable>
            </View>
          </View>
        </>
      )}
    </SafeScreen>
  );
}

function StayRow({ stay, first, onPress }: { stay: StayToCancel; first: boolean; onPress: () => void }) {
  const now = refundParts(stay.until, stay.checkIn).find((part) => part.now);
  const says = stay.open ? cancelWord(stay.open.status) : stay.moving ? "This stay is being moved" : !stay.eligible ? "No refund now" : stay.calledOff ? "The event will not happen" : now ? `Until ${cancelMoment(now.until)}` : "";
  const act = stay.moving || cancelStatus(stay.open?.status) === "NEED_INFO";
  const money = !stay.open && !stay.moving && stay.eligible;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.stay, !first && styles.ruled, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{tidyTitle(stay.title)}</AppText>
        <AppText variant="label" tone="muted">{cancelDates(stay)}</AppText>
        <View style={styles.back}>
          {money ? <><AppText variant="label" weight="semiBold">You get back</AppText><AppText variant="bodySmall" weight="extraBold" tone="primary">{tzs(stay.back)}</AppText></> : null}
        </View>
        {says ? <AppText variant="label" weight={money ? "regular" : "semiBold"} tone={act ? "warning" : stay.open ? "primary" : "muted"}>{says}</AppText> : null}
      </View>
      <ChevronRight color={colors.primary} size={19} />
    </Pressable>
  );
}

function RequestRow({ row, first, onPress }: { row: CancelRow; first: boolean; onPress: () => void }) {
  const status = cancelStatus(row.status), stage = cancelStage(row.status), kept = status === "REJECTED" || status === "WITHDRAWN", ask = status === "NEED_INFO", done = status === "REFUNDED";
  const Icon = done ? Check : status === "REJECTED" ? Ban : status === "WITHDRAWN" ? Undo2 : ask ? MessageCircleQuestion : Hourglass;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.request, !first && styles.ruled, pressed && styles.pressed]}>
      <View style={[styles.mark, done && styles.markDone, ask && styles.markAsk, kept && styles.markKept]}><Icon color={done ? colors.white : ask ? colors.warningText : kept ? colors.mutedText : colors.primary} size={17} /></View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{tidyTitle(row.booking?.property?.title)}</AppText>
        <AppText variant="label" weight="semiBold" tone={ask ? "warning" : done ? "primary" : "muted"}>{cancelWord(row.status)}</AppText>
        {kept ? null : <View style={styles.steps}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[styles.step, i <= stage && (ask && i === stage ? styles.stepAsk : styles.stepDone)]} />)}</View>}
      </View>
      <View style={styles.side}>
        <AppText variant="caption" tone="muted">{cancelDay(row.createdAt)}</AppText>
        <ChevronRight color={colors.primary} size={18} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: spacing[5], paddingBottom: spacing[8] },
  wait: { paddingVertical: spacing[8] },
  pressed: { backgroundColor: "#eef8f5" },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pad: { padding: spacing[4] },
  lead: { marginTop: 2, marginBottom: spacing[3] },
  section: { gap: spacing[3] },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  stay: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4] },
  back: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 7, marginTop: 6 },
  request: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: 14 },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: "#dff2ec" },
  markDone: { backgroundColor: colors.primary },
  markAsk: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  markKept: { borderColor: "#c4d1cc", backgroundColor: "#f1f5f3" },
  steps: { flexDirection: "row", gap: 3, marginTop: 7, maxWidth: 170 },
  step: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "#dfe9e5" },
  stepDone: { backgroundColor: colors.primary },
  stepAsk: { backgroundColor: "#dba96a" },
  side: { flexDirection: "row", alignItems: "center", gap: 4 },
  foot: { gap: spacing[2], paddingHorizontal: 2 },
  way: { flexDirection: "row", alignItems: "flex-start", gap: 9 },
  links: { flexDirection: "row", gap: spacing[6], paddingLeft: 27 },
  link: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7 }
});
