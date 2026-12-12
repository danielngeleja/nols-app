import { CalendarClock, Footprints, MessageCircleQuestion, Plus, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { getErrorMessage } from "../lib/apiClient";
import { listLongStayEnquiries, LongStayEnquiry, LongStayEnquiryKind, sendLongStayEnquiry } from "../properties/longStayApi";
import { darDay, formatStayDay, formatStayDeadline } from "../properties/longStayDates";
import { colors, radius, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

const visitTimes = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"];
const actions = [
  { kind: "QUESTION", title: "Ask NoLSAF", Icon: MessageCircleQuestion },
  { kind: "VISIT", title: "Visit", Icon: Footprints },
] as const;

export function LongStayEnquiryActions({ token, property, available, closedMessage, onSignIn }: {
  token?: string | null;
  property: string;
  available: boolean;
  closedMessage?: string;
  onSignIn: () => void;
}) {
  const bottom = useSheetBottomInset(spacing[3]);
  const [kind, setKind] = useState<LongStayEnquiryKind | null>(null);
  const [message, setMessage] = useState("");
  const [slots, setSlots] = useState<string[]>([]);
  const [selectingTime, setSelectingTime] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [items, setItems] = useState<LongStayEnquiry[]>([]);
  const [historyState, setHistoryState] = useState<"loading" | "ready" | "failed">("loading");
  const request = useRef(0);
  const inFlight = useRef(false);
  const isVisit = kind === "VISIT";
  const activeAction = actions.find((action) => action.kind === kind);
  const slot = day && time ? new Date(`${day}T${time}:00+03:00`).toISOString() : "";
  const validSlot = Boolean(slot) && !slots.includes(slot);
  const homeKey = property.trim().toLowerCase().split("-").pop();

  function open(next: LongStayEnquiryKind) {
    if (!token) {
      onSignIn();
      return;
    }
    setKind(next);
    setMessage("");
    setSlots([]);
    setSelectingTime(false);
    setError("");
    setSent(false);
    setItems([]);
    setHistoryState("loading");
    const version = ++request.current;
    void listLongStayEnquiries(token).then(({ items: records }) => {
      if (version !== request.current) return;
      const matches = records.filter((item) => item.kind === next && item.home?.key === homeKey);
      setItems((existing) => [...existing, ...matches.filter((item) => !existing.some((entry) => entry.ref === item.ref))]);
      setHistoryState("ready");
    }).catch(() => {
      if (version === request.current) setHistoryState("failed");
    });
  }

  function close() {
    if (inFlight.current) return;
    if (selectingTime) {
      setSelectingTime(false);
      return;
    }
    request.current += 1;
    setKind(null);
  }

  async function submit() {
    if (!token || !kind || inFlight.current) return;
    if (message.trim().length < 5) {
      setError(isVisit ? "Tell us who’s coming in at least 5 characters." : "Enter a question with at least 5 characters.");
      return;
    }
    if (isVisit && !slots.length) {
      setError("Add at least one time that suits you.");
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError("");
    try {
      const record = await sendLongStayEnquiry(token, { property, kind, text: message.trim(), ...(isVisit ? { slots } : {}) });
      setItems((existing) => [record, ...existing]);
      setSent(true);
    } catch (failure) {
      setError(getErrorMessage(failure, "Could not send your request. Try again."));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <View style={styles.actions}>
        {actions.map(({ kind: value, title, Icon }) => (
          <Pressable key={value} style={({ pressed }) => [styles.action, !available && styles.actionDisabled, pressed && styles.pressed]}
            accessibilityRole="button" disabled={!available} accessibilityState={{ disabled: !available }} onPress={() => open(value)}>
            <Icon size={18} color={available ? colors.primary : colors.softText} />
            <AppText variant="bodySmall" weight="bold" tone={available ? "primary" : "muted"}>{title}</AppText>
          </Pressable>
        ))}
      </View>
      {!available && closedMessage ? <AppText variant="caption" tone="muted">{closedMessage}</AppText> : null}
      <SheetModal visible={kind !== null} onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable accessible={false} style={styles.backdrop} onPress={close} />
          <View style={[styles.sheet, { paddingBottom: bottom }]} accessibilityViewIsModal>
            <View style={styles.header}>
              <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.flex}>
                {selectingTime ? "Choose a visit time" : isVisit ? "Request a visit" : activeAction?.title}
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel={selectingTime ? "Back to visit request" : "Close"}
                onPress={close} disabled={sending} style={styles.close}><X size={20} color={colors.ink} /></Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              {selectingTime ? (
                <>
                  <AppText tone="muted" variant="bodySmall">Times are in Tanzania (EAT). NoLSAF will confirm the visit.</AppText>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choices}>
                    {Array.from({ length: 29 }, (_, index) => darDay(new Date(), index + 1)).map((value) => (
                      <Choice key={value} label={formatStayDay(value).split(" ").slice(0, 2).join(" ")} selected={day === value}
                        onPress={() => { setDay(value); setTime(""); }} />
                    ))}
                  </ScrollView>
                  {day ? <View style={styles.choices}>
                    {visitTimes.map((value) => (
                      <Choice key={value} label={value} selected={time === value} onPress={() => setTime(value)} />
                    ))}
                  </View> : null}
                  {slot && !validSlot ? <AppText variant="caption" tone="danger">This time is already on your list.</AppText> : null}
                  <AppButton title="Use this time" disabled={!validSlot} onPress={() => {
                    setSlots((previous) => [...previous, slot]);
                    setSelectingTime(false);
                    setError("");
                  }} />
                </>
              ) : (
                <>
                  {sent ? (
                    <View style={styles.confirmation}>
                      <AppText variant="body" weight="bold" tone="primary">{isVisit ? "Visit request sent" : "Question sent"}</AppText>
                      <AppText variant="bodySmall" tone="muted">{isVisit ? "Check here for NoLSAF’s reply and your confirmed time." : "You can read NoLSAF’s reply here."}</AppText>
                    </View>
                  ) : (
                    <>
                      <AppText variant="bodySmall" tone="muted">{isVisit ? "A NoLSAF Sales Partner will help arrange and accompany your visit." : "Send NoLSAF a question about this home, the lease, or availability."}</AppText>
                      <AppInput label={isVisit ? "Who’s coming?" : "Your question"} value={message} required multiline
                        style={styles.input} maxLength={1000} editable={!sending}
                        onChangeText={(value) => { setMessage(value); setError(""); }} />
                      {isVisit ? (
                        <View style={styles.visitTimes}>
                          <AppText variant="bodySmall" weight="bold">Preferred times <AppText tone="danger">*</AppText></AppText>
                          {slots.map((value) => (
                            <View key={value} style={styles.slot}>
                              <CalendarClock size={16} color={colors.primary} />
                              <AppText variant="bodySmall" style={styles.flex}>{formatStayDeadline(value)}</AppText>
                              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${formatStayDeadline(value)}`} disabled={sending}
                                onPress={() => setSlots((previous) => previous.filter((item) => item !== value))} style={styles.close}><X size={16} color={colors.mutedText} /></Pressable>
                            </View>
                          ))}
                          {slots.length < 3 ? (
                            <AppButton title={slots.length ? "Add another time" : "Add a preferred time"} variant="secondary" compact disabled={sending}
                              icon={<Plus size={16} color={colors.primary} />} onPress={() => { setDay(""); setTime(""); setSelectingTime(true); }} />
                          ) : null}
                        </View>
                      ) : null}
                      {error ? <AppText variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">{error}</AppText> : null}
                      <AppButton title={isVisit ? "Send visit request" : "Send to NoLSAF"} loading={sending} onPress={() => void submit()} />
                    </>
                  )}
                  {items.length ? (
                    <View style={styles.history}>
                      <AppText variant="bodySmall" weight="bold">{isVisit ? "Visit requests for this home" : "Questions about this home"}</AppText>
                      {items.map((item) => (
                        <View key={item.ref} style={styles.historyItem}>
                          <AppText variant="caption" weight="bold" tone="primary">
                            {item.visitAt ? "Visit confirmed" : item.status === "ANSWERED" ? "NoLSAF replied" : item.status === "CLOSED" ? "Closed" : "Awaiting reply"}
                          </AppText>
                          <AppText variant="bodySmall" tone="muted">{item.text}</AppText>
                          {item.visitAt ? <AppText variant="bodySmall" weight="bold">{formatStayDeadline(item.visitAt)}</AppText> : null}
                          {item.answer ? <AppText variant="bodySmall">{item.answer}</AppText> : null}
                        </View>
                      ))}
                    </View>
                  ) : historyState !== "ready" ? (
                    <AppText variant="caption" tone="muted">{historyState === "loading" ? "Loading previous requests…" : "Previous requests could not be loaded."}</AppText>
                  ) : null}
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </SheetModal>
    </>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}>
      <AppText variant="caption" weight="bold" tone={selected ? "inverse" : "primary"}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: spacing[2] },
  action: { flex: 1, minHeight: 46, paddingHorizontal: spacing[1], alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing[1], borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50], borderRadius: radius.sm },
  actionDisabled: { backgroundColor: colors.surface, borderColor: colors.border },
  pressed: { opacity: 0.7 },
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2, 6, 23, 0.44)" },
  sheet: { maxHeight: "88%", backgroundColor: colors.card, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: colors.border, paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { padding: spacing[4], gap: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  input: { minHeight: 84, textAlignVertical: "top", paddingTop: spacing[2] },
  visitTimes: { gap: spacing[2] },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  choice: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[3], backgroundColor: colors.brand[50], borderRadius: radius.sm },
  choiceSelected: { backgroundColor: colors.primary },
  slot: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingLeft: spacing[2], backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  confirmation: { backgroundColor: colors.brand[50], borderRadius: radius.sm, padding: spacing[3], gap: spacing[1] },
  history: { gap: spacing[2] },
  historyItem: { borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing[2], gap: spacing[1] },
});
