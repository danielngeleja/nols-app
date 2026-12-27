import { useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const PARTS = [
  { key: "day", hint: "Day", size: 2 },
  { key: "month", hint: "Month", size: 2 },
  { key: "year", hint: "Year", size: 4 }
] as const;

/** A date copied from a document: day, month and year, moving on by itself. Gives YYYY-MM-DD, or "" until it is whole. */
export function DateParts({ label, value, error, disabled, onChange }: {
  label: string; value: string; error?: string; disabled?: boolean; onChange: (value: string) => void;
}) {
  const [typed, setTyped] = useState(() => { const [year = "", month = "", day = ""] = value.split("-"); return [day, month, year]; });
  const boxes = useRef<(TextInput | null)[]>([]);
  function write(i: number, text: string) {
    const digits = text.replace(/\D/g, "").slice(0, PARTS[i].size);
    const next = typed.map((part, at) => (at === i ? digits : part));
    setTyped(next);
    if (digits.length === PARTS[i].size && digits.length > typed[i].length) boxes.current[i + 1]?.focus();
    const [day, month, year] = next;
    onChange(day && month && year.length === 4 ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "");
  }
  return (
    <View style={styles.root}>
      <AppText variant="label" weight="medium">{label}</AppText>
      <View style={styles.row}>
        {PARTS.map((part, i) => (
          <TextInput key={part.key} ref={(box) => { boxes.current[i] = box; }} accessibilityLabel={`${label}, ${part.hint}`} value={typed[i]} editable={!disabled}
            onChangeText={(text) => write(i, text)} keyboardType="number-pad" maxLength={part.size} placeholder={part.hint} placeholderTextColor={colors.softText}
            style={[styles.box, part.key === "year" && styles.year, error && styles.wrong]} />
        ))}
      </View>
      {error ? <AppText variant="label" tone="danger">{error}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[1] },
  row: { flexDirection: "row", gap: spacing[2] },
  box: { flex: 1, minWidth: 0, minHeight: 46, borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.white, textAlign: "center", color: colors.ink, fontSize: 15, fontFamily: fonts.regular },
  year: { flex: 1.5 },
  wrong: { borderColor: colors.danger }
});
