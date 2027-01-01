import { memo } from "react";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import type { TripScene } from "../tours/tripScene";

/** The picture is this tall, and everything in it stands on `GROUND`. */
export const TALL = 252;
export const GROUND = 206;
export const LAND = "#01423c";
const WIDE = 390;
const BACK = "#2c8f82", MID = "#0f6b62", PALE = "#b9e2d8", SNOW = "#eefaf7", LAMP = "#d9f3ec";

/** Evening over the whole journey: one sky for every trip. */
export const TripSky = memo(function TripSky({ width }: { width: number }) {
  return (
    <Svg width={width} height={TALL}>
      <Defs><LinearGradient id="tripSky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#01524b" /><Stop offset="0.5" stopColor="#12857a" /><Stop offset="0.84" stopColor="#9ad6ca" /></LinearGradient></Defs>
      <Rect width={width} height={TALL} fill="url(#tripSky)" />
    </Svg>
  );
});

/** The far hills, drawn long enough to slide slowly behind every trip. */
export const TripHills = memo(function TripHills({ width }: { width: number }) {
  const waves = Math.ceil(width / 260);
  return <Svg width={width} height={TALL}><Path d={`M0 180${Array.from({ length: waves }, (_, i) => `q65 ${i % 2 ? -34 : -52} 130 -8t130 8`).join("")}V${TALL}H0z`} fill="#58ad9f" opacity={0.75} /></Svg>;
});

const Acacia = ({ x, s = 1, fill = LAND }: { x: number; s?: number; fill?: string }) => (
  <G transform={`translate(${x} ${GROUND + 2}) scale(${s})`}>
    <Path d="M0 0C2-20-2-34-20-56M-2-27C4-40 14-46 25-57M-9-42C-14-50-26-54-34-57" stroke={fill} strokeWidth={5} strokeLinecap="round" fill="none" />
    <Path d="M-52-56C-46-70-22-74-8-68 2-78 34-76 46-62 50-56 44-54 36-55 18-58 2-54-14-56-28-58-42-50-52-56z" fill={fill} />
  </G>
);
const Giraffe = ({ x, s = 1 }: { x: number; s?: number }) => (
  <G transform={`translate(${x} ${GROUND + 2}) scale(${s})`}>
    <Path d="M2 0L4-28C2-38 8-43 18-43L30-46 43-86C42-90 44-94 48-95L48-101 50-101 51-95C56-94 61-90 62-87 62-84 57-84 53-85L43-44C43-38 41-34 40-30L41 0H37L35-27 30-28 30 0H26L24-27 12-26 10 0H6L7-24 5 0z" fill={LAND} />
    <Path d="M4-38C0-34 0-28 1-22" stroke={LAND} strokeWidth={2} strokeLinecap="round" fill="none" />
  </G>
);
const Palm = ({ x, s = 1 }: { x: number; s?: number }) => (
  <G transform={`translate(${x} ${GROUND + 2}) scale(${s})`}>
    <Path d="M0 0C3-26 10-46 20-64" stroke={LAND} strokeWidth={5} strokeLinecap="round" fill="none" />
    <Path d="M20-64C8-78-8-76-16-64-4-68 8-68 20-64zM20-64C18-82 4-90-8-86 4-82 14-74 20-64zM20-64C26-82 42-84 52-76 40-76 28-72 20-64zM20-64C34-72 50-64 54-50 44-60 32-64 20-64zM20-64C10-62 2-52 4-42 10-52 14-58 20-64z" fill={LAND} />
  </G>
);
const Tent = ({ x, s = 1 }: { x: number; s?: number }) => (
  <G transform={`translate(${x} ${GROUND + 2}) scale(${s})`}><Path d="M0 0L30-42 76-42 104 0z" fill={PALE} /><Path d="M0 0L30-42 58 0z" fill={SNOW} /><Path d="M20 0L30-26 41 0z" fill={MID} /></G>
);
const Tower = ({ x, w, h, back, lights }: { x: number; w: number; h: number; back?: boolean; lights?: number }) => (
  <G><Rect x={x} y={GROUND - h} width={w} height={h + 4} rx={2} fill={back ? BACK : MID} />
    {lights ? Array.from({ length: Math.floor((h - 12) / 15) }, (_, row) => Array.from({ length: lights }, (__, col) => (row * 7 + col * 5 + x) % 4 === 0 ? null : <Rect key={`${row}${col}`} x={x + (w / (lights + 1)) * (col + 1) - 2.5} y={GROUND - h + 10 + row * 15} width={5} height={7} rx={1} fill={LAMP} />)) : null}</G>
);

