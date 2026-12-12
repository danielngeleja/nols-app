import { OperatorSupport } from "./OperatorSupport";
import { OperatorPushSettings } from "./OperatorPushSettings";
import type { useOperatorPush } from "../useOperatorPush";
import { OperatorCompanyContact } from "./OperatorCompanyContact";
import { OperatorCompanyOverview } from "./OperatorCompanyOverview";
import { OperatorPartnershipOverview } from "./OperatorPartnershipOverview";
import { OperatorFleetOverview } from "./OperatorFleetOverview";
import { OperatorServicesOverview } from "./OperatorServicesOverview";
import { OperatorPhotoTour } from "./OperatorPhotoTour";
import { LinkedWorkspaceAction } from "./LinkedWorkspaceAction";
import { OperatorAgreementBlocks } from "./OperatorAgreementBlocks";
import { openOperatorWeb } from "../operatorWeb";
import { AppButton, AppText, apiRequest, colors, getErrorMessage } from "@nolsaf/native-ui";
import { Award, Building2, CarFront, ChevronDown, ChevronRight, FileText, Globe, Images, Mail, Phone, Route, ShieldCheck, Users } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useAuth } from "../auth";
import type { OperatorProfile } from "../operatorHome";
import { OwnerContactEditor } from "./OwnerContactEditor";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
const records = (value: unknown) => Array.isArray(value) ? value.map(record) : [];
function valueText(value: unknown): string { return typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "boolean" ? value ? "Yes" : "No" : Array.isArray(value) ? value.filter(v => typeof v === "string").join(" · ") || "Not provided" : "Not provided"; }
function dateText(value: unknown) { const date = typeof value === "string" ? new Date(value) : null; return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(date) : "Not recorded"; }
const url = (value: unknown) => typeof value === "string" && /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
type Contract = { contract: { title: string; content: string }; workflow: RecordValue; signerName?: string; keyTerms?: RecordValue };

