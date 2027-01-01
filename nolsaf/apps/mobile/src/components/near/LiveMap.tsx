import { Minus, Plus } from "lucide-react-native";
import { forwardRef, memo, type ReactNode, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Animated, Easing, type GestureResponderEvent, PanResponder, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { env } from "../../lib/env";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { between, COUNTRY, type MapView, pictureOf, placeOn, type Point, pointAt, settled, shift, type Size, TANZANIA, viewOf, wayTo, zoomAround } from "../../near/mapView";
import { colors } from "../../theme";

/** From here in, single places can be told apart. */
export const NEAR = 7.4;
export type MapMark = { key: string; at: Point; node: ReactNode; onPress?: () => void; /** How far from its middle a touch still counts. */ reach?: number };
export type MapHandle = { fly: (view: MapView) => void; whole: () => void };
type Props = {
  size: Size;
  /** What to look at, and a word that changes when the look should. No points: the whole country. */
  look: { key: string; points: Point[]; closest?: number; edge?: number; /** The part of the height that is in sight. */ tall?: number };
  marks: (view: MapView) => MapMark[]; /** A road, drawn on the look it was made for. */ road?: (view: MapView) => ReactNode;
  /** A touch on the open map. Without an answer it goes closer there. */ onSpot?: (at: Point, view: MapView) => boolean;
  /** The hand has let go and the map is still. */ onRest?: (view: MapView) => void; calm?: boolean;
};
type Way = { from: MapView; to: MapView; start: number; long: number };
type Layer = { src: string; view: MapView };
const slow = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const clamp = { extrapolate: "clamp" } as const;

/**
 * Pictures of the map, not a live one: it opens at once on a slow line and costs the battery nothing while it stands.
 * It still flies, drags and pinches: the pictures and marks are moved by the phone itself, and a sharp picture takes over when it rests.
 */
export const LiveMap = forwardRef<MapHandle, Props>(function LiveMap({ size, look, marks, road, onSpot, onRest, calm }, ref) {
  const still = useReducedMotion();
  const whole = useMemo(() => viewOf(COUNTRY, size, 6, 7), [size]);
  const s = useRef(new Animated.Value(1)).current, x = useRef(new Animated.Value(0)).current, y = useRef(new Animated.Value(0)).current;
  /** Where the map is going to stand. `now` is where the hand left it, `flight` the way it is on. */
  const [view, setView] = useState<MapView>(whole);
  const now = useRef<MapView>(whole), flight = useRef<Way | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);

  const here = useCallback((): MapView => {
    const way = flight.current;
    return way ? between(way.from, way.to, slow(Math.min(1, (Date.now() - way.start) / way.long))) : now.current;
  }, []);
  const put = useCallback((to: MapView) => { const way = wayTo(to, whole, size); now.current = to; s.setValue(way.s); x.setValue(way.x); y.setValue(way.y); }, [s, size, whole, x, y]);
  const stop = useCallback(() => {
    if (!flight.current) return;
    const at = here();
    flight.current = null;
    s.stopAnimation(); x.stopAnimation(); y.stopAnimation();
    put(at);
  }, [here, put, s, x, y]);
  const rest = useCallback((to: MapView) => {
    setView(to);
    if (!env.mapboxToken) return;
    const src = pictureOf(to, size, env.mapboxToken);
    setLayers((was) => (was[was.length - 1]?.src === src ? was : [...was.filter((layer) => layer.src !== src).slice(-3), { src, view: to }]));
  }, [size]);

  const fly = useCallback((target: MapView, long?: number) => {
    stop();
    const to = settled(target), from = now.current;
    rest(to);
    if (still || (Math.abs(to.zoom - from.zoom) < 0.01 && Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1]) < 1e-5)) return put(to);
    const way: Way = { from, to, start: Date.now(), long: long ?? Math.min(1200, 420 + Math.abs(to.zoom - from.zoom) * 130) }, a = wayTo(from, whole, size), b = wayTo(to, whole, size);
    flight.current = way;
    const along = (value: Animated.Value, key: "s" | "x" | "y") => Animated.timing(value, {
      toValue: b[key], duration: way.long, useNativeDriver: true,
      easing: (t) => (Math.abs(b[key] - a[key]) < 1e-6 ? t : (wayTo(between(from, to, slow(t)), whole, size)[key] - a[key]) / (b[key] - a[key]))
    });
    Animated.parallel([along(s, "s"), along(x, "x"), along(y, "y")]).start(({ finished }) => { if (finished && flight.current === way) { flight.current = null; now.current = to; } });
  }, [put, rest, s, size, still, stop, whole, x, y]);
  useImperativeHandle(ref, () => ({ fly: (to) => fly(to), whole: () => fly(whole) }), [fly, whole]);

  // Where the page asks the map to look, once for each time it asks.
  const asked = useRef("");
  useEffect(() => {
    const key = `${size.width}x${size.height}|${look.key}`;
    if (asked.current === key) return;
    if (asked.current.split("|")[0] !== key.split("|")[0]) { flight.current = null; put(whole); setLayers([]); }
    asked.current = key;
    const { points, closest = 13, edge = Math.min(64, size.width / 6), tall = size.height } = look;
    fly(points.length ? viewOf(points, { width: size.width, height: tall }, edge, closest) : tall < size.height ? viewOf(COUNTRY, { width: size.width, height: tall }, 4, 7) : whole);
  }, [fly, look, put, size, whole]);
  useEffect(() => () => { s.stopAnimation(); x.stopAnimation(); y.stopAnimation(); }, [s, x, y]);

  const drawn = useMemo(() => marks(view), [marks, view]);
  // The finger's helper is made once and always reads the latest of these.
  const live = useRef({ calm, drawn, onSpot, onRest, size, whole, fly, put, stop, here, rest });
  live.current = { calm, drawn, onSpot, onRest, size, whole, fly, put, stop, here, rest };
  const hand = useMemo(() => {
    let last: { n: number; x: number; y: number; apart: number } | null = null, left = 0, top = 0, moved = 0, down = { x: 0, y: 0 };
    const read = (e: GestureResponderEvent) => {
      const all = e.nativeEvent.touches?.length ? e.nativeEvent.touches : [e.nativeEvent], a = all[0], b = all[1];
      return b ? { n: 2, x: (a.pageX + b.pageX) / 2 - left, y: (a.pageY + b.pageY) / 2 - top, apart: Math.max(12, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)) } : { n: 1, x: a.pageX - left, y: a.pageY - top, apart: 1 };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !live.current.calm,
      onMoveShouldSetPanResponder: () => !live.current.calm,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { locationX, locationY, pageX, pageY } = e.nativeEvent;
        left = pageX - locationX; top = pageY - locationY; moved = 0; down = { x: locationX, y: locationY };
        live.current.stop(); last = read(e);
      },
      onPanResponderMove: (e) => {
        const to = read(e), { size, whole, put, here } = live.current;
        // A finger came or went: go on from here, without a jump.
        if (!last || last.n !== to.n) { last = to; return; }
        moved += Math.hypot(to.x - last.x, to.y - last.y) + (to.n === 2 ? Math.abs(to.apart - last.apart) : 0);
        if (moved > 6) {
          let next = shift(here(), last.x - to.x, last.y - to.y, size);
          if (to.n === 2) next = zoomAround(next, to, Math.log2(to.apart / last.apart), size, whole.zoom);
          put(next);
        }
        last = to;
      },
      onPanResponderRelease: (_, { vx, vy }) => {
        const { size, whole, fly, here, rest, drawn, onSpot, onRest } = live.current, at = here();
        if (moved > 6) {
          const quick = last?.n === 1 && Math.hypot(vx, vy) > 0.35, to = settled(quick ? shift(at, -vx * 170, -vy * 170, size) : at);
          if (quick) fly(to, 480); else { live.current.put(to); rest(to); }
          onRest?.(to);
          return;
        }
        const near = drawn.map((mark) => { const p = placeOn(mark.at, at, size); return { mark, off: Math.hypot(p.x - down.x, p.y - down.y) / (mark.reach ?? 26) }; }).filter(({ off }) => off <= 1).sort((a, b) => a.off - b.off)[0];
        if (near) return near.mark.onPress?.();
        if (onSpot?.(pointAt(down, at, size), at)) return;
        const closer = zoomAround(at, down, 1.8, size, whole.zoom);
        fly(closer); onRest?.(closer);
      }
    });
  }, []);
  const step = (by: number) => { const to = zoomAround(here(), { x: size.width / 2, y: size.height / 2 }, by, size, whole.zoom); fly(to); onRest?.(to); };

  // The closer picture lies above the wider one and comes up as it grows to its size. Stretched too far, it goes: huge letters help nobody.
  const stack = [...layers].sort((a, b) => a.view.zoom - b.view.zoom);
  const shade = useMemo(() => `M-999 -999H${size.width + 999}V${size.height + 999}H-999Z M${TANZANIA.map((at) => { const p = placeOn(at, whole, size); return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join("L")}Z`, [size, whole]);
  const plate = { s, x, y, whole, size };
  return (
    <View style={[styles.map, size]} {...hand.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {stack.map((layer) => <Picture key={layer.src} src={layer.src} view={layer.view} {...plate} />)}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: s.interpolate({ inputRange: [2 ** (NEAR - 1.2 - whole.zoom), 2 ** (NEAR - whole.zoom)], outputRange: [1, 0], ...clamp }) }]}>
          {view.zoom < NEAR + 1 ? <Plate view={whole} {...plate}><Svg width={size.width} height={size.height}><Path d={shade} fill="#eef6f3" fillOpacity={0.82} fillRule="evenodd" /></Svg></Plate> : null}
        </Animated.View>
        {road ? <Plate key={`${view.at.join()}${view.zoom}`} view={view} {...plate}>{road(view)}</Plate> : null}
      </View>
      {drawn.map((mark) => <Mark key={mark.key} mark={mark} {...plate} />)}
      {calm ? null : (
        <View style={styles.tools}>
          <Pressable accessibilityRole="button" accessibilityLabel="Closer" onPress={() => step(1.6)} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}><Plus color={colors.primary} size={19} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Further" onPress={() => step(-1.6)} style={({ pressed }) => [styles.tool, styles.ruled, pressed && styles.pressed]}><Minus color={colors.primary} size={19} /></Pressable>
        </View>
      )}
    </View>
  );
});

