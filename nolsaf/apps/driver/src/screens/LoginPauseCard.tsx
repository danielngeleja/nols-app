import { AppText } from "@nolsaf/native-ui";
import { LockKeyhole } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { formatLoginPause } from "../auth/loginPause";

export function LoginPauseCard({ remaining, total, onReset, onRetry }: { remaining: number | null; total: number; onReset: () => void; onRetry: () => void }) {
  const circumference = 2 * Math.PI * 31;
  const fraction = remaining == null || total <= 0 ? 1 : Math.max(0, Math.min(1, remaining / total));
  return <View style={styles.surface}>
    <View style={styles.ring} accessible accessibilityRole="progressbar" accessibilityLabel="Time until sign-in resumes"
      accessibilityValue={remaining == null ? { text: "Waiting for server retry time" } : { min: 0, max: Math.max(1, total), now: remaining, text: formatLoginPause(remaining) }}>
      <Svg width={76} height={76} viewBox="0 0 76 76" style={StyleSheet.absoluteFill}>
        <Circle cx={38} cy={38} r={31} fill="none" stroke="#F3DFC0" strokeWidth={3} />
        <Circle cx={38} cy={38} r={31} fill="none" stroke="#B77925" strokeWidth={3} strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={circumference * (1 - fraction)} rotation={-90} origin="38, 38" />
      </Svg>
      <View style={styles.lock}><LockKeyhole size={21} color="#996321" strokeWidth={1.7} /></View>
    </View>
    <AppText weight="bold" style={styles.title}>Sign-in paused</AppText>
    {remaining != null ? <AppText style={styles.counter}>{formatLoginPause(remaining)}</AppText> : null}
    <AppText style={styles.description}>{remaining == null ? "Too many attempts. Please wait before trying again." : "Too many attempts. You can try again when the timer ends."}</AppText>
    <View style={styles.footer}>
      <AppText style={styles.hint}>Forgot your password?</AppText>
      <Pressable accessibilityRole="button" onPress={onReset} hitSlop={8}><AppText weight="semiBold" style={styles.link}>Reset it</AppText></Pressable>
    </View>
    {remaining == null ? <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}><AppText weight="semiBold" style={styles.link}>Back to sign-in</AppText></Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  surface: { marginTop: 12, paddingHorizontal: 18, paddingVertical: 22, borderRadius: 12, borderWidth: 1, borderColor: "#EEE5D6", backgroundColor: "#FFFCF7", alignItems: "center", gap: 8 },
  ring: { width: 76, height: 76, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  lock: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FBF0DE", alignItems: "center", justifyContent: "center" },
  title: { color: "#655441", fontSize: 14, lineHeight: 20 },
  counter: { color: "#172B2B", fontSize: 30, lineHeight: 36, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.6 },
  description: { color: "#697780", fontSize: 12, lineHeight: 19, textAlign: "center", maxWidth: 260 },
  footer: { marginTop: 9, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E9E2D8", alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 5 },
  hint: { color: "#718083", fontSize: 12, lineHeight: 18 },
  link: { color: "#02665E", fontSize: 12, lineHeight: 18 },
});
