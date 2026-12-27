import { Check, Landmark, Smartphone } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { BalanceMethod, TenantStay } from "../properties/longStayApi";
import { colors, radius, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";

const METHODS: { key: BalanceMethod; label: string; Icon: typeof Landmark }[] = [
  { key: "MOBILE_MONEY", label: "Mobile money", Icon: Smartphone },
  { key: "BANK", label: "Bank", Icon: Landmark }
];

/** Move-in day: look, pay, take the keys. */
export function MoveInSteps({ stay, busy, onConfirm }: {
  stay: TenantStay; busy: string; onConfirm: (amount: number, method: BalanceMethod) => void;
}) {
  const [amount, setAmount] = useState(String(stay.money?.balanceDue ?? ""));
  const [method, setMethod] = useState<BalanceMethod | null>(stay.money?.balanceDue === 0 ? "NONE" : null);
  const [keys, setKeys] = useState(false);
  const [matches, setMatches] = useState(false);
  /** Some leases leave nothing to pay at the keys. */
  const free = stay.money?.balanceDue === 0;
  const balance = Number(amount);
  const validAmount = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && Number.isFinite(balance)
    && (stay.money?.currency !== "TZS" || Number.isInteger(balance));
  return (
    <View style={styles.root}>
      <Tick label="The home is what I saw in the app" on={matches} disabled={Boolean(busy)} onPress={() => setMatches(!matches)} />
      {free ? null : <>
      <AppInput label={`Paid to the landlord (${stay.money?.currency ?? "TZS"})`} accessibilityLabel="Amount paid to the landlord" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!busy} />
      <View accessibilityRole="radiogroup" accessibilityLabel="How you paid the landlord" style={styles.methods}>
        {METHODS.map(({ key, label, Icon }) => {
          const on = method === key;
          return (
            <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: Boolean(busy) }} disabled={Boolean(busy)} onPress={() => setMethod(key)} style={[styles.method, on && styles.methodOn]}>
              <Icon size={18} color={colors.primary} />
              <AppText variant="label" weight={on ? "semiBold" : "regular"} tone="primary">{label}</AppText>
            </Pressable>
          );
        })}
      </View>
      </>}
      <Tick label="I have the keys" on={keys} disabled={Boolean(busy)} onPress={() => setKeys(!keys)} />
      <AppButton title="I am in my home" loading={busy === "move-in"} disabled={Boolean(busy || !validAmount || !method || !keys || !matches)}
        onPress={() => { if (method) onConfirm(balance, method); }} />
    </View>
  );
}

function Tick({ label, on, disabled, onPress }: { label: string; on: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={onPress} style={styles.tick}>
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Check size={15} color={colors.white} strokeWidth={3} /> : null}</View>
      <AppText variant="bodySmall" weight="medium" style={styles.flex}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  root: { gap: spacing[3] },
  tick: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: colors.brand[400], alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.success, borderColor: colors.success },
  methods: { flexDirection: "row", gap: spacing[2] },
  method: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm },
  methodOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] }
});
