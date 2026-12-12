import { AppText, colors } from "@nolsaf/native-ui";
import { ArrowRight, BedDouble, CalendarDays, Trash2 } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { externalSourceLabel } from "./ExternalStayReview";
type Record = { guestName?: string | null; source?: string | null; startDate: string; endDate: string; bedsBlocked?: number | null; notes?: string | null; readOnly?: boolean };
export function ExternalStayRecord({record,roomLabel,busy,onRemove}:{record:Record;roomLabel:string;busy:boolean;onRemove:()=>void}) {
  const managed=record.readOnly||record.source==="NRMS";
  const date=(value:string)=>new Date(value).toLocaleDateString("en-GB",{timeZone:"Africa/Dar_es_Salaam",day:"numeric",month:"short",year:"2-digit"});
  const quantity=record.bedsBlocked;
  return <View style={s.row}>
    <View style={s.heading}><AppText variant="bodySmall" weight="bold" style={s.name}>{record.guestName||"External stay"}</AppText><View style={s.source}><AppText variant="caption" weight="semiBold" tone="primary" style={s.sourceText}>{record.source?externalSourceLabel(record.source):"External"}</AppText></View></View>
    <View style={s.dates}><CalendarDays size={14} color={colors.softText}/><AppText variant="caption" tone="muted">{date(record.startDate)}</AppText><ArrowRight size={12} color={colors.softText}/><AppText variant="caption" tone="muted">{date(record.endDate)}</AppText></View>
    <View style={s.room}><BedDouble size={15} color={colors.primary}/><AppText variant="bodySmall" style={s.roomName}>{roomLabel}</AppText></View>
    {record.notes?<AppText variant="caption" tone="muted">{record.notes}</AppText>:null}
    <View style={s.footer}><AppText variant="caption" tone="muted">{quantity==null?"Quantity not recorded":`${quantity} ${quantity===1?"room":"rooms"} blocked`}</AppText>{managed?<AppText variant="caption" tone="primary">Managed in NRMS</AppText>:<Pressable accessibilityRole="button" accessibilityLabel={`Remove external block for ${record.guestName||roomLabel}`} disabled={busy} onPress={onRemove} style={({pressed})=>[s.remove,pressed&&{opacity:0.6}]}><Trash2 size={14} color={colors.danger}/><AppText variant="caption" tone="danger">Remove</AppText></Pressable>}</View>
  </View>;
}
const s=StyleSheet.create({row:{paddingVertical:15,gap:10,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},heading:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8},name:{flex:1,minWidth:100,lineHeight:21},source:{paddingHorizontal:7,paddingVertical:4,borderRadius:4,backgroundColor:colors.brand[50]},sourceText:{fontSize:10},dates:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:6},room:{flexDirection:"row",alignItems:"center",gap:7},roomName:{flex:1,color:colors.mutedText},footer:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:3},remove:{flexDirection:"row",alignItems:"center",gap:6,minHeight:40,paddingHorizontal:5}});
