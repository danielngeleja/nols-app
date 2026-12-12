import { AppText } from "@nolsaf/native-ui";
import { BedDouble, BusFront, Check, Compass, MapPin, Minus, Mountain, Tent, Utensils } from "lucide-react-native";
import { View } from "react-native";
import { packageText as text, type PackageRecord } from "../operatorPackageCatalog";
const features = (value: unknown) => (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === "string" && !!v.trim()).map(v => v.trim());
export function OperatorTravelDetails({ item }: { item: PackageRecord }) {
  const details = [
    { key: "mode", label: "Travel mode", Icon: BusFront },
    { key: "accommodation", label: "Your stay", Icon: /camp|tent/i.test(text(item.accommodation)) ? Tent : BedDouble },
    { key: "mealPlan", label: "Meal plan", Icon: Utensils },
    { key: "difficulty", label: "Pace & difficulty", Icon: Mountain },
  ].filter(detail => !!text(item[detail.key]));
  const included = features(item.included), excluded = features(item.excluded);
  return <View style={{ gap: 20 }}>
    {details.length || text(item.meetingPoint) ? <View style={{ gap: 13 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Compass size={18} color="#356848" /><AppText weight="bold" style={{ fontSize: 18, color: "#183E2C" }}>Travel essentials</AppText></View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{details.map(({ key, label, Icon }) => <View key={key} style={{ flexBasis: "46%", flexGrow: 1, minWidth: 0, backgroundColor: "#ECF1E8", borderRadius: 6, padding: 13, gap: 11 }}><View style={{ flexDirection: "row", gap: 7, alignItems: "center" }}><Icon size={17} color="#46714D" /><AppText variant="caption" style={{ color: "#6F8269", flexShrink: 1, lineHeight: 17 }}>{label}</AppText></View><AppText variant="bodySmall" weight="semiBold" style={{ color: "#213F2D", lineHeight: 22 }}>{text(item[key])}</AppText></View>)}</View>
      {text(item.meetingPoint) ? <View style={{ flexDirection: "row", gap: 11, padding: 13, borderLeftWidth: 2, borderLeftColor: "#80A477", backgroundColor: "#F0F4ED" }}><MapPin size={19} color="#46714D" /><View style={{ flex: 1, gap: 5 }}><AppText variant="caption" style={{ color: "#6F8269" }}>Meeting point</AppText><AppText variant="bodySmall" weight="semiBold" style={{ lineHeight: 22 }}>{text(item.meetingPoint)}</AppText></View></View> : null}
    </View> : null}
    {included.length ? <FeatureGroup title="Included in your trip" items={included} included /> : null}
    {excluded.length ? <FeatureGroup title="Not included" items={excluded} included={false} /> : null}
  </View>;
}
function FeatureGroup({ title, items, included }: { title: string; items: string[]; included: boolean }) {
  const Icon = included ? Check : Minus;
  return <View style={{ borderWidth: 1, borderColor: included ? "#D9E4D5" : "#E6E0D6", borderRadius: 7, backgroundColor: "#FFFFFF" }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: included ? "#EAF2E5" : "#F3F0E9", borderTopLeftRadius: 7, borderTopRightRadius: 7 }}><View style={{ width: 25, height: 25, borderRadius: 5, backgroundColor: included ? "#D3E4C9" : "#E8E0D3", alignItems: "center", justifyContent: "center" }}><Icon size={15} color={included ? "#35673B" : "#8C775D"} /></View><AppText variant="bodySmall" weight="bold" style={{ flex: 1, color: included ? "#244A2D" : "#6D5D48" }}>{title}</AppText><AppText variant="caption" style={{ color: included ? "#70876A" : "#9A8C78" }}>{items.length}</AppText></View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 14, gap: 13 }}>{items.map((value,index) => <View key={`${index}:${value}`} style={{ flexBasis: "45%", flexGrow: 1, minWidth: 0, flexDirection: "row", gap: 8, alignItems: "flex-start" }}><Icon size={14} color={included ? "#6B965B" : "#A4947B"} style={{ marginTop: 3 }} /><AppText variant="bodySmall" style={{ flex: 1, lineHeight: 22, color: "#40573F" }}>{value}</AppText></View>)}</View>
  </View>;
}
