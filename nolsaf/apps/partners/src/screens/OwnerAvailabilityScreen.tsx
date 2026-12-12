import {
  AppButton,
  AppText,
  StateView,
  colors,
  radius,
  spacing
} from "@nolsaf/native-ui";
import { apiRequest } from "@nolsaf/native-ui";
import { ChevronRight, ArrowLeft, BedDouble, Building2, CalendarDays, CalendarOff, Home, Layers, MoreHorizontal, Pencil, Plane, Plus, RefreshCw, Sparkles, Trash2, Umbrella, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Animated, Dimensions, Image, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { availabilityRoomOptions, checkExternalAvailability, createExternalBlock, emptyExternalGuest, externalBlockPayload } from "../externalAvailability";
import { eatCalendarDay, nextCalendarDay, readAvailabilityCalendar, readAvailabilitySummary, roomMatchesCalendar, stayCoversDay } from "../availabilityWorkspace";
import { roomDirectory } from "../roomDirectory";
import { ExternalStayRecord } from "./ExternalStayRecord";
import { ExternalStayReview } from "./ExternalStayReview";
import { ExternalBookingFields } from "./ExternalBookingFields";

type Property = {
  id: number;
  title: string;
  photos?: string[] | null;
  regionName?: string | null;
  district?: string | null;
  city?: string | null;
  type?: string | null;
  status: string;
  roomsSpec?: any;
  buildingType?: string | null;
};

type AvailabilitySummary = {
  totalRooms: number;
  totalBookedRooms: number;
  totalBlockedRooms: number;
  totalAvailableRooms: number;
  overallAvailabilityPercentage: number;
};

type PeriodKey = "today" | "week" | "month";

function startOfDay(d: Date) {
  const x = new Date(d); x.setHours(0, 0, 0, 0); return x;
}
function startOfWeekMonday(d: Date) {
  const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x;
}
function startOfMonth(d: Date) {
  const x = startOfDay(d); x.setDate(1); return x;
}
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function addMonths(d: Date, n: number) { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; }

function getFloorCount(property: Property): number {
  const spec = Array.isArray(property.roomsSpec) ? property.roomsSpec : [];
  if (!spec.length) return 1;
  const isMulti = property.buildingType === "multi_storey";
  if (!isMulti) return 1;
  const floors = new Set<number>();
  spec.forEach((room: any) => {
    const fd = room?.floorDistribution;
    if (fd && typeof fd === "object") Object.keys(fd).forEach((k) => floors.add(Number(k)));
  });
  return floors.size || 1;
}

function getTotalRooms(property: Property): number {
  const spec = Array.isArray(property.roomsSpec) ? property.roomsSpec : [];
  return spec.reduce((sum: number, r: any) => sum + Number(r?.roomsCount || r?.count || 0), 0);
}

type Block = {
  id: number;
  startDate: string;
  endDate: string;
  roomCode?: string | null;
  notes?: string | null;
  source?: string | null;
  readOnly?: boolean;
  guestName?: string | null;
  bedsBlocked?: number | null;
};

type CalBooking = { id: number; checkIn: string; checkOut: string; status: string; guestName: string; roomCode?: string | null };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAY_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

function fmtShort(iso: string) {
  try { return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "2-digit" }); }
  catch { return iso; }
}
function toYMD(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function ManageLiveDots() {
  const COLORS = ["#34d399","#38bdf8","#f43f5e"];
  const opacities = COLORS.map(() => useRef(new Animated.Value(1)).current);
  useEffect(() => {
    COLORS.forEach((_, i) => {
      const anim = Animated.loop(Animated.sequence([
        Animated.delay(i * 400),
        Animated.timing(opacities[i], { toValue: 0.2, duration: 400, useNativeDriver: true }),
        Animated.timing(opacities[i], { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.delay(800)
      ]));
      anim.start();
    });
  }, []);
  return (
    <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
      {COLORS.map((c, i) => (
        <Animated.View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c, opacity: opacities[i] }} />
      ))}
    </View>
  );
}

function DatePickerSheet({
  visible, value, minDate, title,
  onConfirm, onClose,
}: {
  visible: boolean;
  value: string;
  minDate?: string;
  title: string;
  onConfirm: (ymd: string) => void;
  onClose: () => void;
}) {
  const now = new Date();
  const parsed = value ? new Date(value + "T12:00:00") : now;
  const [month, setMonth] = useState(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
  const [selected, setSelected] = useState(value || toYMD(now));

  useEffect(() => {
    if (visible) {
      const d = value ? new Date(value + "T12:00:00") : now;
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
      setSelected(value || toYMD(now));
    }
  }, [visible]);

  const cells = useMemo(() => {
    const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const arr: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) arr.push(null);
    for (let d = 1; d <= daysInMonth; d++) arr.push(d);
    while (arr.length % 7 !== 0) arr.push(null);
    return arr;
  }, [month]);

  const todayYMD = toYMD(now);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={dpS.sheet}>
          <View style={dpS.handle} />
          <AppText style={dpS.title}>{title}</AppText>

          {/* Month nav */}
          <View style={dpS.monthNav}>
            <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} style={dpS.navBtn}>
              <ArrowLeft size={16} color="rgba(255,255,255,0.7)" />
            </Pressable>
            <AppText style={dpS.monthLabel}>{MONTHS[month.getMonth()]} {month.getFullYear()}</AppText>
            <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} style={dpS.navBtn}>
              <View style={{ transform: [{ rotate: "180deg" }] }}>
                <ArrowLeft size={16} color="rgba(255,255,255,0.7)" />
              </View>
            </Pressable>
          </View>

          {/* Day labels */}
          <View style={dpS.dayLabels}>
            {DAY_LABELS.map(d => <AppText key={d} style={dpS.dayLabel}>{d}</AppText>)}
          </View>

          {/* Grid */}
          <View style={dpS.grid}>
            {cells.map((day, idx) => {
              if (!day) return <View key={`e-${idx}`} style={dpS.cell} />;
              const ymd = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const isSelected = ymd === selected;
              const isToday = ymd === todayYMD;
              const isPast = minDate ? ymd < minDate : false;
              return (
                <Pressable
                  key={ymd}
                  disabled={isPast}
                  onPress={() => setSelected(ymd)}
                  style={[dpS.cell, isSelected && dpS.cellSelected, isToday && !isSelected && dpS.cellToday, isPast && dpS.cellPast]}
                >
                  <AppText style={[dpS.cellText, isSelected && dpS.cellTextSelected, isPast && dpS.cellTextPast, isToday && !isSelected && { color: "#34d399" }]}>
                    {day}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          {/* Footer */}
          <View style={dpS.footer}>
            <Pressable onPress={onClose} style={dpS.cancelBtn}>
              <AppText style={dpS.cancelText}>Cancel</AppText>
            </Pressable>
            <Pressable onPress={() => { onConfirm(selected); onClose(); }} style={dpS.confirmBtn}>
              <AppText style={dpS.confirmText}>Confirm  {selected}</AppText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const dpS = StyleSheet.create({
  sheet: { backgroundColor: "#0b1929", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", alignSelf: "center", marginBottom: 16 },
  title: { fontSize: 17, fontWeight: "700", color: "#ffffff", marginBottom: 16, textAlign: "center" },
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  navBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.07)", alignItems: "center", justifyContent: "center" },
  monthLabel: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
  dayLabels: { flexDirection: "row", marginBottom: 4 },
  dayLabel: { flex: 1, textAlign: "center", fontSize: 11, color: "rgba(255,255,255,0.3)", fontWeight: "600" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "14.28%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  cellSelected: { backgroundColor: "#34d399", borderRadius: 50 },
  cellToday: { borderWidth: 1.5, borderColor: "#34d399", borderRadius: 50 },
  cellPast: { opacity: 0.25 },
  cellText: { fontSize: 14, color: "rgba(255,255,255,0.7)", fontWeight: "500" },
  cellTextSelected: { color: "#021a12", fontWeight: "800" },
  cellTextPast: { color: "rgba(255,255,255,0.3)" },
  footer: { flexDirection: "row", gap: 12, marginTop: 16 },
  cancelBtn: { flex: 1, paddingVertical: 14, borderRadius: 50, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", alignItems: "center" },
  cancelText: { fontSize: 14, fontWeight: "600", color: "rgba(255,255,255,0.6)" },
  confirmBtn: { flex: 2, paddingVertical: 14, borderRadius: 50, backgroundColor: "#059669", alignItems: "center" },
  confirmText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
});

type RoomOccupancy = {
  code: string;
  busy: boolean;
  occupancyPct: number;
  nightsBooked: number;
  nightsBlocked?: number;
  nightsOccupied?: number;
  nightsTotal: number;
  bookings: { id: number; checkIn: string; checkOut: string; status: string; guestName: string | null }[];
  blocks?: { id: number; startDate: string; endDate: string; source: string | null; nights: number }[];
};
type RoomNode = { id: string; code: string; name: string; amenities: string[]; capacity: { adults: number; children: number }; pricePerNight: number; accessible: boolean };
type FloorLayout = { id: string; label: string; rooms: RoomNode[] };
type LayoutData = { version: number; floors: FloorLayout[] };

export function FloorPlanScreen({ property, token, onBack }: { property: Property; token: string | null; onBack: () => void }) {
  const now = new Date(`${eatCalendarDay(new Date())}T12:00:00`);
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutData | null>(null);
  const [occupancy, setOccupancy] = useState<Record<string, RoomOccupancy>>({});
  const [floorError, setFloorError] = useState("");
  const [occupancyError, setOccupancyError] = useState("");
  const layoutRevision = useRef(0);
  const occupancyRevision = useRef(0);
  const generationBusy = useRef(false);
  const [layoutLoading, setLayoutLoading] = useState(true);
  const [occLoading, setOccLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [overlayFrom, setOverlayFrom] = useState(toYMD(now));
  const [overlayTo, setOverlayTo] = useState(toYMD(addDays(now, 1)));
  const [fpPickerTarget, setFpPickerTarget] = useState<"from" | "to" | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<{ room: RoomNode; occ: RoomOccupancy | null } | null>(null);

  const loadLayout = async () => {
    const revision=++layoutRevision.current;setLayoutLoading(true);setFloorError("");
    try { const data=await apiRequest<LayoutData>(`/api/owner/properties/${property.id}/layout`,{token});if(data!==null&&!Array.isArray(data.floors))throw new Error("Floor plan data is unavailable.");if(revision===layoutRevision.current)setLayout(data); }
    catch(e){if(revision===layoutRevision.current){setLayout(null);setFloorError(e instanceof Error?e.message:"Could not load floor plan.");}}
    finally{if(revision===layoutRevision.current)setLayoutLoading(false);}
  };
  const loadOccupancy = async (from=overlayFrom,to=overlayTo) => {
    const revision=++occupancyRevision.current;setOccLoading(true);setOccupancyError("");setOccupancy({});setSelectedRoom(null);
    try {if(!from||!to||to<=from)throw new Error("Choose a departure date after arrival.");const params=new URLSearchParams({from:`${from}T00:00:00+03:00`,to:`${to}T00:00:00+03:00`});const data=await apiRequest<{rooms:RoomOccupancy[]}>(`/api/owner/properties/${property.id}/availability?${params}`,{token});if(!Array.isArray(data.rooms))throw new Error("Room occupancy is unavailable.");if(revision===occupancyRevision.current)setOccupancy(Object.fromEntries(data.rooms.map(room=>[room.code,room])));}
    catch(e){if(revision===occupancyRevision.current)setOccupancyError(e instanceof Error?e.message:"Room occupancy is unavailable.");}
    finally{if(revision===occupancyRevision.current)setOccLoading(false);}
  };
  const generate = async () => {
    if(generationBusy.current)return;generationBusy.current=true;setGenerating(true);setFloorError("");
    try{const data=await apiRequest<LayoutData>(`/api/owner/properties/${property.id}/layout/generate`,{token,method:"POST"});if(!data||!Array.isArray(data.floors))throw new Error("Generated floor plan could not be loaded.");setLayout(data);}
    catch(e){setFloorError(e instanceof Error?e.message:"Could not generate floor plan.");}
    finally{generationBusy.current=false;setGenerating(false);}
  };
  useEffect(()=>{void loadLayout();return()=>{++layoutRevision.current;++occupancyRevision.current;};},[property.id,token]);
  useEffect(()=>{if(layout)void loadOccupancy();},[layout]);

  const totalFloors = layout?.floors?.length ?? 0;
  const totalRooms  = layout?.floors?.reduce((s, f) => s + f.rooms.length, 0) ?? 0;

  const occColor = (occ: RoomOccupancy | undefined) => {
    if (!occ) return { bg: "rgba(255,255,255,0.05)", border: "rgba(255,255,255,0.06)", label: "rgba(255,255,255,0.4)", dot: "rgba(255,255,255,0.3)" };
    if (occ.occupancyPct >= 100) return { bg: "rgba(239,68,68,0.15)",   border: "rgba(239,68,68,0.4)",   label: "#fca5a5", dot: "#ef4444" };
    if (occ.occupancyPct > 0)    return { bg: "rgba(251,191,36,0.15)",  border: "rgba(251,191,36,0.4)",  label: "#fcd34d", dot: "#f59e0b" };
    return                               { bg: "rgba(52,211,153,0.12)", border: "rgba(52,211,153,0.4)",  label: "#6ee7b7", dot: "#34d399" };
  };

  const fmtDate = (value: string) => fmtShort(value.length === 10 ? `${value}T12:00:00+03:00` : value);

  const activeFloor=layout?.floors.find(floor=>floor.id===activeFloorId)||layout?.floors[0];
  const floorRooms=activeFloor?.rooms||[];
  const clearRooms=floorRooms.filter(room=>occupancy[room.code]?.occupancyPct===0).length;
  const occupiedRooms=floorRooms.filter(room=>(occupancy[room.code]?.occupancyPct??-1)>0).length;
  return <View style={fl.root}>
      <View style={fl.navigation}><Pressable accessibilityRole="button" accessibilityLabel="Back to property calendar" onPress={onBack} style={fl.iconButton}><ArrowLeft size={20} color={colors.ink}/></Pressable><AppText variant="bodySmall" weight="semiBold" style={fl.flex}>Floor plan</AppText><Pressable accessibilityRole="button" accessibilityLabel="Refresh floor plan and occupancy" disabled={layoutLoading||occLoading||generating} onPress={()=>{void loadLayout();}} style={fl.iconButton}>{layoutLoading||occLoading?<ActivityIndicator size="small" color={colors.primary}/>:<RefreshCw size={19} color={colors.primary}/>}</Pressable></View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={fl.content}>
        <View style={fl.identity}><View style={fl.identityTop}><Layers size={21} color={colors.onHeroSoft}/><AppText variant="caption" style={fl.eyebrow}>ROOM DIRECTORY</AppText></View><AppText variant="title" weight="bold" tone="inverse" style={fl.title}>{property.title}</AppText><AppText variant="caption" style={fl.identityMeta}>{layout?`${totalFloors} ${totalFloors===1?"floor":"floors"} · ${totalRooms} rooms`:layoutLoading?"Loading saved layout…":"Layout unavailable"}</AppText></View>
        <View style={fl.window}><View style={fl.windowHeading}><AppText variant="bodySmall" weight="bold">Occupancy window</AppText><AppText variant="caption" tone="muted">EAT · departure excluded</AppText></View><View style={fl.dateRow}>{([{key:"from",label:"ARRIVAL",value:overlayFrom},{key:"to",label:"DEPARTURE",value:overlayTo}] as const).map(item=><Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`Change floor-plan ${item.key} date`} onPress={()=>setFpPickerTarget(item.key)} style={fl.date}><AppText variant="caption" tone="muted" style={fl.dateLabel}>{item.label}</AppText><View style={fl.dateValue}><CalendarDays size={14} color={colors.primary}/><AppText variant="bodySmall" weight="semiBold">{fmtDate(item.value)}</AppText></View></Pressable>)}</View>{occLoading?<View style={fl.loadingRow}><ActivityIndicator size="small" color={colors.primary}/><AppText variant="caption" tone="muted">Checking occupied nights…</AppText></View>:null}</View>
        {floorError||occupancyError?<View style={fl.error}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{floorError||occupancyError}</AppText><AppButton title="Try again" variant="ghost" onPress={()=>{void loadLayout();if(layout)void loadOccupancy();}}/></View>:null}
        {layoutLoading?<View style={fl.empty}><ActivityIndicator color={colors.primary}/><AppText variant="bodySmall" tone="muted">Loading room layout…</AppText></View>:floorError?null:!activeFloor?<View style={fl.empty}><Layers size={30} color={colors.primary}/><AppText variant="titleSm" weight="bold">No saved floor plan</AppText><AppText variant="bodySmall" tone="muted" style={fl.emptyText}>Build the layout from this property’s registered room inventory.</AppText><AppButton title="Generate floor plan" loading={generating} onPress={generate} style={{borderRadius:6}}/></View>:<>
          <View style={fl.floorHeading}><AppText variant="body" weight="bold">Choose a floor</AppText><AppText variant="caption" tone="muted">{totalFloors} total</AppText></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={fl.floorTabs}>{layout!.floors.map(floor=><Pressable key={floor.id} accessibilityRole="button" accessibilityLabel={`Show ${floor.label} floor`} accessibilityState={{selected:activeFloor.id===floor.id}} onPress={()=>setActiveFloorId(floor.id)} style={[fl.floorTab,activeFloor.id===floor.id&&fl.floorTabActive]}><Layers size={15} color={activeFloor.id===floor.id?colors.white:colors.primary}/><AppText variant="bodySmall" weight="semiBold" tone={activeFloor.id===floor.id?"inverse":"primary"}>{floor.label}</AppText><AppText variant="caption" style={{color:activeFloor.id===floor.id?colors.onHeroSoft:colors.softText}}>{floor.rooms.length}</AppText></Pressable>)}</ScrollView>
          <View style={fl.floorSummary}><View style={fl.flex}><AppText variant="titleSm" weight="bold">{activeFloor.label}</AppText><AppText variant="caption" tone="muted">Tap a room for guest and block details</AppText></View><View style={fl.summaryCounts}><AppText variant="caption" tone="primary">{occLoading||occupancyError?"—":clearRooms} clear</AppText><AppText variant="caption" tone="muted">{occLoading||occupancyError?"—":occupiedRooms} occupied</AppText></View></View>
          <View style={fl.directory}>{roomDirectory(floorRooms).map(group=><View key={group.title} style={fl.directoryGroup}>
            <View style={fl.directoryGroupHeading}><AppText variant="bodySmall" weight="bold" style={fl.flex}>{group.title}</AppText><AppText variant="caption" tone="muted">{group.rooms.length}</AppText></View>
            {group.rooms.map(({room,label,identifier,showCode})=>{const occ=occupancy[room.code];const clear=occ?.occupancyPct===0;const status=!occ?"Not loaded":clear?"Clear":occ.occupancyPct>=100?"Occupied":"Partial";const accessibleStatus=!occ?"Not loaded":clear?"No occupied nights":occ.occupancyPct>=100?"Fully occupied":"Partly occupied";const color=!occ?colors.softText:clear?colors.primary:colors.warning;return <Pressable key={room.id} accessibilityRole="button" accessibilityLabel={`Room ${room.name}, ${accessibleStatus}`} onPress={()=>setSelectedRoom({room,occ:occ||null})} style={({pressed})=>[fl.directoryRow,pressed&&{backgroundColor:colors.surface}]}>
              <View style={fl.unitMarker}>{identifier?<AppText variant="bodySmall" weight="bold" tone="primary">{identifier}</AppText>:<BedDouble size={17} color={colors.primary}/>}</View>
              <View style={fl.flex}><AppText variant="bodySmall" weight="semiBold">{label}</AppText>{showCode?<AppText variant="caption" tone="muted" style={fl.unitCode}>{room.code}</AppText>:null}{occ&&occ.occupancyPct>0?<AppText variant="caption" tone="muted" style={fl.unitCode}>{occ.occupancyPct}% of selected window</AppText>:null}</View>
              <View style={[fl.unitStatus,{backgroundColor:clear?colors.brand[50]:occ?"#fff7e8":colors.surface}]}><View style={[fl.statusDot,{backgroundColor:color}]}/><AppText variant="caption" weight="semiBold" style={{color,fontSize:10}}>{status}</AppText></View><ChevronRight size={15} color={colors.softText}/>
            </Pressable>;})}
          </View>)}</View>
          <AppText variant="caption" tone="muted" style={fl.explanation}>Occupancy reflects booked or blocked nights in the selected window. Missing room data stays marked “Not loaded”.</AppText>
          <View style={fl.rebuild}><View style={fl.flex}><AppText variant="bodySmall" weight="semiBold">Room inventory changed?</AppText><AppText variant="caption" tone="muted">Rebuild using the property’s saved room setup.</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Rebuild saved floor plan" disabled={generating||layoutLoading} onPress={generate} style={fl.rebuildAction}>{generating?<ActivityIndicator size="small" color={colors.primary}/>:<RefreshCw size={16} color={colors.primary}/>}<AppText variant="caption" weight="semiBold" tone="primary">Rebuild</AppText></Pressable></View>
        </>}
      </ScrollView>

      {/* Room detail modal — web parity */}
      <Modal visible={!!selectedRoom} transparent animationType="slide" onRequestClose={() => setSelectedRoom(null)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedRoom(null)} />
          {selectedRoom ? (
            <View style={fp.roomSheet}>
              {/* Header */}
              <View style={fp.roomSheetHeader}>
                <View style={fp.roomSheetHeaderIcon}>
                  <Home size={20} color="#ffffff" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText style={fp.roomSheetName}>{selectedRoom.room.name}</AppText>
                  <AppText style={fp.roomSheetMeta} numberOfLines={1}>
                    Room Code: {selectedRoom.room.code}
                    {selectedRoom.room.pricePerNight ? `  •  TSh ${selectedRoom.room.pricePerNight.toLocaleString()} per night` : ""}
                  </AppText>
                </View>
                <Pressable onPress={() => setSelectedRoom(null)} style={fp.roomSheetX}>
                  <X size={15} color="#374151" />
                </Pressable>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
                {(() => {
                  const occ = selectedRoom.occ;
                  const bookings = occ?.bookings ?? [];
                  const blocks   = occ?.blocks   ?? [];
                  const hasBookings = bookings.length > 0;
                  const hasBlocks   = blocks.length > 0;
                  const isAvailable = !hasBookings && !hasBlocks;

                  return (
                    <>
                      {/* RESERVATIONS IN THIS WINDOW */}
                      <View style={fp.roomSheetSection}>
                        <View style={fp.roomSheetSectionHead}>
                          <View style={fp.roomSheetSectionIcon}>
                            <CalendarDays size={16} color="#059669" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <AppText style={fp.roomSheetSectionTitle}>RESERVATIONS IN THIS WINDOW</AppText>
                            <AppText style={[fp.roomSheetWindowRange, { paddingLeft: 0, marginTop: 3 }]}>
                              {fmtDate(overlayFrom)} – {fmtDate(overlayTo)}
                              {"  "}<AppText style={fp.roomSheetWindowNote}>(end date is checkout)</AppText>
                            </AppText>
                          </View>
                        </View>
                      </View>

                      {hasBookings ? (
                        <View style={fp.roomSheetBookingList}>
                          {bookings.map(b => (
                            <View key={b.id} style={fp.roomSheetBookingRow}>
                              <View style={[fp.roomSheetBookingDot, { backgroundColor: "#10b981" }]} />
                              <View style={{ flex: 1 }}>
                                <AppText style={fp.roomSheetBookingGuest}>{b.guestName ?? "Guest"}</AppText>
                                <AppText style={fp.roomSheetBookingDates}>
                                  {fmtDate(b.checkIn)} – {fmtDate(b.checkOut)}  ·  {b.status}
                                </AppText>
                              </View>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <View style={fp.roomSheetEmptyState}>
                          <View style={fp.roomSheetEmptyIcon}>
                            <View style={fp.roomSheetEmptyCheck} />
                          </View>
                          <AppText style={fp.roomSheetEmptyTitle}>No reservations found</AppText>
                          <AppText style={fp.roomSheetEmptyBody}>
                            {isAvailable
                              ? "This room is available for the selected period"
                              : "No guest bookings — room is blocked (see below)"}
                          </AppText>
                        </View>
                      )}

                      {/* EXTERNAL BLOCK */}
                      <View style={[fp.roomSheetSection, { borderTopWidth: 1, borderTopColor: "#f9fafa" }]}>
                        <View style={fp.roomSheetSectionHead}>
                          <View style={[fp.roomSheetSectionIcon, { backgroundColor: "#fefce8", borderColor: "#fef08a" }]}>
                            <CalendarOff size={16} color="#ca8a04" />
                          </View>
                          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                            <AppText style={[fp.roomSheetSectionTitle, { color: "#92400e" }]}>EXTERNAL BLOCK</AppText>
                            {hasBlocks && (
                              <View style={fp.roomSheetBlockBadge}>
                                <AppText style={fp.roomSheetBlockBadgeText}>{blocks.length} block{blocks.length > 1 ? "s" : ""}</AppText>
                              </View>
                            )}
                          </View>
                        </View>
                        {hasBlocks ? (
                          <View style={{ gap: 6, marginTop: 6, paddingLeft: 40 }}>
                            {blocks.map(bl => (
                              <View key={bl.id} style={fp.roomSheetBlockRow}>
                                <View style={[fp.roomSheetBookingDot, { backgroundColor: "#f59e0b" }]} />
                                <View style={{ flex: 1 }}>
                                  <AppText style={fp.roomSheetBookingGuest}>
                                    {fmtDate(bl.startDate)} – {fmtDate(bl.endDate)}
                                  </AppText>
                                  <AppText style={fp.roomSheetBookingDates}>
                                    {bl.source ?? "MANUAL"}  ·  {bl.nights} night{bl.nights !== 1 ? "s" : ""}
                                  </AppText>
                                </View>
                              </View>
                            ))}
                          </View>
                        ) : (
                          <AppText style={[fp.roomSheetWindowRange, { paddingLeft: 40, color: "#9ca3af", marginTop: 4 }]}>
                            {occupancyError ? "External blocks are unavailable." : "No external blocks in this window."}
                          </AppText>
                        )}
                      </View>

                      {/* Stats row */}
                      <View style={fp.roomSheetStatsRow}>
                        {[
                          { label: "Capacity",      value: `${(selectedRoom.room.capacity?.adults ?? 0) + (selectedRoom.room.capacity?.children ?? 0)} guests` },
                          { label: "Nights booked", value: occ ? String(occ.nightsBooked) : "—" },
                          { label: "Nights blocked",value: occ ? String(occ.nightsBlocked) : "—" },
                          { label: "Occupancy",     value: `${occ ? `${occ.occupancyPct}%` : "—"}` },
                        ].map((s, i, arr) => (
                          <View key={s.label} style={[fp.roomSheetStatCell, i < arr.length - 1 && { borderRightWidth: 1, borderRightColor: "#f9fafa" }]}>
                            <AppText style={fp.roomSheetStatLabel}>{s.label}</AppText>
                            <AppText style={fp.roomSheetStatValue}>{s.value}</AppText>
                          </View>
                        ))}
                      </View>
                    </>
                  );
                })()}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Overlay date pickers */}
      <DatePickerSheet
        visible={fpPickerTarget === "from"}
        value={overlayFrom}
        title="Overlay from"
        onConfirm={(ymd) => {
          setOverlayFrom(ymd);
          // If the new FROM is on or after TO, push TO to FROM + 1 day
          const correctedTo = (overlayTo && overlayTo > ymd) ? overlayTo : toYMD(addDays(new Date(ymd + "T12:00:00"), 1));
          setOverlayTo(correctedTo);
          void loadOccupancy(ymd, correctedTo);
        }}
        onClose={() => setFpPickerTarget(null)}
      />
      <DatePickerSheet
        visible={fpPickerTarget === "to"}
        value={overlayTo}
        minDate={toYMD(addDays(new Date(overlayFrom + "T12:00:00"), 1))}
        title="Overlay to"
        onConfirm={(ymd) => { setOverlayTo(ymd); void loadOccupancy(overlayFrom, ymd); }}
        onClose={() => setFpPickerTarget(null)}
      />
    </View>;
}

const fl=StyleSheet.create({root:{flex:1,backgroundColor:colors.surface},navigation:{flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:12,backgroundColor:colors.white},iconButton:{width:44,height:48,alignItems:"center",justifyContent:"center"},flex:{flex:1,minWidth:0},content:{padding:16,paddingBottom:32,gap:18},identity:{backgroundColor:"#031f1b",borderRadius:10,padding:18,gap:9},identityTop:{flexDirection:"row",alignItems:"center",gap:8},eyebrow:{fontSize:9,letterSpacing:1.7,color:colors.onHeroSoft},title:{fontSize:24,lineHeight:31,letterSpacing:-0.5},identityMeta:{color:colors.onHeroSoft},window:{padding:14,backgroundColor:colors.white,borderRadius:8,gap:12},windowHeading:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:6},dateRow:{flexDirection:"row",gap:10},date:{flex:1,minWidth:0,borderRadius:6,borderWidth:1,borderColor:colors.inputBorder,padding:10,gap:8},dateLabel:{fontSize:9,letterSpacing:1},dateValue:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:6},loadingRow:{flexDirection:"row",alignItems:"center",gap:9},error:{padding:14,borderRadius:6,backgroundColor:"#fff1f2"},empty:{minHeight:180,alignItems:"center",justifyContent:"center",gap:12,padding:20},emptyText:{textAlign:"center",lineHeight:21},floorHeading:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},floorTabs:{gap:8,paddingRight:12},floorTab:{flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:12,minHeight:44,borderWidth:1,borderColor:colors.border,borderRadius:6,backgroundColor:colors.white},floorTabActive:{backgroundColor:colors.primaryDeep,borderColor:colors.primaryDeep},floorSummary:{flexDirection:"row",alignItems:"center",gap:10},summaryCounts:{gap:4,alignItems:"flex-end"},directory:{gap:18},directoryGroup:{backgroundColor:colors.white,borderRadius:7,overflow:"hidden"},directoryGroupHeading:{flexDirection:"row",alignItems:"center",gap:10,paddingHorizontal:14,paddingVertical:12,backgroundColor:"#edf3f1"},directoryRow:{minHeight:68,flexDirection:"row",alignItems:"center",gap:10,paddingHorizontal:12,paddingVertical:11,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},unitMarker:{width:34,height:36,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderRadius:5},unitCode:{fontSize:10,marginTop:3},unitStatus:{flexDirection:"row",alignItems:"center",gap:4,paddingHorizontal:7,paddingVertical:5,borderRadius:4},roomTile:{width:"48%",minWidth:0,padding:13,borderRadius:7,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.white,gap:7},roomTileTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:4},statusDot:{width:6,height:6,borderRadius:3},roomCode:{fontSize:10},roomTileFooter:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:5,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:9},explanation:{fontSize:10,lineHeight:18},rebuild:{flexDirection:"row",alignItems:"center",gap:10,paddingTop:12,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},rebuildAction:{flexDirection:"row",alignItems:"center",gap:7,minHeight:44,paddingHorizontal:6}});

const fp = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#020b18" },
  // Top bar
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 50, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)" },
  backBtnText: { fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.75)" },
  topRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  topIconBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", alignItems: "center", justifyContent: "center" },
  regenerateBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 50, backgroundColor: "#059669" },
  regenerateBtnText: { fontSize: 13, fontWeight: "700", color: "#ffffff" },
  scroll: { padding: 16, gap: 16, paddingBottom: 48 },
  // Hero card
  heroCard: { borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", padding: 18, gap: 12 },
  heroCardTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  heroIconBox: { width: 52, height: 52, borderRadius: 16, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.25)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  heroCardTitle: { fontSize: 24, fontWeight: "800", color: "#ffffff", letterSpacing: -0.3 },
  heroCardProp: { fontSize: 13, color: "rgba(255,255,255,0.45)", marginTop: 2 },
  heroCardSub: { fontSize: 13, color: "rgba(255,255,255,0.4)", lineHeight: 19 },
  heroBadges: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  connectedBadge: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 50, borderWidth: 1.5, borderColor: "rgba(52,211,153,0.4)", backgroundColor: "rgba(52,211,153,0.12)" },
  connectedDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#34d399" },
  connectedText: { fontSize: 13, fontWeight: "700", color: "#6ee7b7" },
  floorBadge: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 50, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)" },
  floorBadgeText: { fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.65)" },
  // Overlay card
  overlayCard: { borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", overflow: "hidden" },
  overlayCardHead: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  overlayIconWrap: { width: 38, height: 38, borderRadius: 11, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.2)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  overlayCardTitle: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
  overlayCardSub: { fontSize: 12, color: "rgba(255,255,255,0.38)", marginTop: 2, lineHeight: 17 },
  livePillSmall: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 50, borderWidth: 1, borderColor: "rgba(52,211,153,0.35)", backgroundColor: "rgba(52,211,153,0.1)", flexShrink: 0 },
  liveDotSmall: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#34d399" },
  liveTextSmall: { fontSize: 11, fontWeight: "700", color: "#6ee7b7" },
  overlayDates: { flexDirection: "row", gap: 10, padding: 14 },
  overlayDateBtn: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", padding: 12, gap: 6 },
  overlayDateBtnTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  overlayDateLabel: { fontSize: 10, fontWeight: "700", color: "rgba(255,255,255,0.38)", letterSpacing: 1, textTransform: "uppercase" },
  overlayDateValue: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
  occLoadingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingBottom: 12 },
  occLoadingText: { fontSize: 12, color: "rgba(255,255,255,0.4)" },
  // States
  centerState: { alignItems: "center", gap: 12, paddingVertical: 48 },
  centerText: { fontSize: 15, color: "rgba(255,255,255,0.35)", textAlign: "center" },
  emptyCard: { borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.03)", alignItems: "center", padding: 32, gap: 12 },
  emptyIconRing: { width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: "rgba(52,211,153,0.25)", backgroundColor: "rgba(52,211,153,0.08)", alignItems: "center", justifyContent: "center" },
  emptyCardTitle: { fontSize: 17, fontWeight: "700", color: "#ffffff" },
  emptyCardSub: { fontSize: 13, color: "rgba(255,255,255,0.38)", textAlign: "center", lineHeight: 19 },
  // Floor section
  floorSection: { gap: 12 },
  floorHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  floorIconWrap: { width: 30, height: 30, borderRadius: 8, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.2)", alignItems: "center", justifyContent: "center" },
  floorLabel: { fontSize: 16, fontWeight: "700", color: "#ffffff", flex: 1 },
  floorBadgePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 50, backgroundColor: "rgba(255,255,255,0.07)", borderWidth: 1, borderColor: "rgba(255,255,255,0.06)" },
  floorBadgePillText: { fontSize: 11, color: "rgba(255,255,255,0.45)", fontWeight: "600" },
  floorHint: { fontSize: 12, color: "rgba(255,255,255,0.3)", marginTop: -4 },
  // Corridor floor plan
  corridor: { borderRadius: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.03)", overflow: "hidden", padding: 6 },
  corridorRow: { flexDirection: "row", gap: 4 },
  corridorRoom: { borderWidth: 1.5, borderRadius: 8, overflow: "hidden", minHeight: 80 },
  corridorRoomTop: { borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  corridorRoomBot: { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  corridorRoomInner: { flex: 1, padding: 9, justifyContent: "space-between" },
  corridorRoomName: { fontSize: 12, fontWeight: "700", color: "#ffffff", lineHeight: 16 },
  corridorRoomBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  corridorRoomPct: { fontSize: 11, fontWeight: "700" },
  corridorRoomDot: { width: 7, height: 7, borderRadius: 3.5 },
  doorNotch: { height: 4, marginHorizontal: 10, borderBottomWidth: 1.5, borderLeftWidth: 0.5, borderRightWidth: 0.5 },
  corridorHallway: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 6 },
  corridorHallwayLine: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.08)" },
  corridorHallwayLabel: { fontSize: 9, fontWeight: "700", color: "rgba(255,255,255,0.22)", letterSpacing: 2.5 },
  // Legend card
  legendCard: { borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.03)", padding: 14, gap: 10 },
  legendTitle: { fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,0.35)", letterSpacing: 0.8, textTransform: "uppercase" },
  legendRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendDot: { width: 9, height: 9, borderRadius: 4.5 },
  legendText: { fontSize: 13, color: "rgba(255,255,255,0.55)", fontWeight: "500" },
  // Room detail sheet — web parity (light theme)
  roomSheet: { backgroundColor: "#ffffff", borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: "hidden", maxHeight: Dimensions.get("window").height * 0.88, borderTopWidth: 1, borderTopColor: "#d4dfe3" },
  roomSheetHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f9fafa" },
  roomSheetHeaderIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: "#059669", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  roomSheetName: { fontSize: 18, fontWeight: "700", color: "#111827" },
  roomSheetMeta: { fontSize: 12, color: "#6b7280", marginTop: 3 },
  roomSheetX: { width: 32, height: 32, borderRadius: 9, backgroundColor: "#f3f4f6", borderWidth: 1, borderColor: "#d4dfe3", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  // Sections
  roomSheetSection: { paddingHorizontal: 18, paddingVertical: 14, gap: 8 },
  roomSheetSectionHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  roomSheetSectionIcon: { width: 30, height: 30, borderRadius: 8, backgroundColor: "#f0fdf4", borderWidth: 1, borderColor: "#ddfbe8", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  roomSheetSectionTitle: { fontSize: 12, fontWeight: "800", color: "#065f46", letterSpacing: 0.6 },
  roomSheetWindowRange: { fontSize: 14, fontWeight: "600", color: "#374151", paddingLeft: 40 },
  roomSheetWindowNote: { fontSize: 12, fontWeight: "400", color: "#9ca3af" },
  // Booking list
  roomSheetBookingList: { paddingHorizontal: 18, paddingBottom: 8, gap: 2 },
  roomSheetBookingRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#fcfcfd" },
  roomSheetBookingDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5, flexShrink: 0 },
  roomSheetBookingGuest: { fontSize: 14, fontWeight: "600", color: "#111827" },
  roomSheetBookingDates: { fontSize: 12, color: "#6b7280", marginTop: 2 },
  // Empty state
  roomSheetEmptyState: { alignItems: "center", gap: 8, paddingVertical: 28, paddingHorizontal: 18 },
  roomSheetEmptyIcon: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: "#34d399", alignItems: "center", justifyContent: "center" },
  roomSheetEmptyCheck: { width: 22, height: 12, borderLeftWidth: 3, borderBottomWidth: 3, borderColor: "#34d399", transform: [{ rotate: "-45deg" }], marginTop: 4 },
  roomSheetEmptyTitle: { fontSize: 16, fontWeight: "600", color: "#374151" },
  roomSheetEmptyBody: { fontSize: 13, color: "#9ca3af", textAlign: "center" },
  // Stats row
  roomSheetStatsRow: { flexDirection: "row", marginHorizontal: 18, marginVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: "#f9fafa", overflow: "hidden" },
  roomSheetBlockBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 50, backgroundColor: "#fef9c3", borderWidth: 1, borderColor: "#fde68a" },
  roomSheetBlockBadgeText: { fontSize: 10, fontWeight: "700", color: "#92400e" },
  roomSheetBlockRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#fcfcfd" },
  roomSheetStatCell: { flex: 1, paddingVertical: 12, paddingHorizontal: 8, alignItems: "center", gap: 4 },
  roomSheetStatLabel: { fontSize: 9, fontWeight: "700", color: "#9ca3af", letterSpacing: 0.6, textAlign: "center" },
  roomSheetStatValue: { fontSize: 15, fontWeight: "700", color: "#111827" },
});

