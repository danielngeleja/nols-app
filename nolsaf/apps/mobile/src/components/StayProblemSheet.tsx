import { CircleHelp, Droplets, DoorClosed, Hammer, HandCoins, HousePlug, LucideIcon, Siren, Volume2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { StayProblemReason, StayProblems } from "../properties/longStayApi";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { PoliceCall } from "./PoliceCall";

const ICONS: Record<string, LucideIcon> = {
  KEYS_NOT_GIVEN: DoorClosed, NOT_AS_LISTED: HousePlug, REPAIRS: Hammer, UTILITIES: Droplets, LANDLORD_ENTRY: DoorClosed,
  NEIGHBOURS: Volume2, TENANT_MONEY: HandCoins, TENANT_DANGER: Siren, TENANT_OTHER: CircleHelp
};
const NEXT: Record<StayProblemReason["severity"], string> = {
  ISSUE: "We follow it up with the landlord. Your booking goes on.",
  HOLD: "We stop the booking and your money waits until NoLSAF decides. Choose this only if the move-in really failed.",
  EMERGENCY: "Get to a safe place and call first. Then tell us, and we act at once."
};

const DONE: Record<StayProblemReason["severity"], string> = {
  ISSUE: "NoLSAF will follow it up with both of you.",
  HOLD: "Everything is on hold while NoLSAF talks to both of you.",
  EMERGENCY: "NoLSAF has been alerted and will call you. If you are still in danger, call the police now."
};

/** One problem, chosen from a list and told in a few words. The choice decides what happens next. */
export function StayProblemSheet({ problems, busy, error, sent, onSend, onClose }: {
  problems: StayProblems; busy: boolean; error: string; sent: StayProblemReason["severity"] | null; onSend: (code: string, note: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState<StayProblemReason | null>(null);
  const [note, setNote] = useState("");
  // Danger stands first.
  const reasons = [...problems.reasons].sort((a, b) => Number(b.severity === "EMERGENCY") - Number(a.severity === "EMERGENCY"));
  const danger = reason?.severity === "EMERGENCY";
  if (sent) {
    return (
      <ActionSheet title="NoLSAF has your report" onClose={onClose}>
        <AppText variant="bodySmall" accessibilityLiveRegion="polite">{DONE[sent]}</AppText>
        {sent === "EMERGENCY" ? <PoliceCall number={problems.emergencyNumber} /> : null}
        <AppButton title="Close" variant={sent === "EMERGENCY" ? "secondary" : "primary"} onPress={onClose} />
      </ActionSheet>
    );
  }
  if (!reason) {
    return (
      <ActionSheet title="What is wrong?" onClose={onClose}>
        <View>
          {reasons.map((item) => {
            const Icon = ICONS[item.code] ?? CircleHelp;
            const urgent = item.severity === "EMERGENCY";
            return (
              <Pressable key={item.code} accessibilityRole="button" onPress={() => setReason(item)} style={styles.reason}>
                <Icon size={21} color={urgent ? colors.danger : colors.primary} />
                <AppText variant="bodySmall" weight="medium" tone={urgent ? "danger" : "default"} style={styles.flex}>{item.label}</AppText>
              </Pressable>
            );
          })}
        </View>
      </ActionSheet>
    );
  }
  return (
    <ActionSheet title={reason.label} busy={busy} onClose={onClose}>
      <AppText variant="bodySmall" tone={danger ? "danger" : reason.severity === "HOLD" ? "warning" : "muted"}>{NEXT[reason.severity]}</AppText>
      {danger ? <PoliceCall number={problems.emergencyNumber} /> : null}
      <AppInput label="What happened?" value={note} onChangeText={setNote} multiline maxLength={500} editable={!busy} placeholder="A few words are enough" style={styles.note}
        hint={<AppText variant="label" tone="muted">{`${note.length} of 500`}</AppText>} />
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      <AppButton title="Send to NoLSAF" loading={busy} disabled={busy || note.trim().length < 10} onPress={() => onSend(reason.code, note.trim())} />
      <AppButton title="Choose another problem" variant="ghost" disabled={busy} onPress={() => setReason(null)} />
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  reason: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: colors.brand[100] },
  note: { minHeight: 96, paddingTop: spacing[3], textAlignVertical: "top", borderRadius: radius.sm, fontSize: 15 }
});
