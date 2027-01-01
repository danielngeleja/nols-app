import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SendHorizontal, Undo2 } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { type CancelClaim, cancelDates, cancelMoment, cancelSays, cancelStatus, cancelWord, fetchCancellation, isOver, sendCancellationMessage, tidyTitle, withdrawCancellation } from "../cancellations";
import { AppButton, AppText, ConfirmSheet, LoadProblem, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { CancelRoad, RefundSum } from "../components/Refund";
import { getErrorMessage } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "CancellationDetail">;

/** One request to cancel: where it is, the money, and what was said with NoLSAF. */
export function CancellationDetailScreen({ navigation, route }: Props) {
  const { token } = useAuth(), { id } = route.params;
  const [claim, setClaim] = useState<CancelClaim | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [wrong, setWrong] = useState("");
  const locked = useRef(false);

  const load = useCallback(async () => {
    if (!token) return setFailed("Please sign in to see your request.");
    try {
      setClaim((await fetchCancellation(token, id)).item);
      setFailed(null);
    } catch (problem) {
      setFailed(getErrorMessage(problem, "Your request could not be read."));
    }
  }, [id, token]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function work(job: () => Promise<unknown>, or: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setWrong("");
    let done = false;
    try { await job(); done = true; } catch (problem) { setWrong(getErrorMessage(problem, or)); }
    await load();
    setBusy(false);
    setSure(false);
    locked.current = false;
    return done;
  }
  async function send() {
    const body = text.trim();
    if (token && body && await work(() => sendCancellationMessage(token, id, body), "Your message was not sent. Try again.")) setText("");
  }

  const back = () => navigation.goBack();
  if (!claim) return <SafeScreen contentStyle={styles.page}><ScreenHeader title="Your cancellation" onBack={back} />{failed ? <LoadProblem what="Your request" message={failed} onRetry={load} /> : <View style={styles.wait}><PageLoading label="Loading your request" /></View>}</SafeScreen>;

  const status = cancelStatus(claim.status), kept = status === "REJECTED" || status === "WITHDRAWN", over = isOver(claim.status);
  const talk = [...(claim.reason ? [{ id: "why", me: true, body: claim.reason, at: claim.createdAt }] : []), ...claim.messages.map((one) => ({ id: String(one.id), me: one.senderRole === "USER", body: one.body, at: one.createdAt }))];

  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title={tidyTitle(claim.booking?.property?.title)} subtitle={cancelDates(claim.booking)} onBack={back} />
      <View style={styles.card}>
        <View style={styles.pad}>
          <AppText accessibilityRole="header" variant="title" weight="bold" tone={status === "NEED_INFO" || status === "REJECTED" ? "warning" : status === "WITHDRAWN" ? "default" : "primary"}>{cancelWord(claim.status)}</AppText>
          <AppText variant="label" tone="muted">{cancelSays(claim)}</AppText>
          {claim.decisionNote && status !== "WITHDRAWN" ? <View style={styles.note}><AppText variant="label"><AppText variant="label" weight="bold">NoLSAF: </AppText>{claim.decisionNote}</AppText></View> : null}
        </View>
        <View style={[styles.road, styles.ruled]}><CancelRoad claim={claim} /></View>
        {claim.money && !kept ? <View style={[styles.sum, styles.ruled]}><RefundSum money={claim.money} sent={status === "REFUNDED"} /></View> : null}
      </View>
      {wrong ? <AppText variant="label" weight="semiBold" tone="danger" accessibilityRole="alert">{wrong}</AppText> : null}

      {talk.length || !over ? (
        <View style={styles.card}>
          <View style={styles.talk}>
            <AppText accessibilityRole="header" variant="body" weight="bold">With NoLSAF</AppText>
            {talk.map((one) => (
              <View key={one.id} style={[styles.said, one.me && styles.mine]}>
                <View style={[styles.bubble, one.me && styles.bubbleMine]}><AppText variant="bodySmall">{one.body}</AppText></View>
                <AppText variant="caption" tone="muted">{one.me ? "You" : "NoLSAF"}, {cancelMoment(one.at)}</AppText>
              </View>
            ))}
          </View>
          {over ? null : (
            <View style={[styles.write, styles.ruled]}>
              <TextInput value={text} onChangeText={setText} multiline maxLength={4000} placeholder={status === "NEED_INFO" ? "Write your answer" : "Write to NoLSAF"} accessibilityLabel="Message to NoLSAF" placeholderTextColor={colors.softText} style={styles.input} />
              <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: busy || !text.trim() }} disabled={busy || !text.trim()} onPress={() => void send()} style={[styles.send, !text.trim() && styles.sendOff]}>
                {busy && !sure ? <ActivityIndicator color={colors.white} size="small" /> : <SendHorizontal color={colors.white} size={19} />}
              </Pressable>
            </View>
          )}
        </View>
      ) : null}

      {claim.canWithdraw ? <AppButton title="Keep my stay after all" variant="secondary" disabled={busy} icon={<Undo2 color={colors.primary} size={18} />} onPress={() => setSure(true)} /> : null}
      <ConfirmSheet visible={sure} title="Keep your stay?" message="We stop the cancellation. Your booking stands and your check-in code still works." confirmLabel="Yes, I am coming" cancelLabel="No, still cancel" loading={busy}
        onConfirm={() => { if (token) void work(() => withdrawCancellation(token, id), "The request could not be taken back. Try again."); }} onCancel={() => setSure(false)} />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing[4], paddingBottom: spacing[8] },
  wait: { paddingVertical: spacing[8] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pad: { padding: spacing[4], gap: 2 },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  note: { marginTop: spacing[2], borderRadius: radius.sm, padding: spacing[3], backgroundColor: "#f1f5f3" },
  road: { paddingHorizontal: 6, paddingTop: spacing[4], paddingBottom: spacing[3] },
  sum: { paddingHorizontal: spacing[4], paddingVertical: 10 },
  talk: { gap: spacing[3], padding: spacing[4] },
  said: { alignItems: "flex-start", gap: 3, paddingRight: "12%" },
  mine: { alignItems: "flex-end", paddingRight: 0, paddingLeft: "12%" },
  bubble: { borderRadius: 12, borderBottomLeftRadius: 3, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#f1f5f3" },
  bubbleMine: { borderBottomLeftRadius: 12, borderBottomRightRadius: 3, backgroundColor: "#dff2ec" },
  write: { flexDirection: "row", alignItems: "flex-end", gap: spacing[2], padding: spacing[3] },
  input: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 130, paddingHorizontal: 6, paddingVertical: 10, color: colors.ink, fontFamily: fonts.regular, fontSize: 16 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  sendOff: { opacity: 0.35 }
});
