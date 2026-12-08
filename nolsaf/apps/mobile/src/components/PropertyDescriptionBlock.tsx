import { ChevronDown, ChevronUp } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type Props = {
  title: string;
  description: string;
  previewLines?: number;
};

export function PropertyDescriptionBlock({ title, description, previewLines = 3 }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const blocks = description.split(/\r?\n(?:[ \t]*\r?\n)+/).map((block) => block.trim()).filter(Boolean);
  if (!blocks.length) return null;

  const text = blocks.join("\n\n");
  return (
    <View style={styles.block}>
      <View style={styles.heading}>
        <AppText accessibilityRole="header" variant="bodySmall" weight="bold" style={styles.title}>{title}</AppText>
        {hasOverflow ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? `Collapse ${title.toLowerCase()}` : `Expand ${title.toLowerCase()}`}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((open) => !open)}
            style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
          >
            {expanded ? <ChevronUp size={18} color={colors.primary} /> : <ChevronDown size={18} color={colors.primary} />}
          </Pressable>
        ) : null}
      </View>
      <View style={styles.body}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.measure}>
          <AppText variant="bodySmall" onTextLayout={({ nativeEvent }) => setHasOverflow(nativeEvent.lines.length > previewLines)}>
            {text}
          </AppText>
        </View>
        {expanded && hasOverflow ? (
          blocks.map((block, index) => <AppText key={index} variant="bodySmall" tone="muted">{block}</AppText>)
        ) : (
          <AppText variant="bodySmall" tone="muted" numberOfLines={previewLines}>{text}</AppText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingLeft: spacing[3]
  },
  title: { flex: 1, minWidth: 0, paddingVertical: spacing[1] },
  toggle: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  togglePressed: { backgroundColor: colors.brand[50], borderRadius: radius.sm },
  body: { position: "relative", marginHorizontal: spacing[3], paddingBottom: spacing[3], gap: spacing[2] },
  measure: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 }
});
