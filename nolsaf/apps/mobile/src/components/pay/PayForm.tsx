import { Check, CreditCard, Hash, House, KeyRound, Landmark, type LucideIcon, Smartphone, Wallet } from "lucide-react-native";
import { Alert, Image, type ImageSourcePropType, Linking, Pressable, StyleSheet, View } from "react-native";

import { getBankOtpInstruction } from "../../lib/bankOtp";
import { normalizeTzPhone } from "../../lib/phone";
import { MNO_PROVIDER_LABELS } from "../../payments";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { LineAnswer, LineStep } from "../LineForm";
import { dialParts } from "./payWords";
import type { PayFields } from "./usePayFields";
import { BANKS, CARDS, type Channel, WALLETS } from "./ways";

const WAYS: Array<{ id: Channel; label: string; Icon: LucideIcon }> = [{ id: "MNO", label: "Mobile", Icon: Smartphone }, { id: "BANK", label: "Bank", Icon: Landmark }, { id: "CARD", label: "Card", Icon: CreditCard }];
const TRIP: Array<{ Icon: LucideIcon; name: string; text: string }> = [{ Icon: CreditCard, name: "Card page", text: "Type your card" }, { Icon: Landmark, name: "Your bank", text: "Approves it" }, { Icon: House, name: "Back here", text: "Booked" }];

/** The three ways to pay. What each one asks stands on one line of steps, ticked as they are right. */
export function PayForm({ fields, onTouch }: { fields: PayFields; /** The payer changed something, so an old problem is no longer about it. */ onTouch: () => void }) {
  const { channel, isOpen, whyShut } = fields;
  return (
    <View style={styles.form}>
      <AppText accessibilityRole="header" variant="titleSm" weight="extraBold">How would you like to pay?</AppText>
      <View accessibilityRole="radiogroup" style={styles.tabs}>
        {WAYS.map(({ id, label, Icon }) => {
          const on = channel === id;
          return (
            <Pressable key={id} accessibilityRole="radio" accessibilityLabel={id === "MNO" ? "Mobile money" : label} accessibilityState={{ checked: on }} onPress={() => { if (!on) { fields.setChannel(id); onTouch(); } }} style={[styles.tab, on && styles.tabOn]}>
              <Icon color={on ? colors.white : colors.primary} size={17} />
              <AppText variant="bodySmall" weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.15} style={on ? styles.white : styles.green}>{label}</AppText>
            </Pressable>
          );
        })}
      </View>
      {channel === "MNO" ? <Mobile fields={fields} onTouch={onTouch} /> : channel === "BANK" ? <Bank fields={fields} onTouch={onTouch} /> : isOpen("CARD") ? (
        <View style={styles.card}>
          <View style={styles.brands}>{CARDS.map(({ name, logo }) => <View key={name} accessible accessibilityLabel={name} style={styles.brand}><Image source={logo} resizeMode="contain" style={styles.brandLogo} accessibilityIgnoresInvertColors /></View>)}</View>
          <View style={styles.trip}>
            {TRIP.map(({ Icon, name, text }, n) => (
              <View key={name} accessible style={styles.stop}>
                {n ? <View style={[styles.road, styles.roadBefore]} /> : null}
                {n < 2 ? <View style={[styles.road, styles.roadAfter]} /> : null}
                <View style={[styles.spot, n === 2 && styles.spotEnd]}><Icon color={n === 2 ? colors.white : colors.primary} size={17} /></View>
                <AppText variant="label" weight="bold" numberOfLines={1} style={styles.center}>{name}</AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.center}>{text}</AppText>
              </View>
            ))}
          </View>
        </View>
      ) : <AppText variant="bodySmall" tone="muted">{whyShut("CARD")}</AppText>}
    </View>
  );
}

/** One logo to touch. A closed one says why instead of being chosen. */
function Choice({ logo, name, label, on, shut, tall, onPress }: { logo: ImageSourcePropType; name: string; label: string; on: boolean; /** Why it is closed. */ shut: string | null; tall?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={shut ? `${label}, closed now` : label} accessibilityState={{ checked: on }} onPress={() => { if (shut) Alert.alert(`${label} is closed now`, shut, [{ text: "OK" }]); else onPress(); }} style={({ pressed }) => [styles.choice, on && styles.choiceOn, pressed && styles.pressed]}>
      <Image source={logo} resizeMode="contain" style={[tall ? styles.bankLogo : styles.logo, shut ? styles.shut : null]} accessibilityIgnoresInvertColors />
      <AppText variant="caption" weight="semiBold" tone={on ? "primary" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}>{shut ? "Closed" : name}</AppText>
      {on ? <View style={styles.tick}><Check color={colors.white} size={10} strokeWidth={4} /></View> : null}
    </Pressable>
  );
}

function Mobile({ fields, onTouch }: { fields: PayFields; onTouch: () => void }) {
  const { provider, phone, number, isOpen, whyShut } = fields;
  const pick = (id: NonNullable<typeof provider>) => { fields.setProvider(id); onTouch(); };
  const other = number.level === "warning" ? number.detectedProvider : null;
  return (
    <View>
      <LineStep Icon={Wallet} done={Boolean(provider)}>
        <AppText variant="label" tone="muted">Your wallet</AppText>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {WALLETS.map(({ id, short, logo }) => <Choice key={id} logo={logo} name={short} label={MNO_PROVIDER_LABELS[id]} on={provider === id} shut={isOpen(id) ? null : whyShut(id)} onPress={() => pick(id)} />)}
        </View>
      </LineStep>
      <LineAnswer Icon={Smartphone} last done={number.canSubmit} wrong={number.level === "error" ? "Check this number." : undefined} label={provider ? `${MNO_PROVIDER_LABELS[provider]} number` : "Number that pays"} before="+255"
        value={phone} onChangeText={(typed) => { fields.setPhone(typed); onTouch(); }} placeholder="765 012 370" keyboardType="phone-pad" maxLength={13} accessibilityLabel="Mobile money number that pays">
        {other && provider ? (
          <View accessibilityLiveRegion="polite" style={styles.other}>
            <AppText variant="label" style={styles.amber}>{`This is usually ${MNO_PROVIDER_LABELS[other]}. Keep ${MNO_PROVIDER_LABELS[provider]} if the number moved.`}</AppText>
            {isOpen(other) ? <Pressable accessibilityRole="button" hitSlop={6} onPress={() => pick(other)} style={({ pressed }) => [styles.swap, pressed && styles.pressed]}><AppText variant="label" weight="bold" tone="primary">{`Use ${MNO_PROVIDER_LABELS[other]}`}</AppText></Pressable> : null}
          </View>
        ) : null}
      </LineAnswer>
    </View>
  );
}

