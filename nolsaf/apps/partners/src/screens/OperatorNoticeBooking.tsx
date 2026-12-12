import { useAuth } from "../auth";
import { AppButton, AppText, apiRequest, getErrorMessage } from "@nolsaf/native-ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { OperatorBookingTarget } from "../operatorNotificationLinks";
import { OperatorBookingDetails } from "./OperatorBookingDetails";
export function OperatorNoticeBooking({ target, onBack, onOpened }: { target: OperatorBookingTarget; onBack: () => void; onOpened: () => void }) {
  const { token } = useAuth();
  const [reference, setReference] = useState<string | null>(target.reference || null), [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0);
  const generation = useRef(0);
  useEffect(() => { const current = ++generation.current; setError(null); setReference(target.reference || null); if (target.reference || !token || !target.bookingId) return; void apiRequest<{ ok: boolean; item: { id: number; ref: string } }>(`/api/agent/tour-bookings/${target.bookingId}`, { token }).then(response => { if (current !== generation.current) return; if (response?.ok !== true || response.item?.id !== target.bookingId || !/^tr_[A-Za-z0-9_-]{22}$/.test(response.item.ref)) throw new Error("This tour booking could not be matched to your account."); setReference(response.item.ref); }).catch(failure => { if (current === generation.current) setError(getErrorMessage(failure, "Could not open this tour booking.")); }); return () => { ++generation.current; }; }, [target, token, retry]);
  return <View style={{ flex: 1, padding: 18, gap: 15 }}><AppButton title="Back to tour notifications" variant="ghost" onPress={onBack} />{!reference && !error ? <ActivityIndicator color="#247C64" /> : null}{error ? <><AppText tone="danger">{error}</AppText><AppButton title="Retry booking" onPress={() => setRetry(value => value + 1)} /></> : null}<OperatorBookingDetails reference={reference} initialTab={target.section} initialCaseId={target.caseId} initialTravellerTarget={target.memberId || target.documentId ? { memberId: target.memberId, documentId: target.documentId } : undefined} onClose={onBack} onOpened={onOpened} /></View>;
}
