import { AppText, colors, spacing } from "@nolsaf/native-ui";
import { CalendarDays, CalendarRange, Clock, PawPrint, ShieldCheck, Sofa, Timer, Users, Wallet, type LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { monthlyLeaseDetails } from "./monthlyLeaseData";
import { MonthlyBills } from "./PropertyAmenities";
export function MonthlyLeaseDetails({terms,availability,inspection}:{terms:Record<string,any>;availability?:Record<string,any>|null;inspection?:Record<string,any>|null}) {
  const lease=monthlyLeaseDetails(terms,availability,inspection);
  const fields=[{label:"Minimum lease",value:lease.minimum,Icon:CalendarRange},{label:"Paid upfront",value:lease.upfront,Icon:Wallet},{label:"Security deposit",value:lease.deposit,Icon:ShieldCheck},{label:"Maximum lease",value:lease.maximum,Icon:Clock},{label:"Furnishing",value:lease.furnished,Icon:Sofa},{label:"Notice period",value:lease.notice,Icon:Timer},{label:"Occupants",value:lease.occupants,Icon:Users},{label:"Pets",value:lease.pets,Icon:PawPrint}];
  return <>
    <View style={styles.section}>
      <View style={styles.heading}><CalendarRange size={18} color={colors.primary}/><AppText variant="body" weight="bold">Monthly lease</AppText></View>
      <View style={styles.rent}><AppText variant="titleSm" weight="bold" tone="primary" style={styles.amount}>{lease.rent}</AppText>{lease.rent!=="Not recorded"?<AppText variant="caption" tone="muted">per month</AppText>:null}</View>
      <View style={styles.grid}>{fields.map(field=><LeaseField key={field.label} {...field}/>)}</View>
      <View style={styles.availability}><View style={styles.heading}><CalendarDays size={16} color={colors.primary}/><AppText variant="bodySmall" weight="semiBold">Move-in availability</AppText></View><AppText variant="bodySmall">{lease.availableFrom}</AppText>{lease.availability!=="Not recorded"?<AppText variant="caption" tone="muted">{lease.availability}</AppText>:null}{lease.inspection?<AppText variant="caption" tone="muted">Inspection: {lease.inspection}</AppText>:null}</View>
      {lease.discounts.length?<View style={styles.grid}>{lease.discounts.map(discount=><LeaseField key={discount.label} label={discount.label} value={discount.value} Icon={Wallet}/>)}</View>:null}
      <View style={styles.payments}><AppText variant="caption" tone="muted">Balance payment methods</AppText><AppText variant="bodySmall" weight="medium">{lease.payments}</AppText></View>
    </View>
    <MonthlyBills terms={terms}/>
  </>;
}
function LeaseField({label,value,Icon}:{label:string;value:string;Icon:LucideIcon}) { return <View style={styles.field}><View style={styles.fieldLabel}><Icon size={14} color={colors.softText}/><AppText variant="caption" tone="muted" style={styles.label}>{label}</AppText></View><AppText variant="bodySmall" weight="semiBold" style={styles.value}>{value}</AppText></View>; }
const styles=StyleSheet.create({
  section:{paddingVertical:spacing[4],gap:spacing[3],borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},heading:{flexDirection:"row",alignItems:"center",gap:spacing[2]},rent:{flexDirection:"row",alignItems:"baseline",flexWrap:"wrap",gap:spacing[2],paddingBottom:spacing[1]},amount:{fontSize:21,lineHeight:28},grid:{flexDirection:"row",flexWrap:"wrap",columnGap:"6%"},field:{width:"47%",paddingVertical:spacing[3],borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border,gap:spacing[1]},fieldLabel:{flexDirection:"row",alignItems:"center",gap:5},label:{flex:1},value:{paddingLeft:19,lineHeight:21},availability:{gap:spacing[1],paddingTop:spacing[2]},payments:{paddingTop:spacing[2],gap:spacing[1]}
});
