import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, Globe, Mail } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { AppText, SafeScreen, ScreenHeader } from "../components";
import { apiRequest } from "../lib/apiClient";
import { webOrigin } from "../lib/webOrigin";
import type { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "BusinessAccess">;
type Kind = "stay" | "car" | "tour";

function openWeb(path: string) {
  Linking.openURL(`${webOrigin()}${path}`).catch(() => {
    Alert.alert("NoLSAF web", "Could not open this web page right now.");
  });
}

/** Three ways to work with NoLSAF, all on one road. */
export function BusinessAccessScreen({ navigation }: Props) {
  const [supportEmail, setSupportEmail] = useState("support@nolsaf.com");

  useEffect(() => {
    apiRequest<{ supportEmail?: string | null }>("/api/public/support")
      .then((res) => {
        if (res.supportEmail) setSupportEmail(res.supportEmail);
      })
      .catch(() => undefined);
  }, []);

  function contactForAgentAccess() {
    const subject = encodeURIComponent("Tour operator / agent access on NoLSAF");
    const body = encodeURIComponent("Hi NoLSAF team,\n\nI'd like to apply for tour operator / agent access on the platform.\n\n");
    Linking.openURL(`mailto:${supportEmail}?subject=${subject}&body=${body}`).catch(() => {
      Alert.alert("Contact support", `Email us at ${supportEmail} to apply for agent access.`);
    });
  }

  const ways: Array<{ kind: Kind; title: string; says: string; mail?: boolean; open: () => void }> = [
    { kind: "stay", title: "A place to stay", says: "Welcome guests and set your own prices.", open: () => openWeb("/account/onboard/owner") },
    { kind: "car", title: "A car", says: "Take guests where they need to go.", open: () => openWeb("/account/onboard/driver") },
    { kind: "tour", title: "Tours", says: "Sell your trips to travellers.", mail: true, open: contactForAgentAccess }
  ];
  return (
    <SafeScreen contentStyle={styles.screen}>
      <ScreenHeader title="What do you have?" onBack={() => navigation.goBack()} />
      <View style={styles.card}>
        {ways.map(({ kind, title, says, mail, open }, i) => {
          const Way = mail ? Mail : Globe, how = mail ? "Write to us" : "On our website";
          return (
            <Pressable key={kind} accessibilityRole="button" accessibilityLabel={`${title}. ${says} ${how}`} onPress={open} style={({ pressed }) => [styles.way, pressed && styles.pressed]}>
              {/* Laid over its strip, so the words alone decide how tall the row is. */}
              <View style={styles.land}><View style={StyleSheet.absoluteFill}><Scene kind={kind} /></View></View>
              <View style={[styles.words, i > 0 && styles.ruled]}>
                <View style={styles.flex}>
                  <AppText variant="titleSm" weight="extraBold">{title}</AppText>
                  <AppText variant="label" tone="muted">{says}</AppText>
                  <View style={styles.how}><Way color={colors.primary} size={14} /><AppText variant="label" weight="bold" tone="primary" style={styles.shrink}>{how}</AppText></View>
                </View>
                <View style={styles.go}><ArrowRight color={colors.white} size={17} /></View>
              </View>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="label" tone="muted" style={styles.middle}>Our team checks every partner before they start.</AppText>
    </SafeScreen>
  );
}

const DEEP = "#063f3a", TEAL = colors.primary, HILL = "#a9d8ca", LEAF = "#6fb5a4", SUN = "#f4b740";
/** Every scene lets the road in at the top and out at the bottom, so the three join. */
function Scene({ kind }: { kind: Kind }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 112 136" preserveAspectRatio="xMidYMid slice">
      <Path d="M0 0h112v136H0z" fill="#dff1ea" />
      <Path d={kind === "car" ? "M0 30c30-14 70-8 112 6v100H0z" : kind === "tour" ? "M0 86c34-12 76-10 112 0v50H0z" : "M0 64c36-16 76-12 112 2v70H0z"} fill={HILL} opacity={0.55} />
      {kind === "tour" ? <G><Path d="M18 90 60 26l42 64z" fill={LEAF} /><Path d="m47 46 13-20 13 20-7 5-6-5-6 6z" fill="#fff" /><Circle cx={94} cy={24} r={9} fill={SUN} /></G> : null}
      <Path d={kind === "tour" ? "M56 136V122c0-12-20-14-20-24" : kind === "car" ? "M56 0v136" : "M56 136v-22"} stroke="#fff" strokeWidth={24} fill="none" />
      <Path d={kind === "tour" ? "M56 136V122c0-12-20-14-20-24" : kind === "car" ? "M56 0v136" : "M56 136v-22"} stroke="#8fc4b3" strokeWidth={2} strokeDasharray="7 7" fill="none" />
      {kind === "stay" ? (
        <G>
          <Circle cx={92} cy={24} r={9} fill={SUN} />
          <Path d="M28 58h56v56H28z" fill="#fff" stroke={DEEP} strokeWidth={2.5} /><Path d="M18 60 56 28l38 32z" fill={TEAL} stroke={DEEP} strokeWidth={2.5} strokeLinejoin="round" />
          <Path d="M48 86h16v28H48z" fill={TEAL} /><Circle cx={60} cy={101} r={1.5} fill={SUN} />
          <Rect x={33} y={70} width={11} height={12} rx={1.5} fill="#ffe0a3" stroke={DEEP} strokeWidth={1.8} /><Rect x={68} y={70} width={11} height={12} rx={1.5} fill="#ffe0a3" stroke={DEEP} strokeWidth={1.8} />
          <Circle cx={98} cy={98} r={9} fill={LEAF} /><Path d="M98 100v15" stroke={DEEP} strokeWidth={2.5} strokeLinecap="round" />
        </G>
      ) : kind === "car" ? (
        <G>
          <Path d="M24 74h64v16a5 5 0 0 1-5 5H29a5 5 0 0 1-5-5z" fill={TEAL} stroke={DEEP} strokeWidth={2.5} /><Path d="m29 74 6-19a6 6 0 0 1 6-4h30a6 6 0 0 1 6 4l6 19z" fill="#fff" stroke={DEEP} strokeWidth={2.5} strokeLinejoin="round" />
          <Path d="M56 52v21" stroke={DEEP} strokeWidth={2} /><Circle cx={33} cy={83} r={4} fill={SUN} /><Circle cx={79} cy={83} r={4} fill={SUN} /><Path d="M46 84h20" stroke="#fff" strokeWidth={3} strokeLinecap="round" />
          <Path d="M29 95h11v8H29zM72 95h11v8H72z" fill={DEEP} />
          <Circle cx={12} cy={46} r={8} fill={LEAF} /><Path d="M12 48v13" stroke={DEEP} strokeWidth={2.5} strokeLinecap="round" /><Circle cx={100} cy={112} r={8} fill={LEAF} /><Path d="M100 114v13" stroke={DEEP} strokeWidth={2.5} strokeLinecap="round" />
        </G>
      ) : (
        <G>
          <Path d="M84 122c1-14 0-22-1-32M84 104c4-5 8-8 12-12" stroke={DEEP} strokeWidth={2.5} strokeLinecap="round" fill="none" /><Path d="M60 92c2-9 12-14 24-14s23 5 25 14c-16-4-33-4-49 0Z" fill={TEAL} />
          <Path d="M36 98V74" stroke={DEEP} strokeWidth={2.5} strokeLinecap="round" /><Path d="M36 74h17l-5 5 5 5H36z" fill={SUN} stroke={DEEP} strokeWidth={1.8} strokeLinejoin="round" />
        </G>
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: { gap: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  middle: { textAlign: "center" },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  way: { minHeight: 136, flexDirection: "row" },
  pressed: { backgroundColor: "#eef8f5" },
  land: { width: 112, overflow: "hidden", backgroundColor: "#dff1ea" },
  words: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: spacing[3] },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  how: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  go: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
