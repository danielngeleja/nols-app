import { photoAreaLabel, photoAreaOrder } from "./photoAreas";
type RoomPhotos = { type: string; otherType?: string; photos: string[] };
/** Adapt owner API photo metadata to the traveller's existing PhotoTour props. */
export function buildOwnerPhotoTour(propertyPhotos: string[], rooms: RoomPhotos[], areas: Record<string,string> = {}) {
  const images = [...new Set([...propertyPhotos, ...rooms.flatMap(room=>room.photos)].filter(url=>typeof url==="string"&&/^https?:\/\//i.test(url)))];
  const indexes = new Map(images.map((url,index)=>[url,index])); const assigned = new Set<number>(); const roomGroups = new Map<string,number[]>();
  for(const room of rooms) {
    const title=(room.type==="Other"?room.otherType:room.type)?.trim()||"Rooms";
    for(const url of room.photos){const index=indexes.get(url);if(index===undefined||assigned.has(index))continue;assigned.add(index);const group=roomGroups.get(title)||[];group.push(index);roomGroups.set(title,group);}
  }
  const propertyGroups = new Map<string,number[]>();
  images.forEach((url,index)=>{if(assigned.has(index))return;const area=areas[url]||"";const group=propertyGroups.get(area)||[];group.push(index);propertyGroups.set(area,group);});
  const sections=[...propertyGroups.entries()].sort(([a],[b])=>(a?photoAreaOrder(a):999)-(b?photoAreaOrder(b):999)).map(([area,imageIndexes])=>({title:area?photoAreaLabel(area):roomGroups.size?"Property photos":"Photos",imageIndexes}));
  for(const [title,imageIndexes] of roomGroups)sections.push({title,imageIndexes});
  return {images,sections};
}
