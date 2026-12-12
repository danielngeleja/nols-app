import { AppInput } from "@nolsaf/native-ui";
import type { PropertyDraft } from "./types";
import { Choice, Section } from "./propertyForm";
export function LivingRulesSection({ draft, setDraft }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>> }) {
  const rules = draft.houseRules;
  const patch = (value: Partial<PropertyDraft["houseRules"]>) => setDraft(d => ({ ...d, houseRules: { ...d.houseRules, ...value } }));
  return <Section title="Living rules and utilities" hint="Saved with the listing and used in the lease" collapsed>
    <AppInput label="Check-in until (optional, HH:MM)" value={rules.checkInTo} onChangeText={checkInTo => patch({ checkInTo })} placeholder="22:00" />
    <AppInput label="Check-out until (optional, HH:MM)" value={rules.checkOutTo} onChangeText={checkOutTo => patch({ checkOutTo })} placeholder="11:00" />
    <Choice label="Smoking policy" value={rules.smokingPolicy || (rules.smokingNotAllowed === true ? "none" : rules.smokingNotAllowed === false ? "allowed" : "")} options={[{ key: "", label: "Not specified" }, { key: "none", label: "No smoking anywhere" }, { key: "outside", label: "Outside only" }, { key: "allowed", label: "Smoking allowed" }]} onChange={v => patch({ smokingPolicy: v as typeof rules.smokingPolicy, smokingNotAllowed: v === "" ? null : v !== "allowed" })} />
    <Choice label="Overnight visitors" value={rules.overnightGuests || ""} options={[{ key: "", label: "Not specified" }, { key: "allowed", label: "Allowed" }, { key: "limited", label: "Limited nights per month" }, { key: "none", label: "No overnight visitors" }]} onChange={v => patch({ overnightGuests: v as typeof rules.overnightGuests })} />
    {rules.overnightGuests === "limited" ? <AppInput label="Visitor nights per month" value={String(rules.overnightNights || "")} keyboardType="number-pad" onChangeText={v => patch({ overnightNights: Number(v) })} /> : null}
    <AppInput label="Quiet hours from (HH:MM)" value={rules.quietFrom || ""} placeholder="22:00" onChangeText={quietFrom => patch({ quietFrom })} />
    <AppInput label="Quiet hours until (HH:MM)" value={rules.quietTo || ""} placeholder="07:00" onChangeText={quietTo => patch({ quietTo })} />
    {draft.rentalMode === "NIGHTLY" ? <>
      <Choice label="Electricity / LUKU" value={rules.electricity?.mode || ""} options={[{ key: "", label: "Not specified" },{ key: "INCLUDED", label: "Included in nightly price" }, { key: "GUEST_PAYS", label: "Guest buys LUKU tokens" }, { key: "LIMITED", label: "Daily allowance, then guest tops up" }]} onChange={v => patch({ electricity: v ? { ...rules.electricity, mode: v as "INCLUDED" | "GUEST_PAYS" | "LIMITED" } : undefined })} />
      {rules.electricity?.mode === "LIMITED" ? <AppInput label="Included units per day" keyboardType="number-pad" value={String(rules.electricity.freeUnitsPerDay || "")} onChangeText={v => patch({ electricity: { ...rules.electricity!, freeUnitsPerDay: Number(v) } })} /> : null}
      {rules.electricity && rules.electricity.mode !== "INCLUDED" ? <AppInput label="Estimated daily electricity cost (TZS, optional)" value={String(rules.electricity.perDayTzs || "")} keyboardType="number-pad" onChangeText={v => patch({ electricity: { ...rules.electricity!, perDayTzs: Number(v) } })} /> : null}
    </> : null}
  </Section>;
}
