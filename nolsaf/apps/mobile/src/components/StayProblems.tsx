import { Check, Clock3, Lock, Siren } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { StayDispute, StayProblems as Problems } from "../properties/longStayApi";
import { formatStayDeadline } from "../properties/longStayDates";
import { colors, radius, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { PoliceCall } from "./PoliceCall";

/** The problem NoLSAF is deciding: when it is decided, and this side's one chance to answer. */
export function StayDecision({ dispute, busy, onAnswer }: { dispute: StayDispute; busy: boolean; onAnswer: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <View style={styles.decision}>
      <AppText variant="bodySmall" weight="semiBold">{dispute.label ?? "A problem was reported"}</AppText>
      <AppText variant="label" tone="muted">{`NoLSAF decides by ${formatStayDeadline(dispute.decideBy)}.`}</AppText>
      {dispute.replied ? <AppText variant="label" tone="success">NoLSAF has your answer.</AppText> : null}
      {dispute.canReply ? (
        <>
          <AppInput label="Your side of it" value={text} onChangeText={setText} multiline maxLength={1000} editable={!busy} style={styles.note} />
          <AppText variant="label" tone="muted">{dispute.replyBy ? `You can answer once, until ${formatStayDeadline(dispute.replyBy)}. Only NoLSAF reads it.` : "You can answer once. Only NoLSAF reads it."}</AppText>
          <AppButton title="Send my answer" loading={busy} disabled={busy || text.trim().length < 10} onPress={() => onAnswer(text.trim())} />
        </>
      ) : null}
    </View>
  );
}

/** What this person reported, and what came of it. While a danger is open, the police stay one touch away. */
export function StayReports({ mine, emergencyNumber }: Pick<Problems, "mine" | "emergencyNumber">) {
  if (!mine.length) return null;
  return (
    <View style={styles.reports}>
      <AppText accessibilityRole="header" variant="bodySmall" weight="bold">What you told us</AppText>
      {mine.map((report) => (
        <View key={`${report.at}-${report.label}`} accessible style={styles.report}>
          {report.closed ? <Check size={18} color={colors.success} strokeWidth={3} /> : report.severity === "EMERGENCY" ? <Siren size={18} color={colors.danger} /> : report.held ? <Lock size={18} color={colors.warning} /> : <Clock3 size={18} color={colors.primary} />}
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="medium">{report.label}</AppText>
            <AppText variant="label" tone={report.closed ? "success" : "muted"}>{report.closed ? report.outcome ?? "Closed" : report.held ? "On hold until NoLSAF decides" : "NoLSAF is following it up"}</AppText>
          </View>
          <AppText variant="label" tone="muted">{formatStayDeadline(report.at).split(",")[0]}</AppText>
        </View>
      ))}
      {mine.some((report) => !report.closed && report.severity === "EMERGENCY") ? <PoliceCall number={emergencyNumber} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  decision: { gap: spacing[2], padding: spacing[3], borderWidth: 1, borderColor: colors.warning, borderRadius: radius.sm, backgroundColor: colors.card },
  note: { minHeight: 88, paddingTop: spacing[3], textAlignVertical: "top", borderRadius: radius.sm, fontSize: 15 },
  reports: { gap: spacing[1] },
  report: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: colors.brand[100] }
});
