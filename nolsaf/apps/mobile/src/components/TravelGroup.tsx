import { CalendarDays, Check, ChevronRight, CircleAlert, Flag, Hash, ScanLine, UserPlus, UsersRound } from "lucide-react-native";
import { Fragment, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { type CustomerTourBookingSummary, type TourGroupMember } from "../tours/types";
import { groupSays, missingFor, NEEDS, seatsOf, type Seat, tripDays } from "../tours/travelGroup";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";

const EAT = "Africa/Dar_es_Salaam", NODE = 48;
const initials = (name: string) => { const parts = name.trim().split(/\s+/).filter(Boolean); return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase(); };

/** One stop on the line that runs through the page: what it is on the line, what it says beside it. */
function Stop({ node, first, last, children }: { node: ReactNode; first: boolean; last: boolean; children: ReactNode }) {
  return (
    <View style={styles.stop}>
      <View style={styles.rail}>
        {first ? null : <View style={[styles.wire, styles.wireUp]} />}
        {last ? null : <View style={[styles.wire, styles.wireDown]} />}
        {node}
      </View>
      <View style={[styles.beside, !last && styles.ruled]}>{children}</View>
    </View>
  );
}

/** A place for every traveller: green is complete, amber waits for details, an empty ring waits for a name. */
function Seats({ seats, quiet }: { seats: Seat[]; quiet?: boolean }) {
  const shown = seats.slice(0, 10);
  return (
    <View style={styles.seats}>
      {shown.map((seat, i) => (
        <Fragment key={i}>
          {i ? <View style={styles.link} /> : null}
          <View style={[styles.seat, seat === "ready" && styles.seatReady, seat === "details" && styles.seatDetails, quiet && seat !== "empty" && styles.seatQuiet]} />
        </Fragment>
      ))}
      {seats.length > shown.length ? <AppText variant="caption" tone="muted" style={styles.others}>+{seats.length - shown.length}</AppText> : null}
    </View>
  );
}

type Trip = CustomerTourBookingSummary;
/** The trips on one line, each with its date on it. A trip that is over asks for nothing more. */
export function TripLineList({ trips, members, over, onOpen }: { trips: Trip[]; members: Record<number, TourGroupMember[]>; over?: boolean; onOpen: (trip: Trip) => void }) {
  return (
    <View style={styles.card}>
      {trips.map((trip, i) => {
        const at = trip.startDate ? new Date(trip.startDate) : null, dated = at && !Number.isNaN(at.getTime()) ? at : null;
        const part = (options: Intl.DateTimeFormatOptions) => dated!.toLocaleDateString("en-GB", { ...options, timeZone: EAT });
        const group = members[trip.id], seats = group ? seatsOf(group, Number(trip.travelerCount || 0)) : null, says = seats ? groupSays(seats) : null;
        const days = tripDays(trip.startDate, trip.endDate), about = [trip.destination, days ? `${days} ${days === 1 ? "day" : "days"}` : null, over && dated ? part({ year: "numeric" }) : null].filter(Boolean).join(", ");
        const done = says?.done && !over;
        return (
          <Pressable key={trip.id} accessibilityRole="button" accessibilityLabel={`${trip.title || "Tour"}${dated ? `, ${part({ day: "numeric", month: "long" })}` : ""}${group ? `, ${group.length} of ${trip.travelerCount || group.length} travellers` : ""}${says && !over ? `, ${says.text}` : ""}`} onPress={() => onOpen(trip)} style={({ pressed }) => pressed && styles.pressed}>
            <Stop first={!i} last={i === trips.length - 1} node={
              <View style={[styles.node, done && styles.nodeDone, over && styles.nodeOver]}>
                {dated ? (
                  <>
                    <AppText variant="bodySmall" weight="extraBold" tone={done ? "inverse" : over ? "muted" : "primary"} maxFontSizeMultiplier={1.1} style={styles.day}>{part({ day: "numeric" })}</AppText>
                    <AppText variant="caption" weight="semiBold" tone={done ? "inverse" : over ? "muted" : "primary"} maxFontSizeMultiplier={1.1} style={styles.month}>{part({ month: "short" })}</AppText>
                  </>
                ) : <UsersRound color={colors.primary} size={18} />}
              </View>
            }>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{trip.title || "Tour"}</AppText>
                {about ? <AppText variant="label" tone="muted" numberOfLines={1}>{about}</AppText> : null}
                {seats?.length ? <Seats seats={seats} quiet={over} /> : null}
              </View>
              <View style={styles.end}>
                {over ? (group?.length ? <AppText variant="label" tone="muted">{group.length} {group.length === 1 ? "traveller" : "travellers"}</AppText> : null)
                  : says ? <AppText variant="label" weight="bold" tone={says.done ? "primary" : "warning"}>{says.text}</AppText> : null}
                <ChevronRight color={colors.primary} size={18} />
              </View>
            </Stop>
          </Pressable>
        );
      })}
    </View>
  );
}

const ICON = { nationality: Flag, dateOfBirth: CalendarDays, documentNumber: Hash, documentUrl: ScanLine };
/** How full the group is, and the four things the operator needs from everyone, counted on one line. */
export function GroupTop({ title, code, members, total }: { title: string; code: string | null; members: TourGroupMember[]; total: number }) {
  const places = Math.max(total, members.length), seats = seatsOf(members, total), says = groupSays(seats);
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>{title}</AppText>
          <AppText variant="label" weight="bold" tone={says.done ? "primary" : "warning"}>{says.text}</AppText>
        </View>
        {code ? <AppText variant="label" tone="muted" selectable>{code}</AppText> : null}
        <View style={styles.sumRow}>
          <AppText variant="headline" weight="extraBold" tone="primary">{members.length}</AppText>
          <AppText variant="bodySmall" weight="semiBold" tone="muted">{total ? `of ${total} travellers` : members.length === 1 ? "traveller" : "travellers"}</AppText>
        </View>
        {places ? <Seats seats={seats} /> : null}
      </View>
      {places ? (
        <View style={styles.needs}>
          {NEEDS.map(({ key, name }, i) => {
            const Icon = ICON[key], have = members.filter((member) => member[key]).length, all = have >= places;
            return (
              <View key={key} accessible accessibilityLabel={`${name}, ${have} of ${places}`} style={styles.need}>
                {i ? <View style={styles.span}><View style={styles.bar} /></View> : null}
                <View style={[styles.mark, all && styles.markAll, !all && have > 0 && styles.markSome]}>{all ? <Check color={colors.white} size={17} strokeWidth={3} /> : <Icon color={have ? colors.warningText : colors.mutedText} size={17} />}</View>
                <AppText variant="label" weight="bold" tone={all ? "primary" : have ? "warning" : "muted"}>{have} of {places}</AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.1}>{name}</AppText>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const PERMIT: Record<string, { text: string; tone: "primary" | "muted" | "warning" }> = {
  APPROVED: { text: "Permit approved", tone: "primary" }, PROCESSING: { text: "Permit being processed", tone: "muted" }, REJECTED: { text: "Permit needs a correction", tone: "warning" }, NOT_STARTED: { text: "Permit not started", tone: "muted" }
};
const when = (at?: string | null) => { const day = new Date(at ?? NaN); return Number.isNaN(day.getTime()) ? "" : day.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: EAT }); };

/** Everyone on one line, with the next free place at its end. */
export function GroupPeople({ members, relation, left, removing, onEdit, onAdd }: { members: TourGroupMember[]; relation: (key?: string | null) => string; /** Null when the trip did not say how many come. */ left: number | null; removing: string | null; onEdit: (id: string) => void; onAdd: () => void }) {
  const room = left !== 0;
  return (
    <View style={styles.card}>
      {members.map((member, i) => {
        const missing = missingFor(member), permit = PERMIT[String(member.permitStatus)] ?? { text: "Permit: with your operator", tone: "muted" as const };
        const asked = (member.documentConcerns ?? []).filter((one) => one.status !== "RESOLVED");
        return (
          <Pressable key={member.id} accessibilityRole="button" accessibilityLabel={`${member.fullName}, ${missing.length ? `missing ${missing.join(", ")}` : "complete"}. ${permit.text}`} onPress={() => onEdit(member.id)} style={({ pressed }) => pressed && styles.pressed}>
            <Stop first={!i} last={!room && i === members.length - 1} node={
              <View>
                <View style={[styles.face, missing.length > 0 && styles.faceOpen]}>
                  <RemoteImage uri={member.photoUrl ?? null} style={StyleSheet.absoluteFill} fallback={<View style={styles.letters}><AppText variant="label" weight="bold" tone="primary">{initials(member.fullName)}</AppText></View>} />
                </View>
                {missing.length ? null : <View style={styles.tick}><Check color={colors.white} size={10} strokeWidth={4} /></View>}
              </View>
            }>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{member.fullName}</AppText>
                <AppText variant="label" tone="muted" numberOfLines={1}>{[relation(member.relation), member.nationality].filter(Boolean).join(", ")}</AppText>
                {missing.length ? <AppText variant="label" weight="bold" tone="warning" style={styles.gap}>Add {missing.join(", ")}</AppText> : null}
                <AppText variant="label" weight={permit.tone === "muted" ? "regular" : "bold"} tone={permit.tone} style={!missing.length && styles.gap}>{permit.text}{permit.tone === "muted" ? "" : `${when(member.permitUpdatedAt) && `, ${when(member.permitUpdatedAt)}`}`}</AppText>
                {member.permitNote ? <AppText variant="label" tone="muted">{member.permitNote}</AppText> : null}
                {asked.map((one, at) => one.status === "RESUBMITTED"
                  ? <AppText key={`${one.id}-${at}`} variant="label" weight="semiBold" tone="primary" style={styles.gap}>Your correction is being checked</AppText>
                  : <View key={`${one.id}-${at}`} style={styles.ask}><CircleAlert color={colors.warningText} size={15} style={styles.askMark} /><AppText variant="label" style={[styles.flex, styles.askText]}>{one.message}</AppText></View>)}
              </View>
              {removing === member.id ? <ActivityIndicator color={colors.danger} /> : <ChevronRight color={colors.primary} size={18} />}
            </Stop>
          </Pressable>
        );
      })}
      {room ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Add a traveller" onPress={onAdd} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <Stop first={!members.length} last node={<View style={styles.plus}><UserPlus color={colors.white} size={20} /></View>}>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold" tone="primary">Add {members.length ? "a traveller" : "your first traveller"}</AppText>
              <AppText variant="label" tone="muted">{left ? `${left} ${left === 1 ? "place" : "places"} left` : "Name and ID"}</AppText>
            </View>
            <ChevronRight color={colors.primary} size={18} />
          </Stop>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: "#eef8f5" },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  stop: { flexDirection: "row", paddingLeft: spacing[3] },
  rail: { width: NODE, alignItems: "center", justifyContent: "center" },
  wire: { position: "absolute", left: NODE / 2 - 1, width: 2, backgroundColor: "#a9cfc3" },
  wireUp: { top: 0, height: "50%" },
  wireDown: { bottom: 0, height: "50%" },
  beside: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing[2], marginLeft: spacing[3], paddingRight: spacing[3], paddingVertical: 14 },
  ruled: { borderBottomWidth: 1, borderColor: "#dfebe7" },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: "#eef8f5" },
  nodeDone: { backgroundColor: colors.primary },
  nodeOver: { borderColor: "#c4d1cc", backgroundColor: "#f4f7f6" },
  day: { lineHeight: 18 },
  month: { fontSize: 11, lineHeight: 13 },
  end: { flexDirection: "row", alignItems: "center", gap: 3 },
  seats: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  link: { width: 6, height: 2, backgroundColor: "#c6ddd5" },
  seat: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: "#b6c9c2", backgroundColor: colors.white },
  seatReady: { borderColor: colors.primary, backgroundColor: colors.primary },
  seatDetails: { borderColor: "#dba96a", backgroundColor: "#dba96a" },
  seatQuiet: { borderColor: "#9ab7ac", backgroundColor: "#9ab7ac" },
  others: { marginLeft: 6 },
  top: { padding: spacing[4] },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: spacing[3] },
  sumRow: { flexDirection: "row", alignItems: "baseline", gap: 7, marginTop: spacing[2] },
  needs: { flexDirection: "row", borderTopWidth: 1, borderColor: "#dfebe7", paddingHorizontal: 6, paddingTop: 14, paddingBottom: spacing[3] },
  need: { flex: 1, minWidth: 0, alignItems: "center" },
  span: { position: "absolute", top: 16, right: "50%", width: "100%", paddingHorizontal: 18 },
  bar: { height: 2, backgroundColor: "#a9cfc3" },
  mark: { width: 34, height: 34, borderRadius: 17, marginBottom: 4, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#c4d1cc", backgroundColor: "#f4f7f6" },
  markSome: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  markAll: { borderColor: colors.primary, backgroundColor: colors.primary },
  face: { width: NODE, height: NODE, borderRadius: NODE / 2, overflow: "hidden", borderWidth: 2, borderColor: colors.primary, backgroundColor: "#eef8f5" },
  faceOpen: { borderColor: "#dba96a" },
  letters: { flex: 1, alignItems: "center", justifyContent: "center" },
  tick: { position: "absolute", right: -1, bottom: -1, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white, backgroundColor: colors.primary },
  gap: { marginTop: 4 },
  ask: { flexDirection: "row", gap: 7, marginTop: 6, borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: "#fff6e9" },
  askMark: { marginTop: 2 },
  askText: { color: colors.warningText },
  add: { backgroundColor: "#f5fbf9" },
  plus: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
