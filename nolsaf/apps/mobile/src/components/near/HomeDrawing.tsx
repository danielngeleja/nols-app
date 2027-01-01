import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { Animated } from "react-native";
import Svg, { Circle, G, Path, Rect, Text as SvgText } from "react-native-svg";

import { useReducedMotion } from "../../lib/useReducedMotion";
import type { HomeNeed } from "../../near/homeRequest";

const LEFT = 70, WIDE = 180, DARK = "#063f3a", GREEN = "#02665e", GOLD = "#f4b740", SOFT = "#5fa294";
type Drawn = Pick<HomeNeed, "kind" | "bedrooms" | "furnishing" | "per">;

/** The home being asked for, drawn from the answers: its kind, a bed for each bedroom, and what stands in the living room. Dashed is not said yet. */
export function HomeDrawing({ need, height }: { need: Drawn; height: number }) {
  const { kind, bedrooms, furnishing, per } = need, tall = kind === "APARTMENT" || kind === "HOTEL", still = useReducedMotion();
  const rooms = Number(bedrooms) || 2, room = WIDE / rooms, any = !bedrooms;
  const rise = useRef(new Animated.Value(1)).current, said = `${kind}|${bedrooms}|${furnishing}|${per}`, before = useRef(said);
  // Each answer sets the home down again, softly.
  useEffect(() => {
    if (before.current === said) return;
    before.current = said;
    if (still) return;
    rise.setValue(0);
    Animated.spring(rise, { toValue: 1, damping: 13, stiffness: 170, useNativeDriver: true }).start();
  }, [rise, said, still]);
  return (
    <Animated.View style={{ height, alignSelf: "stretch", transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) }, { scale: rise.interpolate({ inputRange: [0, 1], outputRange: [0.965, 1] }) }] }}>
      <Svg width="100%" height="100%" viewBox="0 0 320 236" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {per === "month"
          ? <G><Circle cx={282} cy={44} r={15} fill={GOLD} /><Path d="M282 18v-7M282 77v-7M308 44h7M249 44h7M300 26l5-5M259 67l5-5M300 62l5 5M259 21l5 5" stroke={GOLD} strokeWidth={3} strokeLinecap="round" /></G>
          : <G><Path d="M290 28a18 18 0 1 0 8 27 15 15 0 0 1-8-27z" fill={GREEN} /><Path d="M306 24v6M303 27h6M258 24v5M255.5 26.5h5" stroke={GREEN} strokeWidth={2} strokeLinecap="round" /></G>}
        <Path d="M-300 217c100-6 200-9 300-3 60-12 120-9 180-7s100-2 140-8c90-5 190 2 300 8v40h-920z" fill="#a8d8cb" />
        <Path d="M150 215h20c4 9 16 14 34 21h-58c4-7 6-13 4-21z" fill="#fff" opacity={0.85} />
        <Path d="M34 214v-26" stroke="#4f9486" strokeWidth={4} strokeLinecap="round" /><Circle cx={34} cy={176} r={18} fill="#6fb5a6" /><Path d="M281 212v-12" stroke="#4f9486" strokeWidth={3.5} strokeLinecap="round" /><Circle cx={281} cy={196} r={13} fill="#6fb5a6" />

        {/* What stands over the bedrooms: a pitched roof, or more floors. */}
        {tall ? (
          <G>
            <Path d="M70 38h180v82H70z" fill="#fff" stroke={DARK} strokeWidth={3} /><Path d="M62 38h196" stroke={DARK} strokeWidth={6} strokeLinecap="round" /><Path d="M70 79h180" stroke={DARK} strokeWidth={2} />
            {[50, 90].map((y) => [84, 126, 168, 210].map((x, i) => <Rect key={`${x}-${y}`} x={x} y={y} width={26} height={19} rx={2} fill={(i + y) % 3 ? "#cfeae1" : "#f8d98f"} stroke={GREEN} strokeWidth={1.8} />))}
            {kind === "HOTEL" ? <G><Path d="M126 38v-7M194 38v-7" stroke={DARK} strokeWidth={3} /><Rect x={112} y={8} width={96} height={24} rx={4} fill={GREEN} /><SvgText x={160} y={25} textAnchor="middle" fontSize={14} fontWeight="700" fill="#fff">Hotel</SvgText></G> : null}
          </G>
        ) : (
          <G>
            {kind ? <Path d="M204 82V58h18v36" fill="#fff" stroke={DARK} strokeWidth={3} /> : null}
            <Path d="M54 121 160 54l106 67z" fill={kind ? GREEN : "#fff"} stroke={kind ? DARK : SOFT} strokeWidth={3} strokeLinejoin="round" strokeDasharray={kind ? undefined : "7 6"} />
            {kind ? <Circle cx={160} cy={95} r={9} fill="#f8d98f" stroke={DARK} strokeWidth={2.5} /> : null}
          </G>
        )}

        <Path d={`M${LEFT} 120h${WIDE}v95h-${WIDE}z`} fill="#fff" stroke={DARK} strokeWidth={3} strokeLinejoin="round" />
        <Path d={`M${LEFT} 163h${WIDE}`} stroke={DARK} strokeWidth={2.5} />
        {Array.from({ length: rooms }, (_, i) => {
          const middle = LEFT + room * (i + 0.5), line = any ? { fill: "none", stroke: SOFT, strokeDasharray: "4 3.5" } : { fill: GREEN, stroke: GREEN };
          return (
            <G key={`${rooms}-${i}`}>
              {i ? <Path d={`M${LEFT + room * i} 120v43`} stroke={DARK} strokeWidth={2} /> : null}
              <Path d={`M${middle - 20} 160v-19M${middle + 20} 160v-9`} stroke={line.stroke} strokeWidth={3} strokeLinecap="round" />
              <Rect x={middle - 19} y={149} width={38} height={8} rx={2} strokeWidth={1.5} {...line} /><Rect x={middle - 17} y={143} width={12} height={6} rx={2.5} fill={any ? "none" : GOLD} stroke={any ? SOFT : "none"} strokeWidth={1.5} strokeDasharray={any ? "3 3" : undefined} />
            </G>
          );
        })}
        {bedrooms === "3" ? <G><Circle cx={250} cy={141} r={11} fill={GOLD} stroke="#fff" strokeWidth={2.5} /><Path d="M250 136v10M245 141h10" stroke={DARK} strokeWidth={2.5} strokeLinecap="round" /></G> : null}

        {/* The living room, and the way in. */}
        <Path d="M146 215v-37h28v37" fill={GREEN} stroke={DARK} strokeWidth={2.5} /><Circle cx={168} cy={198} r={2} fill="#f8d98f" />
        {kind === "HOTEL" ? <Path d="M136 176h48l5 9h-58z" fill={GOLD} stroke={DARK} strokeWidth={2} strokeLinejoin="round" /> : null}
        {per === "night" || furnishing === "FURNISHED" ? living(true) : furnishing === "SEMI" ? living(false) : furnishing === "UNFURNISHED" ? null : <Path d="M84 211v-15a5 5 0 0 1 5-5h36a5 5 0 0 1 5 5v15z" fill="none" stroke={SOFT} strokeWidth={2} strokeDasharray="4 3.5" />}
      </Svg>
    </Animated.View>
  );
}

const living = (full: boolean): ReactNode => (
  <G strokeLinecap="round" strokeLinejoin="round">
    {full ? <G><Path d="M86 200v-7a5 5 0 0 1 5-5h32a5 5 0 0 1 5 5v7" fill="#7cc5b6" stroke={GREEN} strokeWidth={2} /><Path d="M82 211v-11h50v11z" fill="#7cc5b6" stroke={GREEN} strokeWidth={2} /></G> : null}
    <Path d="M192 211h22M196 211v-10h14v10" fill="none" stroke={GREEN} strokeWidth={2.5} />
    {full ? <G><Rect x={190} y={180} width={26} height={16} rx={2} fill={DARK} /><Path d="M236 211v-24" stroke={GREEN} strokeWidth={2.5} /><Path d="M228 187l4-11h8l4 11z" fill={GOLD} /></G> : <Path d="M94 212v-8h26v8M107 204v-14M100 190h14" fill="none" stroke={GREEN} strokeWidth={2.5} />}
  </G>
);
