import { AppText } from "@nolsaf/native-ui";
import { BusFront, CarFront, ChevronDown, Clock3, CalendarRange, Route, Users } from "lucide-react-native";
import { useState } from "react";
import { View, Pressable } from "react-native";
import { packageText as text } from "../operatorPackageCatalog";
type RecordValue = Record<string, unknown>;
const count = (v: unknown): number | null => (typeof v === "number" || typeof v === "string" && /^\d+$/.test(v.trim())) && Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : null;
export function OperatorFleetOverview({ profile, embedded = false }: { embedded?: boolean; profile: RecordValue }) {
  const vehicles: RecordValue[] = Array.isArray(profile.vehicles) ? profile.vehicles.filter(v => v && typeof v === "object" && !Array.isArray(v)) : [];
  const quantities = vehicles.map(v => count(v.quantity));
  const totalVehicles = vehicles.length && quantities.every(n => n != null) ? quantities.reduce<number>((sum,n) => sum + n!,0) : null;
  const capacities = vehicles.map(v => { const quantity = count(v.quantity), seats = count(v.seatsPerVehicle); return quantity != null && seats != null ? quantity * seats : null; });
  const totalSeats = vehicles.length && capacities.every(n => n != null) ? capacities.reduce<number>((sum,n) => sum + n!,0) : null;
  const availability = typeof profile.hasVehicles === "boolean" ? profile.hasVehicles ? "Vehicles available" : "No vehicles declared" : text(profile.hasVehicles);
  return <View style={{ borderWidth: 1, borderColor: "#DBE5DE", borderRadius: 8, backgroundColor: "#FFFFFF" , ...(embedded ? { borderWidth: 0, borderRadius: 0 } : {}) }}>
    <View style={{ padding: 17, gap: 17 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}><View style={{ width: 43, height: 43, borderRadius: 7, backgroundColor: "#193C30", alignItems: "center", justifyContent: "center" }}><CarFront size={23} color="#CBDCB1" /></View><View style={{ flex: 1, gap: 3 }}><AppText variant="caption" weight="semiBold" style={{ color: "#7F9179", fontSize: 9, letterSpacing: 1.2 }}>OPERATING CAPACITY</AppText><AppText weight="bold" style={{ fontSize: 22, lineHeight: 28, color: "#203F2D" }}>Fleet & crew</AppText></View></View>
      <View style={{ flexDirection: "row", alignItems: "center", padding: 15, backgroundColor: "#EAF1E5", borderRadius: 6, gap: 15 }}><CapacityMetric icon={<Users size={17} color="#608156" />} label="Guides" value={count(profile.guidesAvailable)} /><View style={{ width: 1, alignSelf: "stretch", backgroundColor: "#CFDEC6" }} /><CapacityMetric icon={<Route size={17} color="#608156" />} label="Trips per day" value={count(profile.maxTripsPerDay)} /></View>
      {text(profile.minimumBookingNotice) ? <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}><Clock3 size={17} color="#698764" /><View style={{ flex: 1, gap: 4 }}><AppText variant="caption" style={{ color: "#82917A" }}>Booking notice</AppText><AppText variant="bodySmall" weight="semiBold" style={{ color: "#456441", lineHeight: 21 }}>{text(profile.minimumBookingNotice)}</AppText></View></View> : null}
    </View>
    <View style={{ padding: 15, gap: 13, borderTopWidth: 1, borderTopColor: "#E5ECE2" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><AppText variant="bodySmall" weight="bold" style={{ color: "#315638" }}>Vehicle inventory</AppText>{totalVehicles != null ? <AppText variant="caption" style={{ color: "#789070" }}>{totalVehicles} {totalVehicles === 1 ? "vehicle" : "vehicles"}{totalSeats != null ? ` · ${totalSeats} seats` : ""}</AppText> : null}</View>
      {availability ? <AppText variant="caption" style={{ color: "#7E8E76" }}>Reported availability · {availability}</AppText> : null}
      {vehicles.length ? vehicles.map((vehicle,i) => <Vehicle key={String(vehicle.id || `vehicle-${i}`)} vehicle={vehicle} />) : <AppText variant="bodySmall" tone="muted">No vehicle inventory added yet.</AppText>}
    </View>
    {text(profile.peakSeasonAvailability) || text(profile.blockedPeriods) || text(profile.capacityNotes) ? <View style={{ padding: 15, gap: 13, backgroundColor: "#F4F5F0", borderBottomLeftRadius: 8, borderBottomRightRadius: 8 }}><View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><CalendarRange size={17} color="#819068" /><AppText variant="bodySmall" weight="bold" style={{ color: "#53643D" }}>Availability & planning</AppText></View>{text(profile.peakSeasonAvailability) ? <Planning label="Peak season" value={text(profile.peakSeasonAvailability)} /> : null}{text(profile.blockedPeriods) ? <Planning label="Unavailable periods" value={text(profile.blockedPeriods)} /> : null}{text(profile.capacityNotes) ? <Planning label="Capacity notes" value={text(profile.capacityNotes)} /> : null}</View> : null}
  </View>;
}
function CapacityMetric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | null }) { return <View style={{ flex: 1, gap: 8 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>{icon}<AppText variant="caption" style={{ color: "#718467", flexShrink: 1 }}>{label}</AppText></View><AppText weight="bold" style={{ fontSize: 29, lineHeight: 35, color: "#254B31" }}>{value ?? "—"}</AppText></View>; }
function Vehicle({ vehicle }: { vehicle: RecordValue }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = /bus|coach/i.test(text(vehicle.type)) ? BusFront : CarFront;
  const details = ([ ["registrationNumber","Registration"], ["ownedBy","Ownership"], ["serviceMode","Service mode"], ["notes","Notes"] ] as const).filter(([key]) => !!text(vehicle[key]));
  return <View style={{ borderWidth: 1, borderColor: "#DFE8DC", borderRadius: 7 }}>
    <View style={{ padding: 14, gap: 14 }}><View style={{ flexDirection: "row", gap: 11, alignItems: "center" }}><View style={{ width: 43, height: 43, borderRadius: 6, backgroundColor: "#EAF1E3", alignItems: "center", justifyContent: "center" }}><Icon size={23} color="#5F8050" /></View><AppText weight="bold" style={{ flex: 1, fontSize: 17, lineHeight: 23, color: "#315036" }}>{text(vehicle.type) || "Vehicle record"}</AppText></View>
      <View style={{ flexDirection: "row", gap: 18, paddingLeft: 1 }}><View style={{ flex: 1, gap: 4 }}><AppText variant="caption" style={{ color: "#819176" }}>Quantity</AppText><AppText variant="bodySmall" weight="bold" style={{ color: "#48683C" }}>{count(vehicle.quantity) ?? "—"}</AppText></View><View style={{ flex: 1, gap: 4 }}><AppText variant="caption" style={{ color: "#819176" }}>Seats per vehicle</AppText><AppText variant="bodySmall" weight="bold" style={{ color: "#48683C" }}>{count(vehicle.seatsPerVehicle) ?? "—"}</AppText></View></View>
    </View>
    {details.length ? <><Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(v => !v)} style={{ paddingHorizontal: 14, paddingVertical: 11, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: "#ECF0E7" }}><AppText variant="caption" weight="semiBold" style={{ color: "#6D875C" }}>{expanded ? "Hide vehicle details" : "Vehicle details"}</AppText><ChevronDown size={15} color="#6D875C" style={{ transform: [{ rotate: expanded ? "180deg" : "0deg" }] }} /></Pressable>{expanded ? <View style={{ padding: 14, gap: 13, backgroundColor: "#F6F8F2", borderBottomLeftRadius: 7, borderBottomRightRadius: 7 }}>{details.map(([key,label]) => <Planning key={key} label={label} value={text(vehicle[key])} />)}</View> : null}</> : null}
  </View>;
}
function Planning({ label, value }: { label: string; value: string }) { return <View style={{ gap: 4 }}><AppText variant="caption" style={{ color: "#879078" }}>{label}</AppText><AppText variant="bodySmall" style={{ color: "#536647", lineHeight: 22 }}>{value}</AppText></View>; }
