import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "./AppText";

const SAYS = {
  checking: ["Checking with nolsaf.com", "#9fb3ab"],
  live: ["Same words as nolsaf.com", "#16a34a"],
  saved: ["Saved on this phone", "#b45309"],
  basic: ["Could not reach nolsaf.com", "#b45309"]
} as const;

/** Whether the words on the page are the website's own, in one line. */
export function PolicyNews({ state, onRetry }: { state: keyof typeof SAYS; onRetry: () => void }) {
  const [says, color] = SAYS[state];
  return (
    <View accessibilityLiveRegion="polite" style={styles.line}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <AppText variant="label" tone="muted" style={styles.says}>{says}</AppText>
      {state === "saved" || state === "basic" ? <Pressable accessibilityRole="button" hitSlop={12} onPress={onRetry}><AppText variant="label" weight="bold" tone="primary">Try again</AppText></Pressable> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  says: { flex: 1, minWidth: 0 }
});
