import { ArrowLeft, Bookmark } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { FlatList, Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { buildLongStayPhotoTourSections, buildPhotoTourSections, type PhotoTourSection } from "../properties/photoTour";
import type { RoomSpec } from "../properties/types";
import { colors } from "../theme";
import { ImmersivePhotoViewer } from "./ImmersivePhotoViewer";

const PHOTO_GAP = 6;

type AlbumRow =
  | { kind: "title"; key: string; title: string }
  | { kind: "photos"; key: string; imageIndexes: number[] };

function buildAlbumRows(sections: PhotoTourSection[], compact: boolean): AlbumRow[] {
  const rows: AlbumRow[] = [];
  sections.forEach((section, sectionIndex) => {
    rows.push({ kind: "title", key: `title-${sectionIndex}`, title: section.title });
    let position = 0;
    while (position < section.imageIndexes.length) {
      const pair = (compact || position % 4 === 1) && position + 1 < section.imageIndexes.length;
      const imageIndexes = section.imageIndexes.slice(position, position + (pair ? 2 : 1));
      rows.push({ kind: "photos", key: `photos-${sectionIndex}-${position}`, imageIndexes });
      position += imageIndexes.length;
    }
  });
  return rows;
}

export function PhotoTour({
  images,
  roomsSpec = [],
  homePhotoAreas,
  sections: givenSections,
  initialIndex,
  startInViewer = false,
  title,
  saved,
  onToggleSave,
  onClose
}: {
  images: string[];
  roomsSpec?: RoomSpec[];
  /** Longstay provides a photo area map or null for older listings. */
  homePhotoAreas?: Record<string, string> | null;
  /** Ready-made sections (tours group by uploaded photo category). Overrides roomsSpec. */
  sections?: PhotoTourSection[];
  initialIndex: number;
  /** Open straight into the full screen viewer at initialIndex instead of the album. */
  startInViewer?: boolean;
  title: string;
  saved?: boolean;
  onToggleSave?: () => void;
  onClose: (index: number) => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const longStay = homePhotoAreas !== undefined;
  const [selectedSection, setSelectedSection] = useState<number | null>(null);
  const sections = useMemo(
    () => givenSections ?? (homePhotoAreas === undefined
      ? buildPhotoTourSections(images, roomsSpec)
      : buildLongStayPhotoTourSections(images, roomsSpec, homePhotoAreas)),
    [givenSections, images, roomsSpec, homePhotoAreas]
  );
  const rows = useMemo(() => buildAlbumRows(
    selectedSection !== null && sections[selectedSection] ? [sections[selectedSection]] : sections,
    longStay
  ), [sections, selectedSection, longStay]);
  const orderedIndexes = useMemo(() => sections.flatMap((section) => section.imageIndexes), [sections]);
  const viewerImages = useMemo(() => orderedIndexes.map((index) => images[index]), [images, orderedIndexes]);
  const selectedSourceIndex = useRef(initialIndex);
  const [viewerIndex, setViewerIndex] = useState<number | null>(() => {
    if (!startInViewer) return null;
    const at = orderedIndexes.indexOf(initialIndex);
    return at >= 0 ? at : null;
  });
  const contentWidth = width - 32;
  const halfWidth = (contentWidth - PHOTO_GAP) / 2;

  function openPhoto(sourceIndex: number) {
    selectedSourceIndex.current = sourceIndex;
    const next = orderedIndexes.indexOf(sourceIndex);
    if (next >= 0) setViewerIndex(next);
  }

  function closeViewer(index: number) {
    selectedSourceIndex.current = orderedIndexes[index] ?? selectedSourceIndex.current;
    setViewerIndex(null);
  }

  function closeTour() {
    if (viewerIndex !== null) {
      closeViewer(viewerIndex);
    } else {
      onClose(selectedSourceIndex.current);
    }
  }

  function photoTile(sourceIndex: number, tileWidth: number, tileHeight: number) {
    return (
      <Pressable
        key={`${sourceIndex}-${images[sourceIndex]}`}
        accessibilityRole="button"
        accessibilityLabel={`Open photo ${sourceIndex + 1} of ${images.length} full screen`}
        onPress={() => openPhoto(sourceIndex)}
        style={[styles.photoTile, { width: tileWidth, height: tileHeight }]}
      >
        <Image source={{ uri: images[sourceIndex] }} resizeMode="cover" style={styles.photoImage} />
      </Pressable>
    );
  }

  function renderRow({ item }: { item: AlbumRow }) {
    if (item.kind === "title") {
      return (
        <Text accessibilityRole="header" style={[styles.sectionTitle, longStay && styles.homeSectionTitle, item.key === "title-0" && styles.firstSectionTitle]}>
          {item.title}
        </Text>
      );
    }
    if (item.imageIndexes.length === 2) {
      return (
        <View style={[styles.pair, styles.photoRow]}>
          {item.imageIndexes.map((sourceIndex) => photoTile(sourceIndex, halfWidth, Math.round(halfWidth * (longStay ? 0.86 : 0.68))))}
        </View>
      );
    }
    return <View style={styles.photoRow}>{photoTile(item.imageIndexes[0], contentWidth, Math.round(contentWidth * 0.63))}</View>;
  }

  function categoryButton(label: string, section: number | null) {
    const selected = selectedSection === section;
    return (
      <Pressable
        key={section ?? "all"}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        style={[styles.category, selected && styles.categorySelected]}
        onPress={() => setSelectedSection(section)}
      >
        <Text style={[styles.categoryText, selected && styles.categoryTextSelected]}>{label}</Text>
      </Pressable>
    );
  }

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={closeTour}
    >
      <StatusBar hidden={viewerIndex !== null} barStyle="dark-content" backgroundColor="#ffffff" />
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close photo tour" onPress={closeTour} hitSlop={8} style={styles.headerButton}>
            <ArrowLeft size={24} color="#17191c" />
          </Pressable>
          <Text style={styles.headerTitle}>Photo tour</Text>
          {onToggleSave ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={saved ? "Remove from saved" : "Save stay"}
              onPress={onToggleSave}
              hitSlop={8}
              style={styles.headerButton}
            >
              <Bookmark size={23} color="#17191c" fill={saved ? "#17191c" : "transparent"} />
            </Pressable>
          ) : <View style={styles.headerButton} />}
        </View>
        {longStay && sections.length > 1 ? (
          <View style={styles.categoryBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryContent}>
              {categoryButton("All photos", null)}
              {sections.map(({ title: label }, index) => categoryButton(label, index))}
            </ScrollView>
          </View>
        ) : null}
        <FlatList
          key={selectedSection ?? "all"}
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.scrollContent, longStay && styles.homeScrollContent, { paddingBottom: insets.bottom + 48 }]}
          initialNumToRender={7}
          maxToRenderPerBatch={6}
          windowSize={5}
        />
        {viewerIndex !== null ? (
          <ImmersivePhotoViewer
            images={viewerImages}
            initialIndex={viewerIndex}
            title={title}
            onIndexChange={setViewerIndex}
            onClose={closeViewer}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#ffffff" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingBottom: 10, backgroundColor: "#ffffff" },
  headerButton: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontSize: 20, fontWeight: "600", color: "#17191c" },
  scrollContent: { paddingHorizontal: 16, paddingTop: 30 },
  homeScrollContent: { paddingTop: 20 },
  sectionTitle: { marginBottom: 22, marginTop: 46, fontSize: 26, fontWeight: "700", color: "#17191c" },
  firstSectionTitle: { marginTop: 0 },
  homeSectionTitle: { marginTop: 24, marginBottom: 12, fontSize: 20, color: colors.ink },
  categoryBar: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  categoryContent: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  category: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  categorySelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  categoryText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  categoryTextSelected: { color: colors.white },
  photoRow: { marginBottom: PHOTO_GAP },
  pair: { flexDirection: "row", gap: PHOTO_GAP },
  photoTile: { overflow: "hidden", borderRadius: 18, backgroundColor: "#edf1f0" },
  photoImage: { width: "100%", height: "100%" }
});
