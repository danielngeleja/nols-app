import { ReactNode, useState } from "react";
import { TextInput, TextInputProps, StyleSheet, View } from "react-native";

import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type AppInputProps = TextInputProps & {
  label: string;
  error?: string;
  /** Adds a red asterisk after the label to mark the field as required. */
  required?: boolean;
  /** Plain-text hints appear below the field; custom nodes stay beside the label. */
  hint?: ReactNode;
};

export function AppInput({ label, error, required, hint, style, onFocus, onBlur, ...props }: AppInputProps) {
  const [focused, setFocused] = useState(false);
  const textHint = typeof hint === "string" || typeof hint === "number";
  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <AppText variant="label" weight="semiBold" tone="muted">
          {label}
          {required ? (
            <AppText variant="label" weight="bold" tone="danger">
              {" *"}
            </AppText>
          ) : null}
        </AppText>
        {textHint ? null : hint ?? null}
      </View>
      <TextInput
        placeholderTextColor={colors.softText}
        style={[styles.input, focused && styles.focusedInput, error && styles.errorInput, style]}
        onFocus={(event) => { setFocused(true); onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        {...props}
      />
      {textHint && !error ? <AppText variant="caption" tone="muted" style={{ lineHeight: 18 }}>{hint}</AppText> : null}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing[2],
    minWidth: 0
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2],
    minWidth: 0
  },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[4],
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 16
  },
  focusedInput: { borderColor: colors.primary },
  errorInput: {
    borderColor: colors.danger
  }
});
