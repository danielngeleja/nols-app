import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Check, Mail, Ticket } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { CANCELLATION_EMAIL, cancelDates, cancelMoment, type CancelQuote, cancelWord, fetchStaysToCancel, lookupCancellation, quoteOf, REASONS, refundParts, requestCancellation, tidyTitle, tzs } from "../cancellations";
import { AppButton, AppText, LoadProblem, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { RefundClock, RefundSum } from "../components/Refund";
import { getErrorMessage } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "CancelBooking">;

/** One stay: the money that comes back first, then, only when asked for, the way to cancel. */
export function CancelBookingScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { reference, bookingCode, propertyTitle } = route.params;
  const [stay, setStay] = useState<CancelQuote | null | undefined>(undefined);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [more, setMore] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState("");
  const locked = useRef(false);

  const load = useCallback(async () => {
    if (!token) return setFailed("Please sign in to cancel a stay.");
    try {
      const listed = reference ? (await fetchStaysToCancel(token)).items.find((one) => one.reference === reference) : undefined;
      setStay(listed ?? (bookingCode ? quoteOf(await lookupCancellation(token, bookingCode)) : null));
      setFailed(null);
    } catch (problem) {
      setFailed(getErrorMessage(problem, "This stay could not be read."));
    }
  }, [bookingCode, reference, token]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function send() {
    if (!token || !stay || locked.current) return;
    locked.current = true;
    setSending(true);
    setWrong("");
    try {
      const { request } = await requestCancellation(token, { ...(stay.reference ? { reference: stay.reference } : { code: bookingCode }), reason: [why, more.trim()].filter(Boolean).join(". "), percent: stay.percent });
      navigation.replace("CancellationDetail", { id: request.reference ?? request.id });
    } catch (problem) {
      setWrong(getErrorMessage(problem, "Your request was not sent. Try again."));
      setAgreed(false);
      setSending(false);
      // The amount may have changed, or another phone may have asked already.
      void load();
    } finally {
      locked.current = false;
    }
  }

  const title = tidyTitle(stay?.title || propertyTitle), keep = () => navigation.goBack();
  const head = <ScreenHeader title={title} subtitle={stay ? cancelDates(stay) : undefined} onBack={keep} />;
  if (stay === undefined) return <SafeScreen contentStyle={styles.page}>{head}{failed ? <LoadProblem what="This stay" message={failed} onRetry={load} /> : <View style={styles.wait}><PageLoading label="Loading your stay" /></View>}</SafeScreen>;

  const lead = (big: string, says: string, button: string, go: () => void) => (
    <View style={[styles.card, styles.pad, styles.gap]}>
      <View><AppText accessibilityRole="header" variant="title" weight="bold">{big}</AppText><AppText variant="label" tone="muted">{says}</AppText></View>
      <AppButton title={button} onPress={go} />
    </View>
  );
  if (!stay) return <SafeScreen contentStyle={styles.page}>{head}{lead("It cannot be cancelled here", "It has begun, ended, or was already cancelled.", "My stays", () => navigation.navigate("MyBookings"))}</SafeScreen>;
  if (stay.open) return <SafeScreen contentStyle={styles.page}>{head}{lead("You already asked", `${cancelWord(stay.open.status)}.`, "See my request", () => navigation.replace("CancellationDetail", { id: stay.open!.reference }))}</SafeScreen>;
  if (stay.moving) return <SafeScreen contentStyle={styles.page}>{head}{lead("This stay is being moved", "Answer that first. Cancelling now could cost you money you should not lose.", "See the move", () => navigation.replace("MoveStay", { reference: stay.reference, title: stay.title }))}</SafeScreen>;

  const parts = stay.until && !stay.calledOff ? refundParts(stay.until, stay.checkIn) : null, now = parts?.find((part) => part.now);
  const late = Boolean(now && now.percent === 0), write = () => void Linking.openURL(`mailto:${CANCELLATION_EMAIL}?subject=${encodeURIComponent(`Cancelling ${title}, ${cancelDates(stay)}`)}`).catch(() => undefined);

  return (
    <SafeScreen contentStyle={styles.page}>
      {head}
      <View style={styles.card}>
        <View style={styles.pad}>
          {stay.eligible ? (
            <>
              <AppText variant="label" weight="semiBold" tone="muted">You get back</AppText>
              <AppText accessibilityRole="header" variant="headline" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit>{tzs(stay.back)}</AppText>
              <AppText variant="label" tone={stay.back <= 0 ? "warning" : "muted"}>{stay.back <= 0 ? "The charges are as high as the refund, so nothing would reach you." : stay.calledOff ? "The event will not happen, so the whole stay comes back." : now ? `If you ask before ${cancelMoment(now.until)}` : "If you ask now"}</AppText>
            </>
          ) : (
            <>
              <AppText accessibilityRole="header" variant="title" weight="bold">No refund now</AppText>
              <AppText variant="label" tone="muted">{late ? "It is too close to check-in. Your booking stays, so you can still come." : stay.reason ?? "This stay cannot be cancelled here."}</AppText>
              {late ? <AppText variant="label" tone="muted" style={styles.proof}>Illness or an emergency? Write to us with proof.</AppText> : null}
            </>
          )}
        </View>
        {parts ? <View style={[styles.pad, styles.ruled]}><RefundClock parts={parts} /></View> : null}
        {stay.eligible ? <View style={[styles.sum, styles.ruled]}><RefundSum money={stay} /></View> : null}
        {stay.entries && stay.eligible ? (
          <View style={[styles.entries, styles.ruled]}>
            <Ticket color={stay.entries.back ? colors.primary : colors.warningText} size={18} />
            <AppText variant="label" style={styles.flex}>
              <AppText variant="label" weight="bold">{stay.entries.back ? `Your event ${stay.entries.count === 1 ? "entry comes" : "entries come"} back too. ` : `Your event ${stay.entries.count === 1 ? "entry stays" : "entries stay"} good. `}</AppText>
              {stay.entries.back ? `Another ${tzs(stay.entries.amount)}, in full.` : "The last day to give one back has passed."}
            </AppText>
          </View>
        ) : null}
      </View>
      {wrong && !asking ? <AppText variant="label" weight="semiBold" tone="danger" accessibilityRole="alert">{wrong}</AppText> : null}

      {asking && stay.eligible ? (
        <View style={[styles.card, styles.pad, styles.gap]}>
          <View style={styles.title}><AppText accessibilityRole="header" variant="body" weight="bold" style={styles.flex}>Why are you cancelling?</AppText><AppText variant="label" tone="muted">Optional</AppText></View>
          <View style={styles.reasons}>{REASONS.map((one) => (
            <Pressable key={one} accessibilityRole="radio" accessibilityState={{ checked: why === one }} onPress={() => setWhy(why === one ? null : one)} style={[styles.reason, why === one && styles.reasonOn]}>
              <AppText variant="label" weight="semiBold" tone={why === one ? "inverse" : "default"}>{one}</AppText>
            </Pressable>
          ))}</View>
          <TextInput value={more} onChangeText={setMore} multiline maxLength={1500} placeholder="Anything we should know" accessibilityLabel="Anything we should know" placeholderTextColor={colors.softText} textAlignVertical="top" style={styles.input} />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => setAgreed(!agreed)} style={styles.agree}>
            <View style={[styles.box, agreed && styles.boxOn]}>{agreed ? <Check color={colors.white} size={15} strokeWidth={3} /> : null}</View>
            <AppText variant="label" style={styles.flex}>I agree to the cancellation policy. Once approved, my check-in code stops working.</AppText>
          </Pressable>
          {wrong ? <AppText variant="label" weight="semiBold" tone="danger" accessibilityRole="alert">{wrong}</AppText> : null}
          <AppButton title={`Ask for ${tzs(stay.back)} back`} variant="danger" disabled={!agreed} loading={sending} onPress={() => void send()} />
          <AppButton title="Not now" variant="ghost" disabled={sending} onPress={() => { setAsking(false); setWrong(""); }} />
        </View>
      ) : (
        <View style={styles.acts}>
          <AppButton title="Keep my stay" onPress={keep} />
          {stay.eligible ? <AppButton title="Cancel it" variant="ghost" onPress={() => setAsking(true)} /> : <AppButton title="Write to NoLSAF" variant="ghost" icon={<Mail color={colors.primary} size={17} />} onPress={write} />}
        </View>
      )}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: spacing[4], paddingBottom: spacing[8] },
  wait: { paddingVertical: spacing[8] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pad: { padding: spacing[4] },
  gap: { gap: spacing[3] },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  proof: { marginTop: 4 },
  sum: { paddingHorizontal: spacing[4], paddingVertical: 10 },
  entries: { flexDirection: "row", gap: 10, padding: spacing[4] },
  acts: { gap: spacing[2] },
  title: { flexDirection: "row", alignItems: "baseline" },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reason: { minHeight: 38, justifyContent: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", paddingHorizontal: 12 },
  reasonOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  input: { minHeight: 74, borderRadius: radius.sm, borderWidth: 1, borderColor: "#c6ddd5", padding: spacing[3], color: colors.ink, fontFamily: fonts.regular, fontSize: 16 },
  agree: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 11 },
  box: { width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#9ab7ac" },
  boxOn: { borderColor: colors.primary, backgroundColor: colors.primary }
});
