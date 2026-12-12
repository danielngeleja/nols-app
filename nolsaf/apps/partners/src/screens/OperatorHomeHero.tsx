import { AppText } from "@nolsaf/native-ui";
import { ArrowUpRight, Award, Bell, Route, Star } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, AppState, Easing, Platform, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useReducedMotion } from "../lib/useReducedMotion";
import type { OperatorCounts } from "../operatorHome";
import { operatorLevelColors } from "../operatorLevels";
import { OperatorInfoButton } from "./OperatorInfoButton";

type Props = { date: string; salutation: string; firstName: string; counts?: OperatorCounts; rating?: number | null; reviews?: number; level?: string; unread: number | null; onNotifications: () => void; onTours: () => void };
export function OperatorHomeHero({ date, salutation, firstName, counts, rating, reviews, level, unread, onNotifications, onTours }: Props) {
  const reduced = useReducedMotion(), entrance = useRef(new Animated.Value(0)).current, drift = useRef(new Animated.Value(0)).current;
  const name = firstName.trim().toUpperCase(), palette = operatorLevelColors(level || "");
  const score = reviews !== 0 && typeof rating === "number" && Number.isFinite(rating) && rating > 0 ? rating.toFixed(1) : "—";
  useEffect(() => {
    if (reduced) { entrance.setValue(1); drift.setValue(0); return; }
    const reveal = Animated.timing(entrance, { toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false });
    const breathe = Animated.loop(Animated.sequence([
      Animated.timing(drift, { toValue: 1, duration: 6500, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(drift, { toValue: 0, duration: 6500, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]));
    reveal.start(); if (AppState.currentState === "active") breathe.start();
    const sub = AppState.addEventListener("change", state => { breathe.stop(); if (state === "active") { drift.setValue(0); breathe.reset(); breathe.start(); } });
    return () => { reveal.stop(); breathe.stop(); sub.remove(); };
  }, [reduced, entrance, drift]);
  return <Animated.View style={[s.hero, { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0,1], outputRange: [7,0] }) }] }]}>
    <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.artClip}>
      <Animated.View style={[s.art, { transform: [{ translateX: drift.interpolate({ inputRange: [0,1], outputRange: [0,7] }) }, { translateY: drift.interpolate({ inputRange: [0,1], outputRange: [0,-5] }) }] }]}>
        <Svg width={260} height={240} viewBox="0 0 260 240" fill="none"><Path d="M283 8C190-38 226 90 153 83S62 127 90 185s92 32 102 87M278 29C204-9 225 106 160 104s-62 36-47 76 82 36 78 86M278 53c-56-22-43 68-106 74s-45 43-31 63 64 22 64 67M287 76c-53-14-41 66-101 71s-25 42-4 54 45 12 46 50" stroke="#93BBA8" strokeWidth="1" opacity="0.18" /><Path d="M223-30c-94 23-63 83-118 91S54 117 9 128" stroke="#BC9A61" strokeWidth="1" opacity="0.25" /></Svg>
      </Animated.View>
    </View>
    <View style={s.top}><View style={s.dateRow}><View style={s.dateMark} /><AppText style={s.date}>{date}</AppText></View><Pressable accessibilityRole="button" accessibilityLabel={unread == null ? "Open notifications" : `Open notifications, ${unread} unread`} onPress={onNotifications} style={({pressed}) => [s.bell, pressed && s.pressed]}><Bell size={19} color="#DAE9E0" strokeWidth={1.7} />{unread != null && unread > 0 ? <View style={s.badge}><AppText style={s.badgeText}>{unread > 99 ? "99+" : unread}</AppText></View> : null}</Pressable></View>
    <View style={s.welcome} accessible accessibilityRole="header" accessibilityLabel={`${salutation}${name ? `, ${name}` : ""}`}><AppText style={s.salutation}>{salutation}{name ? "," : ""}</AppText>{name ? <AppText style={s.name}>{name}</AppText> : null}</View>
    <AppText style={s.subtitle}>Bookings, guest care & performance.</AppText>
    <View style={s.metrics}>
      <Pressable accessibilityRole="button" accessibilityLabel={counts ? `Open tours, ${counts.active + counts.awaiting} open bookings` : "Open tour bookings"} onPress={onTours} style={({pressed}) => [s.tours, pressed && s.pressed]}>
        <View style={s.metricHead}><Route size={15} color="#90CDB8" strokeWidth={1.6} /><AppText style={s.metricLabel}>Open tours</AppText><ArrowUpRight size={13} color="#719C8C" /></View>
        <AppText style={s.number}>{counts ? counts.active + counts.awaiting : "—"}</AppText>
        <AppText style={s.foot}>{counts ? `${counts.awaiting} awaiting · ${counts.active} on tour` : "Overview unavailable"}</AppText>
      </Pressable>
      <View style={s.divider} />
      <View style={s.rating}>
        <View style={s.metricHead}><Star size={14} color="#D9BA7D" strokeWidth={1.7} /><AppText style={[s.metricLabel,{color:"#CEBC91"}]}>Guest rating</AppText><View style={s.info}><OperatorInfoButton title="Your guest rating" iconColor="#99AD9A" sections={[
          { title: "From real guest reviews", text: "NoLSAF averages punctuality, guest care and communication scores, gives the three category averages equal weight and rounds the overall score to one decimal place. Without reviews, the score stays unavailable." },
          { title: "Build trust through delivery", text: "Be on time, communicate changes clearly and deliver the booked services with care. The booking owner can leave an honest review after final trip completion. Your company’s own delivery review stays separate from the guest rating." },
          { title: "Your partnership level", text: "The level shown here comes from your account. Open Account → Partnership & performance for current progress, requirements and benefits." },
        ]} /></View></View>
        <View style={s.scoreRow}><AppText style={s.score}>{score}</AppText>{score !== "—" ? <AppText style={s.outOf}>/ 5</AppText> : null}</View>
        <View style={s.ratingFoot}>{level ? <View style={[s.level,{borderColor:palette.border}]}><Award size={11} color={palette.tint} /><AppText style={[s.levelText,{color:palette.tint}]}>{level.replace(/_/g," ").toUpperCase()}</AppText></View> : null}<AppText style={s.reviewText}>{typeof reviews === "number" && Number.isSafeInteger(reviews) && reviews >= 0 ? `${reviews} ${reviews === 1 ? "review" : "reviews"}` : "Reviews unavailable"}</AppText></View>
      </View>
    </View>
  </Animated.View>;
}
const s = StyleSheet.create({
  hero:{backgroundColor:"#092D25",borderWidth:1,borderColor:"#244C3F",borderRadius:9,paddingHorizontal:17,paddingTop:12,paddingBottom:16,overflow:"hidden"},
  artClip:{position:"absolute",top:0,bottom:0,right:0,width:"68%",overflow:"hidden"},art:{position:"absolute",right:-70,top:-35,opacity:0.8},
  top:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:12},dateRow:{flex:1,flexDirection:"row",alignItems:"center",gap:7},dateMark:{width:16,height:2,backgroundColor:"#C4A66C"},date:{fontSize:10,lineHeight:16,color:"#A0B6A8",flexShrink:1},bell:{width:39,height:39,borderWidth:1,borderColor:"#355649",borderRadius:7,backgroundColor:"#173D31",alignItems:"center",justifyContent:"center"},badge:{position:"absolute",right:-5,top:-5,minWidth:18,height:18,paddingHorizontal:4,borderRadius:10,backgroundColor:"#F43157",alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"#092D25"},badgeText:{fontSize:9,lineHeight:12,fontWeight:"700",color:"#FFFFFF"},pressed:{opacity:0.72},
  welcome:{flexDirection:"row",flexWrap:"wrap",alignItems:"baseline",columnGap:6,rowGap:0,marginTop:11},salutation:{fontFamily:"Inter_700Bold",fontSize:23,lineHeight:31,color:"#F5F8EE"},name:{fontFamily:Platform.OS==="ios"?"System":"sans-serif",fontStyle:"italic",fontWeight:"700",fontSize:23,lineHeight:31,color:"#D9E4BB",flexShrink:1},subtitle:{fontSize:11,lineHeight:18,color:"#95AD9D",marginTop:4},
  metrics:{flexDirection:"row",alignItems:"stretch",marginTop:19,paddingTop:15,borderTopWidth:1,borderTopColor:"#355044"},tours:{flex:1,minWidth:0,paddingRight:12,gap:5},rating:{flex:1,minWidth:0,paddingLeft:15,gap:5},divider:{width:1,backgroundColor:"#355044",marginVertical:2},metricHead:{flexDirection:"row",alignItems:"center",gap:6,minHeight:22},metricLabel:{fontSize:10,lineHeight:15,color:"#9EC1B0",flex:1},info:{width:23,height:22,alignItems:"center",justifyContent:"center"},number:{fontFamily:"Inter_700Bold",fontSize:35,lineHeight:43,color:"#F5F8EF",fontVariant:["tabular-nums"]},scoreRow:{flexDirection:"row",alignItems:"baseline",gap:5},score:{fontFamily:"Inter_700Bold",fontSize:35,lineHeight:43,color:"#E7D4A3",fontVariant:["tabular-nums"]},outOf:{fontSize:11,color:"#91A58E"},foot:{fontSize:9,lineHeight:16,color:"#90AA97"},ratingFoot:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:6,minHeight:18},level:{flexDirection:"row",alignItems:"center",gap:3,borderWidth:StyleSheet.hairlineWidth,borderRadius:3,paddingHorizontal:5,paddingVertical:2},levelText:{fontSize:7,lineHeight:10,letterSpacing:0.5},reviewText:{fontSize:9,lineHeight:15,color:"#90AA97"},
});
