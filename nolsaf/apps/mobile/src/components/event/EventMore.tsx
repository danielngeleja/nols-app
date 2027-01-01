import { ArrowRight, BedDouble, Check, ChevronDown, Clock, ExternalLink, Flag, HeartHandshake, type LucideIcon, MapPin, Mountain, Percent, RotateCcw, Ticket } from "lucide-react-native";
import { Fragment, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { type Asked, eventAnswers, inWords, kindLine, topBackers } from "../../events/eventStays";
import { kindOf, money } from "../../events/eventWords";
import type { Backer, EventPage, EventTour, Giving } from "../../events/types";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { RemoteImage } from "../RemoteImage";
import { SponsorMark } from "./SponsorMark";

/** What the event is, told once: its own words when there are some, a plain true line when there are none. */
export function EventAbout({ page: { event } }: { page: EventPage }) {
  const story = inWords(event.story);
  return (
    <View style={styles.part}>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold">About the event</AppText>
      <AppText variant="body" tone="muted">{story ?? (event.startsOn ? kindLine[kindOf(event.name)] : "The dates are still to come. They will show here first.")}</AppText>
      {event.officialUrl ? (
        <Pressable accessibilityRole="link" onPress={() => { Linking.openURL(event.officialUrl ?? "").catch(() => undefined); }} style={styles.site}>
          <AppText variant="bodySmall" weight="bold" tone="primary">Official event site</AppText><ExternalLink color={colors.primary} size={15} />
        </Pressable>
      ) : null}
    </View>
  );
}

const WAY: [LucideIcon, string][] = [[BedDouble, "You book"], [Percent, "We set aside"], [HeartHandshake, "They receive"]];

/** The sponsors the ticket had no room for, and what goes to the community. */
export function EventBackers({ backers, giving }: { backers: Backer[]; giving: Giving | null }) {
  const top = topBackers(backers), others = backers.filter((b) => !top.includes(b));
  if (!others.length && !giving?.percent && !giving?.given.length) return null;
  return (
    <View style={styles.part}>
      {others.length ? <><AppText accessibilityRole="header" variant="titleSm" weight="bold">Also with us</AppText><View style={styles.marks}>{others.map((b) => <SponsorMark key={b.name} backer={b} height={b.rank === "SILVER" ? 30 : 24} />)}</View></> : null}
      {giving?.percent || giving?.given.length ? (
        <View style={styles.giving}>
          {giving.percent ? <>
            <View style={styles.row}>
              <AppText weight="extraBold" maxFontSizeMultiplier={1.1} style={styles.percent}>{giving.percent}%</AppText>
              <View style={styles.flex}><AppText variant="body" weight="bold">For the community</AppText><AppText variant="label" tone="muted">of what NoLSAF earns here</AppText></View>
            </View>
            <View style={styles.way}>
              {WAY.map(([Icon, words], n) => (
                <Fragment key={words}>
                  {n ? <View style={styles.wire} /> : null}
                  <View style={styles.stop}><View style={styles.mark}><Icon color={colors.primary} size={17} /></View><AppText variant="caption" weight="semiBold" numberOfLines={1}>{words}</AppText></View>
                </Fragment>
              ))}
            </View>
          </> : null}
          {giving.given.map((g, i) => <View key={i} style={styles.row}><Check color={colors.primary} size={16} strokeWidth={3} /><AppText variant="label" style={styles.flex}><AppText variant="label" weight="bold">{money(g.amount)}</AppText> {g.purpose}, {g.organisation}</AppText></View>)}
        </View>
      ) : null}
    </View>
  );
}

const ICON: Record<Asked, LucideIcon> = { PLACE: MapPin, ENTRY: Ticket, CHANGE: RotateCcw, WHO: Flag };

/** Short answers, one open at a time, joined by one line. */
export function EventAnswers({ page }: { page: EventPage }) {
  const answers = eventAnswers(page);
  const [open, setOpen] = useState<Asked | null>(page.programme ? "ENTRY" : null);
  return (
    <View style={styles.part}>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold">Good to know</AppText>
      <View>
        {answers.map(({ about, ask, say }, i) => {
          const Icon = ICON[about], on = open === about;
          return (
            <View key={about} style={styles.asked}>
              {i < answers.length - 1 ? <View style={styles.thread} /> : null}
              <View style={[styles.mark, on && styles.markOn]}><Icon color={on ? colors.white : colors.primary} size={16} /></View>
              <View style={[styles.flex, styles.answer, i === answers.length - 1 && styles.last]}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={() => setOpen(on ? null : about)} style={styles.ask}>
                  <AppText variant="bodySmall" weight="bold" style={styles.flex}>{ask}</AppText>
                  <View style={on ? styles.up : null}><ChevronDown color={colors.primary} size={18} /></View>
                </Pressable>
                {on ? <AppText variant="bodySmall" tone="muted" style={styles.say}>{say}</AppText> : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Tours close by, for those who stay on. */
export function EventTours({ tours, edge, onOpen }: { tours: EventTour[]; edge: number; onOpen: (tour: EventTour) => void }) {
  if (!tours.length) return null;
  return (
    <View style={styles.part}>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold">Stay on after the event</AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -edge }} contentContainerStyle={[styles.tours, tours.length === 1 && styles.grow, { paddingHorizontal: edge }]}>
        {tours.map((tour) => (
          <Pressable key={tour.key} accessibilityRole="button" onPress={() => onOpen(tour)} style={({ pressed }) => [styles.tour, tours.length === 1 && styles.grow, pressed && styles.pressed]}>
            <RemoteImage uri={tour.photo} style={styles.photo} fallback={<Mountain color={colors.primary} size={26} />} />
            <View style={styles.tourWords}>
              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{tour.title}</AppText>
              <View style={styles.row}>
                {tour.duration ? <><Clock color={colors.primary} size={14} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.flex}>{tour.duration}</AppText></> : <View style={styles.flex} />}
                <AppText variant="label" weight="bold" numberOfLines={1}>{tour.currency === "TZS" ? money(tour.pricePerPerson) : `${tour.currency} ${tour.pricePerPerson.toLocaleString("en-US")}`}</AppText>
                <ArrowRight color={colors.primary} size={15} strokeWidth={2.4} />
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const MARK = 36;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  part: { gap: spacing[3] },
  pressed: { opacity: 0.85 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  site: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  marks: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[4] },
  giving: { gap: spacing[4], padding: spacing[4], borderRadius: radius.md, backgroundColor: "#dff2ec" },
  percent: { fontSize: 38, lineHeight: 44, letterSpacing: -1, color: colors.primary },
  way: { flexDirection: "row", alignItems: "flex-start" },
  stop: { width: 88, alignItems: "center", gap: 5 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#8cc4b5", backgroundColor: colors.white },
  markOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  wire: { flex: 1, height: 2, marginTop: MARK / 2 - 1, marginHorizontal: -(88 - MARK) / 2, backgroundColor: "#8cc4b5" },
  asked: { flexDirection: "row", gap: spacing[3] },
  thread: { position: "absolute", top: MARK, bottom: 0, left: MARK / 2 - 1, width: 2, backgroundColor: "#cfe3dc" },
  answer: { paddingBottom: spacing[4] },
  last: { paddingBottom: 0 },
  ask: { minHeight: MARK, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  up: { transform: [{ rotate: "180deg" }] },
  say: { paddingRight: spacing[4] },
  grow: { flexGrow: 1 },
  tours: { gap: spacing[3] },
  tour: { width: 236, overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  photo: { width: "100%", height: 116 },
  tourWords: { gap: 5, padding: spacing[3] }
});
