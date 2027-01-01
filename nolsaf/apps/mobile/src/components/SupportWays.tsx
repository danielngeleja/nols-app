import AsyncStorage from "@react-native-async-storage/async-storage";
import { BookOpen, ChevronRight, Mail, MessageCircle, Phone, type LucideIcon } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";

import { apiRequest } from "../lib/apiClient";
import { colors, spacing } from "../theme";
import { whatsappNumber } from "../transport";
import { AppText } from "./AppText";
import { PageLoading } from "./PageLoading";

type Support = { supportEmail?: string | null; supportPhone?: string | null };

const KEY = "nolsaf.support";
/** Only until this phone has once heard our contacts from the server. */
const FIRST: Required<Support> = { supportEmail: "support@nolsaf.com", supportPhone: "+255765012370" };

const open = (url: string, shown: string) => void Linking.openURL(url).catch(() => Alert.alert("Could not open", shown));

/** Calls NoLSAF on the number the server gave this phone last. */
export async function callNoLSAF() {
  const saved = await AsyncStorage.getItem(KEY).then((value) => (value ? (JSON.parse(value) as Support) : null)).catch(() => null);
  const fresh = saved?.supportPhone ? saved : await apiRequest<Support>("/api/public/support", { timeoutMs: 4000 }).catch(() => null);
  const phone = fresh?.supportPhone || FIRST.supportPhone!;
  open(`tel:${phone.replace(/[^\d+]/g, "")}`, phone);
}

/** The ways to reach us on one line. The last contacts heard are kept, as a call needs no internet. */
export function SupportWays({ onHelp }: { onHelp: () => void }) {
  const [support, setSupport] = useState<Support | null>(null);

  const load = useCallback(async () => {
    try {
      const fresh = await apiRequest<Support>("/api/public/support");
      if (!fresh?.supportPhone && !fresh?.supportEmail) throw new Error("No contacts");
      setSupport(fresh);
      void AsyncStorage.setItem(KEY, JSON.stringify(fresh)).catch(() => undefined);
    } catch {
      const saved = await AsyncStorage.getItem(KEY).then((value) => (value ? (JSON.parse(value) as Support) : null)).catch(() => null);
      setSupport((now) => now ?? saved ?? FIRST);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!support) return <View style={styles.loading}><PageLoading label="Loading our contacts" /></View>;

  const email = support.supportEmail || FIRST.supportEmail!;
  const phone = support.supportPhone || FIRST.supportPhone!;
  const ways: Array<{ Icon: LucideIcon; name: string; text: string; go: () => void }> = [
    { Icon: MessageCircle, name: "WhatsApp", text: phone, go: () => open(`https://wa.me/${whatsappNumber(phone)}`, phone) },
    { Icon: Phone, name: "Call us", text: phone, go: () => open(`tel:${phone.replace(/[^\d+]/g, "")}`, phone) },
    { Icon: Mail, name: "Email", text: email, go: () => open(`mailto:${email}`, email) },
    { Icon: BookOpen, name: "Help Center", text: "Find the answer yourself", go: onHelp }
  ];

  return (
    <View>
      {ways.map(({ Icon, name, text, go }, i) => (
        <Pressable key={name} accessibilityRole="button" accessibilityLabel={`${name}, ${text}`} onPress={go} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <View style={styles.rail}>
            {i ? <View style={[styles.line, styles.up]} /> : null}
            {i < ways.length - 1 ? <View style={[styles.line, styles.down]} /> : null}
            <View style={[styles.mark, i === 0 && styles.first]}><Icon color={i ? colors.primary : colors.white} size={20} /></View>
          </View>
          <View style={styles.words}>
            <AppText variant="body" weight="semiBold">{name}</AppText>
            <AppText variant="label" tone="muted" numberOfLines={1}>{text}</AppText>
          </View>
          <ChevronRight color={colors.mutedText} size={18} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: spacing[8] },
  row: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  pressed: { opacity: 0.6 },
  rail: { alignSelf: "stretch", width: 46, alignItems: "center", justifyContent: "center" },
  line: { position: "absolute", left: 22, width: 2, height: "50%", backgroundColor: colors.brand[200] },
  up: { top: 0 },
  down: { bottom: 0 },
  mark: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  first: { borderColor: colors.primary, backgroundColor: colors.primary },
  words: { flex: 1, minWidth: 0, gap: 1 }
});
