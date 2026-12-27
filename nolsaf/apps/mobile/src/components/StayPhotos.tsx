import * as DocumentPicker from "expo-document-picker";
import { Camera, LockKeyhole, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { MAX_PHOTO_BYTES, PickedPhoto, photoMime, removePickerCopy } from "../lib/pickedPhoto";
import { saveConditionPhotos, TenantStay, uploadConditionPhoto } from "../properties/longStayApi";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { ImmersivePhotoViewer } from "./ImmersivePhotoViewer";
import { RemoteImage } from "./RemoteImage";

const MOST = 12;
const OPEN = ["MOVE_IN", "ACTIVE", "ENDING", "DISPUTED"];

/** How the home looked: each side's photos, kept as proof that nobody can change. */
export function StayPhotos({ stay, token, onSaved }: { stay: TenantStay; token: string; onSaved: () => Promise<unknown> }) {
  const [picked, setPicked] = useState<PickedPhoto[]>([]);
  const [saving, setSaving] = useState(0);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<{ title: string; images: string[]; index: number } | null>(null);
  const picking = useRef(false);
  const draft = useRef<PickedPhoto[]>([]);
  /** A photo that already arrived is not sent again when the next one fails. */
  const sent = useRef(new Map<string, string>());
  const working = useRef(false);
  useEffect(() => () => { if (!working.current) draft.current.forEach(removePickerCopy); }, []);

  const saved = stay.events.filter((event) => event.type === "CONDITION_PHOTOS");
  const sides = [
    { title: "Your photos", images: saved.filter((event) => event.by === "YOU").flatMap((event) => event.photos ?? []) },
    { title: "The landlord's photos", images: saved.filter((event) => event.by === "THEM").flatMap((event) => event.photos ?? []) }
  ].filter((side) => side.images.length);
  const canAdd = OPEN.includes(stay.status);
  if (!canAdd && !sides.length) return null;

  function keep(next: PickedPhoto[]) {
    draft.current = next;
    setPicked(next);
  }
  function drop(photo: PickedPhoto) {
    removePickerCopy(photo);
    keep(draft.current.filter((other) => other !== photo));
  }
  function close() {
    draft.current.forEach(removePickerCopy);
    keep([]);
    setError("");
  }

  async function pick() {
    if (picking.current || working.current) return;
    picking.current = true;
    setError("");
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "image/png"], copyToCacheDirectory: true, multiple: true });
      if (result.canceled) return;
      const good: PickedPhoto[] = [];
      let large = 0;
      let other = 0;
      let extra = 0;
      for (const asset of result.assets) {
        const mime = photoMime(asset);
        const photo: PickedPhoto = { asset, mime: mime ?? "image/jpeg" };
        if (mime && (asset.size ?? 0) <= MAX_PHOTO_BYTES && draft.current.length + good.length < MOST) good.push(photo);
        else {
          if (!mime) other += 1;
          else if ((asset.size ?? 0) > MAX_PHOTO_BYTES) large += 1;
          else extra += 1;
          removePickerCopy(photo);
        }
      }
      keep([...draft.current, ...good]);
      setError([
        large ? `${large === 1 ? "1 photo is" : `${large} photos are`} larger than 2 MB. Choose smaller ones, or screenshots of them.` : "",
        other ? "Only JPG and PNG photos can be added." : "",
        extra ? `Up to ${MOST} photos at a time. Save these, then add more.` : ""
      ].filter(Boolean).join(" "));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open your photos.");
    } finally {
      picking.current = false;
    }
  }

  async function save() {
    if (working.current || !draft.current.length) return;
    working.current = true;
    setError("");
    const photos = draft.current;
    try {
      const urls: string[] = [];
      for (const [i, { asset, mime }] of photos.entries()) {
        setSaving(i + 1);
        const url = sent.current.get(asset.uri) ?? await uploadConditionPhoto(token, { uri: asset.uri, name: asset.name || `home-${i + 1}.jpg`, type: mime, file: asset.file });
        sent.current.set(asset.uri, url);
        urls.push(url);
      }
      await saveConditionPhotos(token, stay.ref, urls);
      sent.current.clear();
      close();
      await onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the photos. Try again.");
    } finally {
      working.current = false;
      setSaving(0);
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <AppText accessibilityRole="header" variant="bodySmall" weight="bold">How the home looked</AppText>
          <AppText variant="label" tone="muted">{sides.length ? "Kept as proof. Nobody can change them." : "Photograph walls, floors, water and lights before you unpack."}</AppText>
        </View>
        {canAdd ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Add photos of the home" onPress={() => void pick()} style={styles.add}>
            <Camera size={18} color={colors.primary} />
            <AppText variant="label" weight="semiBold" tone="primary">Add</AppText>
          </Pressable>
        ) : null}
      </View>
      {error && !picked.length ? <AppText variant="label" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      {sides.map(({ title, images }) => (
        <View key={title} style={styles.side}>
          <AppText variant="label" weight="medium" tone="muted">{title}</AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {images.map((uri, index) => (
              <Pressable key={`${index}-${uri}`} accessibilityRole="imagebutton" accessibilityLabel={`${title}, ${index + 1} of ${images.length}`} onPress={() => setViewer({ title, images, index })}>
                <RemoteImage uri={uri} style={styles.photo} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ))}

      {picked.length ? (
        <ActionSheet title={picked.length === 1 ? "Save this photo?" : `Save these ${picked.length} photos?`} busy={saving > 0} onClose={close}>
          <View style={styles.grid}>
            {picked.map((photo, i) => (
              <View key={photo.asset.uri}>
                <Image accessibilityLabel={`Photo ${i + 1}`} source={{ uri: photo.asset.uri }} resizeMode="cover" style={styles.photo} />
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} disabled={saving > 0} onPress={() => drop(photo)} style={styles.drop}><X size={14} color={colors.white} /></Pressable>
              </View>
            ))}
          </View>
          <View style={styles.note}>
            <LockKeyhole size={16} color={colors.primary} />
            <AppText variant="label" tone="muted" style={styles.flex}>The landlord and NoLSAF can see them. After you save, nobody can change or remove them.</AppText>
          </View>
          {error ? <AppText variant="label" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
          <AppButton title="Save as proof" loading={saving > 0} onPress={() => void save()} />
          {saving ? <AppText variant="label" tone="muted" accessibilityLiveRegion="polite" style={styles.center}>{`Saving ${saving} of ${picked.length}`}</AppText> : <AppButton title="Add more" variant="ghost" disabled={picked.length >= MOST} onPress={() => void pick()} />}
        </ActionSheet>
      ) : null}
      {viewer ? (
        <Modal visible statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => setViewer(null)}>
          <ImmersivePhotoViewer images={viewer.images} initialIndex={viewer.index} title={viewer.title} onClose={() => setViewer(null)} />
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  root: { gap: spacing[2] },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  add: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm },
  side: { gap: spacing[1] },
  strip: { gap: spacing[2] },
  photo: { width: 76, height: 76, borderRadius: 6, overflow: "hidden" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  drop: { position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(12, 28, 34, 0.7)" },
  note: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] }
});
