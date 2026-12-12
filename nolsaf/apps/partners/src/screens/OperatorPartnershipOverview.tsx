import { OperatorRatingGuide } from "./OperatorRatingGuide";
import { operatorLevelColors } from "../operatorLevels";
import { OperatorLevelGuide } from "./OperatorLevelGuide";
import { AppText } from "@nolsaf/native-ui";
import { Award, Check, Circle, Clock3, MessageSquare, Route, ShieldCheck, Star, Users } from "lucide-react-native";
import { View } from "react-native";
import type { OperatorProfile } from "../operatorHome";
import { packageText as text } from "../operatorPackageCatalog";
type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
const progressValue = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
const score = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
export function OperatorPartnershipOverview({ profile, onReload, embedded = false }: { profile: OperatorProfile; onReload?: () => void; embedded?: boolean }) {
  const metrics = record(profile.performanceMetrics), next = record(profile.levelProgress), progress = record(next.progress), requirements = record(next.requirements), met = record(next.met);
  const reviews = count(metrics.totalReviews), rating = reviews !== 0 ? score(metrics.overallRating) : null;
  const status = text(profile.status), level = text(profile.level);
  const start = typeof profile.employmentCommencedAt === "string" ? new Date(profile.employmentCommencedAt) : null;
  const since = start && Number.isFinite(start.getTime()) ? start.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : null;
  return <View style={{ borderWidth: 1, borderColor: "#DCE5DD", borderRadius: 8, backgroundColor: "#FFFFFF" , ...(embedded ? { borderWidth: 0, borderRadius: 0 } : {}) }}>
    <View collapsable={false} style={{ padding: 18, backgroundColor: "#FFFFFF", borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomWidth: 1, borderBottomColor: "#E8ECE3", gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}><AppText variant="caption" weight="semiBold" style={{ color: "#85957A", fontSize: 10, letterSpacing: 0.8 }}>YOUR PARTNERSHIP</AppText><View style={{ flexDirection: "row", gap: 5, alignItems: "center" }}>{status === "ACTIVE" ? <ShieldCheck size={13} color="#79965E" /> : null}<AppText variant="caption" style={{ color: "#80956B", fontSize: 10 }}>{status.replace(/_/g," ") || "Status unavailable"}</AppText></View></View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 13 }}><Award size={30} color={operatorLevelColors(level).ink} /><View style={{ flex: 1, gap: 4 }}><AppText variant="caption" style={{ color: "#91A180", fontSize: 10 }}>Current level</AppText><AppText weight="bold" style={{ color: operatorLevelColors(level).ink, fontSize: 25, lineHeight: 31 }}>{level || "—"}</AppText>{since ? <AppText variant="caption" style={{ color: "#91A180", fontSize: 10 }}>Partner since {since}</AppText> : null}</View><OperatorLevelGuide profile={profile} onReload={onReload} /></View>
    </View>
    <View style={{ padding: 16, gap: 20 }}>
      <View style={{ flexDirection: "row", gap: 10 }}><Metric label="Completed tours" value={count(profile.completedTrips)} icon={<Route size={17} color="#5A8050" />} /><Metric label="Guest rating" value={rating == null ? null : Number(rating.toFixed(1))} icon={<Star size={17} color="#9C8F4E" />} note={reviews === 0 ? "No reviews yet" : reviews != null ? `${reviews} ${reviews === 1 ? "review" : "reviews"}` : undefined} /></View>
      <OperatorRatingGuide />
      {text(next.level) ? <View style={{ gap: 14 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><View style={{ flex: 1, gap: 4 }}><AppText variant="caption" style={{ color: "#8C9A80", fontSize: 10 }}>NEXT MILESTONE</AppText><AppText weight="bold" style={{ color: "#355C3D", fontSize: 18 }}>{text(next.level)}</AppText></View>{progressValue(progress.overall) != null ? <AppText weight="bold" style={{ color: "#6F8B52", fontSize: 24 }}>{progressValue(progress.overall)}%</AppText> : null}</View>
        {([ ["tours","Completed tours",count(profile.completedTrips),count(requirements.tours)], ["reviews","Guest reviews",reviews,count(requirements.reviews)], ["rating","Guest rating",rating,score(requirements.rating)], ["revenue","Platform revenue",null,null] ] as const).map(([key,label,current,target]) => <View key={key} style={{ gap: 7 }}><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7 }}>{met[key] === true ? <Check size={13} color="#527E42" /> : <Circle size={10} color="#A6B49A" />}<AppText variant="caption" style={{ color: "#607453", flexShrink: 1 }}>{label}</AppText></View><AppText variant="caption" weight="semiBold" style={{ color: "#7B8B68" }}>{current != null && target != null ? `${current} / ${target}` : progressValue(progress[key]) != null ? `${progressValue(progress[key])}%` : "Unavailable"}</AppText></View>{progressValue(progress[key]) != null ? <View style={{ height: 4, backgroundColor: "#EBF0E5", borderRadius: 2 }}><View style={{ width: `${progressValue(progress[key])!}%`, height: 4, borderRadius: 2, backgroundColor: met[key] === true ? "#6A9455" : "#B5C496" }} /></View> : null}</View>)}
        <AppText variant="caption" style={{ color: "#8D9A81", fontSize: 10, lineHeight: 17 }}>Progress follows the current NoLSAF level criteria.</AppText>
      </View> : null}
      {reviews != null && reviews > 0 ? <View style={{ gap: 12 }}><AppText variant="bodySmall" weight="bold" style={{ color: "#355C3D" }}>Service quality</AppText>{([ ["punctualityRating","Punctuality",Clock3], ["customerCareRating","Guest care",Users], ["communicationRating","Communication",MessageSquare] ] as const).map(([key,label,Icon]) => score(metrics[key]) != null ? <View key={key} style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "#EDF1E9" }}><Icon size={15} color="#8A9E74" /><AppText variant="bodySmall" style={{ flex: 1, color: "#5A7150" }}>{label}</AppText><AppText variant="bodySmall" weight="bold" style={{ color: "#567443" }}>{Number(score(metrics[key])!.toFixed(1))}</AppText></View> : null)}</View> : null}
    </View>

  </View>;
}
function Metric({ label, value, icon, note }: { label: string; value: number | null; icon: React.ReactNode; note?: string }) { return <View style={{ flex: 1, gap: 9, padding: 13, backgroundColor: "#F3F5EF", borderRadius: 6 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>{icon}<AppText variant="caption" style={{ color: "#8B987E", flexShrink: 1 }}>{label}</AppText></View><AppText weight="bold" style={{ fontSize: 28, lineHeight: 34, color: "#3A603A" }}>{value ?? "—"}</AppText>{note ? <AppText variant="caption" style={{ color: "#9BA68F", fontSize: 10 }}>{note}</AppText> : null}</View>; }
