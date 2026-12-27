import { AppButton, AppText, reportCrash } from "@nolsaf/native-ui";
import { AlertTriangle, CloudOff, RefreshCw } from "lucide-react-native";
import { Component, useEffect, useState, type ErrorInfo, type PropsWithChildren } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { connectionSnapshot, subscribeConnection } from "../../../packages/native-ui/src/lib/requestTransport";
export class PartnerErrorBoundary extends Component<PropsWithChildren, { failed: boolean; revision: number }> {
  state = { failed: false, revision: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.warn("[partners] Screen rendering failed; recovery is available."); reportCrash(error, { componentStack: info.componentStack }); }
  render() {
    if (this.state.failed) return <View style={s.failure}><AlertTriangle size={31} color="#9A693D" /><AppText variant="titleSm" weight="bold">Let’s reopen your workspace</AppText><AppText style={s.body}>This screen could not display. Your saved records are held by NoLSAF. Reopen it, then check any change that was being saved.</AppText><AppButton title="Reopen workspace" onPress={() => this.setState(previous => ({ failed: false, revision: previous.revision + 1 }))} /></View>;
    return <View key={this.state.revision} style={{ flex: 1 }}>{this.props.children}</View>;
  }
}
export function PartnerConnectionStatus() {
  const [state,setState] = useState(connectionSnapshot), [working,setWorking] = useState(false), [active,setActive] = useState(AppState.currentState === "active");
  useEffect(()=>subscribeConnection(setState),[]);
  useEffect(()=>{const sub=AppState.addEventListener("change",next=>setActive(next==="active"));return()=>sub.remove();},[]);
  useEffect(()=>{if(!state.pending){setWorking(false);return;}const timer=setTimeout(()=>setWorking(true),900);return()=>clearTimeout(timer);},[state.pending]);
  if(!active || !state.issue && !working)return null;
  return <View accessibilityLiveRegion="polite" style={[s.banner,state.issue&&s.issue]}>{state.issue?<CloudOff size={15} color="#906535" />:<ActivityIndicator size="small" color="#247663" />}<AppText style={s.bannerText}>{state.issue==="service"?"NoLSAF is temporarily unavailable. Your displayed records may be out of date.":state.issue==="connection"?"Connection interrupted. Check your connection, then refresh before retrying a save.":"Connecting to NoLSAF…"}</AppText>{state.issue?<RefreshCw size={13} color="#98794F" />:null}</View>;
}
const s=StyleSheet.create({failure:{flex:1,justifyContent:"center",padding:28,gap:19,backgroundColor:"#F6F9F5"},body:{fontSize:13,lineHeight:21,color:"#617568"},banner:{flexDirection:"row",alignItems:"center",gap:9,paddingHorizontal:14,paddingVertical:9,backgroundColor:"#EBF4EF",borderBottomWidth:1,borderBottomColor:"#D8E6DC"},issue:{backgroundColor:"#FCF4E7",borderBottomColor:"#EAD9BC"},bannerText:{flex:1,fontSize:10,lineHeight:16,color:"#5E725F"}});
