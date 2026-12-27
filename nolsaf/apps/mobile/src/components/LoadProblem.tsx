import { RotateCw } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { RunningLogo } from "./RunningLogo";

type Props = {
  /** What did not load, said as the start of a sentence: "Your bookings". */
  what: string;
  message?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
  /** One line, for a part of a page. */
  slim?: boolean;
};

/** Long or technical reasons become short ones a guest can use. */
function reason(message?: string | null): string {
  if (!message) return "";
  if (/^We could not connect/.test(message)) return "Check your internet.";
  if (/^(Request failed with status|Unknown error|Network request failed|Internal server)/i.test(message)) return "Something went wrong on our side.";
  return message;
}

/**
 * Something did not load: the loading logo with its light gone out, and one way
 * on. The one look for this in the whole app; a page with nothing in it yet is a
 * StateView.
 */
export function LoadProblem({ what, message, onRetry, retrying, slim }: Props) {
  const why = reason(message);
  const again = onRetry ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Try again. ${what}`}
      accessibilityState={{ busy: Boolean(retrying), disabled: Boolean(retrying) }}
      disabled={retrying}
      onPress={() => onRetry()}
      style={({ pressed }) => [styles.again, pressed && styles.pressed]}
    >
      {retrying ? <ActivityIndicator color={colors.primary} size="small" /> : <RotateCw color={colors.primary} size={15} />}
      <AppText variant={slim ? "label" : "bodySmall"} weight="semiBold" tone="primary">Try again</AppText>
    </Pressable>
  ) : null;
  return (
    <View accessibilityLiveRegion="polite" style={slim ? styles.row : styles.page}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <RunningLogo width={slim ? 20 : 38} net="off" />
      </View>
      {slim ? (
        <AppText variant="label" style={styles.flex}>{what} did not load</AppText>
      ) : (
        <View style={styles.words}>
          <AppText accessibilityRole="header" variant="body" weight="semiBold" style={styles.center}>{what} did not load</AppText>
          {why ? <AppText variant="label" tone="muted" style={styles.center}>{why}</AppText> : null}
        </View>
      )}
      {again}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: "center", alignItems: "center", gap: spacing[3], maxWidth: 320, paddingVertical: spacing[6], paddingHorizontal: spacing[4] },
  words: { gap: 3 },
  center: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 48, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.card, paddingLeft: spacing[3], paddingRight: spacing[1] },
  flex: { flex: 1, minWidth: 0 },
  again: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[2] },
  pressed: { opacity: 0.55 }
});
