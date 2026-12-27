import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

type StateViewProps = {
  /** What would be here. */
  Icon: LucideIcon;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Nothing here yet, or nothing left to do. Something that did not load is a LoadProblem. */
export function StateView({ Icon, title, message, actionLabel, onAction }: StateViewProps) {
  return (
    <View style={styles.wrap}>
      <Icon color={colors.primary} size={30} strokeWidth={1.6} />
      <View style={styles.words}>
        <AppText accessibilityRole="header" variant="body" weight="semiBold" style={styles.center}>{title}</AppText>
        {message ? <AppText variant="label" tone="muted" style={styles.center}>{message}</AppText> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={() => onAction()} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <AppText variant="bodySmall" weight="semiBold" tone="primary">{actionLabel}</AppText>
          <ChevronRight color={colors.primary} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "center", alignItems: "center", gap: spacing[2], maxWidth: 320, paddingVertical: spacing[6], paddingHorizontal: spacing[4] },
  words: { gap: 3 },
  center: { textAlign: "center" },
  action: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing[2] },
  pressed: { opacity: 0.55 }
});
