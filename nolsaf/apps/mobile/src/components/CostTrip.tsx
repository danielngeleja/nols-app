import { ArrowDown, ArrowUp, BedDouble, Car, Check, ChevronDown, CircleDollarSign, Landmark, type LucideIcon, Minus, Pencil, Plus, ReceiptText, Sparkles, X } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { NolScopeActivity, NolScopeEstimateResult } from "../nolscope/api";
import { activityPrice, type CostKey, costRows, many, perPerson, usd } from "../nolscope/trip";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const NODE = 38;
type StopProps = { Icon: LucideIcon; title: string; /** What was chosen, once the stop is done. */ says?: string; state: "done" | "open" | "later"; last?: boolean; /** Opens a finished stop again. */ onOpen?: () => void; end?: ReactNode; children?: ReactNode };

/** One stop of the trip on the line that runs down the page. A finished stop closes to one line and can be opened again. */
export function CostStop({ Icon, title, says, state, last, onOpen, end, children }: StopProps) {
  const open = state === "open", done = state === "done";
  return (
    <View style={styles.stop}>
      <View style={styles.rail}>
        {last ? null : <View style={[styles.wire, done && styles.wireDone]} />}
        <View style={[styles.node, done && styles.nodeDone, open && styles.nodeOpen]}>
          {done ? <Check color={colors.white} size={18} strokeWidth={3} /> : <Icon color={open ? colors.primary : "#8fa9a0"} size={18} />}
        </View>
      </View>
      <View style={[styles.body, !last && styles.space]}>
        <Pressable accessibilityRole="button" accessibilityLabel={done ? `${title}, ${says}. Change it` : title} accessibilityState={{ expanded: open, disabled: !onOpen }} disabled={!onOpen} onPress={onOpen} style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
          <View style={styles.flex}>
            <AppText variant={open ? "titleSm" : "bodySmall"} weight="bold" tone={state === "later" ? "soft" : "default"}>{title}</AppText>
            {done && says ? <AppText variant="label" tone="muted" numberOfLines={2}>{says}</AppText> : null}
          </View>
          {done && onOpen ? <Pencil color={colors.primary} size={16} /> : open ? end : null}
        </Pressable>
        {open ? children : null}
      </View>
    </View>
  );
}

