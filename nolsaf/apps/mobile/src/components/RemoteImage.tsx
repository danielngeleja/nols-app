import { ReactNode, useEffect, useRef, useState } from "react";
import { Animated, ImageResizeMode, ImageStyle, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { colors } from "../theme";

/**
 * A photo from the network that never shows a blank box.
 *
 * - Fades in once the bytes arrive, over a soft placeholder colour.
 * - Shows `fallback` (an icon, initials, anything) when there is no URL or the load fails,
 *   so a broken upload reads as a designed state instead of an empty frame.
 *
 * Use it for every remote photo on customer screens instead of a bare <Image>.
 */
export function RemoteImage({
  uri,
  style,
  imageStyle,
  resizeMode = "cover",
  placeholderColor = colors.brand[50],
  fallback = null,
  fadeMs = 280,
  onFail
}: {
  uri: string | null | undefined;
  /** Frame of the photo: size, radius, position. */
  style?: StyleProp<ViewStyle>;
  /** Extra style for the image inside the frame, e.g. a transform. */
  imageStyle?: StyleProp<ImageStyle>;
  resizeMode?: ImageResizeMode;
  placeholderColor?: string;
  fallback?: ReactNode;
  fadeMs?: number;
  onFail?: () => void;
}) {
  const fade = useRef(new Animated.Value(0)).current;
  const [failed, setFailed] = useState(false);

  // A new URL gets a fresh chance to load.
  useEffect(() => {
    setFailed(false);
    fade.setValue(0);
  }, [uri, fade]);

  const showPhoto = Boolean(uri) && !failed;
  return (
    <View style={[styles.frame, { backgroundColor: placeholderColor }, style]}>
      {!showPhoto ? <View style={styles.center}>{fallback}</View> : null}
      {showPhoto ? (
        <Animated.Image
          source={{ uri: uri as string }}
          resizeMode={resizeMode}
          onLoad={() => Animated.timing(fade, { toValue: 1, duration: fadeMs, useNativeDriver: true }).start()}
          onError={() => {
            setFailed(true);
            onFail?.();
          }}
          style={[StyleSheet.absoluteFill, { opacity: fade }, imageStyle as object]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: "hidden" },
  center: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" }
});
