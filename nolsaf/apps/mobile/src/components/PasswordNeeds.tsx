import { StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

/** The server's password rules. */
export function passwordNeeds(password: string): string[] {
  return [
    { need: "8 to 12 characters", ok: password.length >= 8 && password.length <= 12 },
    { need: "upper and lower case", ok: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { need: "a number", ok: /\d/.test(password) },
    { need: "a symbol", ok: /[^A-Za-z0-9]/.test(password) }
  ].filter((item) => !item.ok).map((item) => item.need);
}

/** A line that fills as the password gets there, and the words for what is still missing. */
export function PasswordNeeds({ password }: { password: string }) {
  if (!password) return null;
  const needs = passwordNeeds(password);
  return (
    <View style={styles.wrap}>
      <View style={styles.meter}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={[styles.bar, i < 4 - needs.length && styles.full]} />)}
      </View>
      <AppText variant="caption" tone={needs.length ? "muted" : "primary"} weight={needs.length ? "regular" : "semiBold"}>
        {needs.length ? `Still needed: ${needs.join(", ")}` : "Strong password"}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing[2] },
  meter: { flexDirection: "row", gap: 4 },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.brand[100] },
  full: { backgroundColor: colors.primary }
});
