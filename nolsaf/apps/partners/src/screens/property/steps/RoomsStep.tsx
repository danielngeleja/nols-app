import { AppButton, AppInput, AppText, colors, getErrorMessage, spacing } from "@nolsaf/native-ui";
import { useState } from "react";
import { Alert, Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ROOM_TYPES, BATHROOM_ITEMS, ROOM_AMENITIES } from "../data";
import { capacityOf, inventoryTotals, validateInventoryEntry } from "../propertyContract";
import { aggregateBedroomBeds } from "../listingInventory";
import { FLOOR_USES, floorName } from "../floorUses";
import { PropertyPhotos } from "../PropertyPhotos";
import { LongStayTermsSection } from "../LongStayTermsSection";
import { Choice, Chips, Continue, Section, StepPage, Toggle, options, formStyles } from "../propertyForm";
import type { PropertyDraft, RoomSpec } from "../types";

const HOME_AMENITIES = ["Private kitchen", "Kitchenette", "Shared kitchen", "Cooking allowed", "Stove", "Oven", "Refrigerator", "Freezer", "Microwave", "Kitchen cupboards", "Sink and worktop", "Cookware", "Dishes and cutlery", "Dining table", "Electric kettle", "Sitting room", "Dining area", "Balcony", "Store room", "Laundry area", "Servant quarter (DSQ)", "Private entrance", "Garden or courtyard", "Beds and mattresses", "Sofa set", "Wardrobes", "Curtains", "Washing machine", "TV", "Air conditioning", "Ceiling fans", "Water heater", "Mosquito nets", "Running water", "Water tank", "Borehole", "Own water meter", "Own LUKU meter", "Backup generator", "Solar power", "Fibre internet ready", "Gated compound", "CCTV", "Burglar bars", "Electric fence", "Alarm system", "All-weather road", "Near public transport", "Near shops", "Rubbish collection", "Barbecue area"];
const beds = () => ({ twin: 0, full: 0, queen: 0, king: 0 });
const localId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function RoomsStep({ draft, setDraft, onNext, saving }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>>; onNext: (d: PropertyDraft) => Promise<void>; saving: boolean }) {
  const [editing, setEditing] = useState<RoomSpec | null>(null); const [selectedFloor, setSelectedFloor] = useState("0");
  const whole = draft.bookingMode !== "ROOM"; const monthly = draft.rentalMode === "LONG_STAY"; const totals = inventoryTotals(draft.roomsSpec);
  const floorOptions = Array.from({ length: Math.min(200, Math.max(0, Number(draft.totalFloors) || 0)) }, (_, floor) => ({ key: String(floor), label: `${floorName(floor)} floor` }));
  function add() { setEditing({ _localId: localId(), type: whole ? "" : "Single", otherType: "", count: "1", beds: beds(), pricePerNight: "", bathroomPrivate: true, smokingAllowed: false, bathroomItems: [], amenities: [], description: "", photos: [], bookingMode: whole ? "ENTIRE_UNIT" : "ROOM", ...(draft.bookingMode === "UNITS" ? { unitStyle: "UNIT" as const } : {}), bedrooms: whole ? [{ name: "Bedroom 1", beds: beds(), sleeps: 1 }] : undefined, maxGuestsPerUnit: 1, floorDistribution: {}, towelColor: "" }); }
  function save(room: RoomSpec) {
    setDraft(d => {
      const rooms = d.roomsSpec.some(r => r._localId === room._localId) ? d.roomsSpec.map(r => r._localId === room._localId ? room : r) : [...d.roomsSpec, room];
      const totals = inventoryTotals(rooms);
      return { ...d, roomsSpec: rooms, totalBedrooms: String(totals.bedrooms), maxGuests: String(totals.guests) };
    }); setEditing(null);
  }
  function remove(room: RoomSpec) { Alert.alert("Remove inventory group?", "This removes the group from your draft. Existing booking restrictions are checked by the server.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => setDraft(d => { const rooms = d.roomsSpec.filter(r => r._localId !== room._localId); const totals = inventoryTotals(rooms); return { ...d, roomsSpec: rooms, totalBedrooms: String(totals.bedrooms), maxGuests: String(totals.guests) }; }) }]); }
  return <>
    <StepPage>
      <AppText variant="bodySmall" tone="muted">{totals.units} {whole ? "units" : "rooms"} · {totals.bedrooms} bedrooms · {totals.guests} guests</AppText>
      {draft.roomsSpec.map(room => <Section key={room._localId} title={room.type === "Other" ? room.otherType : room.type} hint={`${room.count} ${whole ? "units" : "rooms"} · ${capacityOf(room)} guests each · ${room.photos.length} photos`}>
        <AppText variant="bodySmall" tone="muted">{monthly ? "Priced by monthly lease terms" : `TZS ${Number(room.pricePerNight).toLocaleString("en-US")} per night`}</AppText>
        <View style={formStyles.row}><AppButton title="Edit" variant="secondary" onPress={() => setEditing(JSON.parse(JSON.stringify(room)))} />
          {draft.bookingMode !== "ENTIRE_UNIT" ? <AppButton title="Duplicate" variant="ghost" onPress={() => { const copy = { ...JSON.parse(JSON.stringify(room)), _localId: localId() }; delete copy.code; setEditing(copy); }} /> : null}
          <AppButton title="Remove" variant="ghost" onPress={() => remove(room)} />
        </View>
      </Section>)}
      {draft.bookingMode !== "ENTIRE_UNIT" || draft.roomsSpec.length === 0 ? <AppButton title={whole ? "Add entire unit" : "Add room type"} variant="secondary" onPress={add} /> : null}
      {draft.buildingType === "multi_storey" ? <Section title="Floor uses" hint="What each floor contains besides accommodation" collapsed>
        <Choice label="Floor" value={selectedFloor} options={floorOptions} onChange={setSelectedFloor} />
        <Chips label="Uses on this floor" options={FLOOR_USES.map(u => u.label)} values={(draft.floorUses[Number(selectedFloor)] || []).map(key => FLOOR_USES.find(u => u.key === key)?.label || key)} onChange={labels => setDraft(d => ({ ...d, floorUses: { ...d.floorUses, [selectedFloor]: FLOOR_USES.filter(use => labels.includes(use.label)).map(use => use.key) } }))} />
      </Section> : null}
      {monthly ? <LongStayTermsSection draft={draft} setDraft={setDraft} /> : null}
      <Continue saving={saving} onNext={() => void onNext(draft)} title="Continue to services" />
    </StepPage>
    {editing ? <InventoryEditor initial={editing} draft={draft} onSave={save} onClose={() => setEditing(null)} /> : null}
  </>;
}

function InventoryEditor({ initial, draft, onSave, onClose }: { initial: RoomSpec; draft: PropertyDraft; onSave: (room: RoomSpec) => void; onClose: () => void }) {
  const [room, setRoom] = useState(initial); const [error, setError] = useState(""); const [uploading, setUploading] = useState(false); const [extra, setExtra] = useState(Number(initial.extraGuestFee) > 0);
  const whole = draft.bookingMode !== "ROOM"; const monthly = draft.rentalMode === "LONG_STAY"; const capacity = capacityOf(room);
  const known = new Set<string>(whole ? [...HOME_AMENITIES, ...ROOM_AMENITIES] : ROOM_AMENITIES);
  const [customAmenities, setCustomAmenities] = useState(initial.amenities.filter(a => !known.has(a)).join(", "));
  const patch = (value: Partial<RoomSpec>) => { setError(""); setRoom(r => ({ ...r, ...value })); };
  function save() {
    const normalized = { ...room, amenities: [...room.amenities.filter(a => known.has(a)), ...customAmenities.split(",").map(a => a.trim()).filter(Boolean)], count: draft.bookingMode === "ENTIRE_UNIT" ? "1" : room.count, beds: whole ? aggregateBedroomBeds(room.bedrooms || []) : room.beds, maxGuestsPerUnit: capacity, includedGuests: extra ? Number(room.includedGuests) : capacity, extraGuestFee: extra ? Number(room.extraGuestFee) : 0, floors: Object.keys(room.floorDistribution || {}).map(Number) };
    if (extra && !(Number(room.extraGuestFee) > 0)) { setError("Set a positive price per additional guest."); return; }
    const invalid = validateInventoryEntry(normalized, draft); if (invalid) { setError(invalid); return; } onSave(normalized);
  }
  return <Modal visible animationType="slide" onRequestClose={() => { if (!uploading) onClose(); }}><SafeAreaView style={formStyles.screen}>
    <View style={formStyles.modalHeader}><AppText variant="titleSm" weight="bold" style={formStyles.flex}>{whole ? "Unit layout" : "Room group"}</AppText><AppButton title="Cancel" variant="ghost" disabled={uploading} onPress={onClose} /></View>
    <StepPage>
      <Section title="Identity and quantity">
        {whole ? <AppInput label="Unit name" value={room.type} onChangeText={type => patch({ type })} placeholder="e.g. Two-bedroom apartment" required /> : <>
          <Choice label="Room type" value={room.type} options={options(ROOM_TYPES)} onChange={type => patch({ type })} />
          {room.type === "Other" ? <AppInput label="Other room type" value={room.otherType} onChangeText={otherType => patch({ otherType })} required /> : null}
        </>}
        {draft.bookingMode !== "ENTIRE_UNIT" ? <AppInput label={`Number of identical ${whole ? "units" : "rooms"}`} value={room.count} keyboardType="number-pad" onChangeText={count => patch({ count: count.replace(/\D/g, "") })} required /> : <AppText variant="caption" tone="muted">One booking reserves this entire place.</AppText>}
      </Section>
      {whole ? <Section title="Bedrooms and sleeping capacity" hint="Every bedroom needs its beds and declared capacity">
        {(room.bedrooms || []).map((bedroom, index) => <Section key={index} title={bedroom.name || `Bedroom ${index + 1}`}>
          <AppInput label="Bedroom name" value={bedroom.name} onChangeText={name => patch({ bedrooms: room.bedrooms!.map((b, i) => i === index ? { ...b, name } : b) })} />
          <View style={{ gap: spacing[2] }}>{(["twin", "full", "queen", "king"] as const).map(key => <AppInput key={key} label={`${key} beds`} value={String(bedroom.beds[key])} keyboardType="number-pad" onChangeText={v => patch({ bedrooms: room.bedrooms!.map((b, i) => i === index ? { ...b, beds: { ...b.beds, [key]: Number(v.replace(/\D/g, "")) || 0 } } : b) })} />)}</View>
          <AppInput label="People who can sleep here" value={String(bedroom.sleeps ?? "")} keyboardType="number-pad" onChangeText={v => patch({ bedrooms: room.bedrooms!.map((b, i) => i === index ? { ...b, sleeps: Number(v) } : b) })} required />
          <AppButton title="Remove bedroom" variant="ghost" onPress={() => patch({ bedrooms: room.bedrooms!.filter((_, i) => i !== index) })} />
        </Section>)}
        <AppButton title="Add bedroom" variant="secondary" onPress={() => patch({ bedrooms: [...(room.bedrooms || []), { name: `Bedroom ${(room.bedrooms?.length || 0) + 1}`, beds: beds(), sleeps: 1 }] })} />
        <AppText variant="bodySmall" tone="primary">Declared capacity: {capacity} people per unit</AppText>
      </Section> : <Section title="Beds and guest capacity">
        {(["twin", "full", "queen", "king"] as const).map(key => <AppInput key={key} label={`${key} beds per room`} value={String(room.beds[key])} keyboardType="number-pad" onChangeText={v => patch({ beds: { ...room.beds, [key]: Number(v.replace(/\D/g, "")) || 0 } })} />)}
        <AppInput label="Guests per room" value={String(room.maxGuestsPerUnit ?? "")} keyboardType="number-pad" onChangeText={v => patch({ maxGuestsPerUnit: Number(v) })} required />
      </Section>}
      {!whole && draft.buildingType === "multi_storey" ? <Section title="Room distribution by floor">
        {Object.entries(room.floorDistribution || {}).map(([floor, count]) => <View key={floor} style={{ gap: spacing[2] }}><AppInput label={`${floorName(Number(floor))} floor: number of rooms`} value={String(count)} keyboardType="number-pad" onChangeText={v => patch({ floorDistribution: { ...room.floorDistribution, [floor]: Number(v) } })} /><AppButton title="Remove floor" variant="ghost" onPress={() => { const next = { ...room.floorDistribution }; delete next[Number(floor)]; patch({ floorDistribution: next }); }} /></View>)}
        <Choice label="Add floor" value="" options={Array.from({ length: Math.min(200, Number(draft.totalFloors) || 0) }, (_, i) => ({ key: String(i), label: `${floorName(i)} floor` })).filter(o => !(o.key in (room.floorDistribution || {})))} onChange={v => patch({ floorDistribution: { ...room.floorDistribution, [v]: 1 } })} />
      </Section> : null}
      {!monthly ? <Section title="Nightly pricing">
        <AppInput label="Base price per night (TZS)" value={room.pricePerNight} keyboardType="decimal-pad" onChangeText={pricePerNight => patch({ pricePerNight })} required />
        <Toggle label="Charge for extra guests" value={extra} onChange={setExtra} />
        {extra ? <><AppInput label="Guests included in base price" value={String(room.includedGuests ?? "")} keyboardType="number-pad" onChangeText={v => patch({ includedGuests: Number(v) })} /><AppInput label="Fee per extra guest per night (TZS)" value={String(room.extraGuestFee ?? "")} keyboardType="decimal-pad" onChangeText={v => patch({ extraGuestFee: Number(v) })} /></> : <AppText variant="caption" tone="muted">The price includes the full declared capacity.</AppText>}
      </Section> : null}
      <Section title="Bathroom and comfort" collapsed>
        <Toggle label="Private bathroom" value={room.bathroomPrivate} onChange={bathroomPrivate => patch({ bathroomPrivate })} />
        <Chips label="Bathroom items" options={BATHROOM_ITEMS} values={room.bathroomItems} onChange={bathroomItems => patch({ bathroomItems })} />
        <AppInput label="Towel colour (optional)" value={room.towelColor || ""} onChangeText={towelColor => patch({ towelColor })} />
        <Toggle label="Smoking allowed" value={room.smokingAllowed} onChange={smokingAllowed => patch({ smokingAllowed })} />
      </Section>
      <Section title={monthly ? "Home amenities and utilities" : "Amenities"} collapsed>
        {whole ? <Choice label="Kitchen access" value={room.amenities.find(a => ["Private kitchen", "Kitchenette", "Shared kitchen"].includes(a)) || ""} options={[{ key: "", label: "No kitchen" }, ...options(["Private kitchen", "Kitchenette", "Shared kitchen"])]} onChange={value => patch({ amenities: [...room.amenities.filter(a => !["Private kitchen", "Kitchenette", "Shared kitchen", "Cooking allowed"].includes(a)), ...(value ? [value, "Cooking allowed"] : [])] })} /> : null}
        <Chips label="Amenities" options={whole ? [...new Set([...HOME_AMENITIES, ...ROOM_AMENITIES])].filter(a => !["Private kitchen", "Kitchenette", "Shared kitchen"].includes(a)) : ROOM_AMENITIES} values={room.amenities} onChange={amenities => patch({ amenities: amenities.includes("Private kitchen") && !amenities.includes("Cooking allowed") ? [...amenities, "Cooking allowed"] : amenities })} />
        <AppInput label="Other amenities (comma separated)" value={customAmenities} onChangeText={setCustomAmenities} />
        <AppInput label="Description" multiline value={room.description} onChangeText={description => patch({ description })} />
      </Section>
      <Section title="Room / unit photos" hint="At least three; the first photo is the cover"><PropertyPhotos photos={room.photos} onChange={photos => patch({ photos })} folder="room-photos" onBusy={setUploading} /></Section>
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      <AppButton title="Save room / unit group" disabled={uploading} onPress={save} />
    </StepPage>
  </SafeAreaView></Modal>;
}
