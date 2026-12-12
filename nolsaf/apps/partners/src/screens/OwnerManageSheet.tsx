import { AppButton, AppInput, AppText, colors, getErrorMessage, radius, spacing } from "@nolsaf/native-ui";
import { ArrowLeft, CalendarRange, Moon, Bath, BedDouble, Building2, Clock, CalendarDays, Check, CheckCircle2, ChevronRight, ExternalLink, Image as ImageIcon, MapPin, PenLine, RefreshCw, Share2, ShieldCheck, Star, Users, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, AppState, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../auth";
import { env } from "../lib/env";
import { detailRoomCapacity, fetchPropertyWorkspace, plainPropertyText, roomPriceChange, savePropertyRoomPrice, type DetailRoom, type PropertyWorkspace } from "../ownerPropertyDetails";
import { buildPropertyFeatures } from "./property/propertyFeatures";
import { OwnerLongStaysScreen } from "./OwnerLongStaysScreen";
import { BookingStickerSheet } from "./BookingStickerSheet";
import { HouseRulesSection } from "./property/HouseRulesSection";
import { PropertyWizardScreen } from "./property/PropertyWizardScreen";
import { ListingHealth } from "./property/ListingHealth";
import { MonthlyLeaseDetails as MonthlyTerms } from "./property/MonthlyLeaseSection";
import { PropertyAmenities, MonthlyBills } from "./property/PropertyAmenities";
import { PhotoTour } from "../../../mobile/src/components/PhotoTour";
import { buildOwnerPhotoTour } from "./property/ownerPhotoTour";
import { STATUS_META } from "./property/data";
import { propertyListingWebUrl } from "./property/propertyWeb";
import { propertyTypeLabel } from "./property/propertyContract";
import { floorName } from "./property/floorUses";
import type { ListProperty } from "./property/types";

type Props = { property: ListProperty | null; propertyId?: number; visible: boolean; onClose: () => void; onEdit: (id: number) => void };
type Tab = "overview" | "rooms" | "reviews" | "activity";
const money = (value: unknown, currency = "TZS") => value == null || value === "" || !Number.isFinite(Number(value)) ? "Not recorded" : `${currency === "TZS" ? "TSh" : currency} ${Number(value).toLocaleString("en-GB", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
const when = (value: unknown) => !value || !Number.isFinite(Date.parse(String(value))) ? "Not recorded" : new Date(String(value)).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric" });
const human = (value: unknown) => plainPropertyText(value).replaceAll("_", " ").toLowerCase().replace(/^./, c => c.toUpperCase());

export function OwnerManageSheet({ property, propertyId, visible, onClose, onEdit }: Props) {
  const { token } = useAuth(); const { width } = useWindowDimensions();
  const targetId = propertyId ?? property?.id;
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesSaved, setRulesSaved] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [longStaysOpen,setLongStaysOpen] = useState(false);
  const [workspace, setWorkspace] = useState<PropertyWorkspace | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [tab, setTab] = useState<Tab>("overview");
  const [galleryStartInViewer, setGalleryStartInViewer] = useState(false); const [photoIndex, setPhotoIndex] = useState(0); const [gallery, setGallery] = useState<number | null>(null); const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [editRoom, setEditRoom] = useState<DetailRoom | null>(null); const [price, setPrice] = useState(""); const [discount, setDiscount] = useState(""); const [reason, setReason] = useState(""); const [priceError, setPriceError] = useState(""); const [saving, setSaving] = useState(false);
  const requestVersion = useRef(0); const priceBusy = useRef(false); const scroll = useRef<ScrollView>(null); const heroPhotos = useRef<FlatList<string>>(null);
  const load = useCallback(async () => {
    if (!token || !targetId) return; const version = ++requestVersion.current; setLoading(true); setError("");
    try { const result = await fetchPropertyWorkspace(token, targetId); if (version === requestVersion.current) setWorkspace(result); }
    catch (failure) { if (version === requestVersion.current) setError(getErrorMessage(failure, "Could not load this property.")); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [token, targetId]);
  useEffect(() => {
    if (!visible || !targetId) return; setStickerOpen(false); setLongStaysOpen(false); setRulesSaved(false); setWorkspace(null); setTab("overview"); setPhotoIndex(0); setGallery(null); setEditRoom(null); setExpanded({}); void load();
    return () => { requestVersion.current++; };
  }, [visible, targetId, load]);
  useEffect(() => {
    if(!visible || !targetId)return;
    const subscription=AppState.addEventListener("change",state=>{if(state==="active")void load();});
    return()=>subscription.remove();
  },[visible,targetId,load]);
  if (!targetId) return null;
  const p = workspace?.property.id === targetId ? workspace.property : undefined; const monthly = p?.monthly || false; const currency = p?.currency || property?.currency || "TZS"; const status = p?.status || property?.status;
  const meta = STATUS_META[status ?? ""] || STATUS_META.DRAFT;
  const web = (path: string) => new URL(path, propertyListingWebUrl({ ...env, platform: Platform.OS })).toString();
  const publicKey = p?.raw.nrmsBookingKey || property?.nrmsBookingKey;
  const publicSlug = p?.raw.slug || property?.slug || (publicKey ? `${String(p?.title || property?.title).toLowerCase().trim().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${publicKey}` : null);
  const publicUrl = status === "APPROVED" && publicSlug ? web(`/public/properties/${encodeURIComponent(publicSlug)}`) : null;
  const ownerPath = `/owner/properties/${targetId}`;
  async function openWeb(path = `/owner/properties/add?id=${targetId!}`) { try { await Linking.openURL(web(path)); } catch { Alert.alert("Could not open the website", "Please try again. Sign in on web with the same owner account."); } }
  const photoTour = p ? buildOwnerPhotoTour(p.photos,p.rooms,p.draft.photoAreas) : {images:[],sections:[]};
  function showPhotos(photos: string[], index: number, startInViewer = false) {
    const selected=photoTour.images.indexOf(photos[index]); if(selected<0)return;
    setGalleryStartInViewer(startInViewer); setGallery(selected);
  }
  function closePhotoTour(index: number) {
    const heroIndex=p?.photos.indexOf(photoTour.images[index])??-1;
    if(heroIndex>=0){setPhotoIndex(heroIndex);heroPhotos.current?.scrollToIndex({index:heroIndex,animated:false});}
    setGallery(null);
  }
  function editListing() { requestEdit(() => onEdit(targetId!)); }
  function editHouseRules() { requestEdit(() => setRulesOpen(true)); }
  function requestEdit(edit: () => void) {
    if (status === "APPROVED") Alert.alert("Edit this live listing?", monthly ? "Saving this home’s details or monthly terms moves it to draft. Submit it for review before tenants can see the changes." : "Saving listing details moves it to draft. Submit it for review before guests can see the changes. To change a nightly rate while keeping it live, use Edit rate in Rooms & rates.", [{ text: "Cancel", style: "cancel" }, { text: "Edit listing", onPress: edit }]);
    else edit();
  }
  function startPriceEdit(room: DetailRoom) { setEditRoom(room); setPrice(room.pricePerNight); setDiscount(room.discountPercent == null ? "" : String(room.discountPercent)); setReason(""); setPriceError(""); }
  async function savePrice() {
    if (!token || !editRoom || priceBusy.current) return; priceBusy.current = true; setSaving(true); setPriceError("");
    try { await savePropertyRoomPrice(token, targetId!, editRoom, price, discount, reason); setEditRoom(null); await load(); }
    catch (failure) { setPriceError(getErrorMessage(failure, "The rate could not be saved.")); }
    finally { priceBusy.current = false; setSaving(false); }
  }
  let change: ReturnType<typeof roomPriceChange> | null = null; if (editRoom) { try { change = roomPriceChange(editRoom, price, discount); } catch { /* Form validation is shown on save. */ } }
  const tabs: { key: Tab; label: string }[] = [{ key: "overview", label: "Overview" }, { key: "rooms", label: monthly ? "Home & lease" : "Rooms & rates" }, { key: "reviews", label: "Reviews" }, { key: "activity", label: "Activity" }];
  const reviews = workspace?.reviews; const totals = p?.totals;
  const nightlyRates = p?.rooms.map(r => Number(r.pricePerNight)).filter(n => Number.isFinite(n) && n > 0) || [];
  const startingRate = monthly ? Number(p?.monthlyTerms.monthlyRent) : nightlyRates.length ? Math.min(...nightlyRates) : Number(p?.raw.basePrice);

  return <>
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        {longStaysOpen ? <Modal visible animationType="slide" onRequestClose={()=>setLongStaysOpen(false)}><SafeAreaView style={styles.root}><OwnerLongStaysScreen initialSearch={p?.title} onBack={()=>setLongStaysOpen(false)}/></SafeAreaView></Modal> : null}
        {stickerOpen ? <BookingStickerSheet propertyId={targetId} onClose={()=>setStickerOpen(false)}/> : null}
        {rulesOpen ? <PropertyWizardScreen visible propertyId={targetId} initialSection="rules" onSuccess={()=>setRulesSaved(true)} onClose={() => { setRulesOpen(false); void load(); }} /> : null}
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close property overview" style={styles.iconButton} onPress={onClose}><ArrowLeft size={21} color={colors.ink} /></Pressable>
          <View style={styles.flex}><AppText variant="bodySmall" weight="semiBold">Property workspace</AppText><AppText variant="caption" tone="muted">Your listing, at a glance</AppText></View>
          {publicUrl ? <Pressable accessibilityRole="button" accessibilityLabel="Share public listing" style={styles.iconButton} onPress={() => void Share.share({ message: `${p?.title || property?.title}\n${publicUrl}` }).catch(() => Alert.alert("Could not share", "Please try again."))}><Share2 size={18} color={colors.primary} /></Pressable> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh property details" disabled={loading} style={styles.iconButton} onPress={() => void load()}>{loading ? <ActivityIndicator color={colors.primary} /> : <RefreshCw size={18} color={colors.primary} />}</Pressable>
        </View>
        {!p ? <View style={styles.center}>{loading ? <><ActivityIndicator color={colors.primary} /><AppText tone="muted">Loading your property...</AppText></> : <><AppText tone="muted">{error || "This property could not be loaded."}</AppText><AppButton title="Try again" onPress={() => void load()} /><AppButton title="Open on web" variant="ghost" onPress={() => void openWeb()} /></>}</View> : <ScrollView ref={scroll} stickyHeaderIndices={[4]} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <View style={styles.hero}>
            {p.photos.length ? <FlatList ref={heroPhotos} horizontal pagingEnabled data={p.photos} showsHorizontalScrollIndicator={false} keyExtractor={(url, i) => `${url}-${i}`} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} onMomentumScrollEnd={event => setPhotoIndex(Math.round(event.nativeEvent.contentOffset.x / width))} renderItem={({ item, index }) => <Pressable accessibilityRole="button" accessibilityLabel={`View property photo ${index + 1}`} onPress={() => showPhotos(p.photos, index)}><Image source={{ uri: item }} style={{ width, height: 220 }} resizeMode="cover" /></Pressable>} /> : <View style={styles.noPhoto}><Building2 size={38} color={colors.softText} /><AppText variant="caption" tone="muted">No photos added yet</AppText></View>}
            {status !== "APPROVED" ? <View style={[styles.status, { backgroundColor: meta.bg }]}><Clock size={13} color={meta.color} /><AppText variant="caption" weight="semiBold" style={{ color: meta.color }}>{meta.label}</AppText></View> : null}
            {photoTour.images.length ? <Pressable accessibilityRole="button" accessibilityLabel="Open photo tour" onPress={() => showPhotos(p.photos.length ? p.photos : photoTour.images, p.photos.length ? photoIndex : 0)} style={styles.photoCount}><ImageIcon size={14} color={colors.white} /><AppText variant="caption" tone="inverse">Photo tour · {photoTour.images.length}</AppText></Pressable> : null}
          </View>
          <View style={styles.identity}>
            <View style={styles.stayIdentity}><View style={styles.stayBadge}>{monthly ? <CalendarRange size={15} color={colors.primary} /> : <Moon size={15} color={colors.primary} />}<AppText variant="caption" tone="primary" weight="semiBold">{monthly ? "Long stay" : "Nightly stay"}</AppText></View><AppText variant="caption" tone="muted" style={styles.flex}>{p.draft.type === "OTHER" ? p.draft.otherType : propertyTypeLabel(p.draft.type)}</AppText></View>
            <AppText variant="caption" tone="muted">{monthly ? `Entire home${Number(p.monthlyTerms.minTermMonths) > 0 ? ` · ${p.monthlyTerms.minTermMonths} month minimum` : ""}` : p.draft.bookingMode === "UNITS" ? "Self contained units, booked separately" : p.draft.bookingMode === "ENTIRE_UNIT" ? "Entire place, booked per night" : "Individual rooms, booked per night"}</AppText>
            <AppText variant="titleSm" weight="bold" style={styles.title}>{p.title}</AppText>
            <View style={styles.inline}><MapPin size={14} color={colors.softText} /><AppText variant="caption" tone="muted" style={styles.flex}>{[p.draft.city, p.draft.district, p.draft.regionName].filter((v, i, a) => v && a.indexOf(v) === i).join(", ") || "Location not recorded"}</AppText></View>
            <View style={styles.inline}><Star size={14} color={colors.warning} /><AppText variant="caption" tone="muted">{reviews ? reviews.totalReviews ? `${reviews.averageRating?.toFixed(1) || "—"} (${reviews.totalReviews} reviews)` : "No reviews yet" : "Reviews unavailable"}{!monthly && (p.bookings ?? property?._count?.bookings) != null ? ` · ${p.bookings ?? property?._count?.bookings} bookings` : ""}</AppText></View>
            {startingRate > 0 ? <View style={styles.rateLine}><AppText variant="body" weight="bold" tone="primary" style={styles.flex}>{!monthly && p.rooms.length > 1 ? "From " : ""}{money(startingRate, currency)}<AppText variant="caption" tone="muted"> / {monthly ? "month" : "night"}</AppText></AppText><Pressable accessibilityRole="button" accessibilityLabel={monthly ? "View monthly lease" : "View room rates"} style={styles.rateEdit} onPress={() => setTab("rooms")}><AppText variant="caption" tone="primary" weight="semiBold">{monthly ? "Lease terms" : "See rates"}</AppText><ChevronRight size={15} color={colors.primary} /></Pressable></View> : null}
          </View>
          <View style={styles.facts}>
            <Fact icon={<Building2 size={14} color={colors.primary} />} value={String(monthly ? p.bedrooms : totals?.units || 0)} label={monthly ? "Bedrooms" : p.draft.bookingMode === "ROOM" ? "Rooms" : "Units"} />
            <Fact icon={<Users size={14} color={colors.primary} />} value={String(monthly ? Number(p.monthlyTerms.residencyRules?.maxOccupants) || p.guests : p.guests)} label={monthly ? "Occupants" : "Guests"} />
            <Fact icon={<Bath size={14} color={colors.primary} />} value={p.bathrooms == null ? "—" : String(p.bathrooms)} label="Bathrooms" />
          </View>
          <View style={styles.quickActions}>
            <Pressable accessibilityRole="button" accessibilityLabel={monthly ? "Manage long stays" : "Availability"} hitSlop={4} style={styles.compactAction} onPress={() => monthly ? setLongStaysOpen(true) : void openWeb(`${ownerPath}/availability`)}><CalendarDays size={14} color={colors.primary}/><AppText variant="caption" weight="semiBold" tone="primary" numberOfLines={1}>{monthly ? "Long stays" : "Availability"}</AppText></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={publicUrl ? "Guest view" : "Web workspace"} hitSlop={4} style={[styles.compactAction,styles.compactSecondary]} onPress={() => void openWeb(publicUrl || undefined)}><ExternalLink size={14} color={colors.primary}/><AppText variant="caption" weight="semiBold" tone="primary" numberOfLines={1}>{publicUrl ? "Guest view" : "Web workspace"}</AppText></Pressable>
          </View>
          <View style={styles.tabs}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabContent}>{tabs.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item.key === tab }} onPress={() => setTab(item.key)} style={[styles.tab, item.key === tab && styles.activeTab]}><AppText variant="caption" weight="semiBold" tone={item.key === tab ? "primary" : "muted"}>{item.label}</AppText></Pressable>)}</ScrollView></View>
          <View style={styles.content}>
            {error ? <View style={styles.notice}><AppText variant="caption" tone="danger">{error} Use the refresh button above to try again.</AppText></View> : null}
            {tab === "overview" ? <>
              <Block title={monthly ? "About this home" : "About this property"}><AppText variant="bodySmall" tone={p.description ? "default" : "muted"} style={{textAlign:"justify",lineHeight:21,width:"100%"}}>{p.description || "Add a description to help guests understand what makes this property special."}</AppText></Block>
              <PropertyAmenities features={p.features} monthly={monthly} />
              {monthly ? <MonthlyBills terms={p.monthlyTerms} /> : null}
              <HouseRulesSection property={p} onEdit={editHouseRules} saved={rulesSaved}/>
              <Block title="Location"><AppText variant="bodySmall">{p.address || "Address not recorded"}</AppText>{p.hasPin ? <><AppText variant="caption" tone="muted">{p.latitude!.toFixed(5)}, {p.longitude!.toFixed(5)}</AppText><Action label="Open map" detail="View the exact property location" onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`).catch(() => Alert.alert("Could not open the map", "Please try again."))} /></> : <Empty text="The exact location pin has not been set." />}
                {p.draft.services.nearbyFacilities.map((f, i) => <Detail key={i} label={f.name || f.type} value={[f.type, f.distanceKm ? `${f.distanceKm} km` : "", f.reachableBy.join(", ")].filter(Boolean).join(" · ")} />)}
                {p.features.nearby.filter(label => !p.draft.services.nearbyFacilities.some(f => [f.name, f.type].some(value => value?.toLowerCase().replace(/[^a-z0-9]/g, "") === label.toLowerCase().replace(/[^a-z0-9]/g, "")))).map(label => <View key={label} style={styles.inline}><MapPin size={15} color={colors.primary} /><AppText variant="bodySmall">{label.replace(/^./, c => c.toUpperCase())}</AppText><AppText variant="caption" tone="muted">Nearby</AppText></View>)}
              </Block>
              <ListingHealth property={p} onImprove={editListing}/>
              <Block title="Manage this property"><Action label="Full web workspace" detail="All listing tools in your browser" onPress={() => void openWeb()} />{!monthly ? <><Action label="Floor plan" detail="View your rooms and floor layout on web" onPress={() => void openWeb(`${ownerPath}/layout`)} /><Action label="Event hire" detail={workspace!.eventStatus ? `Event listing: ${human(workspace!.eventStatus)}` : "Set up or manage your event space on web"} onPress={() => void openWeb(`${ownerPath}/events`)} /></> : null}{status === "APPROVED" ? <Action label="Booking sticker" detail="Preview, save or print your booking QR" onPress={() => setStickerOpen(true)} /> : null}</Block>
            </> : null}
            {tab === "rooms" ? <>
              {monthly ? <MonthlyTerms terms={p.monthlyTerms} availability={p.raw.longStayAvailability} inspection={p.raw.longStayInspection} /> : <View style={styles.notice}><ShieldCheck size={17} color={colors.primary} /><AppText variant="caption" tone="muted" style={styles.flex}>Change individual rates here while keeping the listing live. Other listing changes may need review.</AppText></View>}
              {!p.rooms.length ? <Empty text="No room or unit layouts have been saved." /> : p.rooms.map(room => <Block key={`${room.sourceIndex}-${room.code}`} title={room.type === "Other" ? room.otherType : room.type || `Room type ${room.sourceIndex + 1}`}>
                <AppText variant="caption" tone="muted">{monthly ? `Entire home · ${room.bedrooms?.length || p.bedrooms} bedrooms · ${Number(p.monthlyTerms.residencyRules?.maxOccupants) || detailRoomCapacity(room)} occupants` : `${room.count} ${room.bookingMode === "ENTIRE_UNIT" ? "units" : "rooms"} · ${detailRoomCapacity(room)} guests each${room.bookingMode === "ENTIRE_UNIT" ? ` · ${room.bedrooms?.length || 0} bedrooms per unit` : ""}`}</AppText>
                {!monthly ? <View style={styles.rateLine}><View style={styles.flex}><AppText variant="titleSm" weight="bold" tone="primary">{money(room.pricePerNight, currency)}<AppText variant="caption" tone="muted"> / night</AppText></AppText>{Number(room.discountPercent) > 0 ? <AppText variant="caption" tone="muted">{Number(room.discountPercent)}% discount · {money(Number(room.pricePerNight) * (1 - Number(room.discountPercent) / 100), currency)} after discount</AppText> : null}{Number(room.extraGuestFee) > 0 ? <AppText variant="caption" tone="muted">{room.includedGuests} guests included · {money(room.extraGuestFee, currency)} per additional guest</AppText> : null}</View><Pressable accessibilityRole="button" accessibilityLabel={`Edit rate for ${room.type}`} onPress={() => startPriceEdit(room)} style={styles.rateEdit}><PenLine size={16} color={colors.primary} /><AppText variant="caption" tone="primary" weight="semiBold">Edit rate</AppText></Pressable></View> : null}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roomPhotos}>{room.photos.map((url, i) => <Pressable key={`${url}-${i}`} accessibilityRole="button" accessibilityLabel={`View ${room.type} photo ${i + 1}`} onPress={() => showPhotos(room.photos, i, true)}><Image source={{ uri: url }} style={styles.roomPhoto} resizeMode="cover" /></Pressable>)}</ScrollView>
                <Action label={expanded[room.sourceIndex] ? "Hide room details" : "View layout and amenities"} detail={`${room.photos.length} photos · ${buildPropertyFeatures(room.amenities,{},monthly).count} amenities`} onPress={() => setExpanded(old => ({ ...old, [room.sourceIndex]: !old[room.sourceIndex] }))} />
                {expanded[room.sourceIndex] ? <>
                  <View style={styles.roomDetailSection}>
                    <View style={styles.inline}><BedDouble size={18} color={colors.primary}/><AppText variant="bodySmall" weight="semiBold">Sleeping arrangements</AppText></View>
                    {room.bedrooms?.length ? room.bedrooms.map((bedroom,i)=><View key={i} style={styles.bedroomRow}><AppText variant="bodySmall" weight="medium">{bedroom.name || `Bedroom ${i+1}`}</AppText><AppText variant="bodySmall" tone="muted">{bedSummary(bedroom.beds)}</AppText><AppText variant="caption" tone="muted">{bedroom.sleeps || 0} {monthly ? "occupants" : "guests"}</AppText></View>) : <AppText variant="bodySmall">{bedSummary(room.beds)}</AppText>}
                  </View>
                  <View style={styles.roomDetailSection}>
                    <View style={styles.inline}><Bath size={18} color={colors.primary}/><AppText variant="bodySmall" weight="semiBold">Bathroom</AppText><AppText variant="caption" tone="muted">{room.bathroomPrivate ? "Private" : "Shared"}</AppText></View>
                    {room.bathroomItems.length ? <View style={styles.bathroomItems}>{[...new Set(room.bathroomItems.map(item=>item.trim()).filter(Boolean))].map(item=><View key={item} style={styles.bathroomItem}><AppText variant="bodySmall">{item}</AppText></View>)}</View> : <AppText variant="caption" tone="muted">Bathroom essentials have not been listed.</AppText>}
                    {room.towelColor ? <AppText variant="caption" tone="muted">Towel colour: {room.towelColor}</AppText> : null}
                  </View>
                  <PropertyAmenities features={buildPropertyFeatures(room.amenities,{},monthly)} monthly={monthly} title={room.bookingMode === "ENTIRE_UNIT" ? "Unit amenities" : "Room amenities"} description="Explore the features included in this layout"/>
                  <View style={styles.roomDetailSection}><AppText variant="bodySmall" weight="semiBold">Good to know</AppText><AppText variant="bodySmall" tone="muted">{room.smokingAllowed ? "Smoking allowed" : "No smoking"}</AppText>{Object.entries(room.floorDistribution || {}).map(([floor,count])=><AppText key={floor} variant="bodySmall">{floorName(Number(floor))} floor · {count} {Number(count)===1?"room":"rooms"}</AppText>)}</View>
                  {room.description ? <View style={styles.roomDetailSection}><AppText variant="bodySmall" weight="semiBold">{room.bookingMode === "ENTIRE_UNIT" ? "About this unit" : "About this room"}</AppText><AppText variant="bodySmall" style={{textAlign:"justify",lineHeight:21,width:"100%"}}>{plainPropertyText(room.description)}</AppText></View> : null}
                </> : null}
              </Block>)}
            </> : null}
            {tab === "reviews" ? <Block title="Guest reviews">{!reviews ? <Empty text="Reviews could not be loaded. Refresh to try again." /> : !reviews.totalReviews ? <Empty text="No guest reviews yet. Reviews will appear here after guests complete their stays." /> : <><AppText variant="titleSm" weight="bold">{reviews.averageRating?.toFixed(1)} / 5<AppText variant="caption" tone="muted"> · {reviews.totalReviews} reviews</AppText></AppText>{reviews.reviews.map(review => <View key={review.id} style={styles.review}><View style={styles.inline}><AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{review.user?.name || "Guest"}</AppText><Star size={13} color={colors.warning} /><AppText variant="caption">{review.rating}/5</AppText></View><AppText variant="caption" tone="muted">{when(review.createdAt)}{review.isVerified ? " · Verified stay" : ""}</AppText>{review.title ? <AppText variant="bodySmall" weight="semiBold">{plainPropertyText(review.title)}</AppText> : null}{review.comment ? <AppText variant="bodySmall">{plainPropertyText(review.comment)}</AppText> : null}{review.ownerResponse ? <View style={styles.notice}><AppText variant="caption" tone="muted">Your response: {plainPropertyText(review.ownerResponse)}</AppText></View> : null}</View>)}</>}</Block> : null}
            {tab === "activity" ? <>
              <Block title="Listing status"><Detail label="Status" value={meta.label} /><AppText variant="caption" tone="muted">{monthly && status === "APPROVED" ? "Approved for public listing. Inspection and availability determine whether tenants can reserve." : status === "APPROVED" ? "Your listing is approved. Keep rates, availability and details up to date." : "Review the listing status before making changes."}</AppText><Detail label="Listed since" value={when(p.raw.createdAt || property?.createdAt)} /><Detail label="Last updated" value={when(p.raw.updatedAt)} /><Detail label="Last submitted" value={when(p.raw.lastSubmittedAt || property?.lastSubmittedAt)} />{p.raw.approvedAt ? <Detail label="Approved" value={when(p.raw.approvedAt)} /> : null}<Detail label="Building" value={p.draft.buildingType === "multi_storey" ? `${p.draft.totalFloors} floors` : human(p.draft.buildingType)} /></Block>
              <Block title="Recent activity">{workspace!.activity === null ? <Empty text="Activity could not be loaded. Refresh to try again." /> : !workspace!.activity.length ? <Empty text="No activity has been recorded yet." /> : workspace!.activity.map(item => <View key={`${item.id}-${item.createdAt}`} style={styles.healthRow}><View style={styles.timelineDot} /><View style={styles.flex}><AppText variant="bodySmall" weight="medium">{activityLabel(item.action)}</AppText><AppText variant="caption" tone="muted">{item.actorName || "NoLSAF"} · {when(item.createdAt)}</AppText></View></View>)}</Block>
            </> : null}
          </View>
        </ScrollView>}
        {p ? <View style={styles.footer}><Pressable accessibilityRole="button" accessibilityLabel="Manage on web" hitSlop={6} style={styles.footerLink} onPress={() => void openWeb()}><ExternalLink size={14} color={colors.softText}/><AppText variant="caption" weight="medium" tone="muted" numberOfLines={1}>Manage on web</AppText></Pressable><View style={styles.footerSeparator}/><Pressable accessibilityRole="button" accessibilityLabel="Edit listing" hitSlop={6} style={styles.footerLink} onPress={editListing}><PenLine size={14} color={colors.primary}/><AppText variant="caption" weight="semiBold" tone="primary" numberOfLines={1}>Edit listing</AppText></Pressable></View> : null}
      </SafeAreaView>
    </Modal>
    {gallery !== null && p ? <PhotoTour images={photoTour.images} sections={photoTour.sections} initialIndex={gallery} startInViewer={galleryStartInViewer} title={p.title} onClose={closePhotoTour}/> : null}
    <Modal visible={!!editRoom} animationType="slide" onRequestClose={() => { if (!saving) setEditRoom(null); }}><SafeAreaView style={styles.root}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.header}><View style={styles.flex}><AppText variant="bodySmall" weight="bold">Edit nightly rate</AppText><AppText variant="caption" tone="muted">{editRoom?.type}</AppText></View><Pressable accessibilityLabel="Close rate editor" accessibilityRole="button" disabled={saving} style={styles.iconButton} onPress={() => setEditRoom(null)}><X size={22} color={colors.ink} /></Pressable></View><ScrollView contentContainerStyle={styles.priceForm} keyboardShouldPersistTaps="handled"><AppText variant="bodySmall" tone="muted">Only this rate and discount will change. Your listing stays live.</AppText><AppInput label={`Nightly price (${currency})`} keyboardType="decimal-pad" value={price} onChangeText={v => { setPrice(v); setPriceError(""); }} /><AppInput label="Discount percentage (optional, 0 to 90)" keyboardType="decimal-pad" value={discount} onChangeText={v => { setDiscount(v); setPriceError(""); }} />{change?.large ? <AppInput label="Reason for this price change" placeholder="Explain the change in at least 5 characters" multiline value={reason} onChangeText={setReason} /> : null}{change ? <View style={styles.notice}><AppText variant="bodySmall">{money(change.price * (1 - (change.discount || 0) / 100), currency)} per night after discount</AppText></View> : null}{priceError ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{priceError}</AppText> : null}<AppButton title="Save rate" loading={saving} onPress={() => void savePrice()} /></ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
  </>;
}

