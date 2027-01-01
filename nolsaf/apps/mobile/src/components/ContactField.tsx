import { ChevronDown, Mail, Phone } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import type { OtpChannel } from "../auth/types";
import { getPhonePlaceholder, sanitizePhoneDigits } from "../lib/phone";
import { colors } from "../theme";
import { AppText } from "./AppText";
import { AuthField } from "./AuthField";
import { OptionPickerSheet } from "./OptionPickerSheet";
import { COUNTRY_OPTIONS } from "./PhoneNumberField";

type Props = {
  channel: OtpChannel;
  /** Left out when only this one will do. */
  onChannel?: (channel: OtpChannel) => void;
  countryCode: string;
  onCountryCode: (code: string) => void;
  phone: string;
  onPhone: (value: string) => void;
  email: string;
  onEmail: (value: string) => void;
  problem?: string | null;
  busy: boolean;
  disabled?: boolean;
  onGo: () => void;
  autoFocus?: boolean;
};

/** Where to send the code: a phone number, or an email after touching the envelope. */
export function ContactField({ channel, onChannel, countryCode, onCountryCode, phone, onPhone, email, onEmail, problem, busy, disabled, onGo, autoFocus }: Props) {
  const [picking, setPicking] = useState(false);
  const byPhone = channel === "PHONE";
  const Other = byPhone ? Mail : Phone;
  const shared = {
    problem, busy, disabled, onGo, go: "Send code", editable: !busy, autoFocus,
    after: onChannel ? (
      <Pressable accessibilityRole="button" accessibilityLabel={byPhone ? "Use email instead" : "Use phone instead"} disabled={busy} onPress={() => onChannel(byPhone ? "EMAIL" : "PHONE")} style={styles.other}>
        <Other color={colors.primary} size={20} />
      </Pressable>
    ) : undefined
  };
  return (
    <>
      {byPhone ? (
        <AuthField key="phone" {...shared} label="Phone number" value={phone} onChangeText={(text) => onPhone(sanitizePhoneDigits(text, countryCode))}
          placeholder={getPhonePlaceholder(countryCode)} keyboardType="number-pad" textContentType="telephoneNumber" autoComplete="tel-national"
          before={
            <Pressable accessibilityRole="button" accessibilityLabel={`Country code ${countryCode}, change`} disabled={busy} onPress={() => setPicking(true)} style={styles.code}>
              <AppText variant="body" weight="semiBold" tone="primary">{countryCode}</AppText>
              <ChevronDown color={colors.primary} size={15} />
            </Pressable>
          } />
      ) : (
        <AuthField key="email" {...shared} label="Email" value={email} onChangeText={onEmail} placeholder="you@example.com" autoCapitalize="none" autoCorrect={false}
          keyboardType="email-address" textContentType="emailAddress" autoComplete="email" />
      )}
      <OptionPickerSheet visible={picking} title="Select country code" options={COUNTRY_OPTIONS} value={countryCode} onSelect={onCountryCode} onClose={() => setPicking(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  code: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 3 },
  other: { width: 40, height: 44, alignItems: "center", justifyContent: "center" }
});
