import { CalendarDays, DoorOpen, RefreshCcw } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { LeaseTime, renewTerms } from "../properties/leaseTime";
import { TenantStay } from "../properties/longStayApi";
import { formatStayDay } from "../properties/longStayDates";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { CalendarRangeSheet } from "./CalendarRangeSheet";

/** The running lease on one line of months, and the two ways on from here: stay longer, or leave. */
export function StayLeaseTime({ stay, time, disabled, onRenew, onLeave }: {
  stay: TenantStay; time: LeaseTime; disabled: boolean; onRenew: () => void; onLeave: () => void;
}) {
  if (!stay.offer?.endDate) return null;
  const leaving = stay.status === "ENDING";
  const asked = stay.events.some((event) => event.type === "RENEWAL_REQUESTED");
  return (
    <View style={styles.card}>
      <View accessible style={styles.time}>
        <View style={styles.top}>
          <AppText variant="bodySmall" style={styles.flex}><AppText variant="titleSm" weight="bold" tone="primary">{time.daysLeft}</AppText>{time.daysLeft === 1 ? " day left" : " days left"}</AppText>
          <AppText variant="label" tone="muted">{`until ${formatStayDay(stay.offer.endDate)}`}</AppText>
        </View>
        <View style={styles.line}>
          {time.months.map((lived, i) => (
            <View key={i} style={styles.month}><View style={[styles.lived, { width: `${lived * 100}%` }]} /></View>
          ))}
        </View>
        {leaving ? <AppText variant="label" tone="muted">{`${stay.notice?.givenBy === "LANDLORD" ? "The landlord gave notice" : "You gave notice"}${stay.notice ? ` on ${formatStayDay(stay.notice.givenAt)}` : ""}. The landlord returns rent you paid for months you will not use within 14 days after you leave.`}</AppText> : null}
      </View>
      {stay.status === "ACTIVE" ? (
        <View style={styles.ways}>
          <Way Icon={RefreshCcw} label={asked ? "My renewal" : "Stay longer"} note={time.canRenew ? null : `From ${formatStayDay(time.renewFrom)}`} disabled={disabled || !time.canRenew} onPress={onRenew} />
          <View style={styles.between} />
          <Way Icon={DoorOpen} label="Leave early" note={time.leaveFrom ? null : "The lease ends first"} disabled={disabled || !time.leaveFrom} onPress={onLeave} />
        </View>
      ) : null}
    </View>
  );
}

function Way({ Icon, label, note, disabled, onPress }: { Icon: typeof DoorOpen; label: string; note: string | null; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={styles.way}>
      <Icon size={18} color={note ? colors.brand[300] : colors.primary} />
      <View style={styles.shrink}>
        <AppText variant="bodySmall" weight="semiBold" tone={note ? "muted" : "primary"}>{label}</AppText>
        {note ? <AppText variant="caption" tone="muted">{note}</AppText> : null}
      </View>
    </Pressable>
  );
}

/** Asking for a new lease in the same home. */
export function StayRenewSheet({ stay, busy, error, onRenew, onClose }: { stay: TenantStay; busy: boolean; error: string; onRenew: (months: number) => void; onClose: () => void }) {
  const terms = renewTerms(stay);
  const [months, setMonths] = useState(terms.includes(stay.offer?.termMonths ?? 0) ? stay.offer!.termMonths : terms[0]);
  const asked = stay.events.some((event) => event.type === "RENEWAL_REQUESTED");
  return (
    <ActionSheet title="Stay longer" busy={busy} onClose={onClose}>
      <View accessibilityRole="radiogroup" accessibilityLabel="How many more months" style={styles.terms}>
        {terms.map((term) => {
          const on = term === months;
          return (
            <Pressable key={term} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} onPress={() => setMonths(term)} style={[styles.term, on && styles.termOn]}>
              <AppText variant="bodySmall" weight="semiBold" tone={on ? "inverse" : "primary"}>{term === 1 ? "1 month" : `${term} months`}</AppText>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="bodySmall" tone="muted">{`Your new lease starts on ${stay.offer?.endDate ? formatStayDay(stay.offer.endDate) : "the day this one ends"}. The landlord answers within 24 hours. You see the rent before you sign, and you pay nothing now.`}</AppText>
      {asked ? <AppText variant="label" tone="muted">You asked before. If that request is still open, we take you to it.</AppText> : null}
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      <AppButton title={asked ? "Continue" : "Ask the landlord"} loading={busy} disabled={busy || !months} onPress={() => onRenew(months)} />
    </ActionSheet>
  );
}

/** Notice: the day, what it does to the money, and a clear yes. */
export function StayNoticeSheet({ stay, time, busy, error, onGive, onClose }: {
  stay: TenantStay; time: LeaseTime; busy: boolean; error: string; onGive: (leaveOn: string, reason: string) => void; onClose: () => void;
}) {
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [calendar, setCalendar] = useState(false);
  if (!time.leaveFrom || !stay.offer?.endDate) return null;
  return (
    <ActionSheet title="Leave early" busy={busy} onClose={onClose}>
      <AppText variant="bodySmall" tone="muted">{`Your lease asks for ${time.noticeDays} days, so the first day you can leave is ${formatStayDay(time.leaveFrom)}.`}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`The day you leave. ${day ? formatStayDay(day) : "Not chosen"}`} disabled={busy} onPress={() => setCalendar(true)} style={styles.day}>
        <CalendarDays size={20} color={colors.primary} />
        <AppText variant="bodySmall" weight={day ? "semiBold" : "regular"} tone={day ? "default" : "soft"} style={styles.flex}>{day ? formatStayDay(day) : "Choose the day you leave"}</AppText>
      </Pressable>
      <AppInput label="Why? (you can skip this)" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} />
      <AppText variant="bodySmall">The landlord keeps the rent up to that day, and returns what you paid for later months within 14 days after you leave.</AppText>
      <AppText variant="bodySmall" weight="medium" tone="warning">You cannot take this back after you send it.</AppText>
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      <AppButton title={day ? `Leave on ${formatStayDay(day)}` : "Give notice"} variant="danger" loading={busy} disabled={busy || !day} onPress={() => onGive(day, reason.trim())} />
      <AppButton title="I am staying" variant="secondary" disabled={busy} onPress={onClose} />
      {calendar ? (
        <CalendarRangeSheet visible mode="single" title="The day you leave" checkIn={day || time.leaveFrom} checkOut="" minimumDate={time.leaveFrom} maximumDate={stay.offer.endDate}
          onClose={() => setCalendar(false)} onApply={(value) => { setDay(value); setCalendar(false); }} />
      ) : null}
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  card: { borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.card, overflow: "hidden" },
  time: { gap: spacing[2], padding: spacing[3] },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  line: { flexDirection: "row", gap: 3 },
  month: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.brand[100], overflow: "hidden" },
  lived: { height: "100%", backgroundColor: colors.success },
  ways: { flexDirection: "row", borderTopWidth: 1, borderColor: colors.brand[100] },
  between: { width: 1, backgroundColor: colors.brand[100] },
  way: { flex: 1, minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  terms: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  term: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[4], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm },
  termOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  day: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[3], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm }
});