export function OwnerAvailabilityManageScreen({ property, token, onBack, startWithBlock = false }: { property: Property; token: string | null; onBack: () => void; startWithBlock?: boolean }) {
  const now = new Date(`${eatCalendarDay(new Date())}T12:00:00`);
  const [calMonth, setCalMonth] = useState(new Date(now.getFullYear(), now.getMonth(), 1));
  const [calData, setCalData] = useState<{ bookings: CalBooking[]; blocks: Block[] } | null>(null);
  const calendarRevision = useRef(0);
  const summaryRevision = useRef(0);
  const [calendarError, setCalendarError] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [scopeOpen, setScopeOpen] = useState(false);
  const [calLoading, setCalLoading] = useState(true);
  const [filterStart, setFilterStart] = useState(toYMD(now));
  const [filterEnd, setFilterEnd] = useState(toYMD(new Date(now.getFullYear(), now.getMonth()+1, 1)));
  const [summary, setSummary] = useState<any>(null);
  const [byRoomType, setByRoomType] = useState<Record<string, any>>({});
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [selectedRoomType, setSelectedRoomType] = useState<string | null>(null);
  const [calFilter, setCalFilter] = useState<"all" | "bookings" | "blocks">("all");
  const [filterPickerTarget, setFilterPickerTarget] = useState<"from" | "to" | null>(null);
  const [showFloorPlan, setShowFloorPlan] = useState(false);
  const [addOpen, setAddOpen] = useState(startWithBlock);
  const [externalGuest, setExternalGuest] = useState({ ...emptyExternalGuest });
  const blockOperation = useRef(false);
  const [blockStart, setBlockStart] = useState("");
  const [blockEnd, setBlockEnd] = useState("");
  const [blockNotes, setBlockNotes] = useState("");
  const [blockSource, setBlockSource] = useState("");
  const [blockRoomCode, setBlockRoomCode] = useState<string | null>(null);
  const [blockQuantity, setBlockQuantity] = useState(1);
  const [pickerTarget, setPickerTarget] = useState<"start" | "end" | null>(null);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tosAgreed, setTosAgreed] = useState(false);
  const [conflictData, setConflictData] = useState<{ conflictingBookings: any[]; conflictingBlocks: any[] } | null>(null);
  const [conflictChecking, setConflictChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<{ date: string; bookings: CalBooking[]; blocks: Block[] } | null>(null);

  const loadCalendar = useCallback(async () => {
    const revision = ++calendarRevision.current; setCalLoading(true); setCalendarError(""); setCalData(null); setSelectedDay(null);
    const from = toYMD(new Date(calMonth.getFullYear(),calMonth.getMonth(),1));
    const to = toYMD(new Date(calMonth.getFullYear(),calMonth.getMonth()+1,1));
    try { const data = await readAvailabilityCalendar(token,property.id,from,to); if(revision===calendarRevision.current) setCalData(data as {bookings:CalBooking[];blocks:Block[]}); }
    catch(e) { if(revision===calendarRevision.current) setCalendarError(e instanceof Error?e.message:"Calendar records are unavailable."); }
    finally { if(revision===calendarRevision.current)setCalLoading(false); }
  },[token,property.id,calMonth]);
  const loadSummary = useCallback(async () => {
    const revision = ++summaryRevision.current; setSummaryLoading(true); setSummaryError(""); setSummary(null); setByRoomType({});
    try { const data = await readAvailabilitySummary(token,property.id,filterStart,filterEnd,selectedRoomType); if(revision===summaryRevision.current){setSummary(data.summary);setByRoomType(data.byRoomType);} }
    catch(e) { if(revision===summaryRevision.current)setSummaryError(e instanceof Error?e.message:"Inventory totals are unavailable."); }
    finally { if(revision===summaryRevision.current)setSummaryLoading(false); }
  },[token,property.id,filterStart,filterEnd,selectedRoomType]);
  useEffect(()=>{void loadCalendar();return()=>{++calendarRevision.current;};},[loadCalendar]);
  useEffect(()=>{void loadSummary();return()=>{++summaryRevision.current;};},[loadSummary]);
  function shiftMonth(delta:number){const month=new Date(calMonth.getFullYear(),calMonth.getMonth()+delta,1);setCalMonth(month);setFilterStart(toYMD(month));setFilterEnd(toYMD(new Date(month.getFullYear(),month.getMonth()+1,1)));}

  const resetBlockForm = () => {
    setExternalGuest({ ...emptyExternalGuest });
    setBlockStart(""); setBlockEnd(""); setBlockNotes("");
    setBlockSource(""); setBlockRoomCode(null); setBlockQuantity(1);
    setPickerTarget(null); setRoomPickerOpen(false); setSourcePickerOpen(false);
    setConfirmOpen(false); setTosAgreed(false); setConflictData(null);
  };

  const blockInput = () => externalBlockPayload({ propertyId: property.id, from: blockStart, to: blockEnd, roomCode: blockRoomCode, quantity: blockQuantity, source: blockSource, notes: blockNotes, guest: externalGuest });
  const addBlock = async () => {
    if (blockOperation.current) return;
    blockOperation.current = true; setError(null); setConflictChecking(true); setTosAgreed(false);
    try {
      const conflicts = await checkExternalAvailability(token, blockInput());
      setConflictData(conflicts); setConfirmOpen(true);
    } catch (e) { setConflictData(null); setError(e instanceof Error ? e.message : "Availability could not be checked. Try again."); }
    finally { blockOperation.current = false; setConflictChecking(false); }
  };
  const submitBlock = async () => {
    if (!tosAgreed || blockOperation.current) return;
    blockOperation.current = true; setSaving(true); setError(null);
    try {
      await createExternalBlock(token, blockInput());
      setAddOpen(false); resetBlockForm(); await Promise.all([loadCalendar(), loadSummary()]);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save external stay."); setConfirmOpen(false); }
    finally { blockOperation.current = false; setSaving(false); }
  };

  const deleteBlock = (block: Block) => {
    if (block.readOnly || block.source === "NRMS") return;
    Alert.alert("Remove block", `Remove from ${fmtShort(block.startDate)} to ${fmtShort(block.endDate)}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        try { await apiRequest(`/api/owner/availability/blocks/${block.id}`, { token, method: "DELETE" }); void loadCalendar(); void loadSummary(); }
        catch { Alert.alert("Error", "Could not delete block."); }
      }}
    ]);
  };

  // Build month grid
  const monthDays = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month+1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [calMonth]);

  const matchesRoomFilter=(roomCode:string|null|undefined)=>roomMatchesCalendar(roomCode,selectedRoomType,property.roomsSpec);
  const visibleBlocks=(calData?.blocks || []).filter(block=>matchesRoomFilter(block.roomCode));
  const getDayInfo=(day:number)=>{
    const ymd=`${calMonth.getFullYear()}-${String(calMonth.getMonth()+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
    return {ymd,bookings:(calData?.bookings||[]).filter(booking=>matchesRoomFilter(booking.roomCode)&&stayCoversDay(ymd,booking.checkIn,booking.checkOut)),blocks:visibleBlocks.filter(block=>stayCoversDay(ymd,block.startDate,block.endDate))};
  };

  if (showFloorPlan) {
    return <FloorPlanScreen property={property} token={token} onBack={() => setShowFloorPlan(false)} />;
  }

  return <View style={cm.root}>
    <View style={cm.navigation}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to availability" onPress={onBack} style={cm.iconButton}><ArrowLeft size={21} color={colors.ink}/></Pressable>
      <AppText variant="bodySmall" weight="semiBold" style={cm.flex}>Property calendar</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Refresh property calendar" disabled={calLoading || summaryLoading} onPress={()=>{void loadCalendar();void loadSummary();}} style={cm.iconButton}>{calLoading || summaryLoading ? <ActivityIndicator size="small" color={colors.primary}/> : <RefreshCw size={19} color={colors.primary}/>}</Pressable>
    </View>
    <ScrollView contentContainerStyle={cm.content} showsVerticalScrollIndicator={false}>
      <View style={cm.identity}>
        <View style={cm.identityMain}>
          <View style={cm.identityLabel}><Building2 size={15} color={colors.onHeroSoft}/><AppText variant="caption" style={cm.eyebrow}>PROPERTY CALENDAR</AppText></View>
          <AppText variant="title" weight="bold" tone="inverse" style={cm.propertyTitle}>{property.title}</AppText>
          <AppText variant="caption" style={cm.identityHint}>NoLSAF bookings & external stays</AppText>
        </View>
        <View style={cm.identityActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Add an external stay" onPress={()=>{resetBlockForm();if(selectedRoomType)setBlockRoomCode(selectedRoomType);setError(null);setAddOpen(true);}} style={({pressed})=>[cm.addAction,pressed&&{opacity:0.65}]}><View style={cm.primaryActionIcon}><Plus size={18} color={colors.white}/></View><View style={cm.flex}><AppText variant="bodySmall" weight="bold" tone="primary">External stay</AppText><AppText variant="caption" tone="muted" style={cm.actionHint}>Hold occupied rooms</AppText></View></Pressable>
          <View style={cm.identityActionDivider}/>
          <Pressable accessibilityRole="button" accessibilityLabel="Open property floor plan" onPress={()=>setShowFloorPlan(true)} style={({pressed})=>[cm.floorAction,pressed&&{opacity:0.65}]}><Layers size={19} color={colors.primary}/><View style={cm.flex}><AppText variant="bodySmall" weight="semiBold" tone="primary">Floor plan</AppText><AppText variant="caption" tone="muted" style={cm.actionHint}>Explore rooms</AppText></View></Pressable>
        </View>
      </View>
      <View style={cm.rangePanel}>
        <View style={cm.sectionHeading}><AppText variant="bodySmall" weight="bold">Stay window</AppText><AppText variant="caption" tone="muted">Departure date excluded · EAT</AppText></View>
        <View style={cm.rangeRow}>{([{key:"from",label:"FROM",value:filterStart},{key:"to",label:"UNTIL",value:filterEnd}] as const).map(item=><Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`Change ${item.label.toLowerCase()} date`} onPress={()=>setFilterPickerTarget(item.key)} style={cm.dateField}><AppText variant="caption" tone="muted" style={cm.dateLabel}>{item.label}</AppText><View style={cm.dateValueRow}><CalendarDays size={14} color={colors.primary}/><AppText variant="bodySmall" weight="semiBold">{fmtShort(`${item.value}T12:00:00+03:00`)}</AppText></View></Pressable>)}</View>
        {summaryLoading ? <View style={cm.summaryLoading}><ActivityIndicator size="small" color={colors.primary}/><AppText variant="caption" tone="muted">Checking room inventory…</AppText></View> : summaryError ? <View style={cm.inlineError}><AppText variant="caption" tone="danger">{summaryError}</AppText><Pressable accessibilityRole="button" onPress={()=>void loadSummary()} style={cm.textAction}><AppText variant="caption" weight="semiBold" tone="primary">Retry totals</AppText></Pressable></View> : summary ? <View style={cm.inventoryStats}>{[{label:"Registered",value:summary.totalRooms,color:colors.ink},{label:"NoLSAF",value:summary.totalBookedRooms,color:colors.primary},{label:"Blocked",value:summary.totalBlockedRooms,color:colors.warning},{label:"Available",value:summary.totalAvailableRooms,color:colors.accent.blue}].map(item=><View key={item.label} style={cm.inventoryStat}><AppText variant="titleSm" weight="bold" style={{color:item.color}}>{item.value}</AppText><AppText variant="caption" tone="muted" style={cm.statLabel}>{item.label}</AppText></View>)}</View>:null}
      </View>
      <View style={cm.roomHeader}><View style={cm.flex}><AppText variant="bodySmall" weight="bold">Room scope</AppText><AppText variant="caption" tone="muted">Filters dates, totals and external stays</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Change calendar room scope" onPress={()=>setScopeOpen(true)} style={cm.scopeButton}><BedDouble size={15} color={colors.primary}/><AppText variant="caption" weight="semiBold" tone="primary" style={cm.scopeLabel}>{availabilityRoomOptions(property.roomsSpec).find(row=>row.code===selectedRoomType)?.roomType || "All rooms"}</AppText></Pressable></View>
      <View style={cm.calendar}>
        <View style={cm.monthHeader}><Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={()=>shiftMonth(-1)} style={cm.iconButton}><ArrowLeft size={18} color={colors.primary}/></Pressable><AppText variant="body" weight="bold">{MONTHS[calMonth.getMonth()]} {calMonth.getFullYear()}</AppText><Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={()=>shiftMonth(1)} style={cm.iconButton}><View style={{transform:[{rotate:"180deg"}]}}><ArrowLeft size={18} color={colors.primary}/></View></Pressable></View>
        <View style={cm.sourceFilters}>{([{key:"all",label:"All activity"},{key:"bookings",label:"NoLSAF"},{key:"blocks",label:"External / blocks"}] as const).map(item=><Pressable key={item.key} accessibilityRole="button" accessibilityState={{selected:calFilter===item.key}} onPress={()=>setCalFilter(item.key)} style={[cm.sourceFilter,calFilter===item.key&&cm.sourceActive]}><AppText variant="caption" tone={calFilter===item.key?"primary":"muted"} weight="semiBold">{item.label}</AppText></Pressable>)}</View>
        <View style={cm.weekdays}>{DAY_LABELS.map(day=><AppText key={day} variant="caption" tone="muted" style={cm.weekday}>{day.slice(0,1)}</AppText>)}</View>
        {calLoading ? <View style={cm.calendarState}><ActivityIndicator color={colors.primary}/></View>:calendarError ? <View style={cm.calendarState}><AppText variant="bodySmall" tone="danger">{calendarError}</AppText><AppButton title="Reload calendar" variant="ghost" onPress={()=>void loadCalendar()}/></View>:<View style={cm.monthGrid}>{monthDays.map((day,index)=>{if(!day)return <View key={`blank-${index}`} style={cm.dayCell}/>;const info=getDayInfo(day);const booked=calFilter!=="blocks"&&info.bookings.length>0;const blocked=calFilter!=="bookings"&&info.blocks.length>0;return <Pressable key={info.ymd} accessibilityRole="button" accessibilityLabel={`${info.ymd}, ${info.bookings.length} NoLSAF bookings, ${info.blocks.length} external blocks`} onPress={()=>setSelectedDay({date:info.ymd,bookings:info.bookings,blocks:info.blocks})} style={[cm.dayCell,(booked||blocked)&&cm.occupiedCell,info.ymd===eatCalendarDay(new Date())&&cm.todayCell]}><AppText variant="bodySmall" weight="semiBold">{day}</AppText><View style={cm.dayIndicators}>{booked?<View style={[cm.dot,{backgroundColor:colors.primary}]}/>:null}{blocked?<View style={[cm.dot,{backgroundColor:colors.warning}]}/>:null}</View></Pressable>;})}</View>}
        <View style={cm.legend}><View style={[cm.dot,{backgroundColor:colors.primary}]}/><AppText variant="caption" tone="muted">NoLSAF</AppText><View style={[cm.dot,{backgroundColor:colors.warning}]}/><AppText variant="caption" tone="muted">External / blocked</AppText></View>
        <AppText variant="caption" tone="muted" style={cm.calendarHint}>Tap a date to inspect stays. An unmarked date does not confirm full availability.</AppText>
      </View>
      <View style={cm.sectionHeading}><AppText variant="body" weight="bold">External stays & blocks</AppText><AppText variant="caption" tone="muted">{calData?visibleBlocks.length:"—"} records</AppText></View>
      <AppText variant="caption" tone="muted">{MONTHS[calMonth.getMonth()]} · selected room scope</AppText>
      {calLoading?<ActivityIndicator color={colors.primary}/>:calendarError?<AppText variant="bodySmall" tone="muted">Load the calendar to view external records.</AppText>:!visibleBlocks.length?<View style={cm.emptyRecords}><CalendarOff size={23} color={colors.primary}/><AppText variant="bodySmall" tone="muted">No external records in this month and room scope.</AppText></View>:<View style={cm.records}>{visibleBlocks.map(block=><ExternalStayRecord key={`${block.source}-${block.id}`} record={block} roomLabel={availabilityRoomOptions(property.roomsSpec).find(room=>room.code===block.roomCode)?.roomType||block.roomCode||"Room not assigned"} busy={saving} onRemove={()=>deleteBlock(block)}/>)}</View>}
      {error?<View style={cm.inlineError}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText></View>:null}
    </ScrollView>

      {/* Filter date pickers */}
      <DatePickerSheet
        visible={filterPickerTarget === "from"}
        value={filterStart}
        title="Select from date"
        onConfirm={(ymd) => { setFilterStart(ymd); setCalMonth(new Date(`${ymd}T12:00:00`)); if (!filterEnd || filterEnd <= ymd) setFilterEnd(nextCalendarDay(ymd)); }}
        onClose={() => setFilterPickerTarget(null)}
      />
      <DatePickerSheet
        visible={filterPickerTarget === "to"}
        value={filterEnd}
        minDate={filterStart ? nextCalendarDay(filterStart) : undefined}
        title="Select to date"
        onConfirm={setFilterEnd}
        onClose={() => setFilterPickerTarget(null)}
      />

      {/* Day detail modal — exact web copy */}
      <Modal visible={scopeOpen} transparent animationType="slide" onRequestClose={()=>setScopeOpen(false)}><View style={cm.modalOverlay}><Pressable style={cm.backdrop} onPress={()=>setScopeOpen(false)}/><ScrollView style={cm.scopeSheet} contentContainerStyle={{padding:20,paddingBottom:32}}><View style={cm.sectionHeading}><AppText variant="titleSm" weight="bold">Room scope</AppText><Pressable accessibilityRole="button" accessibilityLabel="Close room scope" onPress={()=>setScopeOpen(false)} style={cm.iconButton}><X size={19} color={colors.ink}/></Pressable></View>{[{code:null,roomType:"All rooms"},...availabilityRoomOptions(property.roomsSpec)].map(room=><Pressable key={room.code||"all"} accessibilityRole="button" accessibilityLabel={`Scope: ${room.roomType}`} accessibilityState={{selected:selectedRoomType===room.code}} onPress={()=>{setSelectedRoomType(room.code);setScopeOpen(false);}} style={cm.scopeRow}><AppText variant="bodySmall" weight={selectedRoomType===room.code?"bold":"regular"} tone={selectedRoomType===room.code?"primary":"muted"}>{room.roomType}</AppText>{selectedRoomType===room.code?<View style={[cm.dot,{backgroundColor:colors.primary}]}/>:null}</Pressable>)}</ScrollView></View></Modal>
      <Modal visible={!!selectedDay} transparent animationType="slide" onRequestClose={()=>setSelectedDay(null)}><View style={cm.modalOverlay}><Pressable style={cm.backdrop} onPress={()=>setSelectedDay(null)}/>{selectedDay?<View style={cm.daySheet}><View style={cm.sectionHeading}><View style={cm.flex}><AppText variant="caption" tone="primary">DATE DETAILS · EAT</AppText><AppText variant="titleSm" weight="bold">{fmtShort(`${selectedDay.date}T12:00:00+03:00`)}</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Close date details" onPress={()=>setSelectedDay(null)} style={cm.iconButton}><X size={20} color={colors.ink}/></Pressable></View><ScrollView contentContainerStyle={{gap:12,paddingVertical:12}}>
        <AppText variant="bodySmall" weight="bold">NoLSAF bookings · {selectedDay.bookings.length}</AppText>{!selectedDay.bookings.length?<AppText variant="caption" tone="muted">No NoLSAF booking records for this date and scope.</AppText>:selectedDay.bookings.map(booking=><View key={booking.id} style={cm.dayRecord}><AppText variant="bodySmall" weight="semiBold">{booking.guestName||"Guest"}</AppText><AppText variant="caption" tone="muted">{booking.roomCode||"Room not assigned"} · {booking.status.replace(/_/g," ").toLowerCase()}</AppText><AppText variant="caption" tone="muted">{fmtShort(booking.checkIn)} → {fmtShort(booking.checkOut)}</AppText></View>)}
        <AppText variant="bodySmall" weight="bold">External stays & blocks · {selectedDay.blocks.length}</AppText>{!selectedDay.blocks.length?<AppText variant="caption" tone="muted">No external blocks for this date and scope.</AppText>:selectedDay.blocks.map(block=><View key={`${block.source}-${block.id}`} style={cm.dayRecord}><AppText variant="bodySmall" weight="semiBold">{block.guestName||block.source||"External stay"}</AppText><AppText variant="caption" tone="muted">{block.roomCode||"Unassigned"} · {block.bedsBlocked??"—"} rooms · {block.source||"External"}</AppText>{block.readOnly||block.source==="NRMS"?<AppText variant="caption" tone="primary">Managed in NRMS</AppText>:null}</View>)}
        </ScrollView>{selectedDay.date>=eatCalendarDay(new Date())?<AppButton title="Add external stay on this date" style={{borderRadius:6}} onPress={()=>{const date=selectedDay.date;resetBlockForm();setBlockStart(date);setBlockEnd(nextCalendarDay(date));if(selectedRoomType)setBlockRoomCode(selectedRoomType);setSelectedDay(null);setError(null);setAddOpen(true);}}/>:<AppText variant="caption" tone="muted">Past dates are read-only.</AppText>}</View>:null}</View></Modal>

      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={()=>{if(!saving&&!conflictChecking){setAddOpen(false);resetBlockForm();}}}>
        <View style={ef.overlay}><Pressable style={cm.backdrop} onPress={()=>{if(!saving&&!conflictChecking){setAddOpen(false);resetBlockForm();}}}/>
          <View style={ef.sheet}>
            <View style={ef.header}><View style={cm.flex}><AppText variant="caption" style={ef.eyebrow}>EXTERNAL AVAILABILITY</AppText><AppText variant="title" weight="bold" style={ef.title}>Add an external stay</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Close external stay form" disabled={saving||conflictChecking} onPress={()=>{setAddOpen(false);resetBlockForm();}} style={cm.iconButton}><X size={20} color={colors.ink}/></Pressable></View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={ef.content}>
              <View style={ef.property}><Building2 size={20} color={colors.primary}/><View style={cm.flex}><AppText variant="bodySmall" weight="semiBold">{property.title}</AppText><AppText variant="caption" tone="muted">Occupied rooms will be held off NoLSAF</AppText></View></View>
              <View style={ef.section}>
                <View style={ef.sectionHeading}><BedDouble size={18} color={colors.primary}/><AppText variant="body" weight="bold">Rooms & booking source</AppText></View>
                <View style={ef.field}><AppText variant="caption" weight="semiBold" tone="muted">Room type or unit *</AppText><Pressable accessibilityRole="button" accessibilityLabel="Select external stay room type" disabled={saving||conflictChecking} onPress={()=>setRoomPickerOpen(true)} style={ef.select}><AppText variant="bodySmall" tone={blockRoomCode?"default":"muted"} style={cm.flex}>{availabilityRoomOptions(property.roomsSpec).find(room=>room.code===blockRoomCode)?.roomType||"Choose room type"}</AppText><View style={{transform:[{rotate:"270deg"}]}}><ArrowLeft size={16} color={colors.primary}/></View></Pressable></View>
                <View style={ef.field}><AppText variant="caption" weight="semiBold" tone="muted">Booked through *</AppText><Pressable accessibilityRole="button" accessibilityLabel="Select external booking source" disabled={saving||conflictChecking} onPress={()=>setSourcePickerOpen(true)} style={ef.select}><AppText variant="bodySmall" tone={blockSource?"default":"muted"} style={cm.flex}>{({MANUAL:"Direct / walk-in",AIRBNB:"Airbnb",BOOKING_COM:"Booking.com",VRBO:"Vrbo",EXPEDIA:"Expedia",OTHER:"Other"} as Record<string,string>)[blockSource]||"Choose source"}</AppText><View style={{transform:[{rotate:"270deg"}]}}><ArrowLeft size={16} color={colors.primary}/></View></Pressable></View>
                <View style={ef.quantityRow}><View style={cm.flex}><AppText variant="bodySmall" weight="semiBold">Rooms occupied</AppText><AppText variant="caption" tone="muted">{availabilityRoomOptions(property.roomsSpec).find(room=>room.code===blockRoomCode)?.roomsCount?`${availabilityRoomOptions(property.roomsSpec).find(room=>room.code===blockRoomCode)!.roomsCount} registered in this type`:"Choose a room type first"}</AppText></View><View style={ef.stepper}><Pressable accessibilityRole="button" accessibilityLabel="Decrease occupied rooms" disabled={!blockRoomCode||blockQuantity<=1||saving||conflictChecking} onPress={()=>setBlockQuantity(q=>Math.max(1,q-1))} style={ef.stepButton}><AppText variant="titleSm" tone="primary">−</AppText></Pressable><AppText variant="body" weight="bold" style={ef.quantity}>{blockQuantity}</AppText><Pressable accessibilityRole="button" accessibilityLabel="Increase occupied rooms" disabled={!blockRoomCode||saving||conflictChecking} onPress={()=>{const room=availabilityRoomOptions(property.roomsSpec).find(row=>row.code===blockRoomCode);if(room?.roomsCount)setBlockQuantity(q=>Math.min(room.roomsCount,q+1));}} style={ef.stepButton}><AppText variant="titleSm" tone="primary">+</AppText></Pressable></View></View>
                {(()=>{const room=availabilityRoomOptions(property.roomsSpec).find(row=>row.code===blockRoomCode);return room?.roomsCount?<Pressable accessibilityRole="button" disabled={saving||conflictChecking} onPress={()=>setBlockQuantity(room.roomsCount)} style={ef.textAction}><AppText variant="caption" weight="semiBold" tone="primary">Use all {room.roomsCount} rooms in this type</AppText></Pressable>:null;})()}
              </View>
              <View style={ef.section}><View style={ef.sectionHeading}><CalendarDays size={18} color={colors.primary}/><AppText variant="body" weight="bold">Stay dates</AppText></View><View style={ef.dates}>{([{key:"start",label:"Arrival *",value:blockStart},{key:"end",label:"Departure *",value:blockEnd}] as const).map(item=><View key={item.key} style={[ef.field,cm.flex]}><AppText variant="caption" weight="semiBold" tone="muted">{item.label}</AppText><Pressable accessibilityRole="button" accessibilityLabel={`Choose ${item.key==="start"?"arrival":"departure"} date`} disabled={saving||conflictChecking} onPress={()=>setPickerTarget(item.key)} style={ef.dateSelect}><CalendarDays size={15} color={colors.primary}/><AppText variant="bodySmall" tone={item.value?"default":"muted"}>{item.value?fmtShort(`${item.value}T12:00:00+03:00`):"Choose date"}</AppText></Pressable></View>)}</View><AppText variant="caption" tone="muted">Departure day is not blocked. Availability is checked before saving.</AppText></View>
              <ExternalBookingFields value={externalGuest} onChange={setExternalGuest} disabled={saving||conflictChecking}/>
              <View style={ef.field}><AppText variant="caption" weight="semiBold" tone="muted">Notes · optional</AppText><TextInput value={blockNotes} onChangeText={setBlockNotes} editable={!saving&&!conflictChecking} multiline accessibilityLabel="External booking notes" placeholder="Anything the front desk should know" placeholderTextColor={colors.softText} style={ef.notes}/></View>
              {error?<View style={cm.inlineError}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText></View>:null}
            </ScrollView>
            <View style={ef.footer}><View style={ef.footerSummary}><AppText variant="caption" tone="muted">{blockQuantity} {blockQuantity===1?"room":"rooms"}{blockStart&&blockEnd&&blockEnd>blockStart?` · ${(Date.parse(blockEnd)-Date.parse(blockStart))/86400000} nights`:" · choose stay dates"}</AppText><AppText variant="caption" tone="primary">Review before creating</AppText></View><AppButton title="Check availability & review" loading={conflictChecking||saving} disabled={conflictChecking||saving} onPress={addBlock} style={{borderRadius:6}}/></View>
          </View>
        </View>
      </Modal>

      <ExternalStayReview visible={confirmOpen} propertyTitle={property.title} roomLabel={availabilityRoomOptions(property.roomsSpec).find(room=>room.code===blockRoomCode)?.roomType||blockRoomCode||""} body={confirmOpen?blockInput():null} overlaps={conflictData?.conflictingBlocks||[]} agreed={tosAgreed} busy={saving} error={error} onAgree={()=>setTosAgreed(value=>!value)} onEdit={()=>{if(!saving)setConfirmOpen(false);}} onConfirm={submitBlock}/>

      {/* Room Type picker */}
      {(() => {
        const roomTypes = Array.isArray(property.roomsSpec) ? property.roomsSpec : [];
        const DOTS = ["#34d399","#fbbf24","#38bdf8","#a78bfa","#fb923c","#22d3ee"];
        return (
          <Modal visible={roomPickerOpen} transparent animationType="slide" onRequestClose={() => setRoomPickerOpen(false)}>
            <View style={{ flex: 1, justifyContent: "flex-end" }}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setRoomPickerOpen(false)} />
              <View style={ms.miniSheet}>
                <View style={ms.miniSheetHandle} />
                <AppText style={ms.miniSheetTitle}>Select Room Type</AppText>
                {roomTypes.map((rt: any, i: number) => {
                  const key  = rt.roomType || rt.name || "Room";
                  const code = rt.roomCode || key;
                  const count = Number(rt.roomsCount || rt.count || 0);
                  const dot  = DOTS[i % DOTS.length];
                  const active = blockRoomCode === code;
                  return (
                    <Pressable key={key} onPress={() => { setBlockRoomCode(code); setBlockQuantity(1); setRoomPickerOpen(false); }} style={[ms.miniSheetRow, active && { backgroundColor: `${dot}12` }]}>
                      <View style={[ms.miniSheetDot, { backgroundColor: dot }]} />
                      <AppText style={[ms.miniSheetRowText, active && { color: colors.primary, fontWeight: "700" }]}>{key}</AppText>
                      <AppText style={[ms.miniSheetRowSub, active && { color: dot }]}>{count} rooms</AppText>
                      {active && <View style={[ms.miniSheetCheck, { backgroundColor: dot }]} />}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* Source picker */}
      {(() => {
        const SOURCES = [
          { key: "MANUAL",      label: "Manual",      sub: "Manually blocked",       color: "#34d399" },
          { key: "AIRBNB",      label: "Airbnb",      sub: "Recorded Airbnb stay",     color: "#ff5a5f" },
          { key: "BOOKING_COM", label: "Booking.com", sub: "Recorded Booking.com stay",color: "#003580" },
          { key: "VRBO",        label: "Vrbo",        sub: "Recorded Vrbo stay",       color: "#1a6de0" },
          { key: "EXPEDIA",     label: "Expedia",     sub: "Recorded Expedia stay",    color: "#ffd700" },
          { key: "OTHER",       label: "Other",       sub: "Other external source",  color: "#9ca3af" },
        ];
        return (
          <Modal visible={sourcePickerOpen} transparent animationType="slide" onRequestClose={() => setSourcePickerOpen(false)}>
            <View style={{ flex: 1, justifyContent: "flex-end" }}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setSourcePickerOpen(false)} />
              <View style={ms.miniSheet}>
                <View style={ms.miniSheetHandle} />
                <AppText style={ms.miniSheetTitle}>Select Source</AppText>
                {SOURCES.map(({ key, label, sub, color }) => {
                  const active = blockSource === key;
                  return (
                    <Pressable key={key} onPress={() => { setBlockSource(key); setSourcePickerOpen(false); }} style={[ms.miniSheetRow, active && { backgroundColor: `${color}12` }]}>
                      <View style={[ms.miniSheetDot, { backgroundColor: color }]} />
                      <View style={{ flex: 1 }}>
                        <AppText style={[ms.miniSheetRowText, active && { color: colors.primary, fontWeight: "700" }]}>{label}</AppText>
                        <AppText style={ms.miniSheetRowSub}>{sub}</AppText>
                      </View>
                      {active && <View style={[ms.miniSheetCheck, { backgroundColor: color }]} />}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* Date pickers */}
      <DatePickerSheet
        visible={pickerTarget === "start"}
        value={blockStart}
        minDate={toYMD(now)}
        title="Select start date"
        onConfirm={(ymd) => {
          setBlockStart(ymd);
          // end must be strictly after start — clear end if it's same day or earlier
          if (!blockEnd || blockEnd <= ymd) setBlockEnd("");
        }}
        onClose={() => setPickerTarget(null)}
      />
      <DatePickerSheet
        visible={pickerTarget === "end"}
        value={blockEnd}
        minDate={blockStart ? (() => { const d = new Date(blockStart + "T00:00:00"); d.setDate(d.getDate() + 1); return toYMD(d); })() : toYMD(addDays(now, 1))}
        title="Select end date"
        onConfirm={(ymd) => setBlockEnd(ymd)}
        onClose={() => setPickerTarget(null)}
      />
    </View>;
}

const ef=StyleSheet.create({overlay:{flex:1,justifyContent:"flex-end"},sheet:{maxHeight:"94%",backgroundColor:colors.white,borderTopLeftRadius:12,borderTopRightRadius:12,overflow:"hidden"},header:{flexDirection:"row",alignItems:"center",gap:10,padding:18,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},eyebrow:{color:colors.primary,fontSize:9,letterSpacing:1.4,marginBottom:4},title:{fontSize:23,lineHeight:29,letterSpacing:-0.4},content:{padding:18,gap:24,paddingBottom:24},property:{flexDirection:"row",alignItems:"center",gap:10,padding:12,borderRadius:6,backgroundColor:colors.brand[50]},section:{gap:14},sectionHeading:{flexDirection:"row",alignItems:"center",gap:9},field:{gap:7},select:{minHeight:48,flexDirection:"row",alignItems:"center",gap:8,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,paddingHorizontal:12},quantityRow:{flexDirection:"row",alignItems:"center",gap:12,paddingTop:4},stepper:{flexDirection:"row",alignItems:"center",borderWidth:1,borderColor:colors.inputBorder,borderRadius:6},stepButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},quantity:{minWidth:30,textAlign:"center"},textAction:{minHeight:36,justifyContent:"center",alignSelf:"flex-start"},dates:{flexDirection:"row",gap:10},dateSelect:{minHeight:50,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,paddingHorizontal:10,flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:7},notes:{minHeight:76,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,color:colors.ink,fontSize:14,padding:12,textAlignVertical:"top"},footer:{paddingHorizontal:18,paddingTop:12,paddingBottom:24,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,gap:10},footerSummary:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",gap:6}});

const cm=StyleSheet.create({
  root:{flex:1,backgroundColor:colors.surface},navigation:{flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:12,paddingVertical:6,backgroundColor:colors.white},iconButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},flex:{flex:1,minWidth:0},content:{padding:16,paddingBottom:32,gap:18},
  identity:{backgroundColor:"#031f1b",borderRadius:8,overflow:"hidden",borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border},identityMain:{padding:17,gap:8},identityLabel:{flexDirection:"row",alignItems:"center",gap:7},eyebrow:{color:colors.onHeroSoft,fontSize:9,letterSpacing:1.5},propertyTitle:{fontSize:23,lineHeight:29,letterSpacing:-0.5},identityHint:{color:colors.onHeroSoft,fontSize:11,lineHeight:18},identityActions:{flexDirection:"row",alignItems:"stretch",backgroundColor:colors.white},addAction:{flex:1.15,minWidth:0,minHeight:72,flexDirection:"row",alignItems:"center",gap:9,paddingHorizontal:13,paddingVertical:12},floorAction:{flex:1,minWidth:0,minHeight:72,flexDirection:"row",alignItems:"center",gap:9,paddingHorizontal:13,paddingVertical:12},primaryActionIcon:{width:30,height:30,borderRadius:6,alignItems:"center",justifyContent:"center",backgroundColor:colors.primary},actionHint:{fontSize:9,lineHeight:15,marginTop:3},identityActionDivider:{width:StyleSheet.hairlineWidth,backgroundColor:colors.border,marginVertical:14},
  rangePanel:{padding:14,borderRadius:8,backgroundColor:colors.white,gap:13},sectionHeading:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8},rangeRow:{flexDirection:"row",gap:10},dateField:{flex:1,minWidth:0,minHeight:62,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,padding:10,gap:6},dateLabel:{fontSize:9,letterSpacing:1},dateValueRow:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:6},summaryLoading:{flexDirection:"row",gap:9,alignItems:"center",minHeight:60},inlineError:{padding:12,borderRadius:6,backgroundColor:"#fff1f2",gap:6},textAction:{minHeight:44,justifyContent:"center",alignSelf:"flex-start"},inventoryStats:{flexDirection:"row",borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:12},inventoryStat:{flex:1,minWidth:0,gap:4,alignItems:"center"},statLabel:{fontSize:10},
  roomHeader:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:10},scopeButton:{flexDirection:"row",alignItems:"center",gap:7,minHeight:44,maxWidth:"100%",paddingHorizontal:11,borderWidth:1,borderColor:colors.borderBrand,borderRadius:6,backgroundColor:colors.white},scopeLabel:{flexShrink:1},calendar:{padding:12,borderRadius:8,backgroundColor:colors.white,gap:12},monthHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},sourceFilters:{flexDirection:"row",flexWrap:"wrap",gap:6},sourceFilter:{minHeight:40,paddingHorizontal:9,justifyContent:"center",borderRadius:5,backgroundColor:colors.surface},sourceActive:{backgroundColor:colors.brand[50]},weekdays:{flexDirection:"row"},weekday:{flex:1,textAlign:"center",fontSize:10},calendarState:{minHeight:190,alignItems:"center",justifyContent:"center",gap:12},monthGrid:{flexDirection:"row",flexWrap:"wrap"},dayCell:{width:"14.2857%",minHeight:48,alignItems:"center",justifyContent:"center",gap:5,borderWidth:1,borderColor:"transparent",borderRadius:5},occupiedCell:{backgroundColor:"#f2f7f6"},todayCell:{borderColor:colors.primary},dayIndicators:{minHeight:5,flexDirection:"row",gap:3},dot:{width:5,height:5,borderRadius:3},legend:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:6,paddingTop:9,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},calendarHint:{fontSize:10,lineHeight:17},
  emptyRecords:{padding:20,borderRadius:8,backgroundColor:colors.white,alignItems:"center",gap:10},records:{backgroundColor:colors.white,borderRadius:8,paddingHorizontal:14},blockRow:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:14,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},
  modalOverlay:{flex:1,justifyContent:"flex-end"},backdrop:{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"rgba(2,20,17,0.5)"},scopeSheet:{maxHeight:"80%",flexGrow:0,backgroundColor:colors.white,borderTopLeftRadius:12,borderTopRightRadius:12},scopeRow:{minHeight:54,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:12,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},daySheet:{maxHeight:"85%",backgroundColor:colors.white,borderTopLeftRadius:12,borderTopRightRadius:12,padding:20,paddingBottom:32,gap:12},dayRecord:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border,paddingVertical:10,gap:5}
});

const ms = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#020b18" },
  // Property card
  propCard: { borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)", padding: spacing[4], gap: spacing[3] },
  propCardTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  propCardLabel: { color: "rgba(255,255,255,0.4)", fontSize: 10, letterSpacing: 1 },
  propCardTitle: { color: colors.white, fontSize: 16 },
  propCardHint: { color: "rgba(255,255,255,0.4)", fontSize: 12, marginTop: 3 },
  liveBadge: { borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", padding: spacing[3], alignItems: "center", gap: spacing[1], flexShrink: 0 },
  liveBadgeLabel: { color: "rgba(255,255,255,0.4)", fontSize: 9 },
  liveBadgeStatus: { color: "#34d399", fontSize: 10 },
  // Stats expansion panel
  statsPanel: { borderRadius: 10, borderWidth: 1, padding: spacing[4], gap: spacing[3] },
  statsPanelHead: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  statsPanelDot: { width: 8, height: 8, borderRadius: 4 },
  statsPanelTitle: { flex: 1, fontSize: 12, fontWeight: "700", letterSpacing: 0.3 },
  statsPanelTotal: { fontSize: 20, fontWeight: "800" },
  statsPanelRow: { flexDirection: "row", gap: spacing[2] },
  statsPanelStat: { flex: 1, gap: 3, borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", padding: spacing[3] },
  statsPanelStatLabel: { fontSize: 9, fontWeight: "700", color: "rgba(255,255,255,0.35)", letterSpacing: 0.7, textTransform: "uppercase" },
  statsPanelStatValue: { fontSize: 18, fontWeight: "800" },
  statsPanelBars: { gap: spacing[2] },
  statsPanelBarRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  statsPanelBarLabel: { width: 64, fontSize: 11, color: "rgba(255,255,255,0.5)", fontWeight: "500" },
  statsPanelBarTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" },
  statsPanelBarFill: { height: 6, borderRadius: 3 },
  statsPanelBarCount: { width: 24, fontSize: 12, fontWeight: "700", textAlign: "right" },
  statsPanelEmpty: { fontSize: 12, color: "rgba(255,255,255,0.3)", textAlign: "center", paddingVertical: spacing[2] },
  bookingBlockRow: { flexDirection: "row", gap: spacing[3] },
  bookingTile: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: "rgba(52,211,153,0.25)", backgroundColor: "#022c22", padding: spacing[3], gap: spacing[1] },
  bookingTileActive: { backgroundColor: "#064e3b", borderColor: "rgba(52,211,153,0.5)" },
  bookingTileLabel: { color: "#6ee7b7", fontSize: 11 },
  bookingTileCount: { color: colors.white, fontSize: 24 },
  bookingTileHint: { color: "rgba(52,211,153,0.45)", fontSize: 10 },
  blockTile: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: "rgba(251,191,36,0.25)", backgroundColor: "#3a1a05", padding: spacing[3], gap: spacing[1] },
  blockTileActive: { backgroundColor: "#78350f", borderColor: "rgba(251,191,36,0.5)" },
  blockTileLabel: { color: "#fcd34d", fontSize: 11 },
  blockTileCount: { color: colors.white, fontSize: 24 },
  blockTileHint: { color: "rgba(251,191,36,0.45)", fontSize: 10 },
  // Room type tiles
  roomTypeTile: { width: 160, borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)", padding: spacing[4], gap: spacing[2] },
  roomTypeTileHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  roomTypeName: { color: colors.white, fontSize: 13, flex: 1 },
  roomTypePct: { color: "rgba(255,255,255,0.4)", fontSize: 11 },
  roomTypeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 2 },
  roomTypeRowLabel: { color: "rgba(255,255,255,0.5)", fontSize: 11 },
  roomTypeRowValue: { fontSize: 11 },
  // Room filter cards
  // All rooms — full-width horizontal card
  rfAllCard: {
    width: "100%",
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
  },
  rfAllRight: { alignItems: "flex-end", gap: 1, marginLeft: "auto" },
  // Room type — 2-column compact card
  roomFilterGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  rfTypeCard: {
    width: "48.5%",
    borderRadius: 10,
    borderWidth: 1,
    padding: spacing[3],
    gap: spacing[1],
  },
  rfTypeBottom: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: spacing[2] },
  // Keep old name so any remaining references compile
  roomFilterCard: {
    width: "47.5%",
    borderRadius: 10,
    borderWidth: 1,
    padding: spacing[4],
    gap: spacing[1],
    minHeight: 110
  },
  roomFilterDot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  rfRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  roomFilterName: { color: colors.white, fontSize: 14, flex: 1 },
  roomFilterSub: { color: "rgba(255,255,255,0.4)", fontSize: 11, marginLeft: 16 },
  rfCountRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: "auto",
    paddingTop: spacing[3]
  },
  rfCountLabel: { fontSize: 10, letterSpacing: 0.5, paddingBottom: 3 },
  rfCountNum: { fontSize: 32, fontWeight: "700", lineHeight: 36 },
  // Window header
  windowHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  refreshSmallBtn: { flexDirection: "row", alignItems: "center", gap: spacing[1], paddingHorizontal: spacing[3], paddingVertical: spacing[1], borderRadius: radius.full, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)" },
  topBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: spacing[4], paddingTop: spacing[4], paddingBottom: spacing[3],
    borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)"
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)" },
  backText: { color: "rgba(255,255,255,0.8)", fontSize: 13 },
  topActions: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  topBtn: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)" },
  topBtnText: { color: "rgba(255,255,255,0.7)", fontSize: 12 },
  addBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: 10, backgroundColor: "#059669" },
  addBtnText: { color: colors.white, fontSize: 12 },
  scroll: { padding: spacing[4], gap: spacing[4], paddingBottom: spacing[8] },
  // Header card — replaces the old title block
  headerCard: { borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", overflow: "hidden" },
  headerCardTop: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[4], paddingBottom: spacing[3] },
  headerIconBox: { width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.22)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  headerEyebrow: { fontSize: 9, fontWeight: "700", color: "rgba(255,255,255,0.35)", letterSpacing: 1.5, textTransform: "uppercase" },
  headerTitle: { fontSize: 18, fontWeight: "800", color: "#ffffff", letterSpacing: -0.2, marginTop: 1 },
  headerLivePill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 50, borderWidth: 1, borderColor: "rgba(52,211,153,0.3)", backgroundColor: "rgba(52,211,153,0.1)", flexShrink: 0 },
  headerLiveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#34d399" },
  headerLiveText: { fontSize: 11, fontWeight: "700", color: "#6ee7b7" },
  headerPropRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingBottom: spacing[3], borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  headerPropLabel: { fontSize: 10, fontWeight: "600", color: "rgba(255,255,255,0.3)", letterSpacing: 0.5 },
  headerPropName: { flex: 1, fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.7)" },
  headerStatsRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  headerStat: { flex: 1, alignItems: "center", gap: 2 },
  headerStatNum: { fontSize: 20, fontWeight: "800", color: "#34d399" },
  headerStatLabel: { fontSize: 10, fontWeight: "600", color: "rgba(255,255,255,0.4)", textTransform: "uppercase", letterSpacing: 0.5 },
  headerStatDiv: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.08)" },
  headerStatHint: { fontSize: 10, color: "rgba(255,255,255,0.3)", textAlign: "center", lineHeight: 14 },
  // Legacy (kept for any other references)
  titleBlock: { gap: spacing[2] },
  mainTitle: { color: colors.white, fontSize: 28 },
  propertyName: { color: "rgba(255,255,255,0.6)", fontSize: 15 },
  statusRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginTop: spacing[1] },
  livePill: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: 5, borderRadius: radius.full, borderWidth: 1, borderColor: "rgba(52,211,153,0.3)", backgroundColor: "rgba(52,211,153,0.1)" },
  livePillDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#34d399" },
  livePillText: { color: "#a7f3d0", fontSize: 11 },
  countPill: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: 5, borderRadius: radius.full, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)" },
  countPillText: { color: "rgba(255,255,255,0.6)", fontSize: 11 },
  errorBox: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing[3], borderRadius: 8, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)", backgroundColor: "rgba(239,68,68,0.1)" },
  filterCard: { borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", overflow: "hidden" },
  filterCardHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4], borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  filterCardIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.2)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  filterCardTitle: { color: colors.white, fontSize: 14, fontWeight: "700" },
  filterCardSub: { color: "rgba(255,255,255,0.38)", fontSize: 11, marginTop: 2 },
  updateBtn: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: 10, borderWidth: 1, borderColor: "rgba(52,211,153,0.3)", backgroundColor: "rgba(52,211,153,0.12)" },
  updateBtnText: { color: "#34d399", fontSize: 12, fontWeight: "700" },
  // Filter stat bar
  filterLoadingRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[4] },
  filterLoadingText: { fontSize: 12, color: "rgba(255,255,255,0.35)" },
  filterStatBar: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  filterStatCell: { flex: 1, paddingVertical: spacing[3], alignItems: "center", gap: 3 },
  filterStatCellBorder: { borderRightWidth: 1, borderRightColor: "rgba(255,255,255,0.06)" },
  filterStatNum: { fontSize: 22, fontWeight: "800", lineHeight: 26 },
  filterStatLabel: { fontSize: 9, fontWeight: "700", color: "rgba(255,255,255,0.35)", letterSpacing: 0.8, textTransform: "uppercase" },
  // Availability stacked bar
  filterAvailRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingBottom: spacing[3] },
  filterAvailTrack: { flex: 1, height: 6, borderRadius: 3, flexDirection: "row", overflow: "hidden", backgroundColor: "rgba(255,255,255,0.06)" },
  filterAvailFillBooked:  { backgroundColor: "#34d399" },
  filterAvailFillBlocked: { backgroundColor: "#fbbf24" },
  filterAvailFillAvail:   { backgroundColor: "#38bdf8" },
  filterAvailPct: { fontSize: 11, fontWeight: "700", color: "#38bdf8", flexShrink: 0 },
  dateInputRow: { flexDirection: "row", gap: spacing[3], padding: spacing[4] },
  dateInputLabel: { color: "rgba(255,255,255,0.45)", fontSize: 10, letterSpacing: 1.2, marginBottom: spacing[1] },
  dateInputWrap: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  dateInput: { flex: 1, color: colors.white, fontSize: 13, padding: 0 },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  summaryTile: { width: "48%", borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", padding: spacing[3], gap: spacing[1] },
  summaryTileLabel: { color: "rgba(255,255,255,0.35)", fontSize: 10, letterSpacing: 0.8 },
  summaryTileValue: { color: colors.white },
  calCard: { borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.04)", overflow: "hidden" },
  calHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing[4], borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  calNavBtn: { width: 32, height: 32, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  calMonthLabel: { color: colors.white, fontSize: 14 },
  calDayLabels: { flexDirection: "row", paddingVertical: spacing[2], borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  calDayLabel: { flex: 1, textAlign: "center", color: "rgba(255,255,255,0.3)", fontSize: 10 },
  calGrid: { flexDirection: "row", flexWrap: "wrap", padding: spacing[2] },
  calCell: { width: "14.28%", aspectRatio: 1, alignItems: "center", justifyContent: "center", padding: 2 },
  calCellBooked: { backgroundColor: "rgba(52,211,153,0.15)", borderRadius: radius.md },
  calCellBlocked: { backgroundColor: "rgba(251,191,36,0.15)", borderRadius: radius.md },
  calCellToday: { borderWidth: 1.5, borderColor: "#34d399", borderRadius: radius.md },
  calCellText: { color: "rgba(255,255,255,0.6)", fontSize: 12 },
  calCellTextBooked: { color: "#34d399" },
  calCellTextBlocked: { color: "#fbbf24" },
  calCellTextToday: { color: "#34d399", fontWeight: "700" },
  calDotRow: { flexDirection: "row", gap: 2, marginTop: 2 },
  calDot: { width: 4, height: 4, borderRadius: 2 },
  calLegend: { flexDirection: "row", gap: spacing[4], padding: spacing[3], borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  calLegendItem: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  calLegendText: { color: "rgba(255,255,255,0.4)", fontSize: 11 },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: colors.white },
  sectionCount: { color: "rgba(255,255,255,0.4)", fontSize: 11 },
  emptyState: { alignItems: "center", gap: spacing[2], paddingVertical: spacing[6] },
  emptyText: { color: "rgba(255,255,255,0.3)", textAlign: "center" },
  blockList: { gap: spacing[2] },
  blockCard: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)", padding: spacing[3] },
  blockIconWrap: { width: 32, height: 32, borderRadius: radius.md, backgroundColor: "rgba(251,191,36,0.15)", alignItems: "center", justifyContent: "center" },
  blockDates: { color: colors.white, fontSize: 13 },
  blockNotes: { color: "rgba(255,255,255,0.45)", fontSize: 11 },
  blockSource: { color: "rgba(255,255,255,0.3)", fontSize: 10 },
  deleteBtn: { width: 32, height: 32, borderRadius: radius.md, backgroundColor: "rgba(239,68,68,0.12)", alignItems: "center", justifyContent: "center" },
  sheetOverlay: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2,11,24,0.7)" },
  sheet: { backgroundColor: "#0f172a", borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing[5], paddingBottom: spacing[8], gap: spacing[3], borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.15)", alignSelf: "center", marginBottom: spacing[2] },
  sheetTitle: { color: colors.white },
  sheetSub: { color: "rgba(255,255,255,0.4)", fontSize: 12, marginTop: -spacing[2] },
  sheetSection: { color: "rgba(255,255,255,0.5)", fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase" },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  sheetRowText: { color: "rgba(255,255,255,0.75)", flex: 1 },
  sheetClose: { alignItems: "center", paddingVertical: spacing[3], borderRadius: 10, backgroundColor: "rgba(255,255,255,0.08)" },
  // Day detail sheet — exact web copy
  daySheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    overflow: "hidden",
    borderTopWidth: 1, borderTopColor: "#d4dfe3",
    maxHeight: Dimensions.get("window").height * 0.88,
  },
  // Header
  dayHeader: {
    flexDirection: "row", alignItems: "center", gap: 14,
    paddingHorizontal: 20, paddingVertical: 18,
    borderBottomWidth: 1, borderBottomColor: "#d4dfe3",
    backgroundColor: "#ffffff"
  },
  dayHeaderIcon: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: "#0f2d2a",
    alignItems: "center", justifyContent: "center", flexShrink: 0
  },
  dayHeaderDate: {
    fontSize: 20, fontWeight: "700", color: "#111827", letterSpacing: -0.3
  },
  dayHeaderSub: { fontSize: 13, color: "#6b7280", lineHeight: 18 },
  dayHeaderX: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: "#f3f4f6", borderWidth: 1, borderColor: "#d4dfe3",
    alignItems: "center", justifyContent: "center", flexShrink: 0
  },
  // Status row
  dayStatusRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 20, paddingVertical: 12,
    backgroundColor: "#f9fafb",
    borderBottomWidth: 1, borderBottomColor: "#d4dfe3"
  },
  dayStatusDot: { width: 8, height: 8, borderRadius: 4 },
  dayStatusLabel: { fontSize: 13, fontWeight: "700", color: "#111827", letterSpacing: 0.4 },
  // Grid rows
  dayRow: { flexDirection: "row" },
  dayRowBorderTop: { borderTopWidth: 1, borderTopColor: "#d4dfe3" },
  dayCell: { flex: 1, padding: 16, gap: 8, backgroundColor: "#ffffff" },
  dayCellBorderLeft: { borderLeftWidth: 1, borderLeftColor: "#d4dfe3" },
  dayCellLabel: {
    fontSize: 11, fontWeight: "700", color: "#111827",
    letterSpacing: 0.6, textTransform: "uppercase"
  },
  dayCellEmpty: { fontSize: 14, color: "#6b7280", lineHeight: 20, marginTop: 2 },
  dayCellStatRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 },
  dayCellStatKey: { fontSize: 13, color: "#6b7280" },
  dayCellStatVal: { fontSize: 13, fontWeight: "600", color: "#111827" },
  dayCellCountHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dayCellCountNum: { fontSize: 18, fontWeight: "700", color: "#111827" },
  dayCellItem: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  dayCellDot: { width: 7, height: 7, borderRadius: 3.5, flexShrink: 0 },
  dayCellItemText: { fontSize: 13, color: "#374151", flex: 1 },
  // Footer
  dayFooter: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingVertical: 14,
    borderTopWidth: 1, borderTopColor: "#d4dfe3",
    backgroundColor: "#ffffff"
  },
  dayAddBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, paddingVertical: 15,
    borderRadius: 50, backgroundColor: "#0d9488"
  },
  dayAddBtnText: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
  dayCloseBtn: {
    paddingHorizontal: 20, paddingVertical: 15,
    borderRadius: 50, borderWidth: 1.5, borderColor: "#e8eaed",
    backgroundColor: "#ffffff"
  },
  dayCloseBtnText: { fontSize: 15, fontWeight: "600", color: "#111827" },
  // 3 stat cards
  dayStatRow: { flexDirection: "row", gap: 8, padding: 12, backgroundColor: "#f9fafb", borderBottomWidth: 1, borderBottomColor: "#d4dfe3" },
  dayStatCard: { flex: 1, borderRadius: 12, borderWidth: 1, padding: 10, gap: 4 },
  dayStatCardLabel: { fontSize: 9, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" },
  dayStatCardBottom: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  dayStatCardNum: { fontSize: 22, fontWeight: "800", lineHeight: 26 },
  dayStatCardPct: { fontSize: 11, fontWeight: "600" },
  dayStatCardBar: { height: 4, borderRadius: 2, overflow: "hidden", marginTop: 4 },
  dayStatCardFill: { height: 4, borderRadius: 2, minWidth: 4 },
  // Day graph
  dayGraphSection: { padding: 16, borderBottomWidth: 1, borderBottomColor: "#d4dfe3", gap: 6 },
  dayGraphHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  dayGraphTitle: { fontSize: 15, fontWeight: "700", color: "#111827" },
  dayGraphSub: { fontSize: 12, color: "#9ca3af" },
  dayGraphRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dayGraphRowLabel: { fontSize: 11, fontWeight: "700", color: "#374151", letterSpacing: 0.5 },
  dayGraphRowCount: { fontSize: 13, fontWeight: "700", color: "#111827" },
  dayGraphBarTrack: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", marginTop: 4 },
  dayGraphBarFill: { height: 8 },
  dayGraphEmptyRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  dayGraphEmptyLabel: { fontSize: 12, fontWeight: "600", color: "#6b7280", letterSpacing: 0.4 },
  fieldGroup: { gap: spacing[1] },
  fieldLabel: { color: "rgba(255,255,255,0.45)", fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  input: { borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: spacing[4], paddingVertical: spacing[3], fontSize: 14, color: colors.white },
  // Add block sheet
  addSheet: { backgroundColor: "#0b1929", borderTopLeftRadius: 12, borderTopRightRadius: 12, maxHeight: "90%", borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  addSheetContent: { padding: 20, gap: 20, paddingBottom: 40 },
  addSheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", alignSelf: "center", marginBottom: 4 },
  addSheetHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  addSheetTitle: { fontSize: 22, fontWeight: "700", color: "#ffffff" },
  addSheetSub: { fontSize: 13, color: "rgba(255,255,255,0.45)", marginTop: 3 },
  addSheetX: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  addFieldRow: { flexDirection: "row", gap: 12 },
  addDateBtn: { flex: 1, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", padding: 14, gap: 6 },
  addDateBtnTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  addDateBtnValue: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
  addDateBtnPlaceholder: { fontSize: 13, color: "rgba(255,255,255,0.25)" },
  addFieldGroup: { gap: 10 },
  addLabel: { fontSize: 10, fontWeight: "700", color: "rgba(255,255,255,0.45)", letterSpacing: 1.2, marginBottom: 2 },
  addInputWrap: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 14, paddingVertical: 12 },
  addInput: { flex: 1, color: "#ffffff", fontSize: 14, padding: 0 },
  addSourceChip: {
    alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: 16, borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)",
    minWidth: 76
  },
  addSourceIconWrap: {
    width: 38, height: 38, borderRadius: 10,
    alignItems: "center", justifyContent: "center"
  },
  addSourceChipText: { fontSize: 12, color: "rgba(255,255,255,0.45)", fontWeight: "500", textAlign: "center" },
  // Confirmation modal
  confirmOverlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 20, backgroundColor: "rgba(0,0,0,0.45)" },
  confirmSheet: { width: "100%", backgroundColor: "#ffffff", borderRadius: 18, overflow: "hidden" },
  confirmHead: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f9fafa" },
  confirmHeadIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: "#059669", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  confirmTitle: { fontSize: 15, fontWeight: "700", color: "#111827", flex: 1 },
  confirmSub: { fontSize: 11, color: "#9ca3af", marginTop: 1 },
  confirmX: { width: 28, height: 28, borderRadius: 8, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  confirmGrid: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#f9fafa" },
  confirmCell: { flex: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 3 },
  confirmCellBorderLeft: { borderLeftWidth: 1, borderLeftColor: "#f9fafa" },
  confirmCellLabel: { fontSize: 9, fontWeight: "700", color: "#9ca3af", letterSpacing: 0.9, textTransform: "uppercase" },
  confirmCellValue: { fontSize: 14, fontWeight: "700", color: "#111827" },
  confirmQtyCard: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginVertical: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: "#f0fdf4", borderWidth: 1, borderColor: "#ddfbe8" },
  confirmQtyLabel: { fontSize: 9, fontWeight: "700", color: "#059669", letterSpacing: 0.9, textTransform: "uppercase" },
  confirmQtyValue: { fontSize: 20, fontWeight: "800", color: "#111827", marginTop: 2 },
  confirmQtyNote: { fontSize: 11, color: "#6b7280", textAlign: "right", lineHeight: 16, flex: 1 },
  confirmTosRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#f9fafa" },
  confirmTosText: { fontSize: 12, color: "#374151", flex: 1 },
  confirmTosLink: { fontSize: 12, color: "#059669", fontWeight: "600" },
  confirmTosSub: { fontSize: 10, color: "#9ca3af", marginTop: 1 },
  confirmToggle: { width: 40, height: 22, borderRadius: 11, backgroundColor: "#d1d5db", padding: 2, justifyContent: "center", flexShrink: 0 },
  confirmToggleOn: { backgroundColor: "#059669" },
  confirmToggleThumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#ffffff", shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 2, elevation: 2 },
  confirmToggleThumbOn: { alignSelf: "flex-end" },
  confirmWarnCard: { marginHorizontal: 12, marginBottom: 6, padding: 10, borderRadius: 10, backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", gap: 5 },
  confirmWarnTitle: { fontSize: 11, fontWeight: "700", color: "#92400e" },
  confirmWarnRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  confirmWarnDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#f59e0b", marginTop: 4, flexShrink: 0 },
  confirmWarnText: { fontSize: 11, color: "#78350f", flex: 1 },
  confirmWarnNote: { fontSize: 10, color: "#a16207", marginTop: 2 },
  confirmFooter: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#f9fafa" },
  confirmCancelBtn: { flex: 1, paddingVertical: 11, borderRadius: 50, borderWidth: 1.5, borderColor: "#d4dfe3", alignItems: "center" },
  confirmCancelText: { fontSize: 13, fontWeight: "600", color: "#6b7280" },
  confirmSubmitBtn: { flex: 2, paddingVertical: 11, borderRadius: 50, backgroundColor: "#059669", alignItems: "center" },
  confirmSubmitDisabled: { backgroundColor: "#6ee7b7" },
  confirmSubmitText: { fontSize: 13, fontWeight: "700", color: "#ffffff" },
  // Section headers
  addSection: { gap: 12 },
  addSectionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  addSectionIcon: { width: 26, height: 26, borderRadius: 7, backgroundColor: "rgba(52,211,153,0.12)", borderWidth: 1, borderColor: "rgba(52,211,153,0.2)", alignItems: "center", justifyContent: "center" },
  addSectionTitle: { fontSize: 11, fontWeight: "800", color: "rgba(255,255,255,0.7)", letterSpacing: 1.2 },
  // Dropdown fields
  addDropLabel: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  addRequired: { fontSize: 13, fontWeight: "700", color: "#f87171" },
  addDropBtn: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 14, paddingVertical: 14 },
  addDropValue: { flex: 1, fontSize: 14, fontWeight: "600", color: "#ffffff" },
  addDropPlaceholder: { flex: 1, fontSize: 14, color: "rgba(255,255,255,0.28)" },
  // Quantity stepper
  addQtyRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  addQtyBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.07)", alignItems: "center", justifyContent: "center" },
  addQtyBtnText: { fontSize: 22, fontWeight: "300", color: "#ffffff", lineHeight: 26 },
  addQtyDisplay: { flex: 1, height: 44, borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.06)", alignItems: "center", justifyContent: "center" },
  addQtyValue: { fontSize: 18, fontWeight: "700", color: "#ffffff" },
  // Mini picker sheet
  miniSheet: { backgroundColor: colors.white, borderTopLeftRadius: 12, borderTopRightRadius: 12, paddingBottom: 36, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  miniSheetHandle: { width: 32, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: "center", marginTop: 12, marginBottom: 4 },
  miniSheetTitle: { fontSize: 18, fontWeight: "700", color: colors.ink, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  miniSheetRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.05)" },
  miniSheetDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  miniSheetRowText: { flex: 1, fontSize: 14, color: colors.ink, fontWeight: "500" },
  miniSheetRowSub: { fontSize: 11, color: colors.mutedText },
  miniSheetCheck: { width: 8, height: 8, borderRadius: 4 },
  // Legacy (kept for reference)
  addRoomHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  addRoomRequired: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 50, backgroundColor: "rgba(239,68,68,0.15)", borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  addRoomRequiredText: { fontSize: 10, fontWeight: "700", color: "#f87171", letterSpacing: 0.3 },
  addRoomCard: { width: 88, alignItems: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.06)", backgroundColor: "rgba(255,255,255,0.05)" },
  addRoomCardIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  addRoomCardName: { fontSize: 12, fontWeight: "700", color: "rgba(255,255,255,0.55)", textAlign: "center" },
  addRoomCardBadge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 50, minWidth: 28, alignItems: "center" },
  addRoomCardBadgeText: { fontSize: 11, fontWeight: "700" },
  addError: { borderRadius: 10, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)", backgroundColor: "rgba(239,68,68,0.1)", padding: 12 },
  addErrorText: { color: "#fca5a5", fontSize: 13 },
  addSubmitBtn: { borderRadius: 50, backgroundColor: "#059669", paddingVertical: 16, alignItems: "center", justifyContent: "center" },
  addSubmitText: { fontSize: 15, fontWeight: "700", color: "#ffffff" },
});

