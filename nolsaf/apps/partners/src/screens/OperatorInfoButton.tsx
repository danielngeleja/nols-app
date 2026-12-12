import { AppText } from "@nolsaf/native-ui";
import { CircleHelp, Info, X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type GuideSection = { title: string; text: string };
export function OperatorInfoButton({ title, text, sections, iconColor = "#739083" }: { title: string; text?: string; sections?: GuideSection[]; iconColor?: string }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`About ${title}`} onPress={() => setOpen(true)} style={s.trigger}><CircleHelp size={19} color={iconColor} /></Pressable>
    {open ? <Modal transparent animationType="fade" visible onRequestClose={() => setOpen(false)} statusBarTranslucent>
      <View style={s.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss guide" onPress={() => setOpen(false)} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={s.handle} />
          <View style={s.header}><View style={s.icon}><Info size={21} color="#137866" /></View><AppText style={s.eyebrow}>WORKSPACE GUIDE</AppText><Pressable accessibilityRole="button" accessibilityLabel="Close guide" onPress={() => setOpen(false)} style={s.close}><X size={19} color="#698271" /></Pressable></View>
          <AppText accessibilityRole="header" style={s.title}>{title}</AppText>
          <ScrollView style={s.scroll} showsVerticalScrollIndicator={false} contentContainerStyle={s.body}>
            {text ? <AppText style={s.text}>{text}</AppText> : null}
            {sections?.map((section, index) => <View key={section.title} style={s.section}><View style={s.rail}><View style={s.number}><AppText style={s.numberText}>{index + 1}</AppText></View>{index < sections.length - 1 ? <View style={s.line} /> : null}</View><View style={s.sectionCopy}><AppText style={s.sectionTitle}>{section.title}</AppText><AppText style={s.sectionText}>{section.text}</AppText></View></View>)}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={s.done}><AppText style={s.doneText}>Got it</AppText></Pressable>
        </View>
      </View>
    </Modal> : null}
  </>;
}
const s = StyleSheet.create({
  trigger: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(8, 30, 24, 0.45)" },
  sheet: { backgroundColor: "#FAFCF7", borderTopLeftRadius: 12, borderTopRightRadius: 12, maxHeight: "85%", paddingHorizontal: 22, paddingTop: 10 },
  handle: { width: 35, height: 3, borderRadius: 2, backgroundColor: "#CFDCD0", alignSelf: "center", marginBottom: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 }, icon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", backgroundColor: "#E6F1E7", borderRadius: 6 },
  eyebrow: { flex: 1, fontSize: 9, letterSpacing: 1.3, fontWeight: "600", color: "#83997F" }, close: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, lineHeight: 29, fontWeight: "700", color: "#214D3A", marginTop: 16, marginBottom: 16 },
  scroll: { flexGrow: 0, flexShrink: 1 }, body: { paddingBottom: 7 }, text: { fontSize: 13, lineHeight: 22, color: "#6B836F", paddingBottom: 16 },
  section: { flexDirection: "row", gap: 12 }, rail: { width: 27, alignItems: "center" }, number: { width: 26, height: 26, alignItems: "center", justifyContent: "center", backgroundColor: "#E7EFDF", borderRadius: 13 }, numberText: { fontSize: 11, fontWeight: "700", color: "#65894F" }, line: { flex: 1, width: 1, backgroundColor: "#DCE8D4", marginVertical: 5 },
  sectionCopy: { flex: 1, gap: 5, paddingBottom: 20 }, sectionTitle: { fontSize: 13, fontWeight: "700", lineHeight: 19, color: "#3F6549" }, sectionText: { fontSize: 12, lineHeight: 20, color: "#7A9078" },
  done: { height: 47, backgroundColor: "#126E5E", borderRadius: 6, alignItems: "center", justifyContent: "center", marginTop: 8 }, doneText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
});
