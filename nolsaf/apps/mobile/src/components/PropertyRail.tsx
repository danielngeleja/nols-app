import { useEffect, useRef, useState } from "react";
import { NativeScrollEvent, NativeSyntheticEvent, ScrollView, useWindowDimensions, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { PublicPropertyCard } from "../properties";
import { spacing } from "../theme";
import { PropertyCard } from "./PropertyCard";

type PropertyRailProps = {
  items: PublicPropertyCard[];
  onCardPress?: (property: PublicPropertyCard) => void;
  /** When false the row never moves on its own; the user slides it by hand and
   *  photos do not auto cycle. Used by the calm main inventory rows. */
  autoRotate?: boolean;
  /** System default commission percent, used when a property has no override. */
  systemCommission?: number;
  /** IDs of properties the traveller has saved. Omit to hide the bookmark icon. */
  savedIds?: Set<number>;
  /** Toggles the saved state for a property. */
  onToggleSave?: (property: PublicPropertyCard) => void;
  /** Keep tiles short and bounded inside a split or short viewport. */
  compact?: boolean;
  /** Lets the row run to the sides of the screen, past the page's own margin. */
  edge?: number;
};

const GAP = 10;
/** How much of the third card shows, so people see that the row slides. */
const PEEK = 0.16;
const SCREEN_PADDING = spacing[4] * 2;
const ROTATE_MS = 4000;
const RESUME_MS = 6000;

/**
 * Horizontal row of stay cards. Two show whole and the edge of the third says
 * that there is more. Where asked, the row moves on its own and pauses while
 * someone touches it.
 */
export function PropertyRail({ items, onCardPress, autoRotate = true, systemCommission = 0, savedIds, onToggleSave, compact = false, edge = 0 }: PropertyRailProps) {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const scrollRef = useRef<ScrollView>(null);
  const indexRef = useRef(0);
  const pausedRef = useRef(false);
  const hoverCount = useRef(0);
  const hoverPausedRef = useRef(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  const containerWidth = measuredWidth || Math.max(0, width - SCREEN_PADDING);
  const room = containerWidth - edge;
  const pair = items.length > 2 ? (room - GAP * 2) / (2 + PEEK) : (room - edge - GAP) / 2;
  const cardWidth = Math.max(0, compact ? Math.min(220, room < 340 ? room - edge : pair) : pair);
  const step = cardWidth + GAP;
  const visibleCount = Math.max(1, Math.floor((room + GAP) / step));
  const maxIndex = Math.max(0, items.length - visibleCount);
  const canSlide = items.length > visibleCount;

  useEffect(() => {
    indexRef.current = 0;
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [containerWidth, items[0]?.id]);

  useEffect(() => {
    if (!autoRotate || !canSlide || reducedMotion) return;
    const id = setInterval(() => {
      if (pausedRef.current || hoverPausedRef.current) return;
      const next = indexRef.current >= maxIndex ? 0 : indexRef.current + 1;
      indexRef.current = next;
      scrollRef.current?.scrollTo({ x: next * step, animated: true });
    }, ROTATE_MS);
    return () => clearInterval(id);
  }, [autoRotate, canSlide, reducedMotion, maxIndex, step]);

  useEffect(() => {
    return () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const x = event.nativeEvent.contentOffset.x;
    const i = step > 0 ? Math.min(maxIndex, Math.max(0, Math.round(x / step))) : 0;
    indexRef.current = i;
  }

  function pause() {
    pausedRef.current = true;
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
  }

  function resumeSoon() {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => {
      pausedRef.current = false;
    }, RESUME_MS);
  }

  // Any hovered or pressed tile pauses the row rotation. A count keeps it stable
  // when the pointer moves directly from one tile to the next.
  function handleCardInteract(active: boolean) {
    hoverCount.current = Math.max(0, hoverCount.current + (active ? 1 : -1));
    hoverPausedRef.current = hoverCount.current > 0;
  }

  return (
    <View style={{ minWidth: 0, marginHorizontal: -edge }} onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={step}
        snapToAlignment="start"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollBeginDrag={pause}
        onScrollEndDrag={resumeSoon}
        contentContainerStyle={{ gap: GAP, paddingHorizontal: edge }}
      >
        {items.map((property) => (
          <View key={property.id} style={{ width: cardWidth }}>
            <PropertyCard
              property={property}
              onPress={onCardPress ? () => onCardPress(property) : undefined}
              onInteractChange={handleCardInteract}
              autoSlidePhotos={autoRotate && !reducedMotion}
              systemCommission={systemCommission}
              saved={savedIds?.has(property.id)}
              onToggleSave={onToggleSave ? () => onToggleSave(property) : undefined}
              tile
              compact={compact}
            />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
