import { AppButton, AppText, colors } from "@nolsaf/native-ui";
import { FileText, ShieldCheck } from "lucide-react-native";
import { Share, StyleSheet, View } from "react-native";
import { agreementBlocks } from "../agreementBlocks";
import { openOperatorWeb } from "../operatorWeb";
import { LinkedWorkspaceAction } from "./LinkedWorkspaceAction";
type Agreement = { contract: { title: string; content: string }; workflow: Record<string, unknown> };
const text = (value: unknown) => typeof value === "string" && value.trim() ? value : "Not recorded";
function date(value: unknown) { const d = typeof value === "string" ? new Date(value) : null; return d && Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d) : "Date not recorded"; }
export function OperatorAgreementBlocks({ agreement }: { agreement: Agreement }) {
  const { contract, workflow } = agreement;
  const blocks = agreementBlocks(contract.content);
  const status = workflow.status === "EXECUTED" ? "Signed by both parties" : workflow.status === "PENDING_AGENT_SIGNATURE" ? "Awaiting your signature" : workflow.status === "PENDING_NOLSAF_SIGNATURE" ? "Awaiting NoLSAF signature" : text(workflow.status);
  return <View style={{ gap: 8 }}>
    <View style={styles.summary}><View style={styles.heading}><ShieldCheck size={22} color="#92D7BD" /><AppText variant="caption" style={{ color: "#BCDACF" }}>PARTNERSHIP AGREEMENT</AppText></View><AppText variant="titleSm" weight="bold" style={{ color: "#FFFFFF" }}>{contract.title}</AppText><AppText variant="bodySmall" style={{ color: "#BCDACF" }}>{status}</AppText><View style={styles.reference}><AppText variant="caption" style={{ color: "#BCDACF" }}>Reference · {text(workflow.contractId)}</AppText><AppText variant="caption" style={{ color: "#BCDACF" }}>Version · {text(workflow.version)}</AppText></View></View>
    <View style={styles.signatures}>{[{ title: "NoLSAF", name: workflow.nolsafSignatoryName, signedAt: workflow.nolsafSignedAt }, { title: "Operator", name: workflow.agentSignerName, signedAt: workflow.agentSignedAt }].map((party, index) => <View key={party.title} style={[styles.signature, index > 0 && styles.signatureDivider]}><AppText variant="caption" weight="bold" tone="primary">{party.title}</AppText><AppText variant="bodySmall" weight="semiBold">{text(party.name)}</AppText><AppText variant="caption" tone="muted">{date(party.signedAt)}</AppText></View>)}</View>
    <LinkedWorkspaceAction title={workflow.status === "PENDING_AGENT_SIGNATURE" ? "Review & sign agreement" : "Agreement workspace"} description="Signature actions and the official agreement record" icon={<FileText size={18} color={colors.primary} />} onPress={() => void openOperatorWeb("agreement")} />
    <View style={styles.clauses}>{blocks.map((block, index) => <View key={index} style={[styles.block, index === blocks.length - 1 && { borderBottomWidth: 0 }]}>{block.title ? <View style={styles.blockHeading}><View style={styles.marker} /><AppText variant="bodySmall" weight="bold" style={{ flex: 1 }}>{block.title.replace(/\*\*/g, "")}</AppText></View> : null}{block.paragraphs.map((paragraph, p) => <AppText key={p} variant="bodySmall" selectable style={styles.paragraph}>{paragraph.replace(/\*\*/g, "")}</AppText>)}</View>)}</View>
    <AppButton title="Share agreement" variant="secondary" onPress={() => void Share.share({ message: `${contract.title}\n\n${contract.content}` }).catch(() => {})} />
  </View>;
}
const styles = StyleSheet.create({
  summary: { backgroundColor: "#0A3027", borderRadius: 6, padding: 13, gap: 7 },
  heading: { flexDirection: "row", alignItems: "center", gap: 7 },
  reference: { paddingTop: 7, gap: 3, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#52766A" },
  signatures: { flexDirection: "row", borderWidth: 1, borderColor: "#DBE6E0", borderRadius: 5, backgroundColor: "#F7FAF8" },
  signature: { flex: 1, minWidth: 0, padding: 10, gap: 4 },
  signatureDivider: { borderLeftWidth: 1, borderLeftColor: "#DBE6E0" },
  clauses: { borderWidth: 1, borderColor: "#DEE7E1", borderRadius: 5, backgroundColor: "#FFFFFF" },
  block: { paddingHorizontal: 11, paddingVertical: 10, gap: 7, borderBottomWidth: 1, borderBottomColor: "#DEE7E1" },
  blockHeading: { flexDirection: "row", alignItems: "center", gap: 7, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E5EBE4" },
  marker: { width: 2, height: 16, borderRadius: 1, backgroundColor: "#137C66" },
  paragraph: { fontSize: 13, lineHeight: 20, color: "#304B42", textAlign: "justify" },
});
