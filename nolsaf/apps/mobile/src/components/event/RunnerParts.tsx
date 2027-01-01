import { HeartPulse, PersonStanding, Phone, Shirt, Undo2, UserRound } from "lucide-react-native";
import { useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { type missingFor, phoneOnly, type Runner, type RunnerField, runnerGaps } from "../../events/eventEntry";
import { colors, radius } from "../../theme";
import { AppText } from "../AppText";
import { LineAnswer, LineStep } from "../LineForm";

/** ready: nothing is missing. late: something is, and the guest tried to go on. gone: the entry was given back. */
type Person = { name: string; state: "ready" | "open" | "late" | "gone" };
const SAID: Record<Person["state"], string> = { ready: "ready", open: "not finished", late: "not finished", gone: "not running" };

/** The runners on one line, each a stop. The one on show is filled. */
export function RunnerLine({ people, open, onOpen }: { people: Person[]; open: number; onOpen: (n: number) => void }) {
  const line = useRef<ScrollView>(null), count = people.length;
  return (
    <ScrollView ref={line} horizontal showsHorizontalScrollIndicator={false} onContentSizeChange={() => { if (open === count - 1 && count > 3) line.current?.scrollToEnd({ animated: true }); }} contentContainerStyle={styles.line}>
      {people.map(({ name, state }, n) => {
        const on = n === open, Icon = state === "gone" ? Undo2 : PersonStanding;
        return (
          <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${name.trim() || `Runner ${n + 1}`}, ${SAID[state]}`} onPress={() => onOpen(n)} style={styles.person}>
            {n ? <View style={[styles.wire, styles.before]} /> : null}
            {n < count - 1 ? <View style={[styles.wire, styles.after]} /> : null}
            <View style={[styles.spot, state === "ready" && styles.ready, state === "late" && styles.late, state === "gone" && styles.away, on && (state === "gone" ? styles.awayOn : styles.on)]}><Icon color={state === "gone" ? colors.mutedText : on || state === "ready" ? colors.white : state === "late" ? colors.warningText : colors.primary} size={21} /></View>
            <AppText variant="caption" weight={on ? "bold" : "semiBold"} tone={on && state !== "gone" ? "primary" : "muted"} numberOfLines={1}>{name.trim().split(/\s+/)[0] || `Runner ${n + 1}`}</AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** What is asked for one runner: four answers on one line, each ticked when it is right. `missing` marks the one that stopped the guest. */
export function RunnerFields({ runner, shirts, missing, onChange }: { runner: Runner; shirts: string[]; missing: ReturnType<typeof missingFor>; onChange: (change: Partial<Runner>) => void }) {
  const gaps = runnerGaps(runner);
  const at = (field: RunnerField) => ({ done: !gaps[field], wrong: missing?.field === field ? `Add ${missing.words}.` : undefined });
  return (
    <View>
      <LineAnswer Icon={UserRound} label="Full name" {...at("name")} value={runner.name} onChangeText={(name) => onChange({ name })} placeholder="As on their ID" maxLength={120} autoCapitalize="words" accessibilityLabel="Runner's full name" />
      <LineAnswer Icon={Phone} label="Phone" {...at("phone")} value={runner.phone} onChangeText={(phone) => onChange({ phone: phoneOnly(phone) })} placeholder="07XX XXX XXX" keyboardType="phone-pad" maxLength={20} accessibilityLabel="Runner's phone" />
      <LineAnswer Icon={HeartPulse} label="Someone to call for them" {...at("emergencyPhone")} value={runner.emergencyPhone} onChangeText={(phone) => onChange({ emergencyPhone: phoneOnly(phone) })} placeholder="Another person's phone" keyboardType="phone-pad" maxLength={20} accessibilityLabel="Phone of someone to call for the runner" />
      <LineStep Icon={Shirt} {...at("shirt")} last>
        <AppText variant="label" tone="muted">Shirt size</AppText>
        <View accessibilityRole="radiogroup" style={styles.shirts}>
          {shirts.map((size) => {
            const on = runner.shirt === size;
            return <Pressable key={size} accessibilityRole="radio" accessibilityLabel={`Shirt size ${size}`} accessibilityState={{ checked: on }} hitSlop={{ top: 4, bottom: 4 }} onPress={() => onChange({ shirt: size })} style={({ pressed }) => [styles.shirt, on && styles.shirtOn, pressed && styles.pressed]}><AppText variant="bodySmall" weight="bold" maxFontSizeMultiplier={1.1} style={on ? styles.white : styles.green}>{size}</AppText></Pressable>;
          })}
        </View>
      </LineStep>
    </View>
  );
}

const SPOT = 42;
const styles = StyleSheet.create({
  line: { flexGrow: 1 },
  person: { minWidth: 82, alignItems: "center", gap: 5 },
  wire: { position: "absolute", top: SPOT / 2 - 1, height: 2, backgroundColor: "#a9cfc3" },
  before: { left: 0, right: "50%" },
  after: { left: "50%", right: 0 },
  spot: { width: SPOT, height: SPOT, borderRadius: SPOT / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: colors.white },
  ready: { borderColor: "#4f9d8f", backgroundColor: "#4f9d8f" },
  late: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  on: { borderColor: colors.primary, backgroundColor: colors.primary },
  away: { borderColor: "#d5dbd9", backgroundColor: "#eef1f0" },
  awayOn: { borderColor: colors.mutedText, backgroundColor: "#eef1f0" },
  shirts: { flexDirection: "row", gap: 5 },
  shirt: { flex: 1, height: 38, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  shirtOn: { backgroundColor: colors.primary },
  pressed: { opacity: 0.6 },
  white: { color: colors.white },
  green: { color: colors.primary }
});