function Place({ scene }: { scene: TripScene }) {
  if (scene === "mountain") return <>
    <Path d={`M60 ${GROUND + 2}C140 176 196 96 232 66 246 56 274 56 288 66 322 94 370 168 440 ${GROUND + 2}z`} fill={BACK} />
    <Path d="M198 102C212 86 222 74 232 66 246 56 274 56 288 66 298 74 308 86 318 100L304 94 296 108 282 92 270 112 256 92 242 108 228 92 214 106z" fill={SNOW} />
    <Path d={`M150 ${GROUND + 2}Q230 168 310 190T450 176V${GROUND + 2}z`} fill={MID} /><Tent x={246} s={0.62} />
  </>;
  if (scene === "sea") return <>
    <Path d={`M0 168H460V${GROUND + 2}H0z`} fill={BACK} /><Path d={`M0 186Q50 180 100 186T200 186T300 186T400 186V${GROUND + 2}H0z`} fill={MID} />
    <Path d="M252 62C300 92 316 130 314 164L246 168C258 132 262 96 252 62z" fill={SNOW} /><Path d="M246 60V176" stroke={LAND} strokeWidth={4} strokeLinecap="round" /><Path d="M196 172C226 178 276 178 324 168 316 186 302 192 288 192H226C210 192 200 184 196 172z" fill={LAND} />
    <Path d="M166 178q8-5 16 0t16 0M110 174q7-5 14 0t14 0" stroke={PALE} strokeWidth={2} strokeLinecap="round" fill="none" /><Palm x={340} s={1.15} />
  </>;
  if (scene === "city") return <>
    <Tower x={150} w={34} h={62} back /><Tower x={184} w={26} h={88} back /><Tower x={290} w={34} h={96} back /><Tower x={352} w={36} h={70} back />
    <Tower x={204} w={40} h={74} lights={3} /><Path d={`M250 ${GROUND + 4}V86Q268 62 286 86V${GROUND + 4}z`} fill={MID} /><Tower x={250} w={36} h={114} lights={2} /><Tower x={312} w={46} h={62} lights={3} /><Palm x={176} s={0.72} /><Palm x={358} s={0.9} />
  </>;
  if (scene === "savannah") return <>
    <Path d={`M90 ${GROUND + 2}Q210 168 300 184T460 172V${GROUND + 2}z`} fill={BACK} /><Acacia x={276} s={0.45} fill={MID} /><Giraffe x={196} s={0.92} /><Acacia x={338} s={1.3} />
  </>;
  return <>
    <Path d={`M70 ${GROUND + 2}Q170 120 260 164T460 130V${GROUND + 2}z`} fill={BACK} /><Path d={`M130 ${GROUND + 2}Q250 166 440 184V${GROUND + 2}z`} fill={MID} /><Acacia x={346} s={1.05} /><Tent x={204} s={0.95} />
  </>;
}

/** One trip's place, kept at its own size on every phone; only the sides are cut. */
export const TripPlace = memo(function TripPlace({ scene, width }: { scene: TripScene; width: number }) {
  return <Svg width={width} height={TALL} viewBox={`${(WIDE - width) / 2} 0 ${width} ${TALL}`}><Place scene={scene} /></Svg>;
});

export const TripCar = memo(function TripCar() {
  return (
    <Svg width={170} height={62} viewBox="0 0 170 62">
      <Defs><LinearGradient id="tripBeam" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#ffffff" stopOpacity={0.5} /><Stop offset="1" stopColor="#ffffff" stopOpacity={0} /></LinearGradient></Defs>
      <Path d="M107 30L170 22V54L107 38z" fill="url(#tripBeam)" />
      <Rect x={16} y={2} width={58} height={7} rx={2} fill={PALE} /><Path d="M12 11H80" stroke={SNOW} strokeWidth={3} strokeLinecap="round" />
      <Path d="M10 12H70C76 12 79 14 82 19L87 27 104 30C107 31 109 33 109 37V46C109 48 108 49 106 49H8C6 49 5 48 5 46V18C5 14 7 12 10 12z" fill={SNOW} />
      <Path d="M11 17H30V28H11zM34 17H52V28H34zM56 17H70C73 17 75 18 77 21L81 28H56z" fill={MID} /><Path d="M5 35H109V39H5z" fill="#02665e" />
      <Rect x={0} y={24} width={6} height={18} rx={3} fill={LAND} /><Ellipse cx={107} cy={34} rx={2.5} ry={3.5} fill="#ffffff" />
    </Svg>
  );
});

export const TripWheel = memo(function TripWheel() {
  return <Svg width={24} height={24}><Circle cx={12} cy={12} r={12} fill="#012b27" /><Circle cx={12} cy={12} r={5.5} fill={PALE} /><Path d="M12 7.5V16.5M7.5 12H16.5" stroke="#012b27" strokeWidth={1.6} /></Svg>;
});