type Stand = { s: Animated.Value; x: Animated.Value; y: Animated.Value; whole: MapView; size: Size };
/** Something as large as the map, drawn for one look and moved with every other. */
function Plate({ view, s, x, y, whole, size, children }: Stand & { view: MapView; children: ReactNode }) {
  const own = 2 ** (view.zoom - whole.zoom), at = placeOn(view.at, whole, size);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transform: [
      { translateX: Animated.add(Animated.multiply(s, at.x - size.width / 2), x) }, { translateY: Animated.add(Animated.multiply(s, at.y - size.height / 2), y) }, { scale: Animated.multiply(s, 1 / own) }
    ] }]}>{children}</Animated.View>
  );
}
const Picture = memo(function Picture({ src, view, ...stand }: Stand & { src: string; view: MapView }) {
  const seen = useRef(new Animated.Value(0)).current, own = 2 ** (view.zoom - stand.whole.zoom);
  return (
    <Plate view={view} {...stand}>
      <Animated.Image source={{ uri: src }} accessibilityElementsHidden importantForAccessibility="no" resizeMode="cover" onLoad={() => Animated.timing(seen, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()}
        style={{ width: stand.size.width, height: stand.size.height, opacity: Animated.multiply(seen, stand.s.interpolate(view.zoom === stand.whole.zoom ? { inputRange: [own * 5, own * 11], outputRange: [1, 0], ...clamp } : { inputRange: [own * 0.3, own * 0.75, own * 5, own * 11], outputRange: [0, 1, 1, 0], ...clamp })) }} />
    </Plate>
  );
});
/** A mark keeps its own size while the map under it grows. */
function Mark({ mark, s, x, y, whole, size }: Stand & { mark: MapMark }) {
  const at = placeOn(mark.at, whole, size);
  return (
    // The list beside the map says the same in words, for those who listen to the page.
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.mark, { transform: [
        { translateX: Animated.add(Animated.add(Animated.multiply(s, at.x - size.width / 2), x), size.width / 2) }, { translateY: Animated.add(Animated.add(Animated.multiply(s, at.y - size.height / 2), y), size.height / 2) }
      ] }]}>{mark.node}</Animated.View>
  );
}

const styles = StyleSheet.create({
  map: { overflow: "hidden", backgroundColor: "#e6f0ed" },
  mark: { position: "absolute", left: 0, top: 0, width: 0, height: 0 },
  tools: { position: "absolute", right: 10, bottom: 10, overflow: "hidden", borderRadius: 8, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  tool: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  pressed: { backgroundColor: "#eef8f5" }
});
