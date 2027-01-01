import { RotateCcw } from "lucide-react-native";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { useInView } from "../lib/useInView";
import { useReducedMotion } from "../lib/useReducedMotion";
import { furnitureInWords } from "../properties/furnishing";
import type { FurnishingKind, FurnitureItem, FurnitureKey } from "../properties/types";
import { colors } from "../theme";
import { OWN } from "./FurnitureLine";

/**
 * Moving in, once: the tenant walks through the door, what they bring takes its place, and they settle with the
 * newspaper. Twin of the website's components/longStay/HomeScene.tsx. Only things the owner listed, or the tenant
 * brings, are drawn. Green is the home's, the brown of a moving box is the tenant's. Every moving part is a small picture of its own,
 * moved by the phone's graphics side, and it all rests when it is off the screen.
 */
const SKIN = "#8a5738", HAIR = "#2a1a12", GREEN = "#02665e", FLOOR = "#cfe6de";
/** Rooms are drawn 200 high; the empty strip at the top is left out. */
const TOP = 12, HIGH = 200 - TOP;
const LIFE = 16_000;
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

type Frame = { x: number; y: number; s: number };
type Box = [x: number, y: number, wide: number, high: number];
const ROOM: Frame = { x: 0, y: 0, s: 1 };
/** Someone resting is drawn 200 by 100; these put that floor on the room's. */
const SEATED: Frame = { x: 150, y: 68.4, s: 1.2 }, IN_BED: Frame = { x: -46, y: 65, s: 1.2 }, ON_LUGGAGE: Frame = { x: 60, y: 68.4, s: 1.2 };

/** A part of a room as its own small picture. `u` is one drawing step in points, `from` the corner of what holds it. */
function Part({ u, box, frame = ROOM, from = [0, TOP], motion, turn, children }: { u: number; box: Box; frame?: Frame; from?: [number, number]; motion?: object; /** The point it turns round, in its own drawing. */ turn?: [number, number]; children: ReactNode }) {
  const [x, y, wide, high] = box, s = frame.s * u;
  return (
    <Animated.View style={[{ position: "absolute", left: (frame.x + x * frame.s - from[0]) * u, top: (frame.y + y * frame.s - from[1]) * u, width: wide * s, height: high * s }, turn && { transformOrigin: [(turn[0] - x) * s, (turn[1] - y) * s, 0] }, motion]}>
      <Svg width="100%" height="100%" viewBox={box.join(" ")}>{children}</Svg>
    </Animated.View>
  );
}

type Look = "STAYS" | "PART" | "BRING" | "PLACE";
function paints(look: Look) {
  if (look === "PLACE") {
    const dash = { fill: "none", stroke: OWN, strokeWidth: 1.6, strokeDasharray: "4 4" } as const;
    return { light: dash, mid: dash, deep: dash, paper: dash, ink: () => dash };
  }
  const own = look === "BRING", part = look === "PART", stroke = own ? OWN : GREEN;
  return {
    light: { fill: own ? "#fdf0dd" : part ? "#fff" : "#dff2ec", stroke, strokeWidth: 2.4 },
    mid: { fill: own ? "#f1cd9c" : part ? "#fff" : "#a4d7d0", ...(part ? { stroke, strokeWidth: 1.6 } : {}) },
    deep: { fill: own ? "#dd9c55" : part ? "#dff2ec" : "#028a7a" },
    paper: { fill: "#fff", stroke, strokeWidth: 2 },
    ink: (strokeWidth: number) => ({ ...line, stroke, strokeWidth })
  };
}