const manageStyles = StyleSheet.create({
  blockCard: {
    flexDirection: "row", alignItems: "center", gap: spacing[3],
    backgroundColor: colors.white, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
    padding: spacing[4],
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1
  },
  blockIcon: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: "#fef3c7", alignItems: "center", justifyContent: "center"
  },
  blockDates: { color: colors.primaryDeep },
  deleteBtn: {
    width: 34, height: 34, borderRadius: radius.md,
    backgroundColor: "#fff1f2", borderWidth: 1, borderColor: "#fee6e9",
    alignItems: "center", justifyContent: "center"
  },
  sheetOverlay: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: {
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    backgroundColor: colors.white, padding: spacing[5], paddingBottom: spacing[8],
    gap: spacing[3]
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: colors.border, alignSelf: "center", marginBottom: spacing[2]
  },
  sheetTitle: { color: colors.primaryDeep },
  fieldGroup: { gap: spacing[1] },
  fieldLabel: { color: colors.softText, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
  input: {
    borderRadius: 8, borderWidth: 1, borderColor: colors.inputBorder,
    backgroundColor: colors.surface, paddingHorizontal: spacing[4],
    paddingVertical: spacing[3], fontSize: 14, color: colors.ink
  }
});

function LiveDot() {
  const COLORS = ["#f43f5e", "#3b82f6", "#22c55e"];
  const idx = useRef(0);
  const opacity = useRef(new Animated.Value(1)).current;
  const [color, setColor] = useState(COLORS[0]);

  useEffect(() => {
    let handle: ReturnType<typeof setTimeout>;
    const cycle = () => {
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true })
      ]).start(() => {
        idx.current = (idx.current + 1) % COLORS.length;
        setColor(COLORS[idx.current]);
        handle = setTimeout(cycle, 700);
      });
    };
    handle = setTimeout(cycle, 700);
    return () => clearTimeout(handle);
  }, []);

  return <Animated.View style={[styles.liveDot, { backgroundColor: color, opacity }]} />;
}