export function OperatorAccountPanel({ profile, loading, onReload, onSecurity, push, onCases }: { onCases?: () => void; push?: ReturnType<typeof useOperatorPush>; profile: OperatorProfile | null; loading: boolean; onReload: () => void; onSecurity: () => void }) {
  const { token, user, refreshProfile, signOut } = useAuth();
  const p = record(profile?.operatorProfile), account = { ...record(profile?.user), ...user };
  const [supportOpen,setSupportOpen] = useState(false);
  const [contact, setContact] = useState<"email" | "phone" | null>(null);
  const [contract, setContract] = useState<Contract | null>(null), [contractBusy, setContractBusy] = useState(false), [contractError, setContractError] = useState<string | null>(null);
  const revision = useRef(0);
  useEffect(() => { setContract(null); setContractError(null); setContractBusy(false); setContact(null); return () => { ++revision.current; }; }, [token]);
  async function loadContract() {
    if (!token || contractBusy || contract) return;
    const current = ++revision.current; setContractBusy(true); setContractError(null);
    try { const result = await apiRequest<{ ok: boolean } & Contract>("/api/agent/contract", { token }); if (result?.ok !== true || typeof result.contract?.content !== "string" || !result.contract.content.trim()) throw new Error("The agreement could not be loaded."); if (current === revision.current) setContract(result); }
    catch (failure) { if (current === revision.current) setContractError(getErrorMessage(failure, "Could not load your agreement.")); }
    finally { if (current === revision.current) setContractBusy(false); }
  }
  const photos = [...new Set([...(Array.isArray(p.gallery) ? p.gallery : []), ...Object.entries(record(p.classifiedPhotos)).filter(([key]) => key !== "proof").flatMap(([, values]) => Array.isArray(values) ? values : [])].map(url).filter((v): v is string => Boolean(v)))];
  const proofs = Object.entries(record(p.documentProofs));
  const logo = url(p.companyLogoUrl) || url(account.avatarUrl);
  const displayName = valueText(account.fullName || account.name);
  return <View style={styles.stack}>
    <OperatorSupport visible={supportOpen} onClose={() => setSupportOpen(false)} onCases={onCases} />
    <Modal visible={contact != null} animationType="slide" onRequestClose={() => setContact(null)}><ScrollView contentContainerStyle={{ padding: 24, paddingTop: 55, gap: 18 }}><AppButton title="Back to account" variant="ghost" onPress={() => setContact(null)} />{contact && token ? <OwnerContactEditor key={contact} token={token} field={contact} current={typeof account[contact] === "string" ? String(account[contact]) : ""} verify={!Boolean(contact === "email" ? account.emailVerifiedAt : account.phoneVerifiedAt)} onDone={async () => { setContact(null); await refreshProfile(); onReload(); }} /> : null}</ScrollView></Modal>
    <View style={styles.identity}><View style={styles.avatar}>{logo ? <Image source={{ uri: logo }} style={styles.logo} resizeMode="cover" /> : <Building2 size={27} color="#046A5D" />}</View><View style={styles.flex}><AppText variant="titleSm" weight="bold">{displayName}</AppText><AppText variant="bodySmall" tone="muted">{typeof p.companyName === "string" && p.companyName.trim() ? p.companyName : "Tour operator"}</AppText><AppText variant="caption" tone="primary">{[profile?.status, profile?.level].filter(Boolean).join(" · ") || "Account status unavailable"}</AppText></View></View>
    <View style={styles.stack}><LinkedWorkspaceAction title="Verification documents" description="Upload documents and follow verification progress" icon={<FileText size={18} color={colors.primary} />} onPress={() => void openOperatorWeb("documents")} /></View>
    {!profile ? <View style={styles.card}><AppText variant="bodySmall" tone="muted">{loading ? "Loading your operator details..." : "Operator details could not load."}</AppText>{loading ? <ActivityIndicator color={colors.primary} /> : <AppButton title="Retry account details" variant="secondary" onPress={onReload} />}</View> : null}
    <Section title="Contact & verification" icon={<ShieldCheck size={18} color={colors.primary} />}>
      {(["email", "phone"] as const).map(field => { const verified = Boolean(field === "email" ? account.emailVerifiedAt : account.phoneVerifiedAt); const Icon = field === "email" ? Mail : Phone; return <Pressable key={field} accessibilityRole="button" onPress={() => setContact(field)} style={styles.contact}><Icon size={17} color={colors.primary} /><View style={styles.flex}><AppText variant="caption" tone="muted">{field === "email" ? "Email address" : "Phone number"}</AppText><AppText variant="bodySmall" weight="semiBold">{valueText(account[field])}</AppText><AppText variant="caption" tone={verified ? "primary" : "muted"}>{verified ? "Verified" : "Not verified"}</AppText></View><ChevronRight size={17} color="#81958E" /></Pressable>; })}
    </Section>
    {profile ? <>
      <Section title="Business profile" icon={<Building2 size={18} color={colors.primary} />} flush><OperatorCompanyOverview key={`company:${String(account.id || "operator")}`} embedded profile={p} /></Section>
      <Section title="Company contact person" icon={<Users size={18} color={colors.primary} />} flush><OperatorCompanyContact key={`company-contact:${String(account.id || "operator")}`} embedded profile={p} /></Section>
      <Section title="Services & operating areas" icon={<Globe size={18} color={colors.primary} />} flush><OperatorServicesOverview key={`services:${String(account.id || "operator")}`} embedded profile={p} /></Section>
      <Section title="Fleet & capacity" icon={<CarFront size={18} color={colors.primary} />} flush><OperatorFleetOverview key={`fleet:${String(account.id || "operator")}`} embedded profile={p} /></Section>
      <Section title="Company photos" icon={<Images size={18} color={colors.primary} />}><OperatorPhotoTour key={`photos:${String(account.id || "operator")}`} images={photos} title={typeof p.companyName === "string" && p.companyName.trim() ? p.companyName : "Company photos"} /></Section>
      <Section title="Documents & verification" icon={<FileText size={18} color={colors.primary} />}>{proofs.length ? proofs.map(([key, raw]) => { const proof = record(raw); const link = url(proof.url); const label = ({ brela: "Business registration", tin: "Tax certificate", license: "Tourism licence", business: "Business licence", nationalId: "Identity document" } as Record<string, string>)[key] || key; return <View key={key} style={styles.subcard}><AppText variant="bodySmall" weight="semiBold">{label}</AppText><Field label="Status" value={proof.status} /><Field label="Uploaded" value={dateText(proof.uploadedAt)} />{proof.expiresOn || proof.expiresAt ? <Field label="Expires" value={dateText(proof.expiresOn || proof.expiresAt)} /> : null}{link ? <Pressable accessibilityRole="button" onPress={() => void Share.share({ message: `${label}\n${link}` }).catch(() => {})}><AppText variant="caption" weight="semiBold" tone="primary">Share document link</AppText></Pressable> : null}</View>; }) : <AppText variant="caption" tone="muted">No verification documents are available.</AppText>}<Field label="Profile review" value={p.reviewStatus} />{p.reviewReason ? <Field label="Review feedback" value={p.reviewReason} /> : null}</Section>
      <Section title="Partnership & performance" icon={<Award size={18} color={colors.primary} />} flush><OperatorPartnershipOverview key={`partnership:${String(account.id || "operator")}`} embedded profile={profile} onReload={onReload} /></Section>
      <Section title="Partnership agreement" icon={<FileText size={18} color={colors.primary} />} onOpen={() => void loadContract()}>{contractBusy ? <ActivityIndicator color={colors.primary} /> : contract ? <OperatorAgreementBlocks agreement={contract} /> : <><AppText variant="caption" tone="muted">{contractError || "Load your saved agreement and signature status."}</AppText><AppButton title="Load agreement" variant="secondary" onPress={() => void loadContract()} /></>}</Section>
    </> : null}
    <Pressable accessibilityRole="button" style={styles.security} onPress={onSecurity}><ShieldCheck size={20} color={colors.primary} /><View style={styles.flex}><AppText variant="bodySmall" weight="bold">Security & account control</AppText><AppText variant="caption" tone="muted">Password, 2FA, app lock, devices and account closure</AppText></View><ChevronRight size={17} color="#81958E" /></Pressable>
    {push ? <Section title="Device notifications" icon={<ShieldCheck size={18} color={colors.primary} />}><OperatorPushSettings push={push} /></Section> : null}
    <AppButton title="Help & support" variant="secondary" onPress={() => setSupportOpen(true)} />
    <AppButton title="Sign out" variant="danger" onPress={() => Alert.alert("Sign out?", "Are you sure you want to sign out?", [{ text: "Cancel", style: "cancel" }, { text: "Sign out", style: "destructive", onPress: () => { void signOut(); } }])} />
  </View>;
}
function Section({ title, icon, children, flush = false, onOpen }: { title: string; icon: ReactNode; children: ReactNode; flush?: boolean; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.section}>
    <View style={styles.sectionHead}>
      <View style={styles.sectionIcon}>{icon}</View>
      <AppText variant="bodySmall" weight="bold" style={styles.flex}>{title}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`${open ? "Collapse" : "Expand"} ${title}`} accessibilityState={{ expanded: open }} onPress={() => { setOpen(!open); if (!open) onOpen?.(); }} style={styles.chevron}>
        <ChevronDown size={18} color="#59766B" style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }} />
      </Pressable>
    </View>
    {open ? <View style={[styles.body, flush ? { padding: 0 } : { padding: 14 }]}>{children}</View> : null}
  </View>;
}
function Fields({ source, fields }: { source: RecordValue; fields: [string, string][] }) { return <>{fields.map(([key, label]) => <Field key={key} label={label} value={source[key]} />)}</>; }
function Field({ label, value }: { label: string; value: unknown }) { return <View style={styles.field}><AppText variant="caption" tone="muted">{label}</AppText><AppText variant="bodySmall" selectable style={{ lineHeight: 21 }}>{valueText(value)}</AppText></View>; }
const styles = StyleSheet.create({ stack: { gap: 12 }, identity: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 10, backgroundColor: "#EAF3EF", borderWidth: 1, borderColor: "#DCE7E2" }, avatar: { width: 62, height: 62, borderRadius: 10, overflow: "hidden", backgroundColor: "#D8EAE3", alignItems: "center", justifyContent: "center" }, logo: { width: 62, height: 62 }, flex: { flex: 1, minWidth: 0, gap: 4 }, card: { borderRadius: 10, borderWidth: 1, borderColor: "#DFE7E2", backgroundColor: "#FFFFFF", padding: 14, gap: 12 }, section: { borderRadius: 8, borderWidth: 1, borderColor: "#DFE7E2", backgroundColor: "#FFFFFF", overflow: "hidden" }, sectionIcon: { width: 32, height: 32, borderRadius: 6, backgroundColor: "#EDF4F0", alignItems: "center", justifyContent: "center" }, chevron: { width: 44, height: 48, alignItems: "center", justifyContent: "center" }, sectionHead: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, paddingRight: 4, minHeight: 60 }, body: { gap: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E1E9E5" }, field: { gap: 2, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#EDF1EE" }, contact: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }, subcard: { padding: 12, gap: 9, borderWidth: 1, borderColor: "#E3EBE6", borderRadius: 8 }, security: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderWidth: 1, borderColor: "#DFE7E2", borderRadius: 10, backgroundColor: "#FFFFFF" } });