function Bank({ fields, onTouch }: { fields: PayFields; onTouch: () => void }) {
  const { bankCode, bankAccount, bankMobile, bankOtp, isOpen, whyShut } = fields, off = !bankCode, guide = getBankOtpInstruction(bankCode);
  return (
    <View>
      <LineStep Icon={Landmark} done={!off}>
        <AppText variant="label" tone="muted">Your bank</AppText>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {BANKS.map(({ code, name, logo }) => <Choice key={code} tall logo={logo} name={name} label={name} on={bankCode === code} shut={isOpen(`BANK_${code}`) ? null : whyShut(`BANK_${code}`)} onPress={() => { fields.setBankCode(code); onTouch(); }} />)}
        </View>
      </LineStep>
      {guide ? (
        <LineStep Icon={Hash} done={Boolean(bankOtp.trim())}>
          <AppText variant="bodySmall" weight="bold" style={styles.guideTitle}>Get a code from your bank</AppText>
          {guide.steps.map((step, n) => (
            <View key={step} style={styles.guide}>
              <AppText variant="label" weight="bold" tone="primary">{n + 1}</AppText>
              <AppText variant="label" tone="muted" style={styles.flex}>
                {dialParts(step).map(({ text, dial }, at) => dial
                  ? <AppText key={at} accessibilityRole="link" accessibilityHint="Opens your phone to dial it" variant="label" weight="bold" tone="primary" style={styles.dial} onPress={() => { Linking.openURL(`tel:${encodeURIComponent(text)}`).catch(() => undefined); }}>{text}</AppText>
                  : text)}
              </AppText>
            </View>
          ))}
        </LineStep>
      ) : null}
      <LineAnswer Icon={CreditCard} off={off} done={Boolean(bankAccount.trim())} label="Account number" value={bankAccount} onChangeText={(typed) => { fields.setBankAccount(typed); onTouch(); }} placeholder="The one used for the code" keyboardType="number-pad" maxLength={30} />
      <LineAnswer Icon={Smartphone} off={off} done={Boolean(normalizeTzPhone(bankMobile))} label="SIM banking number" value={bankMobile} onChangeText={(typed) => { fields.setBankMobile(typed); onTouch(); }} placeholder="07XX XXX XXX" keyboardType="phone-pad" maxLength={13} />
      <LineAnswer Icon={KeyRound} off={off} last done={Boolean(bankOtp.trim())} label="Code from your bank" value={bankOtp} onChangeText={(typed) => { fields.setBankOtp(typed); onTouch(); }} placeholder="NoLSAF does not send it" keyboardType="number-pad" maxLength={50} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  form: { gap: spacing[4] },
  tabs: { flexDirection: "row", overflow: "hidden", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  tab: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: radius.sm },
  tabOn: { backgroundColor: colors.primary },
  white: { color: colors.white },
  green: { color: colors.primary },
  pressed: { opacity: 0.6 },
  choices: { flexDirection: "row", gap: 5, paddingTop: 2, paddingBottom: 8 },
  choice: { flex: 1, minWidth: 0, alignItems: "center", gap: 4, paddingTop: 8, paddingBottom: 6, borderRadius: radius.sm, borderWidth: 1.5, borderColor: "#dbe9e5", backgroundColor: colors.white },
  choiceOn: { borderColor: colors.primary, backgroundColor: "#f3faf8" },
  logo: { width: "82%", height: 30 },
  bankLogo: { width: "70%", height: 34 },
  shut: { opacity: 0.3 },
  tick: { position: "absolute", top: -6, right: -4, width: 17, height: 17, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  other: { gap: 4, marginTop: 4 },
  amber: { color: "#8a4526" },
  swap: { alignSelf: "flex-start", minHeight: 34, justifyContent: "center", paddingHorizontal: 12, borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  guideTitle: { paddingTop: 5 },
  guide: { flexDirection: "row", gap: 7, paddingBottom: 3 },
  dial: { textDecorationLine: "underline" },
  card: { gap: spacing[5] },
  brands: { flexDirection: "row", gap: spacing[2] },
  brand: { flex: 1, height: 54, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, borderWidth: 1.5, borderColor: "#dbe9e5" },
  brandLogo: { width: 58, height: 36 },
  trip: { flexDirection: "row", paddingBottom: 4 },
  stop: { flex: 1, minWidth: 0, alignItems: "center" },
  road: { position: "absolute", top: 18, height: 2, backgroundColor: "#a9cfc3" },
  roadBefore: { left: 0, right: "50%" },
  roadAfter: { left: "50%", right: 0 },
  spot: { width: 38, height: 38, borderRadius: 19, marginBottom: 6, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#a9cfc3", backgroundColor: colors.white },
  spotEnd: { borderColor: colors.primary, backgroundColor: colors.primary },
  center: { textAlign: "center" }
});
