import { BadgeCheck, Camera, Check, FileText, type LucideIcon, UserRound } from "lucide-react-native";
import type { ReactNode } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { NEEDS } from "../tours/travelGroup";
import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type Person = { fullName: string; photoUrl: string; documentType: string; documentNumber: string; nationality: string; dateOfBirth: string; documentUrl: string };
const TITLES: Record<string, string> = { PASSPORT: "Passport", NATIONAL_ID: "National ID", BIRTH_CERTIFICATE: "Birth certificate" };
export const shortDay = (value: string) => { const at = new Date(`${value}T00:00:00Z`); return value && !Number.isNaN(at.getTime()) ? at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : ""; };

/** The traveller's own document. It takes the shape of what they choose and fills as they write; the picture on it is touched to add one. */
export function TravellerCard({ person, relation, busy, onPhoto }: { person: Person; relation: string; busy: boolean; onPhoto: () => void }) {
  const kind = person.documentType, book = kind === "PASSPORT", paper = kind === "BIRTH_CERTIFICATE";
  const have = NEEDS.filter(({ key }) => person[key]).length, all = have === NEEDS.length;
  return (
    <View style={[styles.doc, book && styles.book, paper && styles.paper]}>
      <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 330 170" preserveAspectRatio="xMidYMid slice">
        {[0, 1, 2, 3, 4, 5].map((i) => <Path key={i} d={`M-10 ${70 + i * 17}c60-46 110 40 175 0s115 34 185-10`} stroke="#c9e6dd" strokeWidth={1.2} fill="none" />)}
        {[34, 27, 20].map((r) => <Circle key={r} cx={296} cy={134} r={r} stroke="#c3e2d8" strokeWidth={1.2} fill="none" />)}
      </Svg>
      <View style={styles.docTop}>
        <AppText variant="label" weight="extraBold" tone="primary" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.flex}>{TITLES[kind] ?? "Travel document"}</AppText>
        <View style={[styles.count, all && styles.countAll]}>
          {all ? <BadgeCheck color={colors.white} size={14} /> : null}
          <AppText variant="caption" weight="bold" tone={all ? "inverse" : "warning"} maxFontSizeMultiplier={1.15}>{all ? "Ready" : `${have} of ${NEEDS.length}`}</AppText>
        </View>
      </View>
      <View style={styles.docBody}>
        <Pressable accessibilityRole="button" accessibilityLabel={person.photoUrl ? "Change the photo" : "Add a photo, optional"} onPress={onPhoto}>
          <View style={styles.face}>{busy ? <ActivityIndicator color={colors.primary} /> : person.photoUrl ? <Image source={{ uri: person.photoUrl }} style={styles.fill} /> : <UserRound color="#8fc4b3" size={44} strokeWidth={1.6} />}</View>
          <View style={styles.camera}><Camera color={colors.white} size={14} /></View>
        </Pressable>
        <View style={styles.lines}>
          <View>
            <Fill value={person.fullName.trim()} big />
            <AppText variant="caption" tone="muted" numberOfLines={1}>{relation}</AppText>
          </View>
          <View style={styles.pair}><Said wide name="Nationality" value={person.nationality} /><Said name="Born" value={shortDay(person.dateOfBirth)} /></View>
          <Said name="Number" value={person.documentNumber} />
        </View>
      </View>
    </View>
  );
}
function Said({ name, value, wide }: { name: string; value: string; wide?: boolean }) {
  return <View style={[styles.flex, wide && styles.wide]}><AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.15}>{name}</AppText><Fill value={value} /></View>;
}
/** What is written, or the empty line that waits for it. */
function Fill({ value, big }: { value: string; big?: boolean }) {
  return value ? <AppText variant={big ? "body" : "label"} weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.15}>{value}</AppText> : <View style={[styles.empty, big && styles.emptyBig]} />;
}

