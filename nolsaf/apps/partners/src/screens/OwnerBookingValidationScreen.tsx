import {
  AppButton,
  AppText,
  ConfirmSheet,
  type ApiError,
  colors,
  radius,
  spacing
} from "@nolsaf/native-ui";
import { BarcodeScanningResult, CameraView, useCameraPermissions } from "expo-camera";
import { AlertCircle, ArrowLeft, ArrowRight, BedDouble, CheckCircle2, FileCheck2, Moon, Phone, QrCode, ScanLine, ShieldCheck, KeyRound, RotateCcw, Clock3 } from "lucide-react-native";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import {
  BookingValidationPreview,
  BookingValidationEligibility,
  confirmOwnerCheckin,
  formatDate,
  formatTzs,
  validateOwnerBookingCode
} from "../ownerBookings";

import { bookingVerdict, validationFailure, type ValidationFailure } from "../ownerBookings/bookingValidationState";
import { GuestCodeRecoverySheet } from "./GuestCodeRecoverySheet";
import { env } from "../lib/env";
import { propertyListingWebUrl } from "./property/propertyWeb";

type OwnerBookingValidationScreenProps = {
  initialCode?: string;
  onBack: () => void;
  onConfirmed?: () => void;
};

export function OwnerBookingValidationScreen({ initialCode = "", onBack, onConfirmed }: OwnerBookingValidationScreenProps) {
  const { token } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [code, setCode] = useState(initialCode);
  const lastAttemptedCode = useRef<string | null>(null);
  const lookupInFlight = useRef(false);
  const [codeFocused, setCodeFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BookingValidationPreview | null>(null);
  const [eligibility, setEligibility] = useState<BookingValidationEligibility | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failure, setFailure] = useState<ValidationFailure | null>(null);
  const [lostCodeOpen, setLostCodeOpen] = useState(false);
  const [roomReference, setRoomReference] = useState<string | null>(null);
  const [roomRequired, setRoomRequired] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const remainingLock = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  const locked = remainingLock > 0;
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerLocked, setScannerLocked] = useState(false);

  const normalizedCode = useMemo(() => code.trim().toUpperCase(), [code]);
  const isQrPayload = normalizedCode.startsWith("{") || normalizedCode.length > 8;
  const canSubmit = (normalizedCode.length === 8 || isQrPayload) && !loading && !locked;
  const verdict = bookingVerdict(preview, eligibility, failure);
  const canConfirm = Boolean(preview && verdict?.kind === "valid" && !roomRequired && !confirming && !loading && !locked);
  useEffect(() => {
    if (!lockedUntil) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const validateValue = async (value: string) => {
    const valueToValidate = normalizeScanValue(value);
    if (!valueToValidate || lookupInFlight.current || confirming || Date.now() < lockedUntil) return;
    lookupInFlight.current = true;
    lastAttemptedCode.current = valueToValidate.toUpperCase();
    setCode(valueToValidate);
    setLoading(true);
    setError(null);
    setPreview(null);
    setEligibility(null); setFailure(null); setRoomRequired(false);
    try {
      const response = await validateOwnerBookingCode({ token, code: valueToValidate });
      setPreview(response.details ?? null);
      setEligibility(response.eligibility ?? null);
      setRoomRequired(Boolean(response.nrms?.roomAssignmentRequired));
      setRoomReference(response.nrms?.reservationReference ?? null);
      setLockedUntil(0);
      if (!response.details) setFailure(validationFailure(new Error("No booking details were returned for this code.")));
    } catch (err) {
      const detail = validationFailure(err);
      setFailure(detail);
      if (detail.lockedUntil) { setLockedUntil(detail.lockedUntil); setNow(Date.now()); }
    } finally {
      lookupInFlight.current = false;
      setLoading(false);
    }
  };

  const validate = async () => {
    if (!canSubmit) return;
    await validateValue(normalizedCode);
  };

  useEffect(() => {
    if (normalizedCode.length !== 8 || loading || confirming || locked || lastAttemptedCode.current === normalizedCode) return;
    const timer = setTimeout(() => { void validateValue(normalizedCode); }, 250);
    return () => clearTimeout(timer);
  }, [normalizedCode, loading, confirming, locked]);

  function changeCode(value: string) {
    const next = value.replace(/\s+/g, "").toUpperCase().slice(0, 8);
    if (next === code) return;
    lastAttemptedCode.current = null;
    setCode(next); setPreview(null); setEligibility(null); setError(null); setFailure(null); setRoomRequired(false);
  }

  const openScanner = async () => {
    if (locked || loading || confirming) return;
    setError(null);
    setScannerLocked(false);
    if (Platform.OS === "web") {
      setScannerOpen(true);
      return;
    }
    const current = permission?.granted ? permission : await requestPermission();
    if (!current.granted) {
      setError("Camera access is needed to scan guest QR codes. You can still enter the booking code manually.");
      return;
    }
    setScannerOpen(true);
  };

  const handleScan = (result: BarcodeScanningResult) => {
    if (scannerLocked) return;
    const raw = normalizeScanValue(result.data);
    if (!raw) return;
    setScannerLocked(true);
    setScannerOpen(false);
    void validateValue(raw);
  };

  const confirm = async () => {
    if (!preview || !canConfirm) return;
    setConfirming(true);
    setError(null);
    try {
      await confirmOwnerCheckin({ token, code, bookingId: preview.bookingId, preview });
      setConfirmOpen(false);
      setPreview({ ...preview, booking: { ...preview.booking, status: "CHECKED_IN" } });
      setEligibility({ canValidate: false, status: "CODE_NOT_ACTIVE", reason: "This guest’s arrival is already recorded." });
      onConfirmed?.();
    } catch (err) {
      setConfirmOpen(false);
      const detail = validationFailure(err);
      if (detail.lockedUntil) { setLockedUntil(detail.lockedUntil); setNow(Date.now()); }
      const payload = (err as ApiError)?.payload as { code?: string; reservationReference?: string } | undefined;
      if (payload?.code === "ROOM_ASSIGNMENT_REQUIRED") { setRoomRequired(true); setRoomReference(payload.reservationReference ?? null); }
      else if ((err as ApiError)?.status && (err as ApiError).status! >= 400 && (err as ApiError).status! < 500) setEligibility({ canValidate: false, status: "REVIEW", reason: detail.message });
      setError(detail.message);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>

        <View style={styles.hero}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.backButton}>
            <ArrowLeft size={20} color={colors.ink} />
          </Pressable>
          <View style={styles.heroCopy}>
            <AppText variant="caption" weight="semiBold" style={styles.heroEyebrow}>GUEST ARRIVAL</AppText>
            <AppText variant="title" weight="bold" style={styles.pageTitle}>Check in a guest</AppText>
          </View>
        </View>
        <View style={styles.workflow}>
          {["Find booking", "Review stay", "Confirm"].map((label, index) => <View key={label} style={styles.workflowStep}>
            <View style={[styles.stepLine, (index === 0 || preview && index === 1) && styles.stepLineActive]} />
            <AppText variant="caption" tone={index === (preview ? 1 : 0) ? "primary" : "muted"}>{label}</AppText>
          </View>)}
        </View>
        <View style={styles.entryCard}>
          <Pressable accessibilityRole="button" accessibilityLabel="Scan receipt QR" disabled={loading || confirming || locked} onPress={openScanner} style={({ pressed }) => [styles.scanArea, pressed && styles.pressed]}>
            <View style={styles.scanTarget}>
              <View style={[styles.targetCorner, styles.topLeft]} /><View style={[styles.targetCorner, styles.topRight]} />
              <View style={[styles.targetCorner, styles.bottomLeft]} /><View style={[styles.targetCorner, styles.bottomRight]} />
              <QrCode size={44} color={colors.white} strokeWidth={1.4} />
            </View>
            <AppText variant="titleSm" weight="bold" tone="inverse">Scan guest receipt</AppText>
            <AppText variant="caption" style={styles.scanHint}>Tap to open your camera</AppText>
            <View style={styles.scanAction}><ScanLine size={15} color={colors.onHeroSoft} /><AppText variant="caption" weight="semiBold" style={styles.scanHint}>Open scanner</AppText><ArrowRight size={15} color={colors.onHeroSoft} /></View>
          </Pressable>
          <View style={styles.orRow}><View style={styles.orLine} /><AppText variant="caption" tone="muted">or enter a code</AppText><View style={styles.orLine} /></View>
          <View style={styles.manualEntry}>
            <AppText variant="caption" weight="semiBold" tone="muted">Booking code</AppText>
            {isQrPayload ? <View style={styles.qrLoaded}>
              <FileCheck2 size={18} color={colors.primary} />
              <AppText variant="bodySmall" tone="primary" style={{ flex: 1 }}>Receipt QR loaded</AppText>
              <Pressable accessibilityRole="button" accessibilityLabel="Enter a different booking code" onPress={() => changeCode("")} style={styles.resetCode}><AppText variant="caption" tone="primary">Clear</AppText></Pressable>
            </View> : <View style={styles.codeBoxesWrap}>
              <View style={styles.codeBoxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
                {Array.from({ length: 8 }, (_, index) => {
                  const character = normalizedCode[index] || "";
                  const active = codeFocused && normalizedCode.length < 8 && index === normalizedCode.length;
                  return <View key={index} style={[styles.codeBox, index === 3 && styles.codeGroupGap, !!character && styles.codeBoxFilled, active && styles.codeBoxActive]}>
                    {character ? <AppText variant="titleSm" weight="bold" style={styles.codeCharacter}>{character}</AppText> : active ? <View style={styles.codeCaret} /> : <View style={styles.emptyCodeDot} />}
                  </View>;
                })}
              </View>
              <TextInput value={code} onFocus={() => setCodeFocused(true)} onBlur={() => setCodeFocused(false)} onChangeText={changeCode} editable={!loading && !confirming && !locked} accessibilityLabel="Eight-character booking code" accessibilityHint="Type or paste the code from the guest receipt" autoCapitalize="characters" autoCorrect={false} autoComplete="off" caretHidden selectionColor="transparent" contextMenuHidden={false} returnKeyType="go" onSubmitEditing={validate} style={styles.codeOverlayInput} />
            </View>}
            <View style={styles.lookupStatus} accessibilityLiveRegion="polite">
              {locked ? <><Clock3 size={15} color={colors.warning} /><AppText variant="caption" tone="warning">Try again in {Math.floor(remainingLock / 60)}:{String(remainingLock % 60).padStart(2, "0")}</AppText></> : loading ? <><ActivityIndicator size="small" color={colors.primary} /><AppText variant="caption" tone="primary">Checking booking…</AppText></> : preview ? <><CheckCircle2 size={15} color={colors.primary} /><AppText variant="caption" tone="primary">Booking matched. Review its status below.</AppText></> : <AppText variant="caption" tone="muted">Enter all 8 characters to look up the booking.</AppText>}
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setLostCodeOpen(true)} disabled={confirming} style={styles.lostCodeButton}>
            <KeyRound size={15} color={colors.primary} /><AppText variant="caption" weight="semiBold" tone="primary">Guest lost their code?</AppText><ArrowRight size={14} color={colors.primary} />
          </Pressable>
          {error ? <View style={styles.errorBox}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText>{canSubmit ? <Pressable accessibilityRole="button" onPress={validate} style={styles.retryLookup}><AppText variant="caption" weight="semiBold" tone="primary">Try again</AppText></Pressable> : null}</View> : null}
        </View>

        {verdict ? <View style={styles.resultPass} accessibilityLiveRegion="polite">
          <View style={[styles.passHeader, verdict.tone === "go" ? styles.passGo : verdict.tone === "wait" ? styles.passWait : styles.passStop]}>
            <View style={styles.resultTop}>
              <View style={styles.passBrand}>
                <View style={styles.passIcon}>{verdict.tone === "go" ? <ShieldCheck size={19} color={colors.white} /> : verdict.tone === "wait" ? <Clock3 size={19} color={colors.white} /> : <AlertCircle size={19} color={colors.white} />}</View>
                <AppText variant="caption" weight="semiBold" style={styles.passEyebrow}>ARRIVAL PASS</AppText>
              </View>
              <View style={styles.stampFrame}><AppText variant="caption" weight="bold" style={styles.resultStamp}>{verdict.stamp}</AppText></View>
            </View>
            <AppText variant="title" weight="bold" tone="inverse" style={styles.verdictTitle}>{verdict.kind === "invalid" ? "No booking found" : verdict.title}</AppText>
            <View style={styles.presentedCode}>
              <AppText variant="caption" style={styles.codeEyebrow}>{isQrPayload ? "RECEIPT QR" : "CODE PRESENTED"}</AppText>
              <AppText variant="body" weight="bold" tone="inverse" style={[styles.passCode, verdict.kind === "invalid" && styles.invalidCode]}>{isQrPayload ? "Scanned receipt" : normalizedCode}</AppText>
            </View>
          </View>
          <View style={styles.ticketSeam}><View style={styles.ticketNotchLeft} /><View style={styles.ticketPerforation} /><View style={styles.ticketNotchRight} /></View>
          <View style={styles.passBody}>
            <AppText variant="bodySmall" style={styles.verdictBody}>{verdict.kind === "invalid" ? "Ask the guest to open their latest receipt and check the code for this property." : verdict.body}</AppText>
            {verdict.kind === "invalid" ? <View style={styles.codeTips}>
              <AppText variant="caption" tone="muted">Easy to mix up</AppText>
              <View style={styles.characterPairs}>{["0 / O", "1 / I", "5 / S"].map(pair => <View key={pair} style={styles.characterPair}><AppText variant="caption" weight="semiBold" tone="muted">{pair}</AppText></View>)}</View>
            </View> : null}
            {failure?.remainingAttempts != null && !locked && !preview ? <View style={styles.attemptNotice}><ShieldCheck size={13} color={colors.warning} /><AppText variant="caption" style={styles.attemptText}>{failure.remainingAttempts} {failure.remainingAttempts === 1 ? "attempt" : "attempts"} remaining before a short lockout</AppText></View> : null}
            {locked ? <View style={styles.lockNotice}><Clock3 size={18} color={colors.warning} /><AppText variant="bodySmall" weight="semiBold" tone="warning">Try again in {Math.floor(remainingLock / 60)}:{String(remainingLock % 60).padStart(2, "0")}</AppText></View> : null}
            {!preview && !locked ? <View style={styles.resultActions}>
              <Pressable accessibilityRole="button" onPress={() => changeCode("")} style={({ pressed }) => [styles.reenterButton, pressed && styles.pressed]}><AppText variant="bodySmall" weight="semiBold" tone="inverse">Enter code again</AppText><RotateCcw size={17} color={colors.white} /></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Scan the receipt QR" onPress={openScanner} style={({ pressed }) => [styles.rescanButton, pressed && styles.pressed]}><ScanLine size={21} color={colors.primary} /></Pressable>
            </View> : null}
            {!preview ? <AppText variant="caption" style={styles.noChangeNote}>No check-in has been recorded.</AppText> : null}
          </View>
        </View> : null}
        {preview && roomRequired ? <View style={styles.roomNotice}><AppText variant="bodySmall" weight="bold">Assign the guest’s room first</AppText><AppText variant="caption" tone="muted">Complete room assignment in the web front desk, then check this code again.</AppText><AppButton title="Open web front desk" variant="secondary" onPress={() => { const url = new URL("/owner/nrms/reservations", propertyListingWebUrl({ ...env, platform: Platform.OS })); if (roomReference) { url.searchParams.set("reservation", roomReference); url.searchParams.set("assign", "1"); } void Linking.openURL(url.toString()).catch(() => setError("Could not open the web front desk.")); }} /><AppButton title="Check room assignment again" variant="ghost" loading={loading} onPress={() => void validateValue(code)} /></View> : null}

        {preview ? (
          <View style={styles.previewCard}>
            {/* Guest header band */}
            <View style={styles.previewBand}>
              <View style={styles.avatar}>
                <AppText variant="titleSm" weight="bold" tone="inverse">
                  {preview.personal.fullName.trim().charAt(0).toUpperCase() || "G"}
                </AppText>
              </View>
              <View style={styles.previewTitle}>
                <AppText variant="body" weight="bold" tone="inverse" numberOfLines={1}>
                  {preview.personal.fullName}
                </AppText>
                <AppText variant="caption" style={styles.previewProperty} numberOfLines={1}>
                  {preview.property.title}
                </AppText>
              </View>
              <View style={[styles.statusPill, preview.booking.status === "CHECKED_IN" ? styles.statusPillGreen : styles.statusPillAmber]}>
                <AppText variant="caption" weight="bold" style={preview.booking.status === "CHECKED_IN" ? styles.statusPillTextGreen : styles.statusPillTextAmber}>
                  {preview.booking.status.replace("_", " ")}
                </AppText>
              </View>
            </View>

            {/* Amount spotlight */}
            <View style={styles.amountSpotlight}>
              <AppText variant="caption" weight="bold" style={styles.amountSpotlightLabel}>OWNER PAYOUT</AppText>
              <AppText variant="display" weight="extraBold" style={styles.amountSpotlightValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {formatTzs(preview.booking.ownerBaseAmount ?? preview.booking.totalAmount)}
              </AppText>
            </View>

            {/* Divider */}
            <View style={styles.previewDivider} />

            {/* Date bridge */}
            <View style={styles.dateBridge}>
              <View style={styles.dateBlock}>
                <AppText variant="caption" weight="bold" style={styles.dateLabel}>CHECK IN</AppText>
                <AppText variant="bodySmall" weight="bold" style={styles.dateValue}>{formatDate(preview.booking.checkIn)}</AppText>
              </View>
              <View style={styles.dateMid}>
                <ArrowRight size={14} color={colors.softText} />
                <View style={styles.nightsPill}>
                  <Moon size={10} color={colors.primary} />
                  <AppText variant="caption" weight="bold" style={styles.nightsText}>{preview.booking.nights}n</AppText>
                </View>
                <ArrowRight size={14} color={colors.softText} />
              </View>
              <View style={[styles.dateBlock, styles.dateBlockRight]}>
                <AppText variant="caption" weight="bold" style={styles.dateLabel}>CHECK OUT</AppText>
                <AppText variant="bodySmall" weight="bold" style={styles.dateValue}>{formatDate(preview.booking.checkOut)}</AppText>
              </View>
            </View>

            <View style={styles.previewDivider} />

            {/* Detail rows */}
            <View style={styles.detailRows}>
              <DetailRow icon={<Phone size={14} color={colors.primary} />} label="Phone" value={preview.personal.phone} />
              <DetailRow icon={<BedDouble size={14} color={colors.primary} />} label="Room" value={preview.booking.roomType} />
            </View>

            {/* Confirm */}
            <Pressable
              accessibilityRole="button"
              disabled={!canConfirm}
              onPress={() => { if (canConfirm) setConfirmOpen(true); }}
              style={({ pressed }) => [
                styles.confirmBtn,
                !canConfirm ? styles.confirmBtnDisabled : null,
                pressed && styles.pressed
              ]}
            >
              <CheckCircle2 size={18} color={!canConfirm ? colors.softText : colors.white} />
              <AppText variant="bodySmall" weight="bold" style={!canConfirm ? styles.confirmBtnTextDisabled : styles.confirmBtnText}>
                Confirm check in
              </AppText>
            </Pressable>
          </View>
        ) : !verdict ? <View style={styles.reassurance}><ShieldCheck size={18} color={colors.primary} /><AppText variant="caption" tone="muted" style={styles.reassuranceText}>Review the guest and stay details before confirming check-in.</AppText></View> : null}

      </ScrollView>

      {lostCodeOpen && token ? <GuestCodeRecoverySheet token={token} onClose={() => setLostCodeOpen(false)} /> : null}
      <ConfirmSheet
        visible={confirmOpen}
        title="Confirm check in"
        message={preview ? `Move ${preview.personal.fullName} into Checked In for ${preview.property.title}? This records the owner action.` : "Confirm this check in?"}
        confirmLabel="Confirm check in"
        loading={confirming}
        onConfirm={confirm}
        onCancel={() => setConfirmOpen(false)}
      />
      <Modal visible={scannerOpen} transparent animationType="fade" onRequestClose={() => setScannerOpen(false)}>
        <View style={styles.scannerOverlay}>
          <View style={styles.scannerSheet}>
            <View style={styles.scannerHeader}>
              <View style={styles.headerText}>
                <AppText variant="titleSm" weight="bold" tone="inverse">
                  Scan guest receipt
                </AppText>
                <AppText variant="caption" style={styles.scannerSub}>
                  Point the camera at the QR code. The result opens below after validation.
                </AppText>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close scanner" onPress={() => setScannerOpen(false)} style={styles.closeButton}>
                <AppText variant="bodySmall" weight="bold" tone="inverse">
                  Close
                </AppText>
              </Pressable>
            </View>

            {permission?.granted || Platform.OS === "web" ? (
              <View style={styles.cameraFrame}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  active={scannerOpen}
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={scannerLocked ? undefined : handleScan}
                />
                <View pointerEvents="none" style={styles.scanFrame}>
                  <View style={styles.scanBox} />
                </View>
              </View>
            ) : (
              <View style={styles.permissionBox}>
                <AppText variant="bodySmall" tone="inverse" style={styles.permissionText}>
                  Camera permission is not enabled. You can allow access or enter the booking code manually.
                </AppText>
                <AppButton title="Allow camera" onPress={openScanner} />
              </View>
            )}

          </View>
        </View>
      </Modal>
    </View>
  );
}

function normalizeScanValue(rawValue: string) {
  const value = String(rawValue || "").trim();
  if (!value) return "";
  if (value.startsWith("{") && value.includes("bookingId")) return value;
  try {
    const url = new URL(value);
    const queryCode =
      url.searchParams.get("code") ||
      url.searchParams.get("bookingCode") ||
      url.searchParams.get("checkinCode") ||
      url.searchParams.get("bookingId");
    if (queryCode) return queryCode.trim();
  } catch {
    // Plain booking code, not a URL.
  }
  return value.toUpperCase();
}

function DetailRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <View style={styles.detailRowIcon}>{icon}</View>
      <AppText variant="caption" weight="bold" style={styles.detailRowLabel}>{label}</AppText>
      <AppText variant="bodySmall" weight="semiBold" style={styles.detailRowValue} numberOfLines={1}>{value || "Not set"}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  lostCodeButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 7, minHeight: 44, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: colors.borderBrand, backgroundColor: colors.brand[50] },
  resultPass: { marginHorizontal: spacing[4], borderRadius: 8, backgroundColor: colors.white, overflow: "hidden" },
  passHeader: { padding: spacing[4], gap: spacing[4] },
  passGo: { backgroundColor: "#043e33" },
  passWait: { backgroundColor: "#4c3516" },
  passStop: { backgroundColor: "#4b1722" },
  resultTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
  passBrand: { flexDirection: "row", alignItems: "center", gap: 8 },
  passIcon: { width: 32, height: 32, borderRadius: 7, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
  passEyebrow: { color: "rgba(255,255,255,0.7)", fontSize: 9, letterSpacing: 1.7 },
  stampFrame: { borderWidth: 1, borderColor: "rgba(255,255,255,0.65)", paddingHorizontal: 9, paddingVertical: 6, borderRadius: 3, transform: [{ rotate: "-6deg" }] },
  resultStamp: { fontSize: 10, letterSpacing: 1.6, color: colors.white },
  verdictTitle: { fontSize: 23, lineHeight: 29, letterSpacing: -0.5 },
  presentedCode: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.2)", paddingTop: spacing[3], gap: 5 },
  codeEyebrow: { color: "rgba(255,255,255,0.55)", fontSize: 9, letterSpacing: 1.2 },
  passCode: { letterSpacing: 3, fontVariant: ["tabular-nums"] },
  invalidCode: { textDecorationLine: "line-through", color: "rgba(255,255,255,0.7)" },
  ticketSeam: { height: 1, justifyContent: "center", backgroundColor: colors.white },
  ticketPerforation: { marginHorizontal: 14, borderTopWidth: 1, borderColor: colors.border, borderStyle: "dashed" },
  ticketNotchLeft: { position: "absolute", left: -7, top: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.surface, zIndex: 1 },
  ticketNotchRight: { position: "absolute", right: -7, top: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.surface, zIndex: 1 },
  passBody: { padding: spacing[4], gap: spacing[3] },
  verdictBody: { color: colors.mutedText, lineHeight: 21 },
  codeTips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  characterPairs: { flexDirection: "row", gap: 5 },
  characterPair: { paddingHorizontal: 7, paddingVertical: 4, backgroundColor: colors.surface, borderRadius: 4 },
  attemptNotice: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 7, backgroundColor: "#fff8e9" },
  attemptText: { color: colors.warning, fontSize: 10, flex: 1 },
  lockNotice: { flexDirection: "row", alignItems: "center", gap: 8 },
  resultActions: { flexDirection: "row", gap: 8 },
  reenterButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 46, paddingHorizontal: 12, borderRadius: 6, backgroundColor: colors.primaryDeep },
  rescanButton: { width: 46, minHeight: 46, borderRadius: 6, borderWidth: 1, borderColor: colors.borderBrand, alignItems: "center", justifyContent: "center" },
  noChangeNote: { color: colors.softText, fontSize: 10, textAlign: "center" },
  roomNotice: { marginHorizontal: spacing[4], padding: spacing[4], gap: 10, backgroundColor: colors.white, borderRadius: 8 },
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { paddingBottom: spacing[8], gap: spacing[3] },

  hero: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[4] },
  backButton: { width: 44, height: 44, borderRadius: 8, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  heroCopy: { flex: 1, minWidth: 0, gap: 3 },
  heroEyebrow: { color: colors.primary, fontSize: 10, letterSpacing: 1.3 },
  pageTitle: { fontSize: 25, lineHeight: 32, letterSpacing: -0.6 },
  workflow: { flexDirection: "row", gap: spacing[2], marginHorizontal: spacing[4], marginTop: spacing[2] },
  workflowStep: { flex: 1, gap: 6 },
  stepLine: { height: 2, backgroundColor: colors.border },
  stepLineActive: { backgroundColor: colors.primary },
  entryCard: { marginHorizontal: spacing[4], borderRadius: 10, backgroundColor: colors.white, padding: spacing[3], gap: spacing[4] },
  scanArea: { borderRadius: 8, backgroundColor: "#031f1b", paddingVertical: spacing[5], alignItems: "center", gap: spacing[2] },
  scanTarget: { width: 80, height: 80, alignItems: "center", justifyContent: "center", marginBottom: spacing[2] },
  targetCorner: { position: "absolute", width: 17, height: 17, borderColor: colors.accent.teal },
  topLeft: { left: 0, top: 0, borderLeftWidth: 2, borderTopWidth: 2 },
  topRight: { right: 0, top: 0, borderRightWidth: 2, borderTopWidth: 2 },
  bottomLeft: { left: 0, bottom: 0, borderLeftWidth: 2, borderBottomWidth: 2 },
  bottomRight: { right: 0, bottom: 0, borderRightWidth: 2, borderBottomWidth: 2 },
  scanHint: { color: colors.onHeroSoft },
  scanAction: { flexDirection: "row", gap: 8, alignItems: "center", marginTop: spacing[2] },
  manualEntry: { gap: spacing[2] },
  lookupStatus: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 7 },
  retryLookup: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  reassurance: { marginHorizontal: spacing[5], flexDirection: "row", alignItems: "flex-start", gap: spacing[2], paddingVertical: spacing[2] },
  reassuranceText: { flex: 1, lineHeight: 19 },
  pressed: { opacity: 0.75 },
  orRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  orLine: { flex: 1, height: 1, backgroundColor: colors.border },
  orText: { color: colors.softText, letterSpacing: 1.5, fontSize: 11 },
  codeBoxesWrap: { position: "relative", minHeight: 54 },
  codeBoxes: { flexDirection: "row", gap: 4 },
  codeBox: { flex: 1, minWidth: 0, height: 54, borderRadius: 6, borderWidth: 1.5, borderColor: "#9eb8b3", backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  codeGroupGap: { marginRight: 7 },
  codeBoxFilled: { borderColor: "#6b9f96", backgroundColor: "#edf7f4" },
  codeBoxActive: { borderColor: colors.primary, backgroundColor: "#edf7f4", borderWidth: 2 },
  codeCharacter: { color: colors.primaryDeep, fontSize: 21, lineHeight: 28 },
  codeCaret: { width: 2, height: 24, backgroundColor: colors.primary },
  emptyCodeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#9eb8b3" },
  codeOverlayInput: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0, color: "transparent", backgroundColor: "transparent", fontSize: 1, padding: 0 },
  qrLoaded: { flexDirection: "row", alignItems: "center", gap: spacing[2], backgroundColor: colors.brand[50], borderRadius: 6, paddingHorizontal: spacing[3] },
  resetCode: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[2] },
  errorBox: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#fee4e4",
    backgroundColor: "#fef2f2",
    padding: spacing[3]
  },

  // Preview card
  previewCard: {
    marginHorizontal: spacing[3],
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0,
    shadowRadius: 8,
    elevation: 0
  },
  previewBand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    backgroundColor: colors.primaryDeep,
    padding: spacing[4]
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.25)"
  },
  previewTitle: { flex: 1, minWidth: 0, gap: 2 },
  previewProperty: { color: "rgba(255,255,255,0.5)", fontSize: 12 },
  statusPill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 3,
    borderRadius: radius.full,
    flexShrink: 0
  },
  statusPillGreen: { backgroundColor: "#d1fae5" },
  statusPillAmber: { backgroundColor: "#fef3c7" },
  statusPillTextGreen: { color: "#065f46", fontSize: 10, letterSpacing: 0.5 },
  statusPillTextAmber: { color: "#92400e", fontSize: 10, letterSpacing: 0.5 },
  amountSpotlight: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4],
    alignItems: "center",
    gap: spacing[1]
  },
  amountSpotlightLabel: {
    color: colors.softText,
    fontSize: 10,
    letterSpacing: 2
  },
  amountSpotlightValue: { color: colors.primaryDeep, fontSize: 30, lineHeight: 36 },
  previewDivider: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing[4] },
  dateBridge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4]
  },
  dateBlock: { flex: 1, gap: 3 },
  dateBlockRight: { alignItems: "flex-end" },
  dateLabel: { color: colors.softText, fontSize: 10, letterSpacing: 1.2 },
  dateValue: { color: colors.primaryDeep },
  dateMid: { alignItems: "center", gap: spacing[1], paddingHorizontal: spacing[2] },
  nightsPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: colors.brand[50],
    borderRadius: radius.full,
    paddingHorizontal: spacing[2],
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.borderBrand
  },
  nightsText: { color: colors.primary, fontSize: 10 },
  detailRows: { paddingHorizontal: spacing[4], paddingBottom: spacing[3], gap: spacing[2] },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  detailRowIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center"
  },
  detailRowLabel: { color: colors.softText, fontSize: 11, letterSpacing: 0.5, width: 52 },
  detailRowValue: { flex: 1, color: colors.primaryDeep },
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    marginHorizontal: spacing[4],
    marginBottom: spacing[3],
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#fde68a",
    backgroundColor: "#fffbeb",
    padding: spacing[3]
  },
  warningText: { color: "#92400e", flex: 1 },
  confirmBtn: {
    margin: spacing[4],
    marginTop: spacing[2],
    borderRadius: 10,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    paddingVertical: spacing[4]
  },
  confirmBtnDisabled: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  confirmBtnText: { color: colors.white, fontSize: 15, fontWeight: "700" },
  confirmBtnTextDisabled: { color: colors.softText, fontSize: 15, fontWeight: "700" },

  // Scanner modal
  scannerOverlay: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: "rgba(2,6,23,0.75)",
    padding: spacing[4]
  },
  scannerSheet: {
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: colors.primaryDeep,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)"
  },
  scannerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    padding: spacing[4]
  },
  headerText: { flex: 1, minWidth: 0 },
  scannerSub: { color: colors.onHeroSoft },
  closeButton: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  cameraFrame: {
    position: "relative",
    overflow: "hidden",
    height: 340,
    backgroundColor: colors.black
  },
  camera: { flex: 1 },
  scanFrame: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center"
  },
  scanBox: {
    width: 210,
    height: 210,
    borderRadius: 10,
    borderWidth: 2.5,
    borderColor: colors.borderBrand,
    backgroundColor: "rgba(255,255,255,0.02)"
  },
  permissionBox: {
    minHeight: 240,
    justifyContent: "center",
    gap: spacing[3],
    padding: spacing[5]
  },
  permissionText: { textAlign: "center" },
  scannerHint: {
    color: colors.onHeroSoft,
    padding: spacing[4],
    textAlign: "center",
    fontSize: 11
  }
});
