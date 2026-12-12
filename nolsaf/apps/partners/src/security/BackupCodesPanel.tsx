import { AppButton, AppText, colors, radius, spacing } from "@nolsaf/native-ui";
import { useState } from "react";
import { Share, StyleSheet, Switch, View } from "react-native";

export function BackupCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  return <View style={styles.panel}>
    <AppText variant="body" weight="bold">Keep your recovery codes safe</AppText>
    <AppText variant="bodySmall" tone="muted">Each code works once if you lose access to your authenticator. These codes are shown only now.</AppText>
    <View style={styles.codes}>{codes.map((code, i) => <View key={code} style={styles.code}>
      <AppText variant="caption" tone="muted">{i + 1}</AppText><AppText selectable variant="bodySmall" weight="mono">{code}</AppText>
    </View>)}</View>
    <AppButton title="Save backup codes" variant="secondary" onPress={async () => {
      setError("");
      try { await Share.share({ title: "NoLSAF backup codes", message: `NoLSAF backup codes\nKeep these private. Each code works once.\n\n${codes.join("\n")}` }); }
      catch { setError("Could not open sharing. You can select the codes and save them manually."); }
    }} />
    {error ? <AppText variant="caption" tone="danger">{error}</AppText> : null}
    <View style={styles.confirm}><AppText variant="bodySmall" style={styles.flex}>I saved my codes somewhere safe</AppText>
      <Switch accessibilityLabel="I saved my backup codes somewhere safe" value={saved} onValueChange={setSaved}
        trackColor={{ false: colors.border, true: colors.brand[300] }} thumbColor={colors.white} />
    </View>
    <AppButton title="Done" disabled={!saved} onPress={onDone} />
  </View>;
}
const styles = StyleSheet.create({
  panel: { padding: spacing[4], gap: spacing[3], borderRadius: radius.lg, backgroundColor: colors.brand[50] },
  codes: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  code: { flexBasis: "46%", flexGrow: 1, flexDirection: "row", gap: spacing[2], backgroundColor: colors.white, padding: spacing[3], borderRadius: radius.sm },
  confirm: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  flex: { flex: 1, minWidth: 0 }
});
