import { AppButton, AppInput, AppText, colors, getErrorMessage, spacing } from "@nolsaf/native-ui";
import { ArrowRight, CalendarDays, CheckCircle2, ChevronRight, Clock3, Inbox, KeyRound, RefreshCw, Search, ShieldCheck, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchCodeArrivals, fetchCodeRequests, requestGuestCode, type CodeArrival, type CodeRequest, type CodeRequestResult } from "../ownerBookings/guestCodeRecovery";

const requestLabels: Record<string, string> = { SENT: "Sent to guest", RESOLVED: "Resent by NoLSAF", NEEDS_REVIEW: "NoLSAF is checking", UNREACHABLE: "NoLSAF is contacting the guest", REJECTED: "Closed by NoLSAF" };
export function GuestCodeRecoverySheet({ token, onClose }: { token: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [arrivals, setArrivals] = useState<CodeArrival[] | null>(null);
  const [history, setHistory] = useState<CodeRequest[] | null>(null);
  const [picked, setPicked] = useState<CodeArrival | null>(null);
  const [tab, setTab] = useState<"guests" | "requests">("guests");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<CodeRequestResult | null>(null);
  const [retry, setRetry] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true; setLoading(true); setError("");
    void Promise.allSettled([fetchCodeArrivals(token), fetchCodeRequests(token)]).then(([a, h]) => {
      if (!active) return;
      setArrivals(a.status === "fulfilled" ? a.value : null); setHistory(h.status === "fulfilled" ? h.value : null);
      if (a.status === "rejected") setError(getErrorMessage(a.reason, "Arriving guests are unavailable."));
      setLoading(false);
    });
    return () => { active = false; };
  }, [token, retry]);
  async function send() {
    if (!picked || inFlight.current) return;
    inFlight.current = true; setSending(true); setError("");
    try { setResult(await requestGuestCode(token, picked.bookingReference)); setHistory(await fetchCodeRequests(token).catch(() => null)); }
    catch (e) { setError(getErrorMessage(e, "The request could not be sent.")); }
    finally { inFlight.current = false; setSending(false); }
  }
  const shown = (arrivals || []).filter(row => `${row.guestName || ""} ${row.property} ${row.bookingReference}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pendingResult = result && result.status !== "SENT";
  return <Modal visible animationType="slide" onRequestClose={() => { if (!sending) onClose(); }}>
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.navigation}><AppText variant="caption" weight="semiBold" style={styles.eyebrow}>FRONT DESK / CODE RECOVERY</AppText><Pressable accessibilityRole="button" accessibilityLabel="Close code recovery" disabled={sending} onPress={onClose} style={styles.iconButton}><X size={20} color={colors.ink} /></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.hero}>
          <View style={styles.heroTop}><View style={styles.keyIcon}><KeyRound size={25} color={colors.onHeroSoft} strokeWidth={1.5} /></View><AppText variant="caption" style={styles.heroTag}>GUEST ACCESS</AppText></View>
          <AppText variant="title" weight="bold" tone="inverse" style={styles.heroTitle}>Help them get back in.</AppText>
          <AppText variant="bodySmall" style={styles.heroSubtitle}>Recover a check-in code through the guest’s saved booking contact.</AppText>
          <View style={styles.steps}><AppText variant="caption" style={styles.stepText}>01  Select booking</AppText><ArrowRight size={14} color={colors.onHeroSoft} /><AppText variant="caption" style={styles.stepText}>02  Request delivery</AppText></View>
        </View>
        <View style={styles.tabs}>
          {([{key:"guests",label:"Arriving guests",count:arrivals?.length},{key:"requests",label:"Requests",count:history?.length}] as const).map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{selected:tab===item.key}} disabled={sending} onPress={() => { setTab(item.key); }} style={[styles.tab, tab===item.key && styles.tabActive]}><AppText variant="bodySmall" weight="semiBold" tone={tab===item.key?"primary":"muted"}>{item.label}</AppText><AppText variant="caption" tone="muted">{item.count ?? "—"}</AppText></Pressable>)}
        </View>
        {tab === "guests" ? result ? <View style={styles.outcome}>
          <View style={styles.outcomeHeading}>{pendingResult ? <Clock3 size={25} color={colors.warning} /> : <CheckCircle2 size={25} color={colors.primary} />}<AppText variant="caption" weight="bold" tone={pendingResult ? "warning" : "primary"}>{pendingResult ? "FOLLOW-UP REQUIRED" : "REQUEST DELIVERED"}</AppText></View>
          <AppText variant="titleSm" weight="bold">{requestLabels[result.status]}</AppText><AppText variant="bodySmall" tone="muted" style={styles.description}>{result.message}</AppText>
          {result.destinationMasked ? <AppText variant="caption" tone="primary">{result.destinationMasked}</AppText> : null}
          <AppButton title="Back to check-in" onPress={onClose} style={styles.actionButton} />
          <Pressable accessibilityRole="button" onPress={() => {setResult(null);setPicked(null);setError("");}} style={styles.textButton}><AppText variant="bodySmall" tone="primary">Help another guest</AppText></Pressable>
        </View> : loading ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /><AppText variant="caption" tone="muted">Finding arriving guests…</AppText></View> : picked ? <View style={styles.selection}>
          <AppText variant="caption" tone="primary" style={styles.eyebrow}>REQUEST FOR</AppText>
          <View style={styles.guestHeading}><View style={styles.avatar}><AppText variant="titleSm" weight="bold" tone="primary">{(picked.guestName || "Guest").charAt(0)}</AppText></View><View style={styles.flex}><AppText variant="titleSm" weight="bold">{picked.guestName || "Guest"}</AppText><AppText variant="caption" tone="muted">{picked.property}</AppText></View></View>
          <View style={styles.referenceRow}><AppText variant="caption" tone="muted">Booking reference</AppText><AppText variant="bodySmall" weight="semiBold">{picked.bookingReference}</AppText></View>
          <View style={styles.referenceRow}><AppText variant="caption" tone="muted">Arrival</AppText><AppText variant="bodySmall">{new Date(picked.checkIn).toLocaleDateString("en-GB",{timeZone:"Africa/Dar_es_Salaam",day:"numeric",month:"short",year:"numeric"})}</AppText></View>
          <AppButton title="Send request for guest" loading={sending} onPress={send} style={styles.actionButton} />
          <Pressable accessibilityRole="button" disabled={sending} onPress={() => {setPicked(null);setError("");}} style={styles.textButton}><AppText variant="caption" weight="semiBold" tone="primary">Choose another booking</AppText></Pressable>
        </View> : arrivals && !arrivals.length ? <View style={styles.empty}>
          <View style={styles.emptyIcon}><CalendarDays size={28} color={colors.primary} strokeWidth={1.4} /></View><AppText variant="titleSm" weight="bold" style={styles.emptyTitle}>No arrivals need a code</AppText><AppText variant="bodySmall" tone="muted" style={styles.emptyCopy}>Only bookings still awaiting check-in appear here. Checked-in and ended stays are excluded.</AppText>
          <Pressable accessibilityRole="button" onPress={() => setRetry(v=>v+1)} style={styles.refreshLink}><RefreshCw size={14} color={colors.primary} /><AppText variant="caption" weight="semiBold" tone="primary">Refresh arrivals</AppText></Pressable>
        </View> : <>
          <View style={styles.search}><Search size={17} color={colors.softText} /><TextInput value={query} onChangeText={setQuery} accessibilityLabel="Find arriving guest" placeholder="Guest, property or reference" autoCapitalize="none" placeholderTextColor={colors.softText} style={styles.searchInput} /></View>
          {shown.map(row=><Pressable key={row.bookingReference} accessibilityRole="button" onPress={()=>{setPicked(row);setError("");}} style={styles.row}><View style={styles.avatar}><AppText variant="bodySmall" weight="bold" tone="primary">{(row.guestName||"Guest").charAt(0)}</AppText></View><View style={styles.flex}><AppText variant="bodySmall" weight="semiBold">{row.guestName||"Guest"}</AppText><AppText variant="caption" tone="muted">{row.property}</AppText><AppText variant="caption" tone="muted">{row.bookingReference} · {new Date(row.checkIn).toLocaleDateString("en-GB",{timeZone:"Africa/Dar_es_Salaam",day:"numeric",month:"short"})}</AppText></View><ChevronRight size={16} color={colors.primary} /></Pressable>)}
          {arrivals && !shown.length ? <View style={styles.empty}><Search size={25} color={colors.softText}/><AppText variant="bodySmall" tone="muted">No guests match that search.</AppText></View>:null}
        </> : history===null ? <View style={styles.empty}><AppText variant="bodySmall" tone="muted">{loading?"Loading request history…":"Request history is unavailable."}</AppText>{!loading?<AppButton title="Reload requests" variant="ghost" onPress={()=>setRetry(v=>v+1)}/>:null}</View> : history.length ? <View style={styles.historyList}>{history.map(row=><View key={row.id} style={styles.historyRow}><View style={styles.historyMarker}><Clock3 size={16} color={colors.primary}/></View><View style={styles.flex}><AppText variant="bodySmall" weight="semiBold">{row.booking.guestName||row.booking.reference}</AppText><AppText variant="caption" tone="muted">{row.booking.propertyTitle||row.booking.reference}</AppText><AppText variant="caption" tone="primary">{requestLabels[row.status]||row.status}</AppText>{row.adminNote?<AppText variant="caption" tone="muted">{row.adminNote}</AppText>:null}</View></View>)}</View> : <View style={styles.empty}><View style={styles.emptyIcon}><Inbox size={28} color={colors.primary} strokeWidth={1.4}/></View><AppText variant="titleSm" weight="bold">No requests yet</AppText><AppText variant="bodySmall" tone="muted" style={styles.emptyCopy}>Code requests and NoLSAF follow-ups will appear here.</AppText></View>}
        {error && tab==="guests" ? <View style={styles.error}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText>{!arrivals&&!loading?<AppButton title="Reload guests" variant="ghost" onPress={()=>setRetry(v=>v+1)}/>:null}</View>:null}
        <View style={styles.privacy}><ShieldCheck size={17} color={colors.primary}/><AppText variant="caption" tone="muted" style={styles.flex}>For the guest only. Codes are never displayed to the owner.</AppText></View>
      </ScrollView>
    </View>
  </Modal>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.surface},navigation:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,paddingHorizontal:20},eyebrow:{fontSize:9,letterSpacing:1.2,color:colors.primary},iconButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},content:{padding:16,gap:18},flex:{flex:1,minWidth:0},
  hero:{backgroundColor:"#031f1b",borderRadius:8,padding:20,gap:12},heroTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},keyIcon:{width:42,height:42,borderRadius:8,backgroundColor:"rgba(255,255,255,0.08)",alignItems:"center",justifyContent:"center"},heroTag:{fontSize:9,letterSpacing:1.7,color:colors.onHeroSoft},heroTitle:{fontSize:25,lineHeight:31,letterSpacing:-0.6},heroSubtitle:{color:colors.onHeroSoft,lineHeight:21},steps:{flexDirection:"row",flexWrap:"wrap",gap:12,alignItems:"center",borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:"rgba(255,255,255,0.18)",paddingTop:12},stepText:{color:colors.onHeroSoft,fontSize:10},
  tabs:{flexDirection:"row",gap:24,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},tab:{minHeight:44,flexDirection:"row",alignItems:"center",gap:8,borderBottomWidth:2,borderBottomColor:"transparent"},tabActive:{borderBottomColor:colors.primary},empty:{alignItems:"center",justifyContent:"center",paddingHorizontal:16,paddingVertical:28,gap:13},emptyIcon:{width:64,height:64,borderRadius:16,backgroundColor:colors.brand[50],alignItems:"center",justifyContent:"center"},emptyTitle:{textAlign:"center"},emptyCopy:{textAlign:"center",lineHeight:21,maxWidth:300},refreshLink:{minHeight:44,flexDirection:"row",gap:7,alignItems:"center"},privacy:{flexDirection:"row",alignItems:"flex-start",gap:9,padding:14,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},search:{minHeight:46,flexDirection:"row",gap:10,alignItems:"center",paddingHorizontal:12,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,backgroundColor:colors.white},searchInput:{flex:1,minWidth:0,fontSize:13,color:colors.ink,paddingVertical:0},row:{flexDirection:"row",alignItems:"center",gap:10,paddingVertical:14,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},avatar:{width:40,height:40,borderRadius:10,backgroundColor:colors.brand[50],alignItems:"center",justifyContent:"center"},selection:{backgroundColor:colors.white,padding:18,borderRadius:8,gap:16},guestHeading:{flexDirection:"row",alignItems:"center",gap:10},referenceRow:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",gap:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border,paddingBottom:12},actionButton:{borderRadius:6},textButton:{minHeight:44,alignItems:"center",justifyContent:"center"},outcome:{backgroundColor:colors.white,padding:20,gap:16,borderRadius:8},outcomeHeading:{flexDirection:"row",gap:10,alignItems:"center"},description:{lineHeight:22},error:{backgroundColor:"#fff1f2",padding:14,borderRadius:6},historyList:{backgroundColor:colors.white,paddingHorizontal:14,borderRadius:8},historyRow:{flexDirection:"row",alignItems:"flex-start",gap:12,paddingVertical:16,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},historyMarker:{width:30,height:30,borderRadius:6,backgroundColor:colors.brand[50],alignItems:"center",justifyContent:"center"}
});
