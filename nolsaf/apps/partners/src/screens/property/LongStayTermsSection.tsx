import { AppButton, AppInput, AppText, apiRequest, colors, getErrorMessage, spacing } from "@nolsaf/native-ui";
import { useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../auth";
import type { PropertyDraft } from "./types";
import { longStayTermsComplete, longStayTermsForServer, type LongStayTermsDraft, type UtilityKey } from "./longStayTerms";
import { propertyHouseRules } from "./propertyContract";
import { Choice, Chips, Section, Toggle, options } from "./propertyForm";

export function LongStayTermsSection({ draft, setDraft }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>> }) {
  const { token } = useAuth(); const t = draft.longStay; const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [quote, setQuote] = useState<{ key: string; values: Record<string, unknown> } | null>(null); const [lease, setLease] = useState("");
  const patch = (values: Partial<LongStayTermsDraft>) => { setQuote(null); setDraft(d => ({ ...d, longStay: { ...d.longStay, ...values } })); };
  async function request(kind: "quote" | "lease-preview") {
    if (!token || busy) return; setBusy(true); setError("");
    try {
      const discount = t.minTermMonths >= 12 ? Number(t.discounts.m12 || t.discounts.m6) || 0 : t.minTermMonths >= 6 ? Number(t.discounts.m6) || 0 : 0;
      const response = await apiRequest<{ quote?: Record<string, unknown>; text?: string }>(`/api/owner/long-stay/${kind}`, { token, method: "POST", body: kind === "quote" ? { monthlyRent: Number(t.monthlyRent), termMonths: t.minTermMonths, upfrontMonths: t.upfrontMonths, currency: t.currency, discountPercent: discount } : { terms: longStayTermsForServer(t), houseRules: propertyHouseRules(draft), homeTitle: draft.title } });
      if (kind === "quote" && response.quote) setQuote({ key: JSON.stringify(t), values: response.quote });
      else if (kind === "lease-preview" && response.text) setLease(response.text);
      else throw new Error("The server did not return the requested preview.");
    } catch (failure) { setError(getErrorMessage(failure, "The monthly-rental preview is unavailable.")); }
    finally { setBusy(false); }
  }
  return <>
    <Section title="Monthly rent and lease terms" hint="Terms are validated again by the long-stay API">
      <AppInput label="Monthly rent" value={String(t.monthlyRent)} keyboardType="decimal-pad" onChangeText={v => patch({ monthlyRent: v })} required />
      <Choice label="Currency" value={t.currency} options={options(["TZS", "USD"])} onChange={v => patch({ currency: v as "TZS" | "USD" })} />
      <Choice label="Minimum lease months" value={String(t.minTermMonths)} options={options([3, 6, 12])} onChange={v => patch({ minTermMonths: Number(v) as 3 | 6 | 12, upfrontMonths: Math.min(t.upfrontMonths, Number(v)), maxTermMonths: t.maxTermMonths != null && t.maxTermMonths < Number(v) ? null : t.maxTermMonths })} />
      <Choice label="Maximum lease months" value={String(t.maxTermMonths ?? "none")} options={[{ key: "none", label: "No maximum" }, ...options([6, 12, 24].filter(n => n >= t.minTermMonths))]} onChange={v => patch({ maxTermMonths: v === "none" ? null : Number(v) as 6 | 12 | 24 })} />
      <Choice label="Months paid up front" value={String(t.upfrontMonths)} options={options(Array.from({ length: t.minTermMonths }, (_, i) => i + 1))} onChange={v => patch({ upfrontMonths: Number(v) })} />
      <Choice label="Furnishing" value={t.furnished} options={[{ key: "FURNISHED", label: "Furnished" }, { key: "SEMI", label: "Semi furnished" }, { key: "UNFURNISHED", label: "Unfurnished" }]} onChange={v => patch({ furnished: v as LongStayTermsDraft["furnished"] })} />
      <Choice label="Deposit (months of rent)" value={String(t.securityDepositMonths)} options={options([0, 1, 2])} onChange={v => patch({ securityDepositMonths: Number(v) as 0 | 1 | 2 })} />
      <Choice label="Notice period (days)" value={String(t.noticePeriodDays)} options={options([30, 60, 90])} onChange={v => patch({ noticePeriodDays: Number(v) as 30 | 60 | 90 })} />
      <AppInput label="Available from (YYYY-MM-DD)" value={t.availableFrom} placeholder="2027-01-01" onChangeText={availableFrom => patch({ availableFrom })} required />
      <AppInput label="Maximum occupants" value={String(t.maxOccupants)} keyboardType="number-pad" onChangeText={v => patch({ maxOccupants: v })} required />
      <Toggle label="Pets allowed" value={t.petsAllowed} onChange={petsAllowed => patch({ petsAllowed })} />
      <Chips label="Balance payment methods" options={["BANK", "MOBILE_MONEY"]} values={t.balanceMethods} onChange={v => patch({ balanceMethods: v as LongStayTermsDraft["balanceMethods"] })} />
    </Section>
    <Section title="Monthly bills" hint="Included in rent or paid by the tenant" collapsed>
      {([ ["water", "Water"], ["electricity", "Electricity / LUKU"], ["internet", "Internet"], ["security", "Security guard"], ["serviceCharge", "Service charge"] ] as [UtilityKey, string][]).map(([key, label]) => <View key={key} style={{ gap: spacing[2] }}>
        <Choice label={label} value={t.utilities[key]} options={[{ key: "INCLUDED", label: "Included in rent" }, { key: "TENANT", label: "Tenant pays" }]} onChange={v => patch({ utilities: { ...t.utilities, [key]: v as "INCLUDED" | "TENANT" } })} />
        {t.utilities[key] === "TENANT" ? <AppInput label={`${label}: estimated monthly bill (optional)`} keyboardType="decimal-pad" value={String(t.billEstimates[key] ?? "")} onChangeText={v => patch({ billEstimates: { ...t.billEstimates, [key]: v } })} /> : null}
      </View>)}
    </Section>
    <Section title="Longer-lease discounts" hint="Optional: 1–30%; the 12-month discount cannot be smaller" collapsed>
      <AppInput label="6 months or longer (%)" keyboardType="number-pad" value={String(t.discounts.m6)} onChangeText={v => patch({ discounts: { ...t.discounts, m6: v } })} />
      <AppInput label="12 months or longer (%)" keyboardType="number-pad" value={String(t.discounts.m12)} onChangeText={v => patch({ discounts: { ...t.discounts, m12: v } })} />
    </Section>
    <Section title="Rent, fees and lease preview" collapsed>
      <AppButton title="Calculate rent and fees" variant="secondary" loading={busy} disabled={!longStayTermsComplete(t)} onPress={() => void request("quote")} />
      {quote && quote.key === JSON.stringify(t) ? Object.entries(quote.values).filter(([, value]) => typeof value === "number").map(([key, value]) => <AppText key={key} variant="bodySmall">{key.replace(/([A-Z])/g, " $1")}: {["termMonths", "upfrontMonths"].includes(key) ? "" : t.currency} {Number(value).toLocaleString("en-US")}</AppText>) : null}
      <AppButton title="Read sample lease" variant="secondary" loading={busy} disabled={!longStayTermsComplete(t)} onPress={() => void request("lease-preview")} />
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    </Section>
    <Modal visible={!!lease} animationType="slide" onRequestClose={() => setLease("")}><SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}><View style={{ padding: spacing[4] }}><AppButton title="Close sample lease" variant="secondary" onPress={() => setLease("")} /></View><ScrollView contentContainerStyle={{ padding: spacing[4] }}><AppText selectable variant="bodySmall">{lease}</AppText></ScrollView></SafeAreaView></Modal>
  </>;
}
