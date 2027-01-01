import { BedDouble, Check, House, MapPin, SearchX, UsersRound, Baby } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fetchMovePlaces, kmAway, type MoveParty, type MovePlace, type MovePlaceLooks, type PlaceSort, sortPlaces } from "../../bookings/moveStay";
import { tidyTitle, tzs } from "../../cancellations/words";
import { getErrorMessage } from "../../lib/apiClient";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { Count } from "../CostTrip";
import { AskRow, Choose, type Option } from "../near/Choose";
import { PageLoading } from "../PageLoading";
import { RemoteImage } from "../RemoteImage";

const SORTS: Array<Option<PlaceSort>> = [{ key: "best", name: "Best" }, { key: "near", name: "Closest" }, { key: "back", name: "Money back", label: "Most money back" }];
const tidy = (words: string) => tidyTitle(words.replace(/[-_]+/g, " ").toUpperCase());

/** A place to move to: what it is, how far, and what it does to the money. */
export function PlaceLooks({ place }: { place: MovePlaceLooks }) {
  return (
    <>
      <RemoteImage uri={place.photo} style={styles.photo} fallback={<House color={colors.primary} size={24} />} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={2}>{tidyTitle(place.title)}</AppText>
        <View style={styles.fact}><MapPin color={colors.primary} size={13} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.flex}>{kmAway(place.km)}{place.area ? `, ${place.area.split(",")[0]}` : ""}</AppText></View>
        <View style={styles.fact}><BedDouble color={colors.primary} size={13} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.flex}>{tidy(place.room || place.type)}</AppText></View>
        <AppText variant="label" weight="bold" tone={place.refund > 0 ? "success" : "primary"}>{place.refund > 0 ? `${tzs(place.refund)} back` : "Nothing more to pay"}</AppText>
      </View>
    </>
  );
}

/** Who is coming, and the few places that can take them. Touching one puts it at the end of the road. */
export function PlaceChoice({ token, reference, party, picked, turn, onParty, onPick, onFound }: {
  token: string; reference: string; party: MoveParty; picked: string | null; /** Goes up when the places must be looked for again. */ turn: number;
  onParty: (next: MoveParty) => void; onPick: (place: MovePlace | null) => void; /** How many there are; null while we look or when it failed. */ onFound: (many: number | null) => void;
}) {
  const [places, setPlaces] = useState<MovePlace[] | null>(null), [sort, setSort] = useState<PlaceSort>("best"), [wrong, setWrong] = useState("");
  const { guests, children } = party, adults = guests - children, tell = useRef({ onPick, onFound });
  tell.current = { onPick, onFound };
  useEffect(() => {
    let here = true;
    setPlaces(null); setWrong("");
    tell.current.onPick(null); tell.current.onFound(null);
    // A short wait, so counting people does not search at every step.
    const soon = setTimeout(() => {
      fetchMovePlaces(token, reference, { guests, children })
        .then((found) => { if (here) { setPlaces(found); tell.current.onFound(found.length); } })
        .catch((problem) => { if (here) { setPlaces([]); setWrong(getErrorMessage(problem, "The places could not be loaded. Try again.")); } });
    }, 500);
    return () => { here = false; clearTimeout(soon); };
  }, [children, guests, reference, token, turn]);
  const shown = useMemo(() => places && sortPlaces(places, sort), [places, sort]);

  return (
    <View style={styles.card}>
      <View style={styles.first}><AskRow tight Icon={UsersRound} name="Adults"><View style={styles.end}><Count label="adults" value={adults} min={1} max={30} onChange={(next) => onParty({ guests: next + children, children })} /></View></AskRow></View>
      <AskRow tight Icon={Baby} name="Children"><View style={styles.end}><Count label="children" value={children} min={0} max={30} onChange={(next) => onParty({ guests: adults + next, children: next })} /></View></AskRow>
      {shown && shown.length > 1 ? <View style={[styles.sort, styles.ruled]}><Choose label="Order" options={SORTS} value={sort} onChoose={setSort} /></View> : null}
      {!shown ? <View style={[styles.wait, styles.ruled]}><PageLoading inline label="Looking near your old place" /></View> : shown.map((place) => {
        const on = place.key === picked;
        return (
          <Pressable key={place.key} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${tidyTitle(place.title)}, ${kmAway(place.km)}`} onPress={() => onPick(on ? null : place)} style={[styles.place, styles.ruled, on && styles.on]}>
            <PlaceLooks place={place} />
            <View style={[styles.tick, on && styles.tickOn]}>{on ? <Check color={colors.white} size={15} strokeWidth={3} /> : null}</View>
          </Pressable>
        );
      })}
      {shown?.length === 0 ? (
        <View style={[styles.none, styles.ruled]}><SearchX color={colors.warningText} size={20} /><AppText accessibilityRole={wrong ? "alert" : undefined} variant="label" weight="semiBold" style={styles.flex}>{wrong || "No place that fits is free for your dates. You can have your money back."}</AppText></View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  first: { marginTop: -1 },
  end: { alignItems: "flex-end" },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  sort: { paddingHorizontal: spacing[3], paddingVertical: 8 },
  wait: { minHeight: 150, justifyContent: "center" },
  place: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  on: { backgroundColor: "#eef8f5" },
  photo: { width: 74, height: 84, borderRadius: radius.sm },
  fact: { flexDirection: "row", alignItems: "center", gap: 5 },
  tick: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: colors.white },
  tickOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  none: { flexDirection: "row", alignItems: "center", gap: 10, padding: spacing[3] }
});
