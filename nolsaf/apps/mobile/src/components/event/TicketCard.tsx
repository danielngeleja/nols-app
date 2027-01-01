import { BedDouble, Check, Flag, IdCard, type LucideIcon, PencilLine, Shirt, Undo2 } from "lucide-react-native";
import { Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { kindOf, landOf, money, todayEat, toGo } from "../../events/eventWords";
import { roadStop, spoken, ticketEnd, type TicketsPage } from "../../events/tickets";
import { colors, radius, shadows, spacing } from "../../theme";
import { AppText } from "../AppText";
import { RunnerLine } from "./RunnerParts";
import { SponsorMark } from "./SponsorMark";
import { TicketScene } from "./TicketScene";

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
type Props = { page: TicketsPage; open: number; onOpen: (n: number) => void; /** Left out when nothing may be changed now. */ onChangeRunner?: () => void; onGiveBack?: () => void };

/** One ticket on show: the road to the start, and what the race desk scans. The printed one on the website looks the same. */
export function TicketCard({ page, open, onOpen, onChangeRunner, onGiveBack }: Props) {
  const { event, stay, tickets } = page, now = tickets[Math.min(open, tickets.length - 1)], today = todayEat(), given = Boolean(now && now.state !== "VALID"), off = given || Boolean(event.calledOff);
  const stop = roadStop(today, todayEat(Date.parse(stay.checkIn)), event.startsOn, event.endsOn), land = landOf(stay.area, kindOf(event.title)).land;
  const start = event.startsOn ? { startsOn: event.startsOn, endsOn: event.endsOn ?? null } : null;
  const under = event.calledOff ? "Called off" : given ? event.dates : stop === 3 ? "It is over" : (start && toGo(start, today)) ?? event.dates;
  const stops: Array<[LucideIcon, string, string, boolean]> = [
    [BedDouble, "Hotel", stay.cancelled ? "Cancelled" : day(stay.checkIn), stay.cancelled],
    [IdCard, "Race desk", "Get your number", false],
    [Flag, "Start", start ? day(start.startsOn) : event.dates, false]
  ];
  const makers = (page.backers ?? []).slice(0, 4), good = now?.state === "VALID" && !event.calledOff, end = now && !good ? ticketEnd(now, money(page.fee)) : null;
  return (
    <View style={styles.ticket}>
      <View style={styles.scene}>
        <TicketScene land={land} stop={stop} off={off} />
        <View style={styles.top}>
          <View style={styles.flex}>
            <AppText accessibilityRole="header" variant="titleSm" weight="extraBold" numberOfLines={2} maxFontSizeMultiplier={1.1} style={styles.white}>{event.title}</AppText>
            <AppText variant="bodySmall" weight="semiBold" maxFontSizeMultiplier={1.1} style={styles.white}>{under}</AppText>
          </View>
          {makers.length === 1 ? <View style={styles.plate}><SponsorMark backer={makers[0]} height={28} /></View> : null}
        </View>
        {stops.map(([Icon, title, , gone], n) => {
          const done = n < stop, on = n === stop, Mark = done && !gone ? Check : Icon;
          return <View key={title} style={[styles.mark, { left: `${AT[n][0]}%`, top: `${AT[n][1]}%` }, off || gone ? styles.markOff : done ? styles.markDone : on ? styles.markOn : null]}><Mark color={off || gone ? colors.mutedText : done || on ? colors.white : colors.primary} size={17} /></View>;
        })}
      </View>
      <View style={styles.names}>
        {stops.map(([, title, note, gone]) => (
          <View key={title} style={styles.stop}><AppText variant="label" weight="bold">{title}</AppText><AppText variant="caption" tone="muted" numberOfLines={2} style={[styles.center, gone && styles.care]}>{note}</AppText></View>
        ))}
      </View>
      {makers.length > 1 ? <View style={styles.makers}><AppText variant="caption" tone="muted">With</AppText>{makers.map((b) => <SponsorMark key={b.name} backer={b} height={26} />)}</View> : null}

      <View style={styles.stub}>
        <View pointerEvents="none" style={styles.tear}><Svg width="100%" height={2}><Line x1="14" y1="1" x2="100%" y2="1" stroke="#8cc4b5" strokeWidth={2} strokeDasharray="6 6" /></Svg></View>
        <View pointerEvents="none" style={[styles.notch, styles.notchLeft]} /><View pointerEvents="none" style={[styles.notch, styles.notchRight]} />
        {tickets.length > 1 ? <View style={styles.people}><RunnerLine people={tickets.map((t) => ({ name: t.name, state: t.state === "VALID" && !event.calledOff ? "ready" : "gone" }))} open={open} onOpen={onOpen} /></View> : null}
        {now ? (
          <View style={styles.pass}>
            <View style={styles.who}>
              <View style={styles.flex}>
                <AppText variant="title" weight="extraBold" numberOfLines={2}>{now.name}</AppText>
                {good ? null : <AppText variant="bodySmall" weight="bold" style={styles.care}>{event.calledOff ? "The event was called off" : end?.title}</AppText>}
              </View>
              {good ? <View style={styles.shirt}><Shirt color={colors.primary} size={20} /><AppText variant="title" weight="extraBold" tone="primary">{now.shirt}</AppText></View> : null}
            </View>
            {good && now.qr ? (
              <>
                <Image source={{ uri: now.qr }} accessibilityLabel={`Ticket code ${now.code}`} resizeMode="contain" style={styles.qr} />
                <AppText selectable variant="title" weight="extraBold" numberOfLines={1} adjustsFontSizeToFit style={styles.code}>{spoken(now.code)}</AppText>
                <AppText variant="label" tone="muted" style={styles.center}>Show this at the race desk</AppText>
              </>
            ) : <AppText variant="bodySmall" tone="muted">{[event.calledOff, end?.note].filter(Boolean).join(" ")}</AppText>}
            {good && (onChangeRunner || onGiveBack) ? (
              <View style={styles.acts}>
                {onChangeRunner ? <Act Icon={PencilLine} label="Another runner" onPress={onChangeRunner} /> : null}
                {onGiveBack ? <Act Icon={Undo2} label="Give back" care onPress={onGiveBack} next={Boolean(onChangeRunner)} /> : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const Act = ({ Icon, label, care, next, onPress }: { Icon: LucideIcon; label: string; care?: boolean; next?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.act, next && styles.actNext, pressed && styles.pressed]}>
    <Icon color={care ? "#8a4526" : colors.primary} size={17} /><AppText variant="bodySmall" weight="bold" style={care ? styles.care : styles.green}>{label}</AppText>
  </Pressable>
);

const MARK = 34;
/** Where the three stops stand on the drawing, in percent of it. */
const AT = [[16.67, 89.3], [50, 85.4], [83.33, 79.6]] as const;
const LINE = "#d3e4de";
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  white: { color: colors.white },
  ticket: { width: "100%", maxWidth: 460, alignSelf: "center", borderRadius: radius.md, backgroundColor: colors.white, ...shadows.card },
  scene: { aspectRatio: 360 / 206, backgroundColor: "#eef8f5", borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, overflow: "hidden" },
  top: { position: "absolute", top: spacing[4], left: spacing[4], right: spacing[4], flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  plate: { paddingHorizontal: 6, paddingVertical: 4, borderRadius: radius.sm, backgroundColor: colors.white },
  mark: { position: "absolute", width: MARK, height: MARK, marginLeft: -MARK / 2, marginTop: -MARK / 2, borderRadius: MARK / 2, borderWidth: 1.5, borderColor: colors.primary, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  markOn: { backgroundColor: colors.primary },
  markDone: { borderColor: "#4fa392", backgroundColor: "#4fa392" },
  markOff: { borderColor: "#b9c6c1", backgroundColor: "#e3e8e6" },
  names: { flexDirection: "row", paddingBottom: spacing[4], backgroundColor: "#eef8f5" },
  stop: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 4 },
  makers: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: spacing[4], paddingHorizontal: spacing[4], paddingBottom: spacing[4], backgroundColor: "#eef8f5" },
  stub: { gap: spacing[4], paddingTop: spacing[4] },
  tear: { position: "absolute", top: -1, left: 0, right: 14, height: 2 },
  notch: { position: "absolute", top: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.surface },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  people: { paddingHorizontal: spacing[4] },
  pass: { gap: spacing[3], paddingHorizontal: spacing[4], paddingBottom: spacing[4] },
  who: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  shirt: { flexDirection: "row", alignItems: "center", gap: 6 },
  care: { color: "#8a4526" },
  green: { color: colors.primary },
  qr: { width: "66%", maxWidth: 240, aspectRatio: 1, alignSelf: "center" },
  code: { textAlign: "center", letterSpacing: 1 },
  acts: { flexDirection: "row", marginHorizontal: -spacing[4], marginBottom: -spacing[4], borderTopWidth: 1, borderColor: LINE },
  act: { flex: 1, minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2] },
  actNext: { borderLeftWidth: 1, borderColor: LINE },
  pressed: { opacity: 0.6 }
});
