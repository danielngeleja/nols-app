import { Platform,StyleSheet,Text,View } from "react-native";
export function PartnerGreetingTitle({salutation,firstName}:{salutation:string;firstName:string}){
 const name=firstName.trim().toUpperCase();
 return <View accessible accessibilityRole="header" accessibilityLabel={`${salutation}${name?`, ${name}`:""}`} style={s.title}>
  <Text style={s.salutation}>{salutation}{name?",":""}</Text>
  {name?<Text style={s.name}>{name}</Text>:null}
 </View>;
}
const s=StyleSheet.create({title:{flexDirection:"row",flexWrap:"wrap",alignItems:"baseline",columnGap:6,rowGap:0,marginTop:18,width:"100%"},salutation:{fontFamily:"Inter_800ExtraBold",fontSize:22,lineHeight:29,color:"#FFFFFF",flexShrink:1},name:{fontFamily:Platform.OS==="ios"?"System":"sans-serif",fontStyle:"italic",fontWeight:"700",fontSize:22,lineHeight:29,color:"#FFFFFF",flexShrink:1}});
