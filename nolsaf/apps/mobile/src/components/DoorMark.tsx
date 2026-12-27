import Svg, { Circle, Path, Rect } from "react-native-svg";

import { StayDoor } from "../properties/stayDoor";
import { colors } from "../theme";

/** The small door of a booking: how far it stands open says how far the booking is. */
export function DoorMark({ door, size = 46 }: { door: Pick<StayDoor, "step" | "mood">; size?: number }) {
  const ink = door.mood === "problem" ? colors.warning : door.mood === "over" ? colors.brand[300] : door.mood === "home" ? colors.success : colors.primary;
  const wide = 22 * (door.step == null ? 1 : [1, 0.82, 0.62, 0.4, 0.16][door.step]);
  return (
    <Svg width={size} height={size} viewBox="0 0 46 46" accessible={false}>
      <Path d="M3 43H43" stroke={colors.brand[200]} strokeWidth={2} />
      <Path d="M10 43V5H36V43" fill={colors.brand[50]} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
      <Rect x={12} y={7} width={wide} height={36} fill={ink} />
      {door.step === 4 ? null : <Circle cx={12 + wide - 4} cy={26} r={1.6} fill={colors.white} />}
    </Svg>
  );
}
