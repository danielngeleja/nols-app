import { AppText } from "@nolsaf/native-ui";
import { Images } from "lucide-react-native";
import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import { PhotoTour } from "../../../mobile/src/components/PhotoTour";

export function OperatorPhotoTour({ images, title }: { images: string[]; title: string }) {
  const [open, setOpen] = useState(false);
  if (!images.length) return <AppText variant="caption" tone="muted">No operator photos saved.</AppText>;
  return <View style={{ gap: 10 }}>
    <AppText variant="bodySmall" weight="bold">Photo tour</AppText>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open photo tour, ${images.length} photos`} onPress={() => setOpen(true)} style={{ overflow: "hidden", borderRadius: 8, backgroundColor: "#E4ECE7" }}>
      <Image source={{ uri: images[0] }} resizeMode="cover" style={{ width: "100%", aspectRatio: 16 / 9 }} />
      <View style={{ position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 5, backgroundColor: "rgba(5,35,29,0.9)" }}><Images size={16} color="#FFFFFF" /><AppText variant="caption" weight="semiBold" style={{ color: "#FFFFFF" }}>{images.length} {images.length === 1 ? "photo" : "photos"}</AppText></View>
    </Pressable>
    {open ? <PhotoTour images={images} sections={[{ title: "Company photos", imageIndexes: images.map((_, index) => index) }]} initialIndex={0} startInViewer={false} title={title} onClose={() => setOpen(false)} /> : null}
  </View>;
}
