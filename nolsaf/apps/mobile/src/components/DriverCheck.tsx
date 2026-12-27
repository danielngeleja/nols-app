import { Car, Hand, Headset, IdCard, Phone, ShieldAlert, ShieldCheck, User } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { type DriverStanding, driverStanding, fetchDriverStanding, type RideDriverDetail, rideTime } from "../transport";
import { ActionSheet } from "./ActionSheet";
import { AppText } from "./AppText";
import { Way } from "./RideCard";

type Props = { driver: RideDriverDetail; onHelp: () => void; onClose: () => void };

/** What a guest compares at the car before getting in: the face, the plate and the code. Nothing is scanned. */
export function DriverCheck({ driver, onHelp, onClose }: Props) {
  const [standing, setStanding] = useState<DriverStanding | "checking">("checking");
  const [checkedAt, setCheckedAt] = useState("");
  const [different, setDifferent] = useState(false);
  const [noFace, setNoFace] = useState(false);
  const { verificationCode: code, phone } = driver;
  const plate = driver.plateNumber || driver.vehiclePlate;
  const photo = driver.avatarUrl && !noFace ? driver.avatarUrl : null;

  const check = useCallback(async () => {
    setStanding("checking");
    try {
      const answer = code ? driverStanding(await fetchDriverStanding(code)) : "unknown";
      setStanding(answer);
      setCheckedAt(rideTime(new Date().toISOString()));
    } catch {
      setStanding("unknown");
    }
  }, [code]);
  useEffect(() => { void check(); }, [check]);

  if (different || standing === "stopped") {
    return (
      <ActionSheet title="Do not get in" onClose={onClose}>
        <View style={styles.stop}><Hand color={colors.white} size={30} /></View>
        <AppText accessibilityLiveRegion="assertive" variant="bodySmall" style={styles.center}>
          {different ? "This may not be the driver of your ride. Stay where there are other people, and call us." : "This driver may not drive for NoLSAF now. Stay where there are other people, and call us."}
        </AppText>
        <View style={styles.ways}>
          <Way Icon={Headset} name="Get help" strong onPress={onHelp} />
          {phone && different ? <Way Icon={Phone} name="Call my driver" onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => undefined)} /> : null}
        </View>
        {different ? <Pressable accessibilityRole="button" onPress={() => setDifferent(false)} style={styles.text}><AppText variant="label" weight="semiBold" tone="primary">Compare again</AppText></Pressable> : null}
      </ActionSheet>
    );
  }

  const fine = standing === "approved";
  return (
    <ActionSheet title="Is this your driver?" onClose={onClose}>
      <View style={styles.who}>
        <View style={styles.face}>
          {photo ? <Image source={{ uri: photo }} style={styles.photo} onError={() => setNoFace(true)} accessibilityLabel={`Photo of ${driver.name || "your driver"}`} />
            : <AppText variant="headline" weight="bold" tone="primary">{(driver.name || "D").trim().charAt(0).toUpperCase()}</AppText>}
        </View>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold" numberOfLines={2}>{driver.name || "Your driver"}</AppText>
          {standing === "checking" ? (
            <View style={styles.live}><ActivityIndicator size="small" color={colors.primary} /><AppText variant="label" tone="muted">Checking with NoLSAF</AppText></View>
          ) : (
            <View accessibilityLiveRegion="polite" style={styles.live}>
              {fine ? <ShieldCheck color={colors.primary} size={17} /> : <ShieldAlert color={colors.warning} size={17} />}
              <AppText variant="label" weight="semiBold" tone={fine ? "primary" : "warning"} style={styles.flex}>
                {fine ? "Approved by NoLSAF" : standing === "review" ? "NoLSAF is still checking their licence" : "We could not check right now"}
              </AppText>
            </View>
          )}
          {fine ? <AppText variant="caption" tone="muted">{`Checked at ${checkedAt} EAT`}</AppText>
            : standing === "unknown" && code ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void check()}><AppText variant="label" weight="semiBold" tone="primary">Try again</AppText></Pressable> : null}
        </View>
      </View>

      <View>
        <Compare Icon={User} words={photo ? "The same face as this photo" : "Ask their name"} value={photo ? "" : driver.name ?? ""} next={Boolean(plate || code)} />
        {plate ? <Compare Icon={Car} words="The same plate on the car" value={plate} framed next={Boolean(code)} /> : null}
        {code ? <Compare Icon={IdCard} words="The same code on their card" note="Ask them to open Profile in the NoLSAF Driver app." value={code} /> : null}
      </View>

      <View style={styles.ways}>
        <Way Icon={ShieldCheck} name="All the same" strong onPress={onClose} />
        <Way Icon={Hand} name="Something is different" onPress={() => setDifferent(true)} />
      </View>
    </ActionSheet>
  );
}

function Compare({ Icon, words, note, value, framed, next }: { Icon: typeof User; words: string; note?: string; value: string; framed?: boolean; next?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <View style={styles.mark}><Icon color={colors.primary} size={16} /></View>
        {next ? <View style={styles.line} /> : null}
      </View>
      <View style={styles.words}>
        <AppText variant="bodySmall">{words}</AppText>
        {value ? <View style={framed ? styles.plate : undefined}><AppText variant="body" weight="bold">{value}</AppText></View> : null}
        {note ? <AppText variant="caption" tone="muted">{note}</AppText> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  who: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  face: { width: 104, height: 104, borderRadius: 52, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  photo: { width: "100%", height: "100%" },
  live: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  row: { flexDirection: "row", gap: spacing[3] },
  rail: { width: 32, alignItems: "center" },
  mark: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  line: { flex: 1, width: 2, backgroundColor: colors.brand[100] },
  words: { flex: 1, minWidth: 0, gap: 4, paddingTop: 5, paddingBottom: spacing[4] },
  plate: { alignSelf: "flex-start", paddingHorizontal: spacing[3], paddingVertical: 3, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.ink },
  ways: { flexDirection: "row", gap: spacing[2] },
  stop: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.warning },
  text: { minHeight: 40, alignItems: "center", justifyContent: "center" }
});
