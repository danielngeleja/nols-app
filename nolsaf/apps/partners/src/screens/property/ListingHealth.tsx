import { AppText } from "@nolsaf/native-ui";
import { CalendarRange, Check, ChevronRight, Coins, FileText, Image, MapPin, Pencil, Sparkles } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { listingHealthSummary, type DetailProperty } from "../../ownerPropertyDetails";

const icons = { photos:Image, description:FileText, location:MapPin, pricing:Coins, lease:CalendarRange, amenities:Sparkles };
export function ListingHealth({property,onImprove}:{property:DetailProperty;onImprove:()=>void}) {
  const health=listingHealthSummary(property);
  const complete=health.score===100, accent=complete?"#087D64":"#A16B14";
  const circumference=2*Math.PI*32;
  return <View style={s.section}>
    <View style={s.heading}><View style={s.headingCopy}><AppText variant="body" weight="bold">Listing health</AppText><AppText variant="caption" tone="muted">How complete your listing is</AppText></View><View style={[s.status,{backgroundColor:complete?"#E4F3EB":"#FBF0DA"}]}><AppText variant="caption" weight="semiBold" style={{color:accent}}>{complete?"Complete":"Needs attention"}</AppText></View></View>
    <View style={s.summary}>
      <View style={s.ring} accessible accessibilityRole="progressbar" accessibilityLabel="Listing completeness" accessibilityValue={{min:0,max:100,now:health.score,text:`${health.complete} of ${health.total} listing checks complete`}}>
        <Svg width={80} height={80} viewBox="0 0 80 80"><Circle cx={40} cy={40} r={32} stroke="#DDE8E2" strokeWidth={6} fill="none"/><Circle cx={40} cy={40} r={32} stroke={accent} strokeWidth={6} fill="none" strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={circumference*(1-health.score/100)} strokeOpacity={health.score>0?1:0} rotation={-90} origin="40,40" strokeLinecap="round"/></Svg>
        <View pointerEvents="none" style={s.ringValue}><AppText weight="bold" style={{fontSize:21,lineHeight:26,color:accent}}>{health.score}%</AppText></View>
      </View>
      <View style={s.summaryCopy}><AppText variant="bodySmall" weight="bold">{health.complete} of {health.total} essentials complete</AppText><AppText variant="caption" tone="muted">{complete?"Your listing details cover the essentials.":`${health.total-health.complete} ${health.total-health.complete===1?"area needs":"areas need"} more detail.`}</AppText><View style={s.segments}>{health.checks.map(item=><View key={item.key} style={[s.segment,{backgroundColor:item.ready?"#16856A":"#DEDCCF"}]}/>)}</View></View>
    </View>
    <View style={s.grid}>{health.checks.map((item,index)=>{const Icon=icons[item.key];return <View key={item.key} style={[s.tile,health.total%2===1&&index===health.total-1&&s.fullTile]}>
      <View style={s.tileHead}><Icon size={17} color={item.ready?"#087D64":"#8E711F"}/><View accessibilityLabel={item.ready?"Complete":"Needs detail"} style={[s.check,{backgroundColor:item.ready?"#DDEFE5":"#F9EDCE"}]}>{item.ready?<Check size={11} strokeWidth={3} color="#087D64"/>:<AppText style={{fontSize:10,lineHeight:12,color:"#8E711F",fontWeight:"700"}}>!</AppText>}</View></View>
      <AppText variant="bodySmall" weight="semiBold">{item.label}</AppText><AppText variant="caption" tone="muted" style={s.tileDetail}>{item.detail}</AppText>
    </View>;})}</View>
    {!complete?<Pressable accessibilityRole="button" accessibilityLabel="Improve listing details" onPress={onImprove} style={s.improve}><Pencil size={15} color="#FFF"/><AppText variant="bodySmall" weight="semiBold" style={s.improveText}>Improve listing</AppText><ChevronRight size={16} color="#FFF"/></Pressable>:null}
    <AppText variant="caption" tone="muted" style={s.note}>{property.monthly?"This measures listing details, not inspection results. Home inspection is assessed separately for long stays.":"This measures listing details. Listing approval is tracked separately."}</AppText>
  </View>;
}
const s=StyleSheet.create({
 section:{paddingVertical:20,gap:14,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:"#DFE8E3"},heading:{flexDirection:"row",alignItems:"center",gap:10},headingCopy:{flex:1,gap:4},status:{paddingHorizontal:8,paddingVertical:5,borderRadius:5},summary:{flexDirection:"row",alignItems:"center",gap:14,backgroundColor:"#F1F6F3",padding:12,borderRadius:8},ring:{width:80,height:80},ringValue:{position:"absolute",top:0,right:0,bottom:0,left:0,alignItems:"center",justifyContent:"center"},summaryCopy:{flex:1,gap:7},segments:{flexDirection:"row",gap:4,marginTop:3},segment:{flex:1,height:5,borderRadius:2},grid:{flexDirection:"row",flexWrap:"wrap",gap:10},tile:{flexBasis:"47%",flexGrow:1,minWidth:0,padding:12,borderWidth:1,borderColor:"#DCE7E0",borderRadius:6,gap:6,backgroundColor:"#FFF"},fullTile:{flexBasis:"100%"},tileHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:3},check:{width:18,height:18,borderRadius:9,alignItems:"center",justifyContent:"center"},tileDetail:{lineHeight:17},improve:{flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:13,minHeight:44,borderRadius:6,backgroundColor:"#073F35"},improveText:{flex:1,color:"#FFF"},note:{lineHeight:17}
});
