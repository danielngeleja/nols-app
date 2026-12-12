import { AppText } from "@nolsaf/native-ui";
import { Star } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { OperatorInfoButton } from "./OperatorInfoButton";

// Explanatory copy follows /api/agent/me and the completed-tour guest-review API.
// Account scores, review counts and level thresholds remain API-driven.
export function OperatorRatingGuide() {
  return <View style={s.reminder}>
    <View style={s.icon}><Star size={17} color="#AB873D" /></View>
    <View style={s.copy}><AppText style={s.title}>Ratings & guest reviews</AppText><AppText style={s.caption}>Guest care, punctuality and clear communication.</AppText></View>
    <OperatorInfoButton title="Build trust, one trip at a time" sections={[
      { title: "How NoLSAF calculates your rating", text: "Guest reviews score punctuality, guest care and communication from 1 to 5. NoLSAF averages the saved scores in each category, then gives the three category averages equal weight. The overall score is rounded to one decimal place. Without reviews, your rating stays unavailable; it is not a zero." },
      { title: "Who can leave a guest review", text: "The booking owner can review the operator after the trip reaches final Completed status. The tour-review API accepts one operator review per booking. A written comment adds context; it does not add a separate numerical weight." },
      { title: "Your delivery review is separate", text: "Your company’s delivery review averages service delivery, punctuality, attention to detail, communication and professionalism. It records your own assessment and does not raise your guest rating. Guest feedback on individual itinerary activities is also separate from the company rating." },
      { title: "What to focus on during the trip", text: "Be ready at the agreed pickup time. Explain the plan and any changes early. Listen to guest needs, provide attentive care and deliver the services that were booked. Safety and honest service records matter throughout; tick an activity only after delivering it." },
      { title: "Handle feedback professionally", text: "Invite honest feedback without asking for a particular score. Read comments for recurring problems, respond respectfully and use guest cases to address concerns. Completing a checklist or writing your own review does not create a guest review or guarantee a higher rating." },
      { title: "Ratings are one part of your level", text: "Partnership progression also considers completed tours, guest-review count and NoLSAF commission revenue. All current requirements must be met. Check the partnership level guide for the live targets and benefits for your account." },
    ]} />
  </View>;
}
const s = StyleSheet.create({
  reminder: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#F0F4E9", paddingLeft: 12, paddingRight: 4, paddingVertical: 8, borderRadius: 5 },
  icon: { width: 31, height: 34, alignItems: "center", justifyContent: "center", backgroundColor: "#F7F0DC", borderRadius: 5 },
  copy: { flex: 1, gap: 4 }, title: { fontSize: 12, lineHeight: 17, fontWeight: "600", color: "#4D6C43" }, caption: { fontSize: 10, lineHeight: 16, color: "#839476" },
});
