import { PropsWithChildren, ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { radius, spacing } from "../theme";
import { AppText } from "./AppText";

export type PartnerHeroProps = PropsWithChildren<{
  eyebrow: string;
  title: ReactNode;
  titleContent?: ReactNode;
  eyebrowStyle?: StyleProp<TextStyle>;
  titleStyle?: StyleProp<TextStyle>;
  subtitle?: string;
  live?: boolean;
  align?: "center" | "left";
  /** Optional action rendered at the top right of the hero (for example a bell or sign out). */
  headerRight?: ReactNode;
}>;


// Shared dark teal header. Keep its backdrop decorative; charts belong to real data.
// Only enable the optional live indicator when the caller has a live data source.
export function PartnerHero({ eyebrow, title, subtitle, live, align = "center", headerRight, children, eyebrowStyle, titleStyle, titleContent }: PartnerHeroProps) {
  const alignItems = align === "center" ? "center" : "flex-start";
  const textAlign = align === "center" ? "center" : "left";

  return (
    <View style={styles.wrap}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 360 260" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="partnerHeroGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#031c19" />
            <Stop offset="0.5" stopColor="#042e28" />
            <Stop offset="1" stopColor="#06483e" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="360" height="260" fill="url(#partnerHeroGrad)" />
      </Svg>

      {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}

      <View style={[styles.content, { alignItems }]}>
        <AppText variant="caption" style={[styles.eyebrow, eyebrowStyle]}>
          {eyebrow}
        </AppText>

        {live ? (
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <AppText variant="caption" style={styles.liveText}>
              Live
            </AppText>
          </View>
        ) : null}

        {titleContent ?? <AppText variant="headline" weight="extraBold" style={[styles.title, { textAlign }, titleStyle]}>
          {title}
        </AppText>}
        {subtitle ? (
          <AppText variant="bodySmall" style={[styles.subtitle, { textAlign }]}>
            {subtitle}
          </AppText>
        ) : null}

        {children ? <View style={styles.childrenWrap}>{children}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 12,
    backgroundColor: "#042e28"
  },
  content: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[5],
    paddingBottom: spacing[5]
  },
  headerRight: {
    position: "absolute",
    top: spacing[4],
    right: spacing[4],
    zIndex: 2
  },
  eyebrow: {
    color: "rgba(177,224,211,0.75)",
    letterSpacing: 4,
    fontSize: 10,
    fontWeight: "700",
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    backgroundColor: "rgba(255,255,255,0.07)"
  },
  liveDot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: "#2fd39e" },
  liveText: { color: "#cdeee2" },
  title: { color: "#ffffff", marginTop: spacing[3] },
  subtitle: { color: "rgba(255,255,255,0.6)", marginTop: spacing[2] },
  childrenWrap: { width: "100%", marginTop: spacing[4] }
});
