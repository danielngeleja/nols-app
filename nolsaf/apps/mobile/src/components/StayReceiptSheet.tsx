import * as Clipboard from "expo-clipboard";
import { Check, Copy, Moon, Printer, Share2, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import {
  StayReceiptFile,
  canPrintReceipts,
  discardStayReceipt,
  downloadStayReceipt,
  openStayReceipt,
  printStayReceipt
} from "../bookings/stayReceipt";
import { useReducedMotion } from "../lib/useReducedMotion";
import { barDay, barNights } from "../properties/stayBar";
import { colors, radius, shadows, spacing } from "../theme";
import { eatDay } from "../transport";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { CodeText } from "./CodeText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

type Props = {
  visible: boolean;
  onClose: () => void;
  token: string;
  /** The opaque bk_ reference, or the booking number where only that is known. */
  bookingKey: string | number;
  bookingCode?: string | null;
  propertyTitle: string;
  checkIn?: string | null;
  checkOut?: string | null;
  /** What was booked: "2 rooms", "1 whole unit", "Entire place". */
  bookedLabel?: string | null;
  /** e.g. "480,000 TZS" */
  amountLabel?: string | null;
};

type Stage = "loading" | "ready" | "failed";

const PAPER = colors.brand[50];
const TORN = 9;

/** The torn edge at the end of the paper. */
function tornEdge(width: number): string {
  const teeth = Math.max(1, Math.round(width / 15));
  const step = width / teeth;
  let path = `M0 0H${width}V1`;
  for (let i = 0; i < teeth; i++) {
    const x = width - i * step;
    path += `L${x - step / 2} ${TORN}L${x - step} 1`;
  }
  return `${path}Z`;
}

const eatDate = (iso?: string | null) => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) ? eatDay(at) : "";
};

/**
 * The official stay receipt, the same PDF the website gives. It downloads as soon as
 * the sheet opens; the paper comes all the way out of the slot when it is ready.
 */
