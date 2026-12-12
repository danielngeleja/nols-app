import { AppButton, AppText, apiUploadFile, getErrorMessage, colors, spacing } from "@nolsaf/native-ui";
import * as ImagePicker from "expo-image-picker";
import { useRef, useState } from "react";
import { Alert, Image, Pressable, View } from "react-native";
import { useAuth } from "../../auth";
import { Choice } from "./propertyForm";
import { PHOTO_AREAS, type PhotoArea } from "./photoAreas";

export function PropertyPhotos({ photos, onChange, areas, onAreasChange, folder = "property-photos", onBusy }: { photos: string[]; onChange: (photos: string[]) => void; areas?: Record<string, PhotoArea>; onAreasChange?: (areas: Record<string, PhotoArea>) => void; folder?: string; onBusy?: (busy: boolean) => void }) {
  const { token } = useAuth(); const [busy, setBusy] = useState(false); const locked = useRef(false); const [error, setError] = useState("");
  const latest = useRef(photos); latest.current = photos;
  async function pick() {
    if (locked.current || !token) return; locked.current = true; setBusy(true); onBusy?.(true); setError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error("Allow photo-library access to choose photos.");
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 20, quality: 0.85 });
      if (result.canceled) return;
      for (const asset of result.assets) {
        if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) throw new Error("Choose photos no larger than 10 MB. Earlier successful uploads have been kept.");
        const uploaded = await apiUploadFile<{ secure_url?: string; url?: string }>("/api/uploads/cloudinary/upload", {
          token, fields: { folder: `properties/${folder}` }, file: { uri: asset.uri, name: asset.fileName || `property-${Date.now()}.jpg`, type: asset.mimeType || "image/jpeg", file: asset.file || null }
        });
        const url = uploaded.secure_url || uploaded.url;
        if (!url || !/^https:\/\//.test(url)) throw new Error("The upload did not return a valid photo URL.");
        latest.current = [...latest.current, url]; onChange(latest.current);
      }
    } catch (failure) { setError(getErrorMessage(failure, "Could not upload photos. Please try again.")); }
    finally { locked.current = false; setBusy(false); onBusy?.(false); }
  }
  return <View style={{ gap: spacing[3] }}>
    {photos.map((url, i) => <View key={`${url}-${i}`} style={{ gap: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: spacing[3] }}>
      <Image source={{ uri: url }} style={{ width: "100%", height: 140, borderRadius: 10 }} resizeMode="cover" />
      <View style={{ flexDirection: "row", gap: spacing[4] }}><AppText variant="caption" tone="muted">{i === 0 ? "Cover photo" : `Photo ${i + 1}`}</AppText>
        {i > 0 ? <Pressable disabled={busy} accessibilityRole="button" onPress={() => onChange([url, ...photos.filter((_, at) => at !== i)])}><AppText variant="caption" tone="primary">Make cover</AppText></Pressable> : null}
        <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => Alert.alert("Remove photo?", "Remove this photo from the draft?", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => { onChange(photos.filter((_, at) => at !== i)); if (areas) { const next = { ...areas }; delete next[url]; onAreasChange?.(next); } } }])}><AppText variant="caption" tone="danger">Remove</AppText></Pressable>
      </View>
      {areas && onAreasChange ? <Choice label="What this photo shows" value={areas[url] || ""} options={PHOTO_AREAS} onChange={area => onAreasChange({ ...areas, [url]: area as PhotoArea })} disabled={busy} /> : null}
    </View>)}
    {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    <AppButton title="Add photos" variant="secondary" loading={busy} onPress={() => void pick()} />
    <AppText variant="caption" tone="muted">Up to 10 MB per photo. Successful uploads remain if another photo fails.</AppText>
  </View>;
}
