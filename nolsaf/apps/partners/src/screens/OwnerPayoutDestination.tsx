import { fetchOperatorDestination } from "../operatorPayouts";
import { payoutPhoneInput, payoutWalletNumber } from "../payoutPhone";
import { AppButton, AppInput, AppText, colors, getErrorMessage, radius, spacing, type ApiError } from "@nolsaf/native-ui";
import { Check, ChevronDown, CreditCard, Landmark, ShieldCheck, Smartphone, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { loadPayoutBanks, savePayoutDestination, verifyPayoutDestination, type DestinationPreview, type PayoutDestination } from "../ownerPayouts";

const wallets = [
  ["vodacom", "M-Pesa"], ["airtel", "Airtel Money"], ["yas", "Mixx by Yas"],
  ["halotel", "HaloPesa"], ["azampesa", "AzamPesa"],
] as const;

export function OwnerPayoutDestination({ token, current, previous, usableFrom, unavailable, onReload, onSecurityError, onWorking }: {
  onWorking?: (busy: boolean) => void;
  token: string;
  current: string | null;
  previous: { id: number; label: string }[];
  usableFrom: string;
  unavailable: boolean;
  onReload: () => Promise<void>;
  onSecurityError: (error: unknown) => boolean;
}) {
  const [type, setType] = useState<"BANK" | "MOBILE_MONEY" | null>(null);
  const [provider, setProvider] = useState("");
  const [number, setNumber] = useState("");
  const [branch, setBranch] = useState("");
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [banks, setBanks] = useState<string[] | null>(null);
  const [bankError, setBankError] = useState(false);
  const [bankAttempt, setBankAttempt] = useState(0);
  const [preview, setPreview] = useState<DestinationPreview | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const locked = useRef(false);
  useEffect(() => { onWorking?.(busy); }, [busy, onWorking]);

  useEffect(() => {
    if (type !== "BANK") return;
    let cancelled = false;
    setBanks(null);
    setBankError(false);
    void loadPayoutBanks(token).then((items) => {
      if (!cancelled) setBanks(items);
    }, () => { if (!cancelled) setBankError(true); });
    return () => { cancelled = true; };
  }, [type, bankAttempt, token]);

  function chooseType(next: typeof type) {
    setType(next);
    setProvider("");
    setNumber("");
    setBranch("");
    setBankPickerOpen(false);
    setBankSearch("");
    setPreview(null);
    setError("");
    setMessage("");
  }

  const walletNumber = payoutWalletNumber(number);
  const valid = !!provider && (type === "BANK"
    ? !!banks?.includes(provider) && /^[A-Za-z0-9]{4,40}$/.test(number)
    : walletNumber !== null);

  function selectBank(bank: string) {
    if (!banks?.includes(bank) || locked.current) return;
    if (bank !== provider) {
      setProvider(bank);
      setNumber("");
      setBranch("");
      setError("");
    }
    setBankPickerOpen(false);
  }

  async function verify() {
    if (!valid || locked.current || reloadRequired) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const draft: PayoutDestination = type === "BANK"
      ? { payoutPreferred: "BANK", bankName: provider, bankAccountNumber: number.trim(), bankBranch: branch.trim() }
      : { payoutPreferred: "MOBILE_MONEY", mobileMoneyProvider: provider, mobileMoneyNumber: walletNumber! };
    try {
      setPreview(await verifyPayoutDestination(token, draft));
    } catch (failure) {
      if (!onSecurityError(failure)) setError(getErrorMessage(failure, "Could not verify this destination."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (!preview || locked.current) return;
    if (!Number.isFinite(Date.parse(preview.expiresAt)) || Date.parse(preview.expiresAt) <= Date.now()) {
      setPreview(null);
      setError("Verification expired. Verify the account again.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await savePayoutDestination(token, preview.challengeToken, preview.destination);
      setConfirmed(`${saved.accountName} · ${saved.provider} · ${saved.accountNumber}`);
      chooseType(null);
      await onReload();
      setMessage("Payout destination saved and refreshed.");
    } catch (failure) {
      setMessage("");
      setReloadRequired(true);
      const status = (failure as ApiError)?.status;
      setPreview(null);
      if (!onSecurityError(failure)) setError(
        !status || status >= 500
          ? "We could not confirm the save. Reload the current destination before trying again."
          : getErrorMessage(failure, "Could not save this destination.")
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function reloadSaved() {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    try {
      const saved = await fetchOperatorDestination(token);
      setConfirmed(saved ? `${saved.accountName} · ${saved.provider} · ${saved.accountNumber}` : null);
      await onReload(); setReloadRequired(false);
    } catch (failure) { if (!onSecurityError(failure)) setError(getErrorMessage(failure, "Could not reload your payout destination.")); }
    finally { locked.current = false; setBusy(false); }
  }

  return <>
    <View collapsable={false} style={styles.destinationSummary}>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}><View style={styles.summaryIcon}><ShieldCheck color="#749360" size={23} /></View><View style={{ flex: 1, gap: 5 }}><AppText variant="caption" style={{ fontSize: 10, color: "#81966F" }}>SAVED PAYOUT ACCOUNT</AppText><AppText variant="bodySmall" weight="semiBold" style={{ color: "#4C6E3D", lineHeight: 22 }}>{unavailable ? "Account could not be checked" : confirmed || current || "No account linked"}</AppText>{!current && !confirmed && !unavailable ? <AppText variant="caption" style={{ fontSize: 11, color: "#829674", lineHeight: 18 }}>Choose where to receive your payments below.</AppText> : null}</View></View>
      {usableFrom ? <View style={styles.waiting}><AppText variant="caption" tone="warning">Security hold until {usableFrom}</AppText></View> : null}
      {unavailable ? <AppButton variant="secondary" title="Reload saved account" onPress={() => void onReload()} /> : null}
    </View>
    {reloadRequired ? <View style={styles.card}><AppText variant="bodySmall" tone="warning">Reload your saved payout account before verifying another destination.</AppText><AppButton title="Reload saved account" loading={busy} onPress={() => void reloadSaved()} /></View> : null}
    {message ? <View style={styles.success}><AppText accessibilityLiveRegion="polite" tone="primary" weight="semiBold">{message}</AppText></View> : null}
    <View style={styles.card}>
      <View style={{ gap: 5 }}><AppText variant="caption" style={{ fontSize: 10, letterSpacing: 0.6, color: "#859876" }}>{preview ? "ACCOUNT VERIFIED" : "PAYMENT DESTINATION"}</AppText><AppText weight="bold" style={{ fontSize: 19, color: "#365A3C" }}>{preview ? "Confirm account holder" : "Choose a payout method"}</AppText></View>
      {type ? <View style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 5 }}><View style={{ width: 21, height: 21, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#DCE8CF" }}>{preview ? <Check size={12} color="#658548" /> : <AppText variant="caption" weight="bold" style={{ color: "#658548", fontSize: 10 }}>1</AppText>}</View><AppText variant="caption" style={{ color: "#7E946D", fontSize: 10 }}>Account details</AppText><View style={{ flex: 1, height: 1, backgroundColor: "#DEE7D5" }} /><View style={{ width: 21, height: 21, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: preview ? "#DCE8CF" : "#F0F4E9", borderWidth: 1, borderColor: "#DCE6CF" }}><AppText variant="caption" weight="bold" style={{ color: preview ? "#658548" : "#A0AF8D", fontSize: 10 }}>2</AppText></View><AppText variant="caption" style={{ color: preview ? "#7E946D" : "#A0AF8D", fontSize: 10 }}>Review & save</AppText></View> : null}
      {preview ? <>
        <VerifiedDestinationCard destination={preview.destination} bank={type === "BANK"} />
        <AppText variant="caption" tone="muted">Confirm this is the right account. A security hold can apply after changing a destination.</AppText>
        <AppButton title="Confirm payout destination" loading={busy} onPress={() => void save()} />
        <AppButton title="Edit details" variant="ghost" disabled={busy} onPress={() => { setPreview(null); setError(""); }} />
      </> : <>
        <View style={styles.heading}>
          <Choice label="Bank account" description="Transfer to your bank" selected={type === "BANK"} disabled={busy} onPress={() => chooseType("BANK")} icon={<Landmark size={23} color="#718DAD" />} />
          <Choice label="Mobile money" description="Receive in your wallet" selected={type === "MOBILE_MONEY"} disabled={busy} onPress={() => chooseType("MOBILE_MONEY")} icon={<Smartphone size={23} color="#7B9A65" />} />
        </View>
        {type === "BANK" ? <>
          <AppText variant="label" weight="semiBold" tone="muted">Bank name <AppText variant="label" tone="danger">*</AppText></AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={provider ? `Change bank, ${provider}` : "Select bank"}
            accessibilityState={{ expanded: bankPickerOpen, disabled: busy }} disabled={busy} onPress={() => {
              setBankSearch("");
              setBankPickerOpen(true);
            }} style={[styles.bankField, !!provider && styles.selected]}>
            <Landmark size={18} color={colors.primary} />
            <AppText variant="bodySmall" weight="semiBold" tone={provider ? "primary" : "default"} style={styles.flex}>{provider || "Select bank"}</AppText>
            <ChevronDown size={18} color={colors.primary} />
          </Pressable>
          {bankPickerOpen ? <BankPicker banks={banks} failed={bankError} selected={provider} search={bankSearch}
            onSearch={setBankSearch} onSelect={selectBank} onClose={() => setBankPickerOpen(false)}
            onRetry={() => setBankAttempt((value) => value + 1)} /> : null}
        </> : type === "MOBILE_MONEY" ? <View style={styles.choices}>
          {wallets.map(([value, label]) => <Choice key={value} label={label} selected={provider === value} disabled={busy} onPress={() => setProvider(value)} />)}
        </View> : null}
        {type === "MOBILE_MONEY" || type === "BANK" && !!provider ? <>
          <AppInput label={type === "BANK" ? "Account number" : "Mobile money number"} required value={number}
            onChangeText={type === "BANK" ? (value) => setNumber(value.replace(/[^a-z0-9]/gi, "")) : (value) => setNumber(payoutPhoneInput(value))}
            keyboardType={type === "BANK" ? "default" : "phone-pad"} autoCapitalize="none" autoCorrect={false}
            inputMode={type === "BANK" ? "text" : "tel"} autoComplete={type === "BANK" ? "off" : "tel"} textContentType={type === "BANK" ? "none" : "telephoneNumber"} hint={type === "MOBILE_MONEY" ? "Enter your wallet number, starting with 06, 07 or +255." : undefined} editable={!busy} maxLength={type === "BANK" ? 40 : 13} />
          {type === "BANK" ? <AppInput label="Branch (optional)" value={branch} onChangeText={setBranch} editable={!busy} maxLength={100} /> : null}
          <AppText variant="caption" style={{ color: "#849776", lineHeight: 18 }}>Verify the account holder, then confirm this account to save it.</AppText>
          <AppButton title="Verify account holder" loading={busy} disabled={!valid || reloadRequired} onPress={() => void verify()} />
        </> : null}
      </>}
      {error ? <AppText accessibilityRole="alert" variant="bodySmall" tone="danger">{error}</AppText> : null}
    </View>
    {previous.length ? <View style={styles.card}>
      <AppText weight="bold">Previous destinations</AppText>
      {previous.map((item) => <AppText key={item.id} variant="bodySmall" tone="muted">{item.label}</AppText>)}
    </View> : null}
  </>;
}

function BankPicker({ banks, failed, selected, search, onSearch, onSelect, onClose, onRetry }: {
  banks: string[] | null; failed: boolean; selected: string; search: string;
  onSearch: (value: string) => void; onSelect: (value: string) => void; onClose: () => void; onRetry: () => void;
}) {
  const insets = useSafeAreaInsets();
  const query = search.trim().toLowerCase();
  const results = banks?.filter((bank) => bank.toLowerCase().includes(query)) ?? [];
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <View style={[styles.picker, { paddingTop: insets.top + spacing[3], paddingBottom: insets.bottom + spacing[3] }]}>
      <View style={styles.heading}>
        <AppText variant="titleSm" accessibilityRole="header" weight="bold" style={styles.flex}>Select bank</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close bank directory" style={styles.closePicker} onPress={onClose}>
          <X size={20} color={colors.ink} />
        </Pressable>
      </View>
      <AppInput label="Search supported banks" value={search} onChangeText={onSearch} placeholder="Search bank name"
        autoCapitalize="none" autoCorrect={false} />
      {failed ? <>
        <AppText accessibilityRole="alert" variant="bodySmall" tone="danger">The bank directory could not load.</AppText>
        <AppButton variant="secondary" title="Retry bank directory" onPress={onRetry} />
      </> : banks === null ? <ActivityIndicator accessibilityLabel="Loading banks" color={colors.primary} /> :
        <FlatList data={results} keyExtractor={(bank) => bank} keyboardShouldPersistTaps="handled" style={styles.flex}
          ListEmptyComponent={<AppText variant="bodySmall" tone="muted">{banks.length ? "No banks match your search." : "No supported banks are listed."}</AppText>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: item === selected }}
            onPress={() => onSelect(item)} style={[styles.bankOption, item === selected && styles.bankOptionSelected]}>
            <Landmark size={17} color={colors.primary} />
            <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{item}</AppText>
            {item === selected ? <Check size={17} color={colors.primary} /> : null}
          </Pressable>} />}
    </View>
  </Modal>;
}

function VerifiedDestinationCard({ destination, bank }: { destination: DestinationPreview["destination"]; bank: boolean }) {
  const tail = destination.accountNumber.replace(/[^a-z0-9]/gi, "").slice(-4);
  const Icon = bank ? CreditCard : Smartphone;
  return <View style={styles.verifiedCard}>
    <View style={styles.heading}>
      <View style={styles.cardIcon}><Icon size={23} color="#7B9567" /></View>
      <View style={styles.flex}>
        <AppText variant="caption" style={styles.cardLabel}>{bank ? "Bank account" : "Mobile wallet"}</AppText>
        <AppText variant="bodySmall" weight="bold" style={{ color: "#6D825C" }}>{destination.provider}</AppText>
      </View>
      <View style={styles.verifiedBadge}>
        <Check size={14} color={colors.primaryDark} />
        <AppText variant="caption" tone="primary" weight="bold">Verified</AppText>
      </View>
    </View>
    <AppText variant="titleSm" weight="bold" style={styles.maskedNumber}>{tail ? `•••• ${tail}` : "••••"}</AppText>
    <View style={styles.holder}>
      <AppText variant="caption" style={styles.cardLabel}>Account holder</AppText>
      <AppText variant="body" weight="bold" style={{ color: "#4B693A", lineHeight: 24 }}>{destination.accountName}</AppText>
    </View>
  </View>;
}

function Choice({ label, description, selected, disabled, onPress, icon }: {
  label: string; description?: string; selected: boolean; disabled: boolean; onPress: () => void; icon?: React.ReactNode;
}) {
  if (icon) return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.method, selected && styles.methodSelected]}>
    {icon}
    <View style={{ flex: 1, gap: 2 }}>
      <AppText variant="bodySmall" weight="bold" style={{ color: "#587347", lineHeight: 21 }}>{label}</AppText>
      {description ? <AppText variant="caption" style={{ color: "#7D8F70", fontSize: 11, lineHeight: 17 }}>{description}</AppText> : null}
    </View>
    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: selected ? "#8DA977" : "#CFDAC5", backgroundColor: selected ? "#8DA977" : "transparent", alignItems: "center", justifyContent: "center" }}>{selected ? <Check size={12} color="#FFFFFF" /> : null}</View>
  </Pressable>;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.choice, selected && styles.selected]}><AppText variant="caption" weight="semiBold" style={{ color: selected ? "#5B7E43" : "#8E9D80" }}>{label}</AppText></Pressable>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#FFFFFF", borderColor: "#DFE7D8", borderWidth: 1, borderRadius: 7, padding: 16, gap: 15 },
  destinationSummary: { backgroundColor: "#ECF2E6", borderRadius: 7, padding: 15, gap: 12 },
  summaryIcon: { width: 42, height: 46, backgroundColor: "#DFEACC", borderRadius: 6, alignItems: "center", justifyContent: "center" },
  method: { flexDirection: "row", alignItems: "center", minHeight: 66, paddingHorizontal: 12, paddingVertical: 10, gap: 12, borderBottomWidth: 1, borderBottomColor: "#DEE6D6" },
  methodSelected: { backgroundColor: "#EEF4E6" },
  heading: { borderTopWidth: 1, borderTopColor: "#DEE6D6" },
  flex: { flex: 1 },
  choices: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingBottom: 2 },
  choice: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, padding: spacing[2] },
  selected: { borderColor: "#95AD7E", backgroundColor: "#EEF4E6" },
  bankField: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: 52, padding: spacing[3], borderWidth: 1, borderColor: colors.inputBorder, borderRadius: radius.sm },
  picker: { flex: 1, backgroundColor: colors.white, paddingHorizontal: spacing[4], gap: spacing[3] },
  closePicker: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  bankOption: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.border, padding: spacing[3] },
  bankOptionSelected: { backgroundColor: colors.brand[50] },
  verifiedCard: { backgroundColor: "#F2F5EC", borderWidth: 1, borderColor: "#DAE5D0", borderRadius: 7, padding: 16, gap: 16 },
  cardAccent: { position: "absolute", top: -55, right: -40, height: 235, width: 180, borderRadius: 88, backgroundColor: colors.brand[800], transform: [{ rotate: "28deg" }] },
  cardIcon: { alignItems: "center", justifyContent: "center", height: 40, width: 40, borderRadius: 6, backgroundColor: "#E3ECD7" },
  verifiedBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing[2], paddingVertical: 4, borderRadius: radius.sm, backgroundColor: colors.brand[100] },
  cardLabel: { color: "#90A07C", fontSize: 10 },
  maskedNumber: { fontVariant: ["tabular-nums"], letterSpacing: 2, color: "#6B8258" },
  holder: { borderTopWidth: 1, borderTopColor: "#DEE7D4", paddingTop: 11, gap: 5 },
  success: { backgroundColor: colors.brand[50], borderRadius: radius.sm, borderWidth: 1, borderColor: colors.borderBrand, padding: spacing[3], gap: spacing[1] },
  waiting: { backgroundColor: "#fff7e6", borderColor: "#faeacc", borderWidth: 1, borderRadius: radius.sm, padding: spacing[2] },
});
