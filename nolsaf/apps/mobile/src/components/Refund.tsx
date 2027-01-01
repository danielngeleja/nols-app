import { Ban, BadgeCheck, Banknote, type LucideIcon, SearchCheck, Send, SendHorizontal, Undo2 } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

import { type CancelClaim, cancelDay, cancelMoment, cancelStage, cancelStatus, type RefundMoney, type RefundPart, tzs } from "../cancellations/words";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const FILL = { full: colors.primary, half: "#7cc4b3", none: "#b6c5c0" };
const STAIR = 54;

/** The refund as stairs going down to check-in. The one the guest stands on is lit. */
export function RefundStairs({ parts }: { parts: Array<Pick<RefundPart, "key" | "percent" | "now" | "past"> & { name: string; text: string }> }) {
  return (
    <View style={styles.stairs}>
      {parts.map(({ key, percent, now, past, name, text }) => (
        <View key={key} accessible accessibilityLabel={`${percent} percent comes back. ${name}. ${text}${now ? ". This is now" : ""}`} style={styles.part}>
          <View style={styles.well}>
            <AppText variant="titleSm" weight="extraBold" maxFontSizeMultiplier={1.2} style={past ? styles.past : { color: key === "none" ? colors.mutedText : colors.primary }}>{percent}%</AppText>
            <View style={[styles.stair, { height: 4 + (STAIR * percent) / 100, backgroundColor: past ? "#dfe8e5" : FILL[key] }]} />
          </View>
          <View style={[styles.floor, now && styles.floorNow]} />
          <AppText variant="label" weight="semiBold" tone={past ? "soft" : "default"}>{name}</AppText>
          <AppText variant="caption" tone="muted">{text}</AppText>
        </View>
      ))}
    </View>
  );
}

/** The dates of one stay. */
export function RefundClock({ parts }: { parts: RefundPart[] }) {
  return <RefundStairs parts={parts.map((part) => ({ ...part, name: part.now ? "Now" : part.past ? "Ended" : "Later", text: `${part.past ? "" : "until "}${cancelMoment(part.until).replace(", ", "\n")}` }))} />;
}

/** The policy, for a guest with nothing to cancel yet. */
export function RefundRule() {
  const rest = { now: false, past: false };
  return <RefundStairs parts={[
    { key: "full", percent: 100, name: "First 24 hours", text: "If check-in is 3 or more days away", ...rest },
    { key: "half", percent: 50, name: "After that", text: "Up to 4 days before, less charges", ...rest },
    { key: "none", percent: 0, name: "Last 4 days", text: "No refund", ...rest }
  ]} />;
}

/** What was paid, what the policy gives back, what is taken off, and what arrives. */
export function RefundSum({ money, sent }: { money: RefundMoney; sent?: boolean }) {
  const charges = ([["Handling", money.admin], ["Card fee", money.card], ["Transfer fee", money.bank ?? 0]] as const).filter(([, amount]) => amount > 0);
  const line = (name: string, amount: string) => <View key={name} style={styles.line}><AppText variant="label" tone="muted" style={styles.flex}>{name}</AppText><AppText variant="label" weight="semiBold">{amount}</AppText></View>;
  return (
    <View>
      {line("You paid", tzs(money.paid))}
      {money.percent < 100 ? line(`${money.percent}% comes back`, tzs(money.refund)) : null}
      {charges.map(([name, amount]) => line(name, `- ${tzs(amount)}`))}
      <View style={[styles.line, styles.total]}>
        <AppText variant="bodySmall" weight="bold" style={styles.flex}>{sent ? "You received" : "You get"}</AppText><AppText variant="titleSm" weight="extraBold" tone="primary">{tzs(money.back)}</AppText>
      </View>
      {money.transferFee ? <AppText variant="caption" tone="muted">Your bank or wallet may take its own transfer fee.</AppText> : null}
    </View>
  );
}

type Stop = { Icon: LucideIcon; name: string; day: string; state: "done" | "now" | "wait" | "later" };
/** Asked, checked, approved, sent, refunded: one line, filled as far as it has come. */
export function CancelRoad({ claim }: { claim: CancelClaim }) {
  const status = cancelStatus(claim.status), stage = cancelStage(claim.status), kept = status === "REJECTED" || status === "WITHDRAWN";
  const stops: Stop[] = kept
    ? [{ Icon: Send, name: "Asked", day: cancelDay(claim.createdAt), state: "done" }, { Icon: status === "REJECTED" ? Ban : Undo2, name: status === "REJECTED" ? "Not approved" : "Taken back", day: cancelDay(claim.updatedAt), state: "wait" }]
    : ([[Send, "Asked", claim.createdAt], [SearchCheck, "Checked", null], [BadgeCheck, "Approved", claim.approvedAt], [SendHorizontal, "Sent", claim.refundInitiatedAt], [Banknote, "Refunded", claim.refundedAt]] as const).map(([Icon, name, at], i) => ({
      Icon, name, day: i <= stage ? cancelDay(at) : "", state: i < stage || i === 0 || i === 2 && stage === 2 || stage === 4 ? "done" : i === stage ? (status === "NEED_INFO" ? "wait" : "now") : "later"
    }));
  return (
    <View style={styles.road}>
      {stops.map(({ Icon, name, day, state }, i) => (
        <View key={name} accessible accessibilityLabel={`${name}${day ? `, ${day}` : ""}${state === "now" ? ", happening now" : state === "wait" && !kept ? ", waiting for you" : state === "later" ? ", not yet" : ""}`} style={styles.stop}>
          {i ? <View style={styles.way}><View style={[styles.wire, state !== "later" && styles.wayDone]} /></View> : null}
          <View style={[styles.node, state === "done" && styles.nodeDone, state === "now" && styles.nodeNow, state === "wait" && styles.nodeWait]}>
            <Icon size={16} color={state === "done" ? colors.white : state === "wait" ? colors.warningText : state === "now" ? colors.primary : "#8fa9a0"} />
          </View>
          <AppText variant="caption" weight={state === "later" ? "regular" : "bold"} tone={state === "later" ? "soft" : "default"} numberOfLines={1} maxFontSizeMultiplier={1.1}>{name}</AppText>
          <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.1}>{state === "now" ? "Now" : state === "wait" && !kept ? "You" : day || " "}</AppText>
        </View>
      ))}
    </View>
  );
}

const NODE = 34;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  past: { color: "#9aaca6" },
  stairs: { flexDirection: "row" },
  part: { flex: 1, minWidth: 0, gap: 1, paddingRight: 6 },
  well: { height: STAIR + 32, justifyContent: "flex-end", marginRight: -6 },
  stair: { marginTop: 2, borderTopRightRadius: radius.sm },
  floor: { height: 3, marginRight: -6, marginBottom: 6, backgroundColor: "#cfe3dc" },
  floorNow: { backgroundColor: "#dba96a" },
  line: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 28 },
  total: { minHeight: 42, marginTop: 4, borderTopWidth: 1, borderColor: "#d3e4de" },
  road: { flexDirection: "row" },
  stop: { flex: 1, minWidth: 0, alignItems: "center" },
  way: { position: "absolute", top: NODE / 2 - 1, right: "50%", width: "100%", paddingHorizontal: NODE / 2 },
  wire: { height: 2, backgroundColor: "#d3e4de" },
  wayDone: { backgroundColor: colors.primary },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, marginBottom: 5, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#cfe0da", backgroundColor: colors.white },
  nodeDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  nodeNow: { borderColor: colors.primary, backgroundColor: "#dff2ec" },
  nodeWait: { borderColor: "#dba96a", backgroundColor: "#fff6e9" }
});
