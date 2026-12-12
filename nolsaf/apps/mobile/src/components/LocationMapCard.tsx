import { ExternalLink, MapPin, Maximize2, Minus, Plus, X } from "lucide-react-native";
import { useState } from "react";
import { Image, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { env } from "../lib/env";
import { colors, radius, shadows, spacing } from "../theme";
import { AppText } from "./AppText";
import { SheetModal } from "./SheetModal";

type LocationMapCardProps = {
  latitude: number | null;
  longitude: number | null;
  address: string;
  precision?: "EXACT" | "APPROXIMATE";
  radiusMeters?: number | null;
  exploreArea?: boolean;
};

/**
 * Lightweight location card. Uses the Mapbox Static Images API (a single image,
 * no live GL rendering) so there is no battery drain or device heat. Exact
 * locations can open the native maps app; private homes show only an area.
 */
export function LocationMapCard({ latitude, longitude, address, precision, radiusMeters, exploreArea = false }: LocationMapCardProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const [zoomSteps, setZoomSteps] = useState(0);
  const [failedUrl, setFailedUrl] = useState("");
  const [mapWidth, setMapWidth] = useState(0);
  const hasCoords = typeof latitude === "number" && Number.isFinite(latitude) && typeof longitude === "number" && Number.isFinite(longitude);
  // Older API responses without a precision flag must not become exact pins.
  const approximate = precision !== "EXACT";
  const radius = typeof radiusMeters === "number" && Number.isFinite(radiusMeters) && radiusMeters > 0 ? radiusMeters : 500;
  const token = env.mapboxToken;

  const canExplore = exploreArea && approximate && hasCoords && Boolean(token);
  const imgW = Math.min(640, Math.max(1, Math.round(mapWidth || width - spacing[4] * 2)));
  const imgH = exploreArea ? 224 : 170;
  const latitudeCosine = hasCoords ? Math.max(0.2, Math.cos(((latitude ?? 0) * Math.PI) / 180)) : 1;
  const pin = hasCoords && !approximate ? `pin-l+02665e(${longitude},${latitude})/` : "";

  function openMaps() {
    if (!hasCoords || approximate) return;
    const label = encodeURIComponent(address || "Property");
    const url =
      Platform.OS === "ios"
        ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${label}`
        : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
    Linking.openURL(url).catch(() => undefined);
  }

  function renderMap(displayWidth: number, displayHeight: number, fullscreen = false) {
    const requestWidth = Math.max(1, Math.min(640, Math.round(displayWidth)));
    const requestHeight = Math.max(1, Math.min(640, Math.round(displayHeight)));
    const zoom = approximate
      ? Number(Math.max(11, Math.min(16, Math.log2((40_075_016.686 * latitudeCosine * Math.min(requestWidth, requestHeight) * 0.3) / (512 * radius)) + zoomSteps)).toFixed(1))
      : 14;
    const metresPerPixel = (40_075_016.686 * latitudeCosine) / (512 * 2 ** zoom);
    const imageScale = Math.max(displayWidth / requestWidth, displayHeight / requestHeight);
    const circleSize = Math.round((2 * radius) / metresPerPixel * imageScale);
    const mapUrl = hasCoords && token
      ? `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/${pin}${longitude},${latitude},${zoom},0/${requestWidth}x${requestHeight}@2x?access_token=${encodeURIComponent(token)}`
      : "";
    const mapVisible = Boolean(mapUrl && failedUrl !== mapUrl);
    return (
    <>
      {mapVisible ? (
        <Image source={{ uri: mapUrl }} style={styles.map} resizeMode="cover" onError={() => setFailedUrl(mapUrl)}
          accessibilityLabel={approximate ? "Map of the property’s approximate neighbourhood" : "Map of the property"} />
      ) : (
        <View style={styles.placeholder}>
          <MapPin color={colors.primary} size={28} />
          <AppText variant="caption" tone="muted">
            {approximate ? "Approximate location" : "Tap to open in maps"}
          </AppText>
        </View>
      )}
      {approximate && mapVisible ? (
        <>
          <View
            pointerEvents="none"
            style={[styles.approximateCircle, {
              width: circleSize,
              height: circleSize,
              borderRadius: circleSize / 2,
              marginLeft: -circleSize / 2,
              marginTop: -circleSize / 2
            }]}
          />
          <View style={styles.areaChip}>
            <AppText variant="caption" weight="bold" tone="primary">Approximate area</AppText>
          </View>
        </>
      ) : !approximate ? (
        <View style={styles.openChip}>
          <ExternalLink color={colors.primary} size={13} />
          <AppText variant="caption" weight="bold" tone="primary">Open in maps</AppText>
        </View>
      ) : null}
      {canExplore ? (
        <View style={styles.mapTools}>
          <MapControl Icon={Plus} label="Zoom in" disabled={zoomSteps >= 1.5} onPress={() => setZoomSteps((value) => Math.min(1.5, value + 0.5))} />
          <MapControl Icon={Minus} label="Zoom out" disabled={zoomSteps <= -1.5} onPress={() => setZoomSteps((value) => Math.max(-1.5, value - 0.5))} />
          {!fullscreen ? <MapControl Icon={Maximize2} label="Expand neighbourhood map" onPress={() => setExpanded(true)} /> : null}
        </View>
      ) : null}
    </>
    );
  }

  return (
    <View style={styles.card}>
      {hasCoords ? (
        approximate ? (
          <View style={[styles.mapWrap, { height: imgH }]} onLayout={exploreArea ? ({ nativeEvent }) => setMapWidth(nativeEvent.layout.width) : undefined}>
            {renderMap(mapWidth || imgW, imgH)}
          </View>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Open exact location in maps" onPress={openMaps} style={[styles.mapWrap, { height: imgH }]}>
            {renderMap(imgW, imgH)}
          </Pressable>
        )
      ) : null}

      {approximate ? (
        <View style={styles.addressRow}>
          <MapPin color={colors.primary} size={18} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" tone="muted">{address || "General area shown"}</AppText>
            <AppText variant="caption" tone="muted">Exact address shared after booking is confirmed.</AppText>
          </View>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={openMaps} disabled={!hasCoords} style={styles.addressRow}>
          <MapPin color={colors.primary} size={18} />
          <AppText variant="bodySmall" tone="muted" style={styles.flex}>
            {address || "Location unavailable"}
          </AppText>
        </Pressable>
      )}
      {canExplore && expanded ? (
        <SheetModal visible onRequestClose={() => setExpanded(false)} animationType="fade">
          <View style={[styles.expandedMap, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <View style={styles.expandedHeader}>
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold" accessibilityRole="header">Neighbourhood</AppText>
                <AppText variant="caption" tone="muted">{address || "Approximate area"}</AppText>
              </View>
              <MapControl Icon={X} label="Close neighbourhood map" onPress={() => setExpanded(false)} />
            </View>
            <View style={[styles.mapWrap, styles.flex]}>
              {renderMap(width, Math.max(100, height - insets.top - insets.bottom - 76), true)}
            </View>
          </View>
        </SheetModal>
      ) : null}
    </View>
  );
}

function MapControl({ Icon, label, disabled, onPress }: { Icon: typeof Plus; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
      style={[styles.mapControl, disabled && styles.disabledControl]} onPress={onPress}>
      <Icon size={19} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  mapWrap: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: colors.brand[50]
  },
  map: {
    width: "100%",
    height: "100%"
  },
  approximateCircle: {
    position: "absolute",
    left: "50%",
    top: "50%",
    borderWidth: 2,
    borderColor: "rgba(2,102,94,0.65)",
    backgroundColor: "rgba(2,102,94,0.18)"
  },
  areaChip: {
    position: "absolute",
    top: spacing[2],
    left: spacing[2],
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  mapTools: { position: "absolute", top: spacing[2], right: spacing[2], gap: spacing[1] },
  mapControl: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  disabledControl: { opacity: 0.56 },
  expandedMap: { flex: 1, backgroundColor: colors.white },
  expandedHeader: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  placeholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    backgroundColor: colors.brand[50]
  },
  openChip: {
    position: "absolute",
    top: spacing[2],
    right: spacing[2],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  addressRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    padding: spacing[3]
  },
  flex: {
    flex: 1,
    minWidth: 0
  }
});