export function OwnerAvailabilityScreen() {
  const { token } = useAuth();
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [managingProperty, setManagingProperty] = useState<Property | null>(null);
  const [startWithBlock, setStartWithBlock] = useState(false);

  const ranges = useMemo(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const weekStart = startOfWeekMonday(now);
    const monthStart = startOfMonth(now);
    return {
      today: { startDate: todayStart.toISOString(), endDate: addDays(todayStart, 1).toISOString() },
      week:  { startDate: weekStart.toISOString(),  endDate: addDays(weekStart, 7).toISOString() },
      month: { startDate: monthStart.toISOString(), endDate: addMonths(monthStart, 1).toISOString() }
    };
  }, []);

  const [summaries, setSummaries] = useState<Record<number, Partial<Record<PeriodKey, AvailabilitySummary>>>>({});
  const [sumLoading, setSumLoading] = useState<Record<number, Partial<Record<PeriodKey, boolean>>>>({});

  const fetchProperties = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const items: Property[] = [];
      for (let page = 1; ; page++) {
        const data = await apiRequest<any>(`/api/owner/properties/mine?status=APPROVED&pageSize=100&page=${page}`, { token });
        if (!Array.isArray(data?.items)) throw new Error("The property list is unavailable.");
        items.push(...data.items.map((row: Property) => ({...row, roomsSpec: availabilityRoomOptions(row.roomsSpec)})));
        if (items.length >= Number(data.total) || !data.items.length) break;
        if (!Number.isFinite(Number(data.total))) throw new Error("The property list could not be loaded completely.");
      }
      setSummaries({}); setProperties(items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load properties.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { void fetchProperties(); }, [token]);

  useEffect(() => {
    if (!properties.length) return;
    let cancelled = false;
    const periods: PeriodKey[] = ["today"];

    const fetchOne = async (propertyId: number, period: PeriodKey) => {
      if (cancelled) return;
      setSumLoading((prev) => ({ ...prev, [propertyId]: { ...prev[propertyId], [period]: true } }));
      try {
        const r = await apiRequest<any>(
          `/api/owner/availability/summary?propertyId=${propertyId}&startDate=${ranges[period].startDate}&endDate=${ranges[period].endDate}`,
          { token }
        );
        if (cancelled) return;
        const s: AvailabilitySummary = r?.summary;
        if (s) setSummaries((prev) => ({ ...prev, [propertyId]: { ...prev[propertyId], [period]: s } }));
      } catch { /* show — in table */ }
      finally {
        if (!cancelled) setSumLoading((prev) => ({ ...prev, [propertyId]: { ...prev[propertyId], [period]: false } }));
      }
    };

    // Sequential per-property with a 250ms stagger to avoid bursting the rate limiter.
    // Within each property the 3 period calls run in series (not parallel).
    const runQueue = async () => {
      for (let i = 0; i < properties.length; i++) {
        if (cancelled) break;
        for (const period of periods) {
          if (cancelled) break;
          await fetchOne(properties[i].id, period);
        }
        if (i < properties.length - 1 && !cancelled) {
          await new Promise<void>((r) => setTimeout(r, 250));
        }
      }
    };
    void runQueue();
    return () => { cancelled = true; };
  }, [properties, token]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} size="large" />
        <AppText variant="bodySmall" tone="muted" style={{ marginTop: spacing[3] }}>
          Loading properties…
        </AppText>
      </View>
    );
  }

  if (error) {
    return (
      <StateView
        title="Could not load"
        message={error}
        actionLabel="Retry"
        onAction={() => fetchProperties()}
      />
    );
  }

  if (!properties.length) {
    return (
      <StateView
        title="No approved properties"
        message="You need at least one approved property to manage room availability."
      />
    );
  }

  if (managingProperty) return <OwnerAvailabilityManageScreen property={managingProperty} token={token} startWithBlock={startWithBlock} onBack={() => { setManagingProperty(null); void fetchProperties(true); }} />;
  return <View style={styles.root}>
    <ScrollView contentContainerStyle={{padding:16,paddingBottom:32,gap:16}}>
      <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><View><AppText variant="caption" tone="primary" style={{fontSize:10,letterSpacing:1.4}}>INVENTORY CONTROL</AppText><AppText variant="title" weight="bold" style={{fontSize:28}}>Availability</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh availability" onPress={()=>void fetchProperties(true)} style={{width:44,height:44,alignItems:"center",justifyContent:"center"}}>{refreshing?<ActivityIndicator color={colors.primary}/>:<RefreshCw size={20} color={colors.primary}/>}</Pressable></View>
      <View style={{backgroundColor:"#031f1b",borderRadius:10,padding:18,gap:10}}><CalendarOff size={25} color={colors.onHeroSoft}/><AppText variant="titleSm" weight="bold" tone="inverse">Every booking, one room inventory.</AppText><AppText variant="bodySmall" style={{color:colors.onHeroSoft,lineHeight:21}}>Record stays taken outside NoLSAF so occupied rooms cannot be booked again here.</AppText><AppText variant="caption" style={{color:colors.onHeroSoft}}>Choose a property below to manage dates and external blocks.</AppText></View>
      <View style={{flexDirection:"row",justifyContent:"space-between"}}><AppText variant="body" weight="bold">Your properties</AppText><AppText variant="caption" tone="muted">{properties.length} listings</AppText></View>
      {properties.map(property=>{const data=summaries[property.id]?.today;return <View key={property.id} style={{backgroundColor:colors.white,borderRadius:8,padding:16,gap:14}}>
        <View style={{flexDirection:"row",alignItems:"center",gap:10}}><Building2 size={22} color={colors.primary}/><View style={{flex:1,minWidth:0}}><AppText variant="body" weight="bold">{property.title}</AppText><AppText variant="caption" tone="muted">{[property.city,property.district,property.regionName].filter(Boolean).join(", ")}</AppText></View></View>
        <View style={{flexDirection:"row",gap:12,paddingVertical:12,borderTopWidth:StyleSheet.hairlineWidth,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border}}>{[{label:"NoLSAF",value:data?.totalBookedRooms},{label:"External / blocked",value:data?.totalBlockedRooms},{label:"Available",value:data?.totalAvailableRooms}].map(item=><View key={item.label} style={{flex:1,gap:4}}><AppText variant="caption" tone="muted" style={{fontSize:10}}>{item.label}</AppText><AppText variant="titleSm" weight="bold">{item.value ?? (sumLoading[property.id]?.today?"…":"—")}</AppText></View>)}</View>
        <AppText variant="caption" tone="muted">Today’s room inventory · Tanzania time</AppText>
        <View style={{flexDirection:"row",gap:8}}><Pressable accessibilityRole="button" onPress={()=>{setStartWithBlock(false);setManagingProperty(property);}} style={{flex:1,minHeight:44,alignItems:"center",justifyContent:"center",borderRadius:6,borderWidth:1,borderColor:colors.border}}><AppText variant="caption" weight="semiBold" tone="primary">Open calendar</AppText></Pressable><Pressable accessibilityRole="button" onPress={()=>{setStartWithBlock(true);setManagingProperty(property);}} style={{flex:1,minHeight:44,alignItems:"center",justifyContent:"center",borderRadius:6,backgroundColor:colors.primaryDeep}}><AppText variant="caption" weight="semiBold" tone="inverse">Add external stay</AppText></Pressable></View>
      </View>})}
      <AppText variant="caption" tone="muted" style={{lineHeight:19}}>External blocks update NoLSAF inventory. This form does not confirm changes on Airbnb, Booking.com or other platforms.</AppText>
    </ScrollView>
  </View>;
}