/** The steps on one line, each with its mark. */
export function FormSteps({ steps, at, onStep }: { steps: Array<{ Icon: LucideIcon; name: string }>; at: number; onStep: (step: number) => void }) {
  return (
    <View style={styles.steps}>
      {steps.map(({ Icon, name }, i) => (
        <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => onStep(i)} style={styles.step}>
          {i ? <View style={[styles.wire, styles.left, i <= at && styles.wireOn]} /> : null}{i < steps.length - 1 ? <View style={[styles.wire, styles.right, i < at && styles.wireOn]} /> : null}
          <View style={[styles.node, i < at && styles.nodeDone, i === at && styles.nodeNow]}>{i < at ? <Check color={colors.white} size={16} strokeWidth={3} /> : <Icon color={i === at ? colors.primary : "#8fa9a0"} size={16} />}</View>
          <AppText variant="caption" weight={i === at ? "extraBold" : "semiBold"} tone={i <= at ? "primary" : "muted"} maxFontSizeMultiplier={1.15}>{name}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

/** Choices joined in one block, a picture over each name. */
export function Tiles({ options, value, across, label, onChoose }: { options: Array<{ key: string; label: string; Icon: LucideIcon }>; value: string; across: number; label: string; onChoose: (key: string) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.tiles}>
      {options.map(({ key, label: name, Icon }, i) => {
        const on = key === value;
        return (
          <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChoose(key)} style={[styles.tile, { width: `${100 / across}%` }, i % across > 0 && styles.tileLeft, i >= across && styles.tileTop, on && styles.tileOn]}>
            <Icon color={on ? colors.white : colors.primary} size={21} />
            <AppText variant="caption" weight={on ? "bold" : "semiBold"} tone={on ? "inverse" : "default"} numberOfLines={2} maxFontSizeMultiplier={1.1} style={styles.middle}>{name}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FormCard({ children }: { children: ReactNode }) { return <View style={styles.card}>{children}</View>; }

/** One line of the form: its mark, its name, and where the answer goes. */
export function FormRow({ Icon, name, done, error, tall, children }: { Icon: LucideIcon; name: string; done?: boolean; error?: string | null; tall?: boolean; children: ReactNode }) {
  return (
    <View style={styles.rowWrap}>
      <View style={[styles.row, tall && styles.rowTall]}>
        <View style={[styles.mark, done && styles.markOn]}><Icon color={done ? colors.white : colors.primary} size={16} /></View>
        <AppText variant="label" weight="semiBold" maxFontSizeMultiplier={1.15} style={styles.name}>{name}</AppText>
        <View style={styles.flex}>{children}</View>
      </View>
      {error ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger" style={styles.error}>{error}</AppText> : null}
    </View>
  );
}

export function FormInput({ bad, style, ...props }: TextInputProps & { bad?: boolean }) {
  return <TextInput placeholderTextColor={colors.softText} maxFontSizeMultiplier={1.3} {...props} style={[styles.input, bad && styles.bad, style]} />;
}

/** Day, month and year joined in one box. */
export function DateBox({ parts, onPart }: { parts: Array<{ key: "day" | "month" | "year"; text: string; set: boolean; label: string }>; onPart: (key: "day" | "month" | "year") => void }) {
  return (
    <View style={styles.dates}>
      {parts.map(({ key, text, set, label }, i) => (
        <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} onPress={() => onPart(key)} style={({ pressed }) => [styles.date, i > 0 && styles.dateLine, pressed && styles.pressed]}>
          <AppText variant="bodySmall" weight={set ? "bold" : "regular"} tone={set ? "default" : "soft"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{text}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

const isPicture = (name: string) => /\.(jpe?g|png|webp|gif|heic)$/i.test(name);
/** The frame the document is laid in: four corners, the picture or the file once it is there. */
export function PaperSlot({ url, name, busy, onPick, onRemove }: { url: string; name: string; busy: boolean; onPick: () => void; onRemove: () => void }) {
  const picture = Boolean(url) && isPicture(name);
  return (
    <View style={[styles.slot, url ? styles.slotDone : null]}>
      <Pressable accessibilityRole="button" accessibilityLabel={url ? `${name || "Document"}. Replace it` : "Add the ID, a photo or a PDF"} onPress={onPick} style={({ pressed }) => [styles.slotIn, pressed && styles.pressed]}>
        <View style={styles.frame}>
          {(["tl", "tr", "bl", "br"] as const).map((corner) => <View key={corner} style={[styles.corner, styles[corner]]} />)}
          {busy ? <ActivityIndicator color={colors.primary} /> : picture ? <Image source={{ uri: url }} style={styles.thumb} /> : url ? <FileText color={colors.primary} size={26} /> : <Camera color={colors.primary} size={24} />}
        </View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{url ? name || "Document added" : "Add the ID itself"}</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{url ? "Touch to replace" : "A photo or a PDF"}</AppText>
        </View>
      </Pressable>
      {url ? <Pressable accessibilityRole="button" accessibilityLabel="Remove the document" onPress={onRemove} hitSlop={8} style={styles.remove}><AppText variant="label" weight="bold" tone="danger">Remove</AppText></Pressable> : null}
    </View>
  );
}

/** What the operator needs, each one ticked or still open. Touching it goes there. */
export function NeedsLine({ person, onOpen }: { person: Person; onOpen: () => void }) {
  const all = NEEDS.every(({ key }) => person[key]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={all ? "Your operator has all they need" : "Complete the document"} disabled={all} onPress={onOpen} style={[styles.card, styles.needs]}>
      <View style={styles.needsLine}>
        {NEEDS.map(({ key, name }, i) => {
          const on = Boolean(person[key]);
          return (
            <View key={key} style={styles.step}>
              {i ? <View style={[styles.wire, styles.left, on && Boolean(person[NEEDS[i - 1].key]) && styles.wireOn]} /> : null}{i < NEEDS.length - 1 ? <View style={[styles.wire, styles.right, on && Boolean(person[NEEDS[i + 1].key]) && styles.wireOn]} /> : null}
              <View style={[styles.node, on ? styles.nodeDone : styles.nodeOpen]}>{on ? <Check color={colors.white} size={16} strokeWidth={3} /> : <View style={styles.dot} />}</View>
              <AppText variant="caption" weight="semiBold" tone={on ? "default" : "warning"} maxFontSizeMultiplier={1.1} style={styles.middle}>{name}</AppText>
            </View>
          );
        })}
      </View>
      <AppText variant="label" tone="muted" style={styles.middle}>{all ? "Your operator has all they need." : "You can save now and finish later."}</AppText>
    </Pressable>
  );
}

const LINE = "#dfebe7", EDGE = "#a9cfc3";
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  wide: { flex: 1.3 },
  fill: { width: "100%", height: "100%" },
  middle: { textAlign: "center" },
  pressed: { opacity: 0.6 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  doc: { overflow: "hidden", borderRadius: 14, borderWidth: 1.5, borderColor: "#8fc4b3", backgroundColor: "#eef8f5" },
  book: { borderRadius: 6, borderTopWidth: 7, borderTopColor: colors.primary },
  paper: { borderRadius: 3, borderWidth: 4, borderColor: "#c3e2d8" },
  docTop: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: "#c6ddd5" },
  count: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, borderRadius: 11, backgroundColor: "#fff1da" },
  countAll: { backgroundColor: colors.primary },
  docBody: { flexDirection: "row", gap: 14, padding: 12 },
  face: { width: 84, height: 104, overflow: "hidden", alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: EDGE, backgroundColor: colors.white },
  camera: { position: "absolute", right: -7, bottom: -5, width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white, backgroundColor: colors.primary },
  lines: { flex: 1, minWidth: 0, justifyContent: "space-between", gap: 5 },
  pair: { flexDirection: "row", gap: 8 },
  empty: { width: "76%", height: 2, marginTop: 9, marginBottom: 7, borderRadius: 1, backgroundColor: "#9cc7ba" },
  emptyBig: { width: "88%", marginTop: 13, marginBottom: 9 },
  steps: { flexDirection: "row", paddingHorizontal: spacing[4], paddingTop: spacing[1], paddingBottom: spacing[3] },
  step: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  wire: { position: "absolute", top: 15, width: "50%", height: 2, backgroundColor: "#cfe0da" },
  wireOn: { backgroundColor: colors.primary },
  left: { left: 0 },
  right: { right: 0 },
  node: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#cfe0da", backgroundColor: colors.white },
  nodeDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  nodeNow: { borderColor: colors.primary, backgroundColor: "#dff2ec" },
  nodeOpen: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#dba96a" },
  tiles: { flexDirection: "row", flexWrap: "wrap", overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: EDGE, backgroundColor: colors.white },
  tile: { minHeight: 70, alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 3, paddingVertical: 8, borderColor: "#d3e4de" },
  tileLeft: { borderLeftWidth: 1 },
  tileTop: { borderTopWidth: 1 },
  tileOn: { backgroundColor: colors.primary },
  rowWrap: { borderBottomWidth: 1, borderColor: LINE },
  row: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 11, paddingVertical: 8 },
  rowTall: { alignItems: "flex-start" },
  mark: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#e4f3ee" },
  markOn: { backgroundColor: colors.primary },
  name: { width: 76 },
  error: { paddingHorizontal: 11, paddingBottom: 8 },
  input: { minHeight: 42, paddingHorizontal: 11, paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1, borderColor: EDGE, backgroundColor: colors.white, color: colors.ink, fontFamily: fonts.semiBold, fontSize: 15 },
  bad: { borderColor: colors.danger },
  dates: { minHeight: 42, flexDirection: "row", overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: EDGE, backgroundColor: colors.white },
  date: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  dateLine: { borderLeftWidth: 1, borderColor: "#d3e4de" },
  slot: { flexDirection: "row", alignItems: "center", padding: 11 },
  slotDone: { backgroundColor: "#eef8f5" },
  slotIn: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  frame: { width: 84, height: 60, alignItems: "center", justifyContent: "center", backgroundColor: "#f4faf8" },
  thumb: { width: 72, height: 48, borderRadius: 4 },
  corner: { position: "absolute", width: 14, height: 14, borderColor: colors.primary },
  tl: { left: 0, top: 0, borderLeftWidth: 2.5, borderTopWidth: 2.5, borderTopLeftRadius: 5 },
  tr: { right: 0, top: 0, borderRightWidth: 2.5, borderTopWidth: 2.5, borderTopRightRadius: 5 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 2.5, borderBottomWidth: 2.5, borderBottomLeftRadius: 5 },
  br: { right: 0, bottom: 0, borderRightWidth: 2.5, borderBottomWidth: 2.5, borderBottomRightRadius: 5 },
  remove: { minHeight: 40, justifyContent: "center", paddingLeft: 10 },
  needs: { gap: 10, paddingVertical: spacing[3], paddingHorizontal: 6 },
  needsLine: { flexDirection: "row" }
});