/** Less, how many, more. */
export function Count({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit?: string; onChange: (next: number) => void }) {
  const key = (Icon: LucideIcon, name: string, next: number, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name} ${label}`} accessibilityState={{ disabled: off }} disabled={off} hitSlop={4} onPress={() => onChange(next)} style={({ pressed }) => [styles.countKey, pressed && styles.pressed]}><Icon color={off ? "#b6c9c2" : colors.primary} size={17} strokeWidth={2.5} /></Pressable>
  );
  return (
    <View style={styles.count}>
      {key(Minus, "Fewer", value - 1, value <= min)}
      <AppText variant="bodySmall" weight="bold" accessibilityLabel={`${value} ${label}`} style={[styles.countValue, Boolean(unit) && styles.countWide]}>{unit ? many(value, unit) : value}</AppText>
      {key(Plus, "More", value + 1, value >= max)}
    </View>
  );
}

/** A place on the route: when, how long, and its turn in the trip. */
export function PlaceRow({ name, when, days, at, of, onDays, onMove, onRemove }: { name: string; when: string; days: number; at: number; of: number; onDays: (days: number) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const move = (Icon: LucideIcon, word: string, by: -1 | 1, off: boolean) => <Pressable accessibilityRole="button" accessibilityLabel={`Visit ${name} ${word}`} disabled={off} hitSlop={4} onPress={() => onMove(by)} style={styles.small}><Icon color={off ? "#c4d1cc" : colors.primary} size={18} /></Pressable>;
  return (
    <View style={[styles.place, at > 0 && styles.ruled]}>
      <View style={styles.placeTop}>
        <View style={styles.number}><AppText variant="label" weight="extraBold" tone="inverse" maxFontSizeMultiplier={1.1}>{at + 1}</AppText></View>
        <View style={styles.flex}><AppText variant="bodySmall" weight="bold" numberOfLines={2}>{name}</AppText><AppText variant="label" tone="muted">{when}</AppText></View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} hitSlop={6} onPress={onRemove} style={styles.small}><X color={colors.mutedText} size={18} /></Pressable>
      </View>
      <View style={styles.placeEnd}>
        {of > 1 ? <View style={styles.moves}>{move(ArrowUp, "earlier", -1, at === 0)}{move(ArrowDown, "later", 1, at === of - 1)}</View> : <View />}
        <Count label={`days in ${name}`} value={days} min={1} max={30} unit="day" onChange={onDays} />
      </View>
    </View>
  );
}

const FEW = 5;
/** What can be done at one place. The chosen ones stay in sight when the list is short. */
export function PlaceActivities({ name, when, activities, adults, chosen, full, onToggle }: { name: string; when: string; activities: NolScopeActivity[]; adults: number; chosen: string[]; /** No more can be added. */ full: boolean; onToggle: (code: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? activities : activities.filter((one, i) => i < FEW || chosen.includes(one.code));
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}><AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.flex}>{name}</AppText><AppText variant="label" tone="muted">{when}</AppText></View>
      {shown.map((activity) => {
        const on = chosen.includes(activity.code), price = activityPrice(activity, adults), off = full && !on;
        return (
          <Pressable key={activity.code} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: off }} disabled={off} onPress={() => onToggle(activity.code)} style={({ pressed }) => [styles.activity, styles.ruled, on && styles.on, off && styles.dim, pressed && styles.pressed]}>
            <View style={[styles.box, on && styles.boxOn]}>{on ? <Check color={colors.white} size={14} strokeWidth={3} /> : null}</View>
            <View style={styles.flex}>
              <AppText variant="label" weight="semiBold">{activity.name}</AppText>
              {price > 0 && (!perPerson(activity) || adults > 1) ? <AppText variant="caption" tone="muted">{perPerson(activity) ? `${usd(activity.basePrice)} each` : activity.priceUnit === "per-vehicle" ? "For the vehicle" : "For the group"}</AppText> : null}
            </View>
            <AppText variant="label" weight="bold" tone={on ? "primary" : "default"}>{price > 0 ? usd(price) : "No price yet"}</AppText>
          </Pressable>
        );
      })}
      {activities.length === 0 ? <View style={[styles.activity, styles.ruled]}><AppText variant="label" tone="muted">Nothing is listed here yet</AppText></View> : null}
      {activities.length > shown.length || all && activities.length > FEW ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(!all)} style={({ pressed }) => [styles.more, styles.ruled, pressed && styles.pressed]}><AppText variant="label" weight="bold" tone="primary">{all ? "Show fewer" : `${activities.length - shown.length} more`}</AppText><ChevronDown color={colors.primary} size={16} style={all && styles.flip} /></Pressable>
      ) : null}
    </View>
  );
}

/** Each part of the money has its own colour, in the bar and in the list. */
const PART: Record<CostKey, { Icon: LucideIcon; color: string }> = {
  accommodation: { Icon: BedDouble, color: "#02665e" }, parks: { Icon: Landmark, color: "#7a9a3b" }, activities: { Icon: Sparkles, color: "#dd9c55" }, transport: { Icon: Car, color: "#2b7389" }, other: { Icon: ReceiptText, color: "#8c9a96" }
};

/** What the trip costs, and where every dollar goes. */
export function CostResult({ result, missing, fresh }: { result: NolScopeEstimateResult; /** Legs without a recorded fare. */ missing: string[]; fresh: string }) {
  const [open, setOpen] = useState(false);
  const { rows, small } = costRows(result), sure = Math.round((result.confidence ?? 0) * 100);
  return (
    <View style={styles.card}>
      <View style={styles.sum}>
        <AppText variant="label" weight="semiBold" tone="muted">Your trip costs about</AppText>
        <AppText variant="headline" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit style={styles.big}>{usd(result.totalAvg)}</AppText>
        <AppText variant="label" tone="muted">Between {usd(result.totalMin)} and {usd(result.totalMax)}</AppText>
      </View>
      <View style={[styles.facts, styles.ruled]}>
        {[[many(result.totalDays, "day"), "long"], [many(result.travelers.total, "person", "people"), "in all"], [usd(result.perAdultAvg), "each adult"]].map(([big, about], i) => (
          <View key={about} style={[styles.fact, i > 0 && styles.factLine]}><AppText variant="bodySmall" weight="bold" numberOfLines={1} adjustsFontSizeToFit>{big}</AppText><AppText variant="caption" tone="muted">{about}</AppText></View>
        ))}
      </View>
      <View style={[styles.parts, styles.ruled]}>
        <View accessible={false} style={styles.bar}>{rows.map(({ key, amount }) => <View key={key} style={{ flex: amount, backgroundColor: PART[key].color }} />)}</View>
        {rows.map(({ key, name, amount, share }) => {
          const { Icon, color } = PART[key], other = key === "other";
          return (
            <View key={key}>
              <Pressable disabled={!other} accessibilityRole={other ? "button" : undefined} accessibilityState={other ? { expanded: open } : undefined} accessibilityLabel={`${name}, ${usd(amount)}, ${share} percent`} onPress={() => setOpen(!open)} style={styles.part}>
                <View style={[styles.partMark, { backgroundColor: color }]}><Icon color={colors.white} size={16} /></View>
                <AppText variant="label" weight="semiBold" style={styles.flex}>{name}</AppText>
                {other ? <ChevronDown color={colors.primary} size={16} style={open && styles.flip} /> : null}
                <AppText variant="label" tone="muted" style={styles.share}>{share}%</AppText>
                <AppText variant="bodySmall" weight="bold" style={styles.amount}>{usd(amount)}</AppText>
              </Pressable>
              {other && open ? small.map((one) => <View key={one.name} style={styles.little}><AppText variant="label" tone="muted" style={styles.flex}>{one.name}</AppText><AppText variant="label">{usd(one.amount)}</AppText></View>) : null}
            </View>
          );
        })}
      </View>
      {missing.length ? <View style={[styles.gone, styles.ruled]}><CircleDollarSign color={colors.warningText} size={17} style={styles.goneMark} /><AppText variant="label" style={[styles.flex, styles.goneText]}>No fare is known for {missing.join(", ")}, so it is not in this cost.</AppText></View> : null}
      {sure || fresh ? (
        <View style={[styles.sure, styles.ruled]}>
          {sure ? <View style={styles.sureLine}><AppText variant="label" weight="semiBold" style={styles.flex}>How sure we are</AppText><AppText variant="label" weight="bold" tone="primary">{sure}%</AppText></View> : null}
          {sure ? <View style={styles.meter}><View style={[styles.meterOn, { width: `${Math.min(100, sure)}%` }]} /></View> : null}
          {fresh ? <AppText variant="caption" tone="muted">Prices checked {fresh}</AppText> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  dim: { opacity: 0.45 },
  flip: { transform: [{ rotate: "180deg" }] },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  stop: { flexDirection: "row", gap: spacing[3] },
  rail: { width: NODE },
  wire: { position: "absolute", left: NODE / 2 - 1, top: NODE, bottom: 0, width: 2, backgroundColor: "#cfe0da" },
  wireDone: { backgroundColor: colors.primary },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#cfe0da", backgroundColor: colors.white },
  nodeDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  nodeOpen: { borderColor: colors.primary, backgroundColor: "#dff2ec" },
  body: { flex: 1, minWidth: 0, gap: spacing[3] },
  space: { paddingBottom: spacing[5] },
  head: { minHeight: NODE, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  cardHead: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], backgroundColor: "#eef8f5" },
  count: { flexDirection: "row", alignItems: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  countKey: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  countValue: { minWidth: 24, textAlign: "center" },
  countWide: { minWidth: 56 },
  place: { gap: 6, padding: spacing[3] },
  placeTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  number: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  small: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  placeEnd: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 30 },
  moves: { flexDirection: "row" },
  activity: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[3], paddingVertical: 8 },
  on: { backgroundColor: "#f1faf7" },
  box: { width: 22, height: 22, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#9ab7ac" },
  boxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  more: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  sum: { padding: spacing[4] },
  big: { fontSize: 38, lineHeight: 46 },
  facts: { flexDirection: "row", paddingVertical: spacing[3] },
  fact: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 4 },
  factLine: { borderLeftWidth: 1, borderColor: "#dfebe7" },
  parts: { paddingHorizontal: spacing[4], paddingTop: spacing[4], paddingBottom: spacing[2] },
  bar: { height: 14, flexDirection: "row", gap: 2, borderRadius: 7, overflow: "hidden", marginBottom: spacing[2] },
  part: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10 },
  partMark: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  share: { width: 38, textAlign: "right" },
  amount: { minWidth: 62, textAlign: "right" },
  little: { flexDirection: "row", paddingLeft: 40, paddingBottom: 7 },
  gone: { flexDirection: "row", gap: 9, paddingHorizontal: spacing[4], paddingVertical: spacing[3], backgroundColor: "#fff6e9" },
  goneMark: { marginTop: 2 },
  goneText: { color: colors.warningText },
  sure: { gap: 7, paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  sureLine: { flexDirection: "row" },
  meter: { height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: "#dfebe7" },
  meterOn: { height: 6, borderRadius: 3, backgroundColor: colors.primary }
});