const SPOTS: Record<FurnitureKey, { frame?: Frame; box: Box }> = {
  SEATING: { frame: SEATED, box: [48, 27, 121, 68] }, TABLE: { frame: SEATED, box: [160, 68, 32, 27] },
  COOKING: { box: [22, 116, 58, 66] }, FRIDGE: { box: [102, 84, 54, 98] }, BED: { box: [14, 108, 140, 74] }, WARDROBE: { box: [164, 60, 56, 122] }
};
function Shape({ of, look }: { of: FurnitureKey; look: Look }) {
  const { light, mid, deep, paper, ink } = paints(look);
  switch (of) {
    case "SEATING": return <><Path d="M60 86V93M102 86V93M144 87V93M162 87V93" {...ink(2.4)} /><Path d="M50 37Q49 29 57 29H63Q69 29 70 36L75 66H104Q108 66 108 70V82Q108 87 103 87H61Q56 87 55 82Z" {...mid} /><Rect x={139} y={78} width={28} height={9} rx={3.5} {...mid} /></>;
    case "TABLE": return <Path d="M176 70V93M168 93H184M162 70H190" {...ink(2.6)} />;
    case "COOKING": return <><Rect x={24} y={118} width={54} height={62} rx={3} {...light} /><Path d="M24 131H78M34 124.5h.1M44 124.5h.1M54 124.5h.1M64 124.5h.1" {...ink(2.6)} /><Rect x={33} y={140} width={36} height={28} rx={3} {...mid} /><Path d="M38 145H64" {...ink(2)} /></>;
    case "FRIDGE": return <><Rect x={104} y={86} width={50} height={94} rx={5} {...light} /><Path d="M104 118H154M111 100V110M111 126V144" {...ink(2.4)} /></>;
    case "BED": return <><Path d="M18 112V180M150 138V180" {...ink(6)} /><Rect x={20} y={157} width={128} height={12} rx={2} {...mid} /><Rect x={21} y={142} width={126} height={16} rx={6} {...paper} /><Rect x={25} y={129} width={34} height={14} rx={7} {...light} /><Path d="M66 144Q66 137 74 137H138Q147 137 147 146V162H66Z" {...deep} /></>;
    default: return <><Rect x={166} y={62} width={52} height={115} rx={3} {...light} /><Path d="M192 62V177M186 112V126M198 112V126M172 177V180M212 177V180" {...ink(2.4)} /></>;
  }
}

