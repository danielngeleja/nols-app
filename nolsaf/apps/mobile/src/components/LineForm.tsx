import { Check, type LucideIcon } from "lucide-react-native";
import { type ReactNode, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { colors, fonts, spacing } from "../theme";
import { AppText } from "./AppText";

const MARK = 32;

/** One stop on the line: its mark, and the answer beside it. */
export function LineStep({ Icon, done, wrong, last, off, children }: { Icon: LucideIcon; done: boolean; wrong?: string; last?: boolean; /** Its turn comes later. */ off?: boolean; children: ReactNode }) {
  const Mark = done ? Check : Icon;
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        {last ? null : <View style={[styles.thread, done && styles.threadDone]} />}
        <View style={[styles.mark, done && styles.markDone, wrong ? styles.markWrong : null]}><Mark color={done ? colors.white : wrong ? colors.danger : colors.primary} size={done ? 15 : 16} strokeWidth={done ? 3 : 2.1} /></View>
      </View>
      <View pointerEvents={off ? "none" : "auto"} style={[styles.answer, last && styles.answerLast, off && styles.off]}>
        {children}
        {wrong ? <AppText accessibilityLiveRegion="polite" variant="caption" weight="semiBold" tone="danger">{wrong}</AppText> : null}
      </View>
    </View>
  );
}

/** An answer that is typed. `before` stands in front of it, such as +255. */
export function LineAnswer({ Icon, label, done, wrong, last, off, before, children, ...input }: TextInputProps & { Icon: LucideIcon; label: string; done: boolean; wrong?: string; last?: boolean; off?: boolean; before?: ReactNode; children?: ReactNode }) {
  const box = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  return (
    <LineStep Icon={Icon} done={done} wrong={wrong} last={last} off={off}>
      <Pressable accessible={false} onPress={() => box.current?.focus()} style={[styles.field, focused && styles.fieldOn, wrong ? styles.fieldWrong : null]}>
        <AppText variant="label" tone={focused ? "primary" : "muted"}>{label}</AppText>
        <View style={styles.typed}>
          {typeof before === "string" ? <AppText variant="body" weight="semiBold" tone="muted">{before}</AppText> : before}
          <TextInput ref={box} editable={!off} {...input} autoComplete="off" placeholderTextColor={colors.softText} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={[styles.input, !input.value && styles.empty, input.multiline && styles.long]} />
        </View>
      </Pressable>
      {children}
    </LineStep>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", gap: spacing[3] },
  rail: { width: MARK, alignItems: "center", paddingTop: 9 },
  thread: { position: "absolute", top: 9 + MARK, bottom: -9, width: 2, backgroundColor: "#c8e0d8" },
  threadDone: { backgroundColor: colors.primary },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#a9cfc3", backgroundColor: colors.white },
  markDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  markWrong: { borderColor: colors.danger },
  answer: { flex: 1, minWidth: 0, gap: 3, paddingBottom: 6 },
  answerLast: { gap: 7, paddingTop: 5, paddingBottom: 0 },
  field: { borderBottomWidth: 1, borderBottomColor: "#d9e7e2", paddingTop: 3, paddingBottom: 2 },
  fieldOn: { borderBottomColor: colors.primary },
  fieldWrong: { borderBottomColor: colors.danger },
  typed: { flexDirection: "row", alignItems: "center", gap: 7 },
  off: { opacity: 0.45 },
  input: { flex: 1, minWidth: 0, height: 32, paddingHorizontal: 0, paddingVertical: 0, color: colors.ink, fontFamily: fonts.semiBold, fontSize: 16 },
  long: { height: undefined, minHeight: 32, maxHeight: 110, paddingVertical: 5 },
  empty: { fontFamily: fonts.regular }
});
