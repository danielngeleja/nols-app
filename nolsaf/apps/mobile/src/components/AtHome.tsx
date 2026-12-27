import { useIsFocused } from "@react-navigation/native";
import { type ReactNode, useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors } from "../theme";

const WIDTH = 210;
const HEIGHT = WIDTH / 2;
const at = (x: number, y: number): [number, number, number] => [x * WIDTH / 200, y * WIDTH / 200, 0];
const SKIN = "#8a5738";
const HAIR = "#2a1a12";
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Layer({ children }: { children: ReactNode }) {
  return <Svg width={WIDTH} height={HEIGHT} viewBox="0 0 200 100">{children}</Svg>;
}

/** Someone at home with the newspaper and a warm cup: the rent is paid. */
export function AtHome() {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const breath = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still || !focused) return;
    const go = (toValue: number) => Animated.timing(breath, { toValue, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([go(1), go(0)]));
    loop.start();
    return () => loop.stop();
  }, [breath, focused, still]);
  const between = (from: string, to: string) => breath.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <View pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel="Someone relaxing at home with a newspaper" style={styles.scene}>
      <Layer>
        <Path d="M14 93H188" stroke={colors.brand[200]} strokeWidth={1.6} {...line} />
        <Path d="M33 24V93M26 93H40" stroke={colors.primary} strokeWidth={1.8} {...line} />
        <Path d="M27 10H39L45 25H21Z" fill={colors.brand[300]} />
        <Path d="M60 86V93M102 86V93M144 87V93M162 87V93" stroke={colors.primary} strokeWidth={2.4} {...line} />
        <Path d="M50 37Q49 29 57 29H63Q69 29 70 36L75 66H104Q108 66 108 70V82Q108 87 103 87H61Q56 87 55 82Z" fill={colors.brand[200]} />
        <Rect x={139} y={78} width={28} height={9} rx={3.5} fill={colors.brand[200]} />
        <Path d="M84 66L119 63L145 74" stroke={colors.brand[800]} strokeWidth={10} {...line} />
        <Path d="M72 44Q74 37 82 38Q89 39 91 46L95 66Q95 71 90 71H80Q76 71 75 66Z" fill={colors.brand[500]} />
        <Path d="M79 40L80 31L87 32V40Z" fill="#7a4a30" />
        <Circle cx={84.5} cy={25} r={8.5} fill={SKIN} />
        <Path d="M76.5 28Q73 15 84 14.5Q92 14.5 93 21Q86 22 83.5 21Q82 25 80 25.5Q79 29 76.5 28Z" fill={HAIR} />
        <Path d="M89.5 25.5h1.8" stroke={HAIR} strokeWidth={1.2} {...line} />
        <Path d="M88 30Q90 31 91.5 29.8" stroke={HAIR} strokeWidth={1} {...line} />
        <Rect x={70} y={60} width={37} height={9} rx={4.5} fill={colors.brand[300]} />
        <Path d="M176 70V93M170 93H182M166 70H186" stroke={colors.primary} strokeWidth={1.8} {...line} />
        <Path d="M171 61H180V66Q180 69.5 176.5 69.5H174.5Q171 69.5 171 66ZM180 62.5Q184 62.5 183.5 65Q183 67 180 67" stroke={colors.primary} strokeWidth={1.5} {...line} />
      </Layer>
      <Animated.View style={[styles.layer, { transformOrigin: at(145, 74), transform: [{ rotate: between("6deg", "-9deg") }] }]}>
        <Layer><Path d="M145 74L149 65" stroke={colors.primary} strokeWidth={7} {...line} /></Layer>
      </Animated.View>
      <Animated.View style={[styles.layer, { opacity: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }), transform: [{ translateY: breath.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }] }]}>
        <Layer><Path d="M174 58Q172.5 56 174 54T174 50M177.5 58Q176 56 177.5 54T177.5 50" stroke={colors.brand[300]} strokeWidth={1.3} {...line} /></Layer>
      </Animated.View>
      <Animated.View style={[styles.layer, { transformOrigin: at(108, 47), transform: [{ rotate: between("-1deg", "2deg") }] }]}>
        <Layer>
          <Path d="M106 24L124 20V49L106 53ZM124 20L138 26V54L124 49Z" fill={colors.white} stroke={colors.primary} strokeWidth={1.5} strokeLinejoin="round" />
          <Path d="M109 28.5L121 25.8" stroke={colors.primary} strokeWidth={2.2} />
          <Path d="M109 33.5L121 30.8M109 37.5L121 34.8M109 41.5L121 38.8M109 45.5L117 43.7M127 39L135 42.5M127 43L135 46.5" stroke={colors.brand[200]} strokeWidth={1.4} />
          <Path d="M127 26.5L135 30V38L127 34.5Z" fill={colors.brand[300]} />
        </Layer>
      </Animated.View>
      <View style={styles.layer}>
        <Layer>
          <Path d="M82 45L93 57L107 48" stroke={colors.primary} strokeWidth={6} {...line} />
          <Circle cx={108} cy={47} r={3.4} fill={SKIN} />
        </Layer>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { width: WIDTH, height: HEIGHT, alignSelf: "center" },
  layer: { position: "absolute", left: 0, top: 0, width: WIDTH, height: HEIGHT }
});
