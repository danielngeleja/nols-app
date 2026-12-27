import { ArrowRight, Eye, EyeOff } from "lucide-react-native";
import { type ReactNode, type Ref, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type Props = TextInputProps & {
  /** Said by screen readers; the placeholder says it to everyone else. */
  label: string;
  /** What stands before the text, such as an icon or the country code. */
  before?: ReactNode;
  /** A small icon button just before the arrow. */
  after?: ReactNode;
  problem?: string | null;
  /** The arrow inside the field takes the person to the next step. */
  go: string;
  busy?: boolean;
  disabled?: boolean;
  onGo: () => void;
  inputRef?: Ref<TextInput>;
};

/** One field with its own arrow, used for signing in, signing up and recovery. */
export function AuthField({ label, before, after, problem, go, busy = false, disabled = false, onGo, inputRef, secureTextEntry, ...props }: Props) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.wrap}>
      <View style={[styles.field, focused && styles.focused, problem ? styles.wrong : null]}>
        {before}
        <TextInput
          // A secret field must be a new native field. Android shows the password in plain
          // text when a field that held an email is turned into one.
          key={secureTextEntry ? "secret" : "open"}
          ref={inputRef}
          accessibilityLabel={label}
          placeholderTextColor={colors.mutedText}
          returnKeyType="go"
          onSubmitEditing={onGo}
          {...props}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          secureTextEntry={secureTextEntry && !shown}
          // A custom font on a secret field shows the password in plain text on Android.
          style={[styles.input, !secureTextEntry && styles.font]}
        />
        {secureTextEntry ? (
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} onPress={() => setShown(!shown)} style={styles.small}>
            {shown ? <EyeOff color={colors.mutedText} size={20} /> : <Eye color={colors.mutedText} size={20} />}
          </Pressable>
        ) : after}
        <Pressable accessibilityRole="button" accessibilityLabel={go} accessibilityState={{ busy, disabled }} disabled={busy || disabled} onPress={onGo}
          style={({ pressed }) => [styles.go, pressed && styles.pressed, disabled && !busy && styles.off]}>
          {busy ? <ActivityIndicator color={colors.white} /> : <ArrowRight color={colors.white} size={21} />}
        </Pressable>
      </View>
      {problem ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite" style={styles.center}>{problem}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing[2] },
  field: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingLeft: spacing[3], paddingRight: 5, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  focused: { borderColor: colors.primary },
  wrong: { borderColor: colors.danger },
  input: { flex: 1, minWidth: 0, minHeight: 54, paddingVertical: 0, color: colors.ink, fontSize: 16 },
  font: { fontFamily: fonts.regular },
  small: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  go: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.primary },
  pressed: { opacity: 0.8 },
  off: { opacity: 0.45 },
  center: { textAlign: "center" }
});
