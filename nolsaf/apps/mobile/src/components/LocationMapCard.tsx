import { ExternalLink, House, LockKeyhole, MapPin, Maximize2, Minus, Plus, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";

import { env } from "../lib/env";
import { useReducedMotion } from "../lib/useReducedMotion";
import { placeLines } from "../properties/placeWords";
import { colors, radius, shadows, spacing } from "../theme";
import { AppText } from "./AppText";
import { MapCredit } from "./MapCredit";
import { SheetModal } from "./SheetModal";

type LocationMapCardProps = {
  latitude: number | null;
  longitude: number | null;
  address: string;
  precision?: "EXACT" | "APPROXIMATE";
  radiusMeters?: number | null;
};

const MAP_HEIGHT = 190;

/**
 * Where a place is, on a quiet map. Uses the Mapbox Static Images API (a single
 * image, no live GL rendering) so there is no battery drain or device heat. Exact
 * locations open the phone's maps; private homes show only a soft area.
 */
export function LocationMapCard({ latitude, longitude, address, precision, radiusMeters }: LocationMapCardProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const [zoomSteps, setZoomSteps] = useState(0);
  const [failedUrl, setFailedUrl] = useState("");
  const [mapWidth, setMapWidth] = useState(0);
  const hasCoords = typeof latitude === "number" && Number.isFinite(latitude) && typeof longitude === "number" && Number.isFinite(longitude);
  // Older API responses without a precision flag must not become exact pins.
  const approximate = precision !== "EXACT";
  const area = typeof radiusMeters === "number" && Number.isFinite(radiusMeters) && radiusMeters > 0 ? radiusMeters : 500;
  const token = env.mapboxToken;
  const canExplore = approximate && hasCoords && Boolean(token);
  const latitudeCosine = hasCoords ? Math.max(0.2, Math.cos(((latitude ?? 0) * Math.PI) / 180)) : 1;
  const { near, rest } = placeLines(address);

  function openMaps() {
    if (!hasCoords || approximate) return;
    const label = encodeURIComponent(address || "Property");
    const url =
      Platform.OS === "ios"
        ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${label}`
        : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
    Linking.openURL(url).catch(() => undefined);
  }

  function renderMap(displayWidth: number, displayHeight: number, steps: number) {
    const requestWidth = Math.max(1, Math.min(640, Math.round(displayWidth)));
    const requestHeight = Math.max(1, Math.min(640, Math.round(displayHeight)));
    const zoom = approximate
      ? Number(Math.max(11, Math.min(16, Math.log2((40_075_016.686 * latitudeCosine * Math.min(requestWidth, requestHeight) * 0.3) / (512 * area)) + steps)).toFixed(1))
      : 14;
    const metresPerPixel = (40_075_016.686 * latitudeCosine) / (512 * 2 ** zoom);
    const imageScale = Math.max(displayWidth / requestWidth, displayHeight / requestHeight);
    const circleSize = Math.round((2 * area) / metresPerPixel * imageScale);
    // The logo and credits leave the picture only because MapCredit shows them.
    const mapUrl = hasCoords && token
      ? `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/${longitude},${latitude},${zoom},0/${requestWidth}x${requestHeight}@2x?attribution=false&logo=false&access_token=${encodeURIComponent(token)}`
      : "";
    const mapVisible = Boolean(mapUrl && failedUrl !== mapUrl);
    return mapVisible ? (
      <>
        <MapPicture uri={mapUrl} onError={() => setFailedUrl(mapUrl)} label={approximate ? "Map of the property’s approximate neighbourhood" : "Map of the property"} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.tint]} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.middle]}>
          {approximate ? <SoftArea size={circleSize} /> : null}
          <View style={styles.home}>{approximate ? <House color={colors.white} size={15} /> : <MapPin color={colors.white} size={16} />}</View>
        </View>
      </>
    ) : (
      <View style={styles.placeholder}>
        <MapPin color={colors.primary} size={26} />
        <AppText variant="caption" tone="muted">{approximate ? "The map did not load" : "Open in maps"}</AppText>
      </View>
    );
  }

  const words = (
    <View style={styles.place}>
      <View style={styles.flex}>
        <AppText variant="body" weight="semiBold">{near || (approximate ? "General area shown" : "Location unavailable")}</AppText>
        {rest ? <AppText variant="label" tone="muted">{rest}</AppText> : null}
        {approximate ? (
          <View style={styles.lock}>
            <LockKeyhole color={colors.softText} size={12} />
            <AppText variant="caption" tone="muted" style={styles.flex}>Exact address after you book</AppText>
          </View>
        ) : null}
      </View>
      {canExplore ? <Maximize2 color={colors.primary} size={19} /> : !approximate && hasCoords ? <ExternalLink color={colors.primary} size={19} /> : null}
    </View>
  );

  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" disabled={approximate ? !canExplore : !hasCoords} onPress={approximate ? () => setExpanded(true) : openMaps}
        accessibilityLabel={`${[near, rest].filter(Boolean).join(", ")}. ${approximate ? "Approximate area. Open the map wider" : "Open in maps"}`}>
        {hasCoords ? (
          <View style={[styles.mapWrap, { height: MAP_HEIGHT }]} onLayout={({ nativeEvent }) => setMapWidth(nativeEvent.layout.width)}>
            {mapWidth ? renderMap(mapWidth, MAP_HEIGHT, 0) : null}
            <Svg pointerEvents="none" width="100%" height={56} style={styles.fade}>
              <Defs><LinearGradient id="mapFade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={colors.white} stopOpacity={0} /><Stop offset="1" stopColor={colors.white} /></LinearGradient></Defs>
              <Rect width="100%" height="100%" fill="url(#mapFade)" />
            </Svg>
          </View>
        ) : null}
        {words}
      </Pressable>
      {hasCoords && token ? <View style={styles.credit}><MapCredit /></View> : null}
      {canExplore && expanded ? (
        <SheetModal visible onRequestClose={() => setExpanded(false)} animationType="fade">
          <View style={[styles.expandedMap, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <View style={styles.expandedHeader}>
              <View style={styles.flex}>
                <AppText variant="body" weight="semiBold" accessibilityRole="header">{near || "The neighbourhood"}</AppText>
                <AppText variant="caption" tone="muted">Exact address after you book</AppText>
              </View>
              <MapControl Icon={X} label="Close the map" onPress={() => setExpanded(false)} />
            </View>
            <View style={[styles.mapWrap, styles.flex]}>
              {renderMap(width, Math.max(100, height - insets.top - insets.bottom - 96), zoomSteps)}
              <View style={styles.mapTools}>
                <MapControl Icon={Plus} label="Zoom in" disabled={zoomSteps >= 1.5} onPress={() => setZoomSteps((value) => Math.min(1.5, value + 0.5))} />
                <MapControl Icon={Minus} label="Zoom out" disabled={zoomSteps <= -1.5} onPress={() => setZoomSteps((value) => Math.max(-1.5, value - 0.5))} />
              </View>
            </View>
            <View style={[styles.credit, styles.expandedCredit]}><MapCredit /></View>
          </View>
        </SheetModal>
      ) : null}
    </View>
  );
}

/** Fades in when it arrives, instead of popping. */
function MapPicture({ uri, label, onError }: { uri: string; label: string; onError: () => void }) {
  const seen = useRef(new Animated.Value(0)).current;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: seen }]}>
      <Image source={{ uri }} style={styles.map} resizeMode="cover" onError={onError} accessibilityLabel={label}
        onLoad={() => Animated.timing(seen, { toValue: 1, duration: 350, useNativeDriver: true }).start()} />
    </Animated.View>
  );
}

/** The area, soft at its edge and breathing slowly. */
function SoftArea({ size }: { size: number }) {
  const still = useReducedMotion();
  const breath = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const half = (toValue: number) => Animated.timing(breath, { toValue, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const move = Animated.loop(Animated.sequence([half(1), half(0)]));
    move.start();
    return () => { move.stop(); breath.setValue(0); };
  }, [breath, still]);
  return (
    <Animated.View style={[styles.area, {
      opacity: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 0.72] }),
      transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }]
    }]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="softArea">
            <Stop offset="0" stopColor={colors.primary} stopOpacity={0.3} />
            <Stop offset="0.65" stopColor={colors.primary} stopOpacity={0.18} />
            <Stop offset="1" stopColor={colors.primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#softArea)" />
      </Svg>
    </Animated.View>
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
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: "hidden", ...shadows.card },
  mapWrap: { width: "100%", overflow: "hidden", backgroundColor: colors.brand[50] },
  map: { width: "100%", height: "100%" },
  // Turns the grey map into our green.
  tint: { backgroundColor: "rgba(2,102,94,0.07)" },
  middle: { alignItems: "center", justifyContent: "center" },
  area: { position: "absolute" },
  home: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.white },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  placeholder: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[2] },
  place: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[1], paddingBottom: spacing[3] },
  lock: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  credit: { paddingHorizontal: spacing[4], paddingBottom: spacing[2] },
  expandedCredit: { paddingTop: spacing[2] },
  mapTools: { position: "absolute", bottom: spacing[4], right: spacing[4], gap: spacing[1] },
  mapControl: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  disabledControl: { opacity: 0.56 },
  expandedMap: { flex: 1, backgroundColor: colors.white },
  expandedHeader: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  flex: { flex: 1, minWidth: 0 }
});
