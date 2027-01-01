import { memo } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { colors } from "../../theme";

const W = 132;
const H = 70;
type Point = [number, number];
/** The road from the door of the place to the finish. */
const ROAD: [Point, Point, Point, Point] = [[38, 56], [66, 70], [74, 38], [106, 49]];
const at = (t: number): Point => [0, 1].map((k) => {
  const [a, b, c, d] = ROAD.map((point) => point[k]);
  return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
}) as Point;
const STEPS = Array.from({ length: 11 }, (_, i) => i / 10);
const GREEN = colors.primary;

/** The place, the road and the finish, in our green only. */
const Land = memo(function Land({ open }: { open: boolean }) {
  const finish = open ? GREEN : "#8fa8a1";
  return (
    <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      <Path d={`M0 ${H}Q28 42 66 50T${W} 38V${H}z`} fill="#c8e7e4" />
      <Path d={`M${ROAD[0]}C${ROAD[1]} ${ROAD[2]} ${ROAD[3]}`} stroke="#fff" strokeWidth={6} strokeLinecap="round" fill="none" />
      <Path d={`M${ROAD[0]}C${ROAD[1]} ${ROAD[2]} ${ROAD[3]}`} stroke={GREEN} strokeWidth={1.5} strokeLinecap="round" strokeDasharray="3 4" fill="none" />
      <Path d="M14 30h25v28H14z" fill="#fff" stroke={GREEN} strokeWidth={2} strokeLinejoin="round" /><Path d="M10 30L26.500 17 43 30z" fill={GREEN} />
      <Path d="M23 58V48a3.500 3.500 0 0 1 7 0v10z" fill={GREEN} /><Path d="M19 35h5v5h-5zM29 35h5v5h-5z" fill="#76c2b7" />
      <Path d="M107 53V17" stroke={finish} strokeWidth={2.400} strokeLinecap="round" /><Path d="M107 17h19l-5 6.500 5 6.500h-19z" fill={finish} />
      <Circle cx={107} cy={53} r={2.500} fill={finish} />
    </Svg>
  );
});

/** go: 0 at the door, 1 at the finish. Without it the road stands still. */
export function NightToRun({ go, open }: { go: Animated.Value | null; open: boolean }) {
  const along = (k: 0 | 1) => go!.interpolate({ inputRange: STEPS, outputRange: STEPS.map((t) => at(t)[k] - 7) });
  return (
    <View pointerEvents="none" style={styles.scene}>
      <Land open={open} />
      {go ? <Animated.View style={[styles.light, { opacity: go.interpolate({ inputRange: [0, 0.08, 0.92, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateX: along(0) }, { translateY: along(1) }] }]}><View style={styles.core} /></Animated.View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { width: W, height: H },
  light: { position: "absolute", top: 0, left: 0, width: 14, height: 14, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(2,102,94,0.22)" },
  core: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: "#ffffff", backgroundColor: GREEN }
});