function DarkStatTile({ icon, label, value, valueColor }: { icon: React.ReactNode; label: string; value: string; valueColor?: string }) {
  return (
    <View style={styles.statTile}>
      <View style={styles.statTileRow}>
        {icon}
        <AppText variant="caption" weight="bold" style={styles.statTileLabel}>{label}</AppText>
      </View>
      <AppText variant="titleSm" weight="bold" style={[styles.statDefault, valueColor ? { color: valueColor } : null]}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing[3], paddingBottom: spacing[8], gap: spacing[3] },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },

  // Hero — light mode
  hero: {
    borderRadius: radius.xl,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[3],
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  heroIconWrap: {
    width: 44, height: 44, borderRadius: radius.xl,
    backgroundColor: colors.brand[50],
    borderWidth: 1, borderColor: colors.borderBrand,
    alignItems: "center", justifyContent: "center",
    flexShrink: 0
  },
  heroTitleBlock: { flex: 1, minWidth: 0, gap: 2 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveDotBadge: { position: "absolute", top: 5, right: 5 },
  heroEyebrow: { color: colors.softText, fontSize: 10, letterSpacing: 1.8 },
  heroTitle: { color: colors.primaryDeep },
  heroSub: { color: colors.softText, fontSize: 13 },
  refreshBtn: {
    width: 36, height: 36, borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
    alignItems: "center", justifyContent: "center"
  },
  heroDivider: { height: 1, backgroundColor: colors.border },
  heroStatRow: { flexDirection: "row", alignItems: "center" },
  heroStatItem: { flex: 1, gap: 3 },
  heroStatSep: { width: 1, height: 32, backgroundColor: colors.border, marginHorizontal: spacing[3] },
  heroStatLabel: { color: colors.softText, fontSize: 9, letterSpacing: 1.2 },
  heroStatValue: { color: colors.primaryDeep },
  syncPill: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  syncDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#10b981" },
  syncText: { color: "#059669", fontSize: 12 },

  refreshingRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2] },

  // Property card — dark
  propertyCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    backgroundColor: colors.primaryDeep,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6
  },

  // Banner
  cardBanner: {
    height: 160,
    justifyContent: "space-between",
    padding: spacing[4],
    gap: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.06)",
    overflow: "hidden"
  },
  cardBannerImage: {
    ...StyleSheet.absoluteFill
  },
  cardBannerFallback: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#023a35"
  },
  cardBannerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(2,10,26,0.55)"
  },
  cardBannerBadges: { flexDirection: "row", gap: spacing[2], zIndex: 1 },
  approvedBadge: {
    paddingHorizontal: spacing[2], paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: "rgba(52,211,153,0.15)",
    borderWidth: 1, borderColor: "rgba(52,211,153,0.3)"
  },
  approvedBadgeText: { color: "#34d399", fontSize: 9, letterSpacing: 0.8 },
  roomsBadge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: spacing[2], paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.06)"
  },
  roomsBadgeText: { color: "rgba(255,255,255,0.7)", fontSize: 9 },
  cardBannerBottom: { flexDirection: "row", alignItems: "center", gap: spacing[3], zIndex: 1 },
  cardBannerIcon: {
    width: 38, height: 38, borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.06)",
    alignItems: "center", justifyContent: "center", flexShrink: 0
  },
  cardLocation: { color: "rgba(255,255,255,0.45)", fontSize: 12 },

  // Stat row — dark
  statRow: {
    flexDirection: "row",
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.06)"
  },
  statSep: { width: 1, backgroundColor: "rgba(255,255,255,0.10)", marginHorizontal: spacing[3] },
  statTile: { flex: 1, gap: spacing[1] },
  statTileRow: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  statTileLabel: { color: "rgba(255,255,255,0.4)", fontSize: 9, letterSpacing: 1 },
  statDefault: { color: colors.white },

  // Table — dark
  table: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.06)"
  },
  tableHead: {
    flexDirection: "row", alignItems: "center",
    paddingVertical: spacing[2],
    borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)"
  },
  tableRow: { flexDirection: "row", alignItems: "center", paddingVertical: spacing[2] },
  tableRowBorder: { borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.06)" },
  tableCell: { flex: 1 },
  tableHeaderText: { color: "rgba(255,255,255,0.35)", fontSize: 10, letterSpacing: 0.8 },
  tableCellRight: { flex: 1, textAlign: "right" },
  tableLabelCell: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  tableRowDot: { width: 6, height: 6, borderRadius: 3 },
  tableRowLabel: { color: "rgba(255,255,255,0.6)", fontSize: 11 },
  tableGreen: { color: "#34d399" },
  tableAmber: { color: "#fbbf24" },

  // Card footer + Manage button
  cardFooter: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: spacing[4], paddingVertical: spacing[3]
  },
  cardFooterHint: { color: "rgba(255,255,255,0.3)", fontSize: 11 },
  manageBtn: {
    flexDirection: "row", alignItems: "center",
    gap: spacing[2],
    paddingHorizontal: spacing[4], paddingVertical: spacing[2],
    borderRadius: radius.xl,
    backgroundColor: "#059669"
  },
  manageBtnText: { color: colors.white, fontSize: 12 },

  pressed: { opacity: 0.75 }
});