export function StayReceiptSheet({ visible, onClose, token, bookingKey, bookingCode, propertyTitle, checkIn, checkOut, bookedLabel, amountLabel }: Props) {
  const bottomInset = useSheetBottomInset(spacing[5]);
  const still = useReducedMotion();
  const [stage, setStage] = useState<Stage>("loading");
  const [receipt, setReceipt] = useState<StayReceiptFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "open" | "print">("");
  const [copied, setCopied] = useState(false);
  const [paper, setPaper] = useState({ width: 0, height: 0 });
  /** 0: inside the slot, 1: all the way out. */
  const out = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    setStage("loading");
    setError(null);
    try {
      setReceipt(await downloadStayReceipt(token, bookingKey, bookingCode));
      setStage("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not download your receipt.");
      setStage("failed");
    }
  }, [token, bookingKey, bookingCode]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  useEffect(() => {
    if (!paper.height) return;
    const move = Animated.timing(out, {
      toValue: stage === "ready" ? 1 : stage === "loading" ? 0.42 : 0,
      duration: still ? 0 : stage === "ready" ? 1100 : 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    });
    move.start();
    return () => move.stop();
  }, [out, paper.height, stage, still]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  function close() {
    discardStayReceipt(receipt);
    setReceipt(null);
    onClose();
  }

  async function run(kind: "open" | "print") {
    if (!receipt) return;
    setBusy(kind);
    setError(null);
    try {
      if (kind === "open") await openStayReceipt(receipt);
      else await printStayReceipt(receipt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function copy() {
    if (!bookingCode) return;
    try {
      await Clipboard.setStringAsync(bookingCode);
      setCopied(true);
    } catch {
      // Copying is a help only: the code stays readable.
    }
  }

  const from = eatDate(checkIn);
  const to = eatDate(checkOut);
  const nights = from && to ? barNights(from, to) : 0;

  return (
    <SheetModal visible={visible} onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close receipt" />
        <View style={[styles.sheet, { paddingBottom: bottomInset }]}>
          <View style={styles.head}>
            <AppText accessibilityRole="header" variant="body" weight="bold">Your receipt</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={6} style={styles.close}>
              <X color={colors.mutedText} size={20} />
            </Pressable>
          </View>

          <View>
            <View style={styles.slot} />
            <View style={styles.window}>
              <Animated.View
                onLayout={(event) => {
                  const { width, height } = event.nativeEvent.layout;
                  setPaper((old) => (old.width === width && old.height === height ? old : { width, height }));
                }}
                importantForAccessibility={stage === "failed" ? "no-hide-descendants" : "auto"}
                accessibilityElementsHidden={stage === "failed"}
                style={{ opacity: paper.height ? 1 : 0, transform: [{ translateY: out.interpolate({ inputRange: [0, 1], outputRange: [-paper.height, 0] }) }] }}
              >
                <View style={styles.paper}>
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      {amountLabel ? (
                        <>
                          <AppText variant="label" tone="muted">You paid</AppText>
                          <AppText variant="title" weight="bold" tone="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{amountLabel}</AppText>
                        </>
                      ) : <AppText variant="body" weight="bold" tone="primary">Your stay is paid</AppText>}
                    </View>
                    <View style={[styles.tick, stage !== "ready" && styles.tickWait]}>
                      {stage === "ready" ? <Check color={colors.white} size={20} strokeWidth={2.6} /> : stage === "loading" ? <ActivityIndicator color={colors.primary} size="small" /> : null}
                    </View>
                  </View>

                  <View style={styles.stay}>
                    <AppText variant="bodySmall" weight="semiBold">{propertyTitle}</AppText>
                    {bookedLabel ? <AppText variant="label" tone="muted">{bookedLabel}</AppText> : null}
                    {nights ? (
                      <View style={styles.dates}>
                        <AppText variant="label">{barDay(from)}</AppText>
                        <View style={styles.line} />
                        <View style={styles.nights}>
                          <Moon color={colors.primary} size={13} />
                          <AppText variant="caption" weight="semiBold" tone="primary">{nights} {nights === 1 ? "night" : "nights"}</AppText>
                        </View>
                        <View style={styles.line} />
                        <AppText variant="label">{barDay(to)} {to.slice(0, 4)}</AppText>
                      </View>
                    ) : null}
                  </View>

                  {bookingCode ? (
                    <View style={[styles.row, styles.code]}>
                      {/* Android does not draw a dashed border on one side only. */}
                      <Svg style={styles.cut} width="100%" height={2}><Path d="M0 1H2000" stroke={colors.brand[300]} strokeWidth={1.5} strokeDasharray="5 4" /></Svg>
                      <View style={styles.flex}>
                        <AppText variant="caption" tone="muted">Show this code at check-in</AppText>
                        <CodeText value={bookingCode} variant="titleSm" maxLines={1} style={styles.letters} />
                      </View>
                      <Pressable accessibilityRole="button" accessibilityLabel="Copy the booking code" onPress={() => void copy()} style={({ pressed }) => [styles.copy, pressed && styles.pressed]}>
                        {copied ? <Check color={colors.primary} size={16} /> : <Copy color={colors.primary} size={16} />}
                        <AppText accessibilityLiveRegion="polite" variant="label" weight="semiBold" tone="primary">{copied ? "Copied" : "Copy"}</AppText>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                {paper.width ? <Svg width={paper.width} height={TORN}><Path d={tornEdge(paper.width)} fill={PAPER} /></Svg> : <View style={{ height: TORN }} />}
              </Animated.View>
              {stage === "failed" ? (
                <View accessibilityRole="alert" style={styles.failed}>
                  <AppText variant="bodySmall" weight="semiBold" style={styles.center}>Your receipt did not come out</AppText>
                  <AppText variant="label" tone="muted" style={styles.center}>{error}</AppText>
                </View>
              ) : null}
            </View>
          </View>

          {stage === "ready" && error ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger">{error}</AppText> : null}

          {stage === "failed" ? (
            <AppButton title="Try again" onPress={() => void load()} />
          ) : (
            <View style={styles.actions}>
              <AppButton
                title={stage === "loading" ? "Getting your receipt" : "Open or share"}
                disabled={stage !== "ready" || busy === "print"}
                loading={busy === "open"}
                onPress={() => void run("open")}
                icon={<Share2 color={colors.white} size={17} />}
                style={styles.flex}
              />
              {canPrintReceipts() ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Print the receipt" accessibilityState={{ disabled: stage !== "ready", busy: busy === "print" }}
                  disabled={stage !== "ready" || Boolean(busy)} onPress={() => void run("print")} style={({ pressed }) => [styles.print, (pressed || stage !== "ready") && styles.pressed]}>
                  {busy === "print" ? <ActivityIndicator color={colors.primary} size="small" /> : <Printer color={colors.primary} size={20} />}
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2,12,10,0.58)" },
  sheet: { gap: spacing[4], borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, backgroundColor: colors.white, paddingHorizontal: spacing[5], paddingTop: spacing[4], ...shadows.sheet },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  pressed: { opacity: 0.55 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  close: { width: 36, height: 36, alignItems: "flex-end", justifyContent: "center" },
  slot: { zIndex: 1, height: 8, borderRadius: 4, backgroundColor: colors.primaryDark },
  // The paper starts behind the slot and is cut off above it.
  window: { marginTop: -4, marginHorizontal: spacing[3], overflow: "hidden" },
  paper: { paddingHorizontal: spacing[4], paddingTop: spacing[5], paddingBottom: spacing[3], backgroundColor: PAPER },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tick: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  tickWait: { backgroundColor: "transparent" },
  stay: { marginTop: spacing[4], gap: 2 },
  dates: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  line: { flex: 1, minWidth: 6, height: 2, backgroundColor: colors.brand[200] },
  nights: { flexDirection: "row", alignItems: "center", gap: 4 },
  code: { marginTop: spacing[4], paddingTop: spacing[3] },
  cut: { position: "absolute", top: 0, left: 0 },
  letters: { letterSpacing: 2 },
  copy: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 },
  failed: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: spacing[4] },
  actions: { flexDirection: "row", gap: spacing[2] },
  print: { width: 52, minHeight: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] }
});