function Block({title, children}: {title: string; children: ReactNode}) { return <View style={styles.block}><AppText variant="body" weight="bold">{title}</AppText>{children}</View>; }
function Empty({text}: {text: string}) { return <AppText variant="bodySmall" tone="muted" style={{lineHeight: 21}}>{text}</AppText>; }
function Detail({label, value}: {label: string; value: unknown}) { return <View style={styles.detail}><AppText variant="caption" tone="muted" style={{flex: 0.8}}>{label}</AppText><AppText variant="bodySmall" style={{flex: 1.2, textAlign: "right"}}>{value == null || value === "" ? "Not specified" : String(value)}</AppText></View>; }
function Fact({icon, value, label}: {icon: ReactNode; value: string; label: string}) { return <View style={styles.fact}><View style={styles.factValue}>{icon}<AppText variant="bodySmall" weight="bold">{value}</AppText></View><AppText variant="caption" tone="muted">{label}</AppText></View>; }
function Action({label, detail, onPress}: {label: string; detail: string; onPress: () => void}) { return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.action}><View style={styles.flex}><AppText variant="bodySmall" weight="semiBold" tone="primary">{label}</AppText><AppText variant="caption" tone="muted">{detail}</AppText></View><ChevronRight size={17} color={colors.primary} /></Pressable>; }
function bedSummary(beds: Record<string, number>) { return Object.entries(beds).filter(([, count]) => count > 0).map(([key, count]) => `${count} ${key}`).join(", ") || "Not recorded"; }
function activityLabel(action: string) { return ({ PROPERTY_CREATE: "Listing created", PROPERTY_UPDATE: "Listing updated", PROPERTY_SUBMIT: "Sent for review", PROPERTY_APPROVE: "Listing approved", PROPERTY_REJECT: "Changes requested", PROPERTY_ROOM_PRICE_UPDATE: "Room rate updated" } as Record<string, string>)[action] || human(action.replace(/^PROPERTY_/, "")); }
const styles = StyleSheet.create({
  roomDetailSection: { width: "100%", gap: spacing[3], paddingVertical: spacing[3] }, bedroomRow: { gap: spacing[1], paddingVertical: spacing[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, bathroomItems: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }, bathroomItem: { maxWidth: "100%", paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.sm, backgroundColor: colors.surface }, stayIdentity: { flexDirection: "row", alignItems: "center", gap: spacing[2] }, stayBadge: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.brand[50], paddingHorizontal: spacing[2], paddingVertical: 6, borderRadius: radius.sm }, root: { flex: 1, backgroundColor: colors.white }, flex: { flex: 1, minWidth: 0 }, header: { minHeight: 58, flexDirection: "row", alignItems: "center", paddingHorizontal: spacing[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: spacing[1] }, iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" }, center: { flex: 1, padding: spacing[6], alignItems: "center", justifyContent: "center", gap: spacing[4] }, scroll: { paddingBottom: spacing[6] },
  hero: { height: 220, backgroundColor: colors.surface }, noPhoto: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[2] }, status: { position: "absolute", left: 16, top: 14, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm }, photoCount: { position: "absolute", bottom: 12, right: 16, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm, backgroundColor: "rgba(2,6,23,0.65)" },
  identity: { paddingHorizontal: spacing[5], paddingTop: spacing[5], gap: spacing[2] }, title: { fontSize: 23, lineHeight: 30 }, inline: { flexDirection: "row", alignItems: "center", gap: spacing[1] }, facts: { flexDirection: "row", marginHorizontal: spacing[5], marginTop: spacing[3], paddingVertical: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }, fact: { flex: 1, alignItems: "center", gap: spacing[1] }, quickActions: { flexDirection: "row", gap: spacing[2], paddingHorizontal: spacing[5], paddingVertical: spacing[2] }, compactAction: { flex: 1, minWidth: 0, height: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: spacing[2], borderRadius: radius.sm, backgroundColor: colors.brand[50] }, compactSecondary: { backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }, factValue: { flexDirection: "row", alignItems: "center", gap: 5 },
  tabs: { backgroundColor: colors.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, tabContent: { paddingHorizontal: spacing[5], gap: spacing[5] }, tab: { minHeight: 46, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" }, activeTab: { borderBottomColor: colors.primary }, content: { paddingHorizontal: spacing[5] }, block: { paddingVertical: spacing[5], gap: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, amenities: { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }, amenity: { flexDirection: "row", alignItems: "center", gap: 6, width: "47%" }, detail: { flexDirection: "row", alignItems: "flex-start", gap: spacing[4], paddingVertical: spacing[1] }, healthRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2] }, action: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: 62, paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, notice: { flexDirection: "row", gap: spacing[2], backgroundColor: colors.surface, padding: spacing[3], borderRadius: radius.sm, marginTop: spacing[3] }, rateLine: { flexDirection: "row", alignItems: "center", gap: spacing[2] }, rateEdit: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }, roomPhotos: { gap: spacing[2] }, roomPhoto: { width: 112, height: 82, backgroundColor: colors.surface, borderRadius: radius.sm }, review: { gap: spacing[2], paddingVertical: spacing[4], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }, footer: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[5], paddingHorizontal: spacing[4], paddingVertical: spacing[1], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, footerLink: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: spacing[1] }, footerSeparator: { width: StyleSheet.hairlineWidth, height: 16, backgroundColor: colors.border }, gallery: { flex: 1, backgroundColor: colors.ink }, galleryHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing[4] }, priceForm: { padding: spacing[5], gap: spacing[4] }
});