export function HomeScene({ kind, items, fittings }: { kind: FurnishingKind; items: FurnitureItem[]; /** Everything listed for the home, in any wording. */ fittings: string[] }) {
  const still = useReducedMotion(), block = useRef<View>(null), seen = useInView(block, !still);
  const [wide, setWide] = useState(0), [turn, setTurn] = useState(0), [begun, setBegun] = useState(false);
  const at = (key: FurnitureKey) => items.find((item) => item.key === key)?.at;
  const has = (match: RegExp) => fittings.some((item) => match.test(item));
  const coming = items.filter((item) => item.at === "BRING").map(({ key }) => key);
  const sofa = Boolean(at("SEATING")), bed = at("BED"), kitchen = Boolean(at("COOKING") || at("FRIDGE"));
  const sit = 2.1 + coming.length * 0.5, end = sit + 0.7;

  const time = useRef(new Animated.Value(0)).current, breath = useRef(new Animated.Value(0)).current, spin = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (seen) setBegun(true); }, [seen]);
  useEffect(() => {
    if (still) { time.setValue(end); return; }
    if (!begun) return;
    time.setValue(0);
    const play = Animated.timing(time, { toValue: end, duration: end * 1000, easing: Easing.linear, useNativeDriver: true });
    play.start();
    return () => play.stop();
  }, [begun, end, still, time, turn]);
  useEffect(() => {
    if (still || !seen) return;
    const sway = (value: Animated.Value, duration: number) => Animated.loop(Animated.sequence([1, 0].map((toValue) => Animated.timing(value, { toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }))));
    const loops = [sway(breath, 1500), sway(spin, 1000)];
    loops.forEach((loop) => loop.start());
    const stop = () => loops.forEach((loop) => loop.stop());
    const rest = setTimeout(stop, LIFE);
    return () => { clearTimeout(rest); stop(); };
  }, [breath, seen, spin, still, turn]);

  const film = (inputRange: number[], outputRange: number[]) => time.interpolate({ inputRange, outputRange, extrapolate: "clamp" });
  const lively = (from: number, to: number) => breath.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const swing = (from: string, to: string) => ({ transform: [{ rotate: breath.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }] });

  // A room with nothing said about it is not drawn.
  const others = [...(kitchen ? ["KITCHEN"] : []), ...(bed || at("WARDROBE") ? ["BED"] : [])];
  const living = sofa || !others.length ? 400 : 300;
  // The living room fills the card when the other two can stand side by side under it.
  const rows = sofa && others.length === 2 ? [["LIVING"], others] : [["LIVING", ...others]];
  const size = { LIVING: living, KITCHEN: 180, BED: 230 } as Record<string, number>;

  const here = (key: FurnitureKey, u: number, move = 0) => {
    const now = at(key);
    if (!now) return null;
    const { frame = ROOM, box } = SPOTS[key], place = { ...frame, x: frame.x + move };
    if (now !== "BRING") return <Part u={u} frame={place} box={box}><Shape of={key} look={now} /></Part>;
    const from = 1.9 + coming.indexOf(key) * 0.5;
    return (
      <>
        <Part u={u} frame={place} box={box} motion={{ opacity: film([from + 0.3, from + 0.6], [1, 0]) }}><Shape of={key} look="PLACE" /></Part>
        <Part u={u} frame={place} box={box} motion={{ opacity: film([from, from + 0.2], [0, 1]), transform: [{ translateY: film([from, from + 0.3, from + 0.42, from + 0.55], [-26 * u, 2.5 * u, -1 * u, 0]) }] }}><Shape of={key} look="BRING" /></Part>
      </>
    );
  };
  const rest = { opacity: film([sit + 0.1, sit + 0.5], [0, 1]), transform: [{ translateY: film([sit + 0.1, sit + 0.6], [-5, 0]) }] };
  const steam = { opacity: lively(1, 0.25), transform: [{ translateY: lively(0, -4) }] };

  /** Reading: legs, body, paper, then the arms that hold it. */
  const reader = (u: number, on: "sofa" | "bed" | "luggage") => {
    const frame = on === "sofa" ? SEATED : on === "bed" ? IN_BED : ON_LUGGAGE;
    return (
      <>
        <Part u={u} frame={frame} box={[64, 12, 90, 84]}>
          {on !== "luggage" ? null : kind === "FURNISHED"
            ? <><Rect x={68} y={71} width={36} height={22} rx={3} fill="#d99a5b" /><Path d="M76 71V93M96 71V93" stroke="#7a4a30" strokeWidth={2} /></>
            : <><Rect x={68} y={71} width={36} height={22} rx={2} fill="#e8c696" /><Path d="M68 78H104M86 71V78" stroke="#b98a52" strokeWidth={2} /></>}
          {on === "bed" ? null : <Path d={on === "sofa" ? "M84 66L119 63L145 74" : "M84 66L112 66L114 89H120"} stroke="#013a35" strokeWidth={on === "sofa" ? 10 : 8.5} {...line} />}
          <Path d="M72 44Q74 37 82 38Q89 39 91 46L95 66Q95 71 90 71H80Q76 71 75 66Z" fill={on === "bed" ? "#76c2b7" : "#028a7a"} />
          <Path d="M79 40L80 31L87 32V40Z" fill="#7a4a30" /><Circle cx={84.5} cy={25} r={8.5} fill={SKIN} />
          <Path d="M76.5 28Q73 15 84 14.5Q92 14.5 93 21Q86 22 83.5 21Q82 25 80 25.5Q79 29 76.5 28Z" fill={HAIR} />
          <Path d="M89.5 25.5h1.8" stroke={HAIR} strokeWidth={1.2} {...line} /><Path d="M88 30Q90 31 91.5 29.8" stroke={HAIR} strokeWidth={1} {...line} />
          {on === "sofa" ? <Rect x={70} y={60} width={37} height={9} rx={4.5} fill="#76c2b7" /> : null}
        </Part>
        {on === "sofa" ? <Part u={u} frame={frame} box={[139, 58, 16, 22]} turn={[145, 74]} motion={swing("5deg", "-9deg")}><Path d="M145 74L149 65" stroke={GREEN} strokeWidth={7} {...line} /></Part> : null}
        <Part u={u} frame={frame} box={[104, 18, 36, 38]} turn={[108, 50]} motion={swing("-1deg", "2deg")}>
          <Path d="M106 24L124 20V49L106 53ZM124 20L138 26V54L124 49Z" fill="#fff" stroke={GREEN} strokeWidth={1.5} strokeLinejoin="round" />
          <Path d="M109 28.5L121 25.8" stroke={GREEN} strokeWidth={2.2} />
          <Path d="M109 33.5L121 30.8M109 37.5L121 34.8M109 41.5L121 38.8M109 45.5L117 43.7M127 39L135 42.5M127 43L135 46.5" stroke="#a4d7d0" strokeWidth={1.4} />
          <Path d="M127 26.5L135 30V38L127 34.5Z" fill="#76c2b7" />
        </Part>
        <Part u={u} frame={frame} box={[78, 41, 36, 20]}><Path d="M82 45L93 57L107 48" stroke={GREEN} strokeWidth={6} {...line} /><Circle cx={108} cy={47} r={3.4} fill={SKIN} /></Part>
      </>
    );
  };

  const WALK: [number, number] = [-20, 76];
  const leg = (u: number, d: string, first: number) => (
    <Part u={u} from={WALK} box={[-12, 136, 25, 46]} turn={[0, 142]} motion={{ transform: [{ rotate: time.interpolate({ inputRange: [0, 1, 2, 3, 4, 5, 6].map((n) => 0.35 + n * 0.27), outputRange: [0, 1, 2, 3, 4, 5, 6].map((n) => `${n === 6 ? 0 : n % 2 ? -first : first}deg`), extrapolate: "clamp" }) }] }}>
      <Path d={d} stroke="#013a35" strokeWidth={8.5} strokeLinecap="round" />
    </Part>
  );
  const carry = kind === "FURNISHED" ? "case" : "box";

  const room: Record<string, (u: number) => ReactNode> = {
    LIVING: (u) => (
      <>
        <Part u={u} box={[96, 34, 70, 62]}><Rect x={96} y={34} width={70} height={62} rx={4} fill="#dcf0f7" /></Part>
        <Part u={u} box={[138, 43, 20, 20]} motion={{ transform: [{ translateY: film([0.4, 1.2, 3], [24 * u, 9 * u, 0]) }] }}><Circle cx={148} cy={53} r={9} fill="#f5c451" /></Part>
        <Part u={u} box={[0, TOP, living, HIGH]}>
          <Rect y={180} width={living} height={20} fill={FLOOR} />
          <Path d="M96 84Q112 72 128 82T166 78V92Q166 96 162 96H100Q96 96 96 92Z" fill="#a4d7d0" /><Path d="M131 34V96M96 65H166" stroke="#fff" strokeWidth={3} /><Rect x={96} y={34} width={70} height={62} rx={4} fill="none" stroke="#45aa99" strokeWidth={3} />
          {has(/ceiling fan/i) ? <Path d={`M${sofa ? 262 : 202} 0V28`} stroke="#45aa99" strokeWidth={3} /> : null}
          <Rect x={16} y={68} width={50} height={112} fill="#fff" /><Path d="M16 180V68H66V180" fill="none" stroke={GREEN} strokeWidth={3} />
        </Part>
        {has(/ceiling fan/i) ? <>
          <Part u={u} frame={sofa ? ROOM : { ...ROOM, x: -60 }} box={[222, 28, 80, 5]} turn={[262, 30]} motion={{ transform: [{ scaleX: spin.interpolate({ inputRange: [0, 1], outputRange: [1, 0.18] }) }] }}><Rect x={222} y={28} width={80} height={5} rx={2.5} fill="#45aa99" /></Part>
          <Part u={u} frame={sofa ? ROOM : { ...ROOM, x: -60 }} box={[256, 24, 12, 12]}><Circle cx={262} cy={30} r={6} fill={GREEN} /></Part>
        </> : null}
        <Part u={u} box={[17.5, 69.5, 47, 110.5]} turn={[17.5, 125]} motion={{ transform: [{ scaleX: film([0, 0.38, 0.98, 1.5], [1, 0.22, 0.22, 1]) }] }}><Rect x={17} y={69} width={48} height={112} fill="#76c2b7" /><Circle cx={57} cy={126} r={3} fill={GREEN} /></Part>
        {here("TABLE", u, sofa ? 0 : -122)}{here("SEATING", u)}
        <Animated.View style={{ position: "absolute", left: WALK[0] * u, top: (WALK[1] - TOP) * u, width: 72 * u, height: 106 * u, opacity: film([0.35, 0.6, sit, sit + 0.35], [0, 1, 1, 0]), transform: [{ translateX: film([0.35, 1.95], [41 * u, 140 * u]) }] }}>
          {leg(u, "M-1 142L-5 176", 17)}{leg(u, "M1 142L6 176", -17)}
          <Part u={u} from={WALK} box={[-14, 78, 64, 100]}>
            {carry === "case" ? <><Path d="M20 152V143H30V152" fill="none" stroke="#7a4a30" strokeWidth={2.4} /><Rect x={11} y={151} width={29} height={24} rx={3.5} fill="#d99a5b" /><Path d="M18 151V175M33 151V175" stroke="#7a4a30" strokeWidth={2} /></> : null}
            <Rect x={-10.5} y={104} width={21} height={43} rx={9} fill="#028a7a" />
            <Path d="M-4 100H5V108H-4Z" fill="#7a4a30" /><Circle cx={1} cy={92} r={10.2} fill={SKIN} />
            <Path d="M-8.6 95.5Q-13 80 .4 79.4Q10 79.4 11.2 87.2Q3 88.4 0 87.2Q-2 92 -4.2 92.6Q-5.6 96.8 -8.6 95.5Z" fill={HAIR} />
            <Path d="M7 92.6h2M5 98Q7.6 99.2 9.4 97.8" stroke={HAIR} strokeWidth={1.3} {...line} />
            {carry === "box" ? <><Rect x={13} y={106} width={34} height={27} rx={2} fill="#e8c696" /><Path d="M13 114H47M30 106V114" stroke="#b98a52" strokeWidth={2.2} /></> : null}
            <Path d={carry === "box" ? "M-1 113L9 129L22 130" : "M0 113L12 128L24 142"} stroke={GREEN} strokeWidth={7} {...line} />
          </Part>
        </Animated.View>
        {!sofa && bed ? null : (
          <Animated.View style={[StyleSheet.absoluteFill, rest]}>
            {reader(u, sofa ? "sofa" : "luggage")}
            {sofa && at("TABLE") ? <>
              <Part u={u} frame={SEATED} box={[169, 58, 17, 12]}><Path d="M171 60H180V65Q180 68.5 176.5 68.5H174.5Q171 68.5 171 65ZM180 61.5Q184 61.5 183.5 64Q183 66 180 66" fill="#fff" stroke={GREEN} strokeWidth={1.5} strokeLinejoin="round" /></Part>
              <Part u={u} frame={SEATED} box={[171, 47, 9, 11]} motion={steam}><Path d="M174 57Q172.5 55 174 53T174 49M177.5 57Q176 55 177.5 53T177.5 49" stroke="#76c2b7" strokeWidth={1.4} {...line} /></Part>
            </> : null}
          </Animated.View>
        )}
      </>
    ),
    KITCHEN: (u) => (
      <>
        <Part u={u} box={[0, TOP, 180, HIGH]}>
          <Rect y={180} width={180} height={20} fill={FLOOR} />
          {has(/cupboard|cabinet/i) ? <><Rect x={24} y={32} width={130} height={36} rx={3} fill="#e9f5f4" stroke="#45aa99" strokeWidth={2.6} /><Path d="M67 32V68M111 32V68M61 50v7M73 50v7M117 50v7" stroke="#45aa99" strokeWidth={2.6} strokeLinecap="round" /></> : null}
        </Part>
        {here("COOKING", u)}{here("FRIDGE", u)}
        {at("COOKING") ? (
          <Animated.View style={[StyleSheet.absoluteFill, rest]}>
            <Part u={u} box={[31, 104, 40, 16]}><Path d="M38 106H64V114Q64 118 60 118H42Q38 118 38 114ZM33 109H38M64 109H69" fill="#d99a5b" stroke="#7a4a30" strokeWidth={2} strokeLinejoin="round" /></Part>
            <Part u={u} box={[42, 83, 18, 20]} motion={steam}><Path d="M46 101Q43 97 46 93T46 85M56 101Q53 97 56 93T56 85" stroke="#76c2b7" strokeWidth={2} {...line} /></Part>
          </Animated.View>
        ) : null}
      </>
    ),
    BED: (u) => (
      <>
        <Part u={u} box={[0, TOP, 230, HIGH]}>
          <Rect y={180} width={230} height={20} fill={FLOOR} />
          {has(/air condition/i) ? <><Rect x={46} y={28} width={68} height={20} rx={5} fill="#fff" stroke="#45aa99" strokeWidth={2.6} /><Path d="M54 42H106" stroke="#45aa99" strokeWidth={2.4} /></> : null}
        </Part>
        {has(/air condition/i) ? <Part u={u} box={[54, 54, 50, 16]} motion={{ opacity: lively(0.25, 1), transform: [{ translateY: lively(-2, 4) }] }}><Path d="M60 56Q56 62 60 68M80 56Q76 62 80 68M100 56Q96 62 100 68" stroke="#8fbccb" strokeWidth={2.4} {...line} /></Part> : null}
        {here("BED", u)}{here("WARDROBE", u)}
        {!sofa && bed ? (
          <Animated.View style={[StyleSheet.absoluteFill, rest]}>
            {reader(u, "bed")}
            <Part u={u} box={[54, 134, 95, 31]}><Path d="M56 163V150Q56 137 70 136H124Q136 136 139 142L147 146V162Z" {...paints(bed).deep} /></Part>
          </Animated.View>
        ) : null}
      </>
    )
  };

  return (
    <View ref={block} collapsable={false} onLayout={(event) => setWide(Math.floor(event.nativeEvent.layout.width))} style={styles.scene}>
      <View accessible accessibilityRole="image" accessibilityLabel={`Someone moves in and relaxes at home. ${furnitureInWords(items)}`}>
        {rows.map((row, i) => {
          const u = wide / row.reduce((sum, name) => sum + size[name], 0);
          return (
            <View key={row[0]} style={[styles.row, i > 0 && styles.under, { height: HIGH * u }]}>
              {u ? row.map((name, n) => <Fragment key={name}><View style={[{ width: size[name] * u }, n > 0 && styles.beside]}>{room[name](u)}</View></Fragment>) : null}
            </View>
          );
        })}
      </View>
      {still ? null : <Pressable accessibilityRole="button" accessibilityLabel="Play the move-in again" hitSlop={8} onPress={() => setTurn(turn + 1)} style={({ pressed }) => [styles.again, pressed && styles.pressed]}><RotateCcw color={colors.primary} size={15} /></Pressable>}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { overflow: "hidden", backgroundColor: "#f0f9f6" },
  row: { flexDirection: "row", overflow: "hidden" },
  under: { borderTopWidth: 2, borderColor: "#fff" },
  beside: { borderLeftWidth: 2, borderColor: FLOOR },
  again: { position: "absolute", right: 10, top: 10, width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: "#a9cfc3", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  pressed: { opacity: 0.6 }
});
