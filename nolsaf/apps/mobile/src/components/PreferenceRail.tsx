import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

const NODE = 38;
type Props = { Icon: LucideIcon; title: string; text?: string; /** Chosen or switched on: the stop is filled. */ on: boolean; last?: boolean; /** The switch at the end of the line. */ end?: ReactNode; children?: ReactNode };

/** One choice as a stop on a line. The stop fills when something is chosen there. */
export function PreferenceStop({ Icon, title, text, on, last, end, children }: Props) {
  return (
    <View style={styles.stop}>
      <View style={styles.rail}>
        {last ? null : <View style={styles.wire} />}
        <View style={[styles.node, on && styles.nodeOn]}><Icon color={on ? colors.white : colors.mutedText} size={18} /></View>
      </View>
      <View style={[styles.body, !last && styles.space]}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold">{title}</AppText>
            {text ? <AppText variant="label" tone="muted">{text}</AppText> : null}
          </View>
          {end}
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stop: { flexDirection: "row", gap: spacing[3] },
  rail: { width: NODE },
  wire: { position: "absolute", left: NODE / 2 - 1, top: NODE, bottom: 0, width: 2, backgroundColor: "#a9cfc3" },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#b6c9c2", backgroundColor: colors.white },
  nodeOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  body: { flex: 1, minWidth: 0, gap: 10 },
  space: { paddingBottom: spacing[5] },
  head: { minHeight: NODE, flexDirection: "row", alignItems: "center", gap: spacing[3] }
});
