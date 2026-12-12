import { AppText, colors } from "@nolsaf/native-ui";
import { ChevronDown, CreditCard, UserRound } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { ExternalGuest } from "../externalAvailability";
export function ExternalBookingFields({value,onChange,disabled}:{value:ExternalGuest;onChange:(value:ExternalGuest)=>void;disabled:boolean}){
  const [showPayment,setShowPayment]=useState(false);
  const field=(key:Exclude<keyof ExternalGuest,"paidVia">,label:string,placeholder?:string)=><View key={key} style={s.field}><AppText variant="caption" weight="semiBold" tone="muted">{label}</AppText><TextInput accessibilityLabel={label} value={value[key]} onChangeText={text=>onChange({...value,[key]:text})} editable={!disabled} keyboardType={key==="guestPhone"?"phone-pad":["roomRate","amountPaid"].includes(key)?"decimal-pad":"default"} autoCapitalize={key==="currency"?"characters":"words"} placeholder={placeholder} placeholderTextColor={colors.softText} style={s.input}/></View>;
  return <View style={s.section}>
    <View style={s.heading}><UserRound size={17} color={colors.primary}/><AppText variant="body" weight="bold">Guest details</AppText></View>
    {field("guestName","Guest name *","Full name")}{field("nationality","Guest country *","Country of nationality")}{field("guestPhone","Phone number · optional","Include country code")}
    <View style={s.payment}>
      <Pressable accessibilityRole="button" accessibilityState={{expanded:showPayment}} onPress={()=>setShowPayment(v=>!v)} style={s.paymentHeader}><CreditCard size={17} color={colors.primary}/><View style={{flex:1}}><AppText variant="bodySmall" weight="semiBold">External payment</AppText><AppText variant="caption" tone="muted">Optional · separate from NoLSAF revenue</AppText></View><View style={{transform:[{rotate:showPayment?"180deg":"0deg"}]}}><ChevronDown size={17} color={colors.primary}/></View></Pressable>
      {showPayment?<View style={s.paymentFields}>{field("roomRate","Rate per room per night")}{field("currency","Currency","TZS, USD…")}{field("amountPaid","Amount paid")}
        <AppText variant="caption" tone="muted">Payment method</AppText><View style={s.choices}>{([{key:"",label:"Not recorded"},{key:"CASH",label:"Cash"},{key:"MOBILE",label:"Mobile money"}] as const).map(option=><Pressable key={option.key} accessibilityRole="button" accessibilityState={{selected:value.paidVia===option.key}} disabled={disabled} onPress={()=>onChange({...value,paidVia:option.key})} style={[s.choice,value.paidVia===option.key&&s.selected]}><AppText variant="caption" tone={value.paidVia===option.key?"primary":"muted"}>{option.label}</AppText></Pressable>)}</View>
      </View>:null}
    </View>
  </View>;
}
const s=StyleSheet.create({section:{gap:14},heading:{flexDirection:"row",alignItems:"center",gap:9},field:{gap:7},input:{minHeight:48,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,paddingHorizontal:12,fontSize:14,color:colors.ink,backgroundColor:colors.white},payment:{borderTopWidth:StyleSheet.hairlineWidth,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,marginTop:2},paymentHeader:{minHeight:68,flexDirection:"row",alignItems:"center",gap:10},paymentFields:{gap:14,paddingBottom:16},choices:{flexDirection:"row",flexWrap:"wrap",gap:7},choice:{minHeight:42,justifyContent:"center",paddingHorizontal:10,borderRadius:5,borderWidth:1,borderColor:colors.border},selected:{borderColor:colors.primary,backgroundColor:colors.brand[50]}});
