import { AppText } from "@nolsaf/native-ui";
import { ArrowLeft, Download, MapPin, Printer, RefreshCw, Share2 } from "lucide-react-native";
import { useEffect,useMemo,useRef,useState } from "react";
import { ActivityIndicator,Modal,Pressable,ScrollView,Share,StyleSheet,View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";
import { useAuth } from "../auth";
import { bookingStickerSvg,fetchBookingSticker,type BookingSticker } from "../bookingSticker";
import { printBookingSticker,saveBookingSticker,stickerPrintAvailable } from "../lib/bookingStickerFiles";
export function BookingStickerSheet({propertyId,onClose}:{propertyId:number;onClose:()=>void}){
  const {token}=useAuth();const [sticker,setSticker]=useState<BookingSticker|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0),[busy,setBusy]=useState(""),[notice,setNotice]=useState("");const running=useRef(false);
  useEffect(()=>{let active=true;setSticker(null);setError("");setLoading(true);setNotice("");if(!token){setError("Sign in to view your booking sticker.");setLoading(false);return;}
    void fetchBookingSticker(token,propertyId).then(value=>{if(active)setSticker(value);}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Could not load the sticker.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
  },[token,propertyId,attempt]);
  const svg=useMemo(()=>sticker?bookingStickerSvg(sticker):"",[sticker]);
  const canPrint=useMemo(stickerPrintAvailable,[]);
  async function run(action:"save"|"print"|"share"){
    if(!sticker||running.current)return;running.current=true;setBusy(action);setError("");setNotice("");
    try{if(action==="save"){if(await saveBookingSticker(sticker))setNotice("Sticker saved as a sharp SVG print file.");}else if(action==="print")await printBookingSticker(sticker);else await Share.share({message:`${sticker.title}\n${sticker.url}`,title:"NoLSAF booking link"});}
    catch(cause){setError(cause instanceof Error?cause.message:"Could not complete this action. Please try again.");}finally{running.current=false;setBusy("");}
  }
  return <Modal visible animationType="slide" onRequestClose={()=>{if(!busy)onClose();}}><SafeAreaView style={s.root}>
    <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Close booking sticker" onPress={onClose} disabled={!!busy} style={s.icon}><ArrowLeft size={21} color="#113F36"/></Pressable><View style={s.flex}><AppText variant="body" weight="bold">Booking sticker</AppText><AppText variant="caption" tone="muted">Your property’s booking QR</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh booking sticker" disabled={loading||!!busy} onPress={()=>setAttempt(n=>n+1)} style={s.icon}><RefreshCw size={18} color="#087264"/></Pressable></View>
    <ScrollView contentContainerStyle={s.content}>
      {loading?<View style={s.center}><ActivityIndicator color="#087264"/><AppText tone="muted">Preparing your sticker…</AppText></View>:null}
      {error?<View accessibilityRole="alert" style={s.error}><AppText variant="bodySmall" tone="danger">{error}</AppText>{!sticker?<Pressable accessibilityRole="button" accessibilityLabel="Retry booking sticker" onPress={()=>setAttempt(n=>n+1)}><AppText variant="bodySmall" tone="primary" weight="semiBold">Try again</AppText></Pressable>:null}</View>:null}
      {sticker?<><View style={s.identity}><AppText variant="titleSm" weight="bold">{sticker.title}</AppText>{sticker.place?<View style={s.row}><MapPin size={14} color="#60786E"/><AppText variant="caption" tone="muted">{sticker.place}</AppText></View>:null}</View><View style={s.preview}><View style={s.paper}><SvgXml xml={svg} width="100%" height="100%"/></View></View><View style={s.caption}><AppText variant="caption" weight="semiBold">Sticker preview</AppText><AppText variant="caption" tone="muted">95 mm · A6 print</AppText></View><View style={s.actions}>
        {canPrint?<Pressable accessibilityRole="button" accessibilityLabel="Print booking sticker" disabled={!!busy} onPress={()=>void run("print")} style={s.primary}><Printer size={18} color="#FFF"/><AppText variant="bodySmall" weight="semiBold" style={s.white}>{busy==="print"?"Opening print…":"Print sticker"}</AppText></Pressable>:null}
        <Pressable accessibilityRole="button" accessibilityLabel="Save booking sticker" disabled={!!busy} onPress={()=>void run("save")} style={canPrint?s.secondary:s.primary}><Download size={18} color={canPrint?"#087264":"#FFF"}/><AppText variant="bodySmall" weight="semiBold" style={{color:canPrint?"#087264":"#FFF"}}>{busy==="save"?"Saving…":"Save printable sticker"}</AppText></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Share property booking link" disabled={!!busy} onPress={()=>void run("share")} style={s.secondary}><Share2 size={17} color="#087264"/><AppText variant="bodySmall" tone="primary" weight="semiBold">Share booking link</AppText></Pressable>
      </View><AppText variant="caption" tone="muted" style={s.hint}>Place the sticker at reception or your entrance. Guests scan it to {sticker.rentalMode==="LONG_STAY"?"rent this home":"book this property"} through NoLSAF.</AppText>{notice?<AppText variant="caption" tone="primary" accessibilityLiveRegion="polite">{notice}</AppText>:null}</>:null}
    </ScrollView>
  </SafeAreaView></Modal>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:"#F7FAF8"},header:{flexDirection:"row",alignItems:"center",padding:8,gap:8,backgroundColor:"#FFF"},icon:{width:44,height:44,alignItems:"center",justifyContent:"center"},flex:{flex:1},content:{padding:14,paddingBottom:24,gap:12},center:{minHeight:280,alignItems:"center",justifyContent:"center",gap:14},identity:{gap:7},row:{flexDirection:"row",alignItems:"center",gap:5},preview:{padding:12,backgroundColor:"#E9F0EC",borderWidth:1,borderColor:"#D7E3DC",borderRadius:8,alignItems:"center"},paper:{width:"100%",maxWidth:280,aspectRatio:1,backgroundColor:"transparent",alignItems:"center",justifyContent:"center"},caption:{flexDirection:"row",justifyContent:"space-between",gap:8},actions:{gap:10,marginTop:3},primary:{backgroundColor:"#02665e",borderRadius:6,minHeight:46,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:9,padding:12},secondary:{backgroundColor:"#FFF",borderRadius:6,borderWidth:1,borderColor:"#BCD2C6",minHeight:44,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:9,padding:12},white:{color:"#FFF"},hint:{lineHeight:18},error:{padding:13,backgroundColor:"#FFF0EB",borderRadius:6,gap:9}});
