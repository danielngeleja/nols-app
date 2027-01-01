import { BedDouble, CalendarDays, Equal, Flag, type LucideIcon, MapPin, Plus, Smartphone, Ticket } from "lucide-react-native";
import { Fragment } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { shortDay, topBackers } from "../../events/eventStays";
import { eventDays, money, toGo } from "../../events/eventWords";
import type { EventPage, Nights } from "../../events/types";
import { colors, radius, shadows, spacing } from "../../theme";
import { AppText } from "../AppText";
import { EventDays } from "./EventDays";
import { SponsorMark } from "./SponsorMark";

type Stop = [LucideIcon, string, string];
type Props = { page: EventPage; nights: Nights | null; /** Free places, once they are known. */ free: number | null; onNights: (nights: Nights) => void };

/** The whole event as one ticket: what it is, what one payment gives, and across the tear the nights. */
export function EventTicket({ page, nights, free, onNights }: Props) {
  const { event, programme } = page, place = event.places.find((p) => p.slug === page.city) ?? event.places[0];
  const live = programme && programme.stage !== "OFF" ? programme : null, sells = live?.stage === "SELLING" && !live.soldOut;
  const left = toGo(event, page.today), makers = topBackers(live?.backers);
  const places = live?.places ? `${live.places} ${live.places === 1 ? "place" : "places"}` : "joining now";
  const stops: Stop[] = sells ? [[BedDouble, "Your bed", places], [Ticket, "Race number", money(live.fee)], [Smartphone, "Your tickets", "on your phone"]]
    : live?.stage === "COMING" ? [[BedDouble, "Your bed", places], [Ticket, "Entries soon", "with your bed"], [Flag, "The day", left ?? "to come"]]
    : live ? [[BedDouble, "Your bed", places], [Ticket, live.soldOut ? "Sold out" : "Entries closed", "come and support"], [Flag, "The day", left ?? "to come"]]
    : [[BedDouble, "Your bed", free == null ? "close by" : free ? `${free} free` : "none free"], [Ticket, "Your entry", "the organiser"], [Flag, "The day", left ?? "to come"]];
  const facts: [LucideIcon, string][] = [[MapPin, [place?.venue, place?.region].filter((p, i, all) => p && all.findIndex((q) => q?.toLowerCase() === p.toLowerCase()) === i).join(", ")], [CalendarDays, eventDays(event)]];
  return (
    <View style={styles.ticket}>
      <View style={styles.main}>
        <View style={styles.top}>
          <View style={styles.flex}>
            {live && live.title.toLowerCase() !== event.name.toLowerCase() ? <AppText variant="label" weight="bold" tone="primary" numberOfLines={2}>{live.title}</AppText> : null}
            <AppText accessibilityRole="header" variant="title" weight="extraBold" style={styles.name}>{event.name}</AppText>
          </View>
          {makers.length === 1 ? <SponsorMark backer={makers[0]} /> : null}
        </View>
        <View style={styles.facts}>
          {facts.map(([Icon, words], n) => words ? (
            <View key={n} style={styles.fact}><Icon color={colors.primary} size={16} /><AppText variant="bodySmall" tone="muted" style={styles.flex}>{words}</AppText>{n && sells && left ? <AppText variant="label" weight="bold" tone="primary">{left}</AppText> : null}</View>
          ) : null)}
        </View>
        <View style={styles.stops}>
          {stops.map(([Icon, title, note], n) => {
            const soon = live?.stage === "COMING" && n === 1, shut = Boolean(live) && !sells && live?.stage !== "COMING" && n === 1, Sign = n ? Equal : Plus;
            return (
              <Fragment key={title}>
                {n ? <View style={styles.wire}>{sells ? <View style={styles.sign}>{n === 1 ? <Plus color={colors.primary} size={12} strokeWidth={3} /> : <Sign color={colors.primary} size={12} strokeWidth={3} />}</View> : null}</View> : null}
                <View style={styles.stop}>
                  <View style={[styles.mark, soon && styles.markSoon, shut && styles.markShut]}><Icon color={soon ? colors.warningText : shut ? colors.mutedText : colors.white} size={20} /></View>
                  <AppText variant="label" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.center, soon && styles.soon]}>{title}</AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.center}>{note}</AppText>
                </View>
              </Fragment>
            );
          })}
        </View>
        {makers.length > 1 ? <View style={styles.makers}><AppText variant="caption" tone="muted">With</AppText>{makers.map((b) => <SponsorMark key={b.name} backer={b} height={26} />)}</View> : null}
      </View>
      <View style={styles.stub}>
        <View pointerEvents="none" style={styles.tear}><Svg width="100%" height={2}><Line x1="16" y1="1" x2="100%" y2="1" stroke="#8cc4b5" strokeWidth={2} strokeDasharray="6 6" /></Svg></View>
        <View pointerEvents="none" style={[styles.notch, styles.notchLeft]} /><View pointerEvents="none" style={[styles.notch, styles.notchRight]} />
        {nights && event.startsOn && event.endsOn && place ? (
          <EventDays event={{ startsOn: event.startsOn, endsOn: event.endsOn }} keyDays={place.days} today={page.today} nights={nights} onChange={onNights} />
        ) : (
          <View style={styles.wait}>
            <CalendarDays color="#7fe0c8" size={22} />
            <AppText variant="body" weight="bold" tone="inverse" style={styles.flex}>
              {event.ended ? "This event is over" : programme?.calledOff ? "This event was called off" : page.roomsOpenOn ? `Rooms open ${shortDay(page.roomsOpenOn)} ${page.roomsOpenOn.slice(0, 4)}` : "Rooms open once the dates are set"}
            </AppText>
          </View>
        )}
      </View>
    </View>
  );
}

const MARK = 44;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  ticket: { borderRadius: radius.md, backgroundColor: colors.white, ...shadows.card },
  main: { gap: spacing[4], padding: spacing[4], paddingBottom: spacing[5] },
  top: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  name: { letterSpacing: -0.4 },
  facts: { gap: 6 },
  fact: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  stops: { flexDirection: "row", alignItems: "flex-start", marginTop: spacing[1] },
  stop: { width: 92, alignItems: "center", gap: 2 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, marginBottom: 5, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primary },
  markSoon: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  markShut: { borderColor: "#a9cfc3", backgroundColor: "#eef3f1" },
  soon: { color: colors.warningText },
  // Reaches under the space each name takes beside its circle.
  wire: { flex: 1, height: 2, marginTop: MARK / 2 - 1, marginHorizontal: -(92 - MARK) / 2, alignItems: "center", justifyContent: "center", backgroundColor: "#a9cfc3" },
  sign: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  makers: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[4] },
  stub: { padding: spacing[4], paddingTop: spacing[5], borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, backgroundColor: "#063f3a" },
  tear: { position: "absolute", top: -1, left: 0, right: 16, height: 2 },
  notch: { position: "absolute", top: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.surface },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  wait: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[3] }
});
