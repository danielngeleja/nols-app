import { Minus, PencilLine, Plus, Undo2, type LucideIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { entryWord, type EventOffer, missingFor, mostRunners, NOBODY, type Runner } from "../../events/eventEntry";
import { money } from "../../events/eventWords";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { RunnerFields, RunnerLine } from "./RunnerParts";

type Props = {
  offer: EventOffer; runners: Runner[];
  /** The person checking in, offered as the first runner. */
  first: Pick<Runner, "name" | "phone">;
  /** The guest tried to go on, so what is missing is shown. */
  checked: boolean; onChange: (runners: Runner[]) => void;
};

/** Who of the guests runs. One person is one stop on the line, and each gets their own ticket. */
export function EventRunners({ offer, runners, first, checked, onChange }: Props) {
  const most = mostRunners(offer), count = runners.length;
  const [open, setOpen] = useState(0);
  useEffect(() => { if (open >= count) setOpen(Math.max(0, count - 1)); }, [count, open]);
  // What stopped the guest is the runner on show.
  useEffect(() => {
    const at = checked ? runners.findIndex((r) => missingFor(r)) : -1;
    if (at >= 0) setOpen(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked]);
  const add = () => { onChange([...runners, { ...NOBODY, ...(count ? {} : first) }]); setOpen(count); };
  const edit = (change: Partial<Runner>) => onChange(runners.map((r, n) => (n === open ? { ...r, ...change } : r)));
  // The year is said only when it is not the year of the event.
  const year = offer.dates.match(/\d{4}$/)?.[0];
  const sameYear = (day: string) => (year && day.endsWith(` ${year}`) ? day.slice(0, -5) : day);
  const now = runners[open], missing = now && checked ? missingFor(now) : null;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <AppText accessibilityRole="header" variant="titleSm" weight="extraBold">Who is running?</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{offer.title}</AppText>
          <View style={styles.sum}>
            {offer.soldOut ? <AppText variant="label" tone="muted">Stay and support the runners</AppText> : <>
              <AppText variant="bodySmall" weight="bold" tone="primary">{money((count || 1) * offer.fee)}</AppText>
              <AppText variant="label" tone="muted">{count ? entryWord(count) : "each"}</AppText>
              {offer.left != null ? <AppText variant="label" weight="bold" style={styles.few}>{offer.left} left</AppText> : null}
            </>}
          </View>
        </View>
        {offer.soldOut ? <AppText variant="label" weight="bold" style={styles.gone}>Sold out</AppText> : (
          <View style={styles.counter}>
            <Step Icon={Minus} label="One runner less" off={!count} onPress={() => onChange(runners.slice(0, -1))} />
            <AppText accessibilityLiveRegion="polite" accessibilityLabel={`${count} running`} variant="titleSm" weight="extraBold" style={styles.count}>{count}</AppText>
            <Step Icon={Plus} label="One runner more" off={count >= most} onPress={add} />
          </View>
        )}
      </View>

      {now ? <>
        {/* One runner needs no line to choose from. */}
        {count > 1 ? <RunnerLine people={runners.map((r) => ({ name: r.name, state: !missingFor(r) ? "ready" : checked ? "late" : "open" }))} open={open} onOpen={setOpen} /> : null}
        <RunnerFields key={open} runner={now} shirts={offer.shirts} missing={missing} onChange={edit} />
        <View style={styles.until}>
          <Until Icon={Undo2} what="Money back" day={sameYear(offer.refundWords)} />
          <View style={styles.split} />
          <Until Icon={PencilLine} what="New name" day={sameYear(offer.nameWords)} />
        </View>
      </> : null}
    </View>
  );
}

/** The last day something can still be done. */
const Until = ({ Icon, what, day }: { Icon: LucideIcon; what: string; day: string }) => (
  <View accessible style={styles.untilOne}><Icon color={colors.primary} size={16} /><View style={styles.flex}><AppText variant="caption" weight="bold" numberOfLines={1}>{what}</AppText><AppText variant="caption" tone="muted" numberOfLines={2}>until {day}</AppText></View></View>
);

const Step = ({ Icon, label, off, onPress }: { Icon: typeof Plus; label: string; off: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} hitSlop={5} onPress={onPress} style={[styles.step, off && styles.stepOff]}><Icon color={off ? colors.softText : colors.primary} size={17} strokeWidth={2.4} /></Pressable>
);

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { gap: spacing[4], overflow: "hidden", padding: spacing[4], borderRadius: radius.lg, borderWidth: 1, borderColor: "#8cc4b5", backgroundColor: colors.white },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  gone: { color: "#8a4526" },
  counter: { flexDirection: "row", alignItems: "center" },
  count: { minWidth: 32, textAlign: "center" },
  step: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.primary },
  stepOff: { borderColor: colors.border },
  sum: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 6, marginTop: 2 },
  until: { flexDirection: "row", gap: spacing[3], marginHorizontal: -spacing[4], marginBottom: -spacing[4], paddingHorizontal: spacing[4], paddingVertical: 11, backgroundColor: colors.brand[50] },
  untilOne: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 7 },
  split: { width: 1, backgroundColor: "#bcdcd4" },
  few: { color: "#8a4526" }
});
