import { useIsFocused } from "@react-navigation/native";
import { type RefObject, useEffect, useState } from "react";
import { AppState, Dimensions, type View } from "react-native";

/** True while the middle of a block is on the screen, on the page in front, with the app open. For drawings that should rest otherwise. */
export function useInView(block: RefObject<View | null>, watch = true): boolean {
  const focused = useIsFocused(), [seen, setSeen] = useState(false), live = watch && focused;
  useEffect(() => {
    if (!live) { setSeen(false); return; }
    let here = true;
    const look = () => {
      if (AppState.currentState !== "active") { setSeen(false); return; }
      block.current?.measureInWindow((_x, y, _w, height) => {
        const middle = y + height / 2;
        if (here) setSeen(height > 0 && middle > 0 && middle < Dimensions.get("window").height);
      });
    };
    const timer = setInterval(look, 500);
    return () => { here = false; clearInterval(timer); };
  }, [block, live]);
  return seen;
}
