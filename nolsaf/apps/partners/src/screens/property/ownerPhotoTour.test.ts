import { describe, expect, it } from "vitest";
import { buildOwnerPhotoTour } from "./ownerPhotoTour";
describe("Owner photos in the traveller tour",()=>{
  it("includes room-only photos and keeps each image once",()=>{const result=buildOwnerPhotoTour(["https://p/a","https://p/a"],[{type:"Suite",photos:["https://p/a","https://p/b"]}]);expect(result.images).toEqual(["https://p/a","https://p/b"]);expect(result.sections).toEqual([{title:"Suite",imageIndexes:[0,1]}]);});
  it("uses saved property area labels instead of guessing photo contents",()=>{const result=buildOwnerPhotoTour(["https://p/a","https://p/b"],[],{"https://p/a":"KITCHEN","https://p/b":"BEDROOM"});expect(result.sections).toEqual([{title:"Kitchen",imageIndexes:[0]},{title:"Bedroom",imageIndexes:[1]}]);});
  it("uses the room or unit's real name and preserves property photos",()=>{const result=buildOwnerPhotoTour(["https://p/a"],[{type:"Other",otherType:"Garden apartment",photos:["https://p/b"]}]);expect(result.sections).toEqual([{title:"Property photos",imageIndexes:[0]},{title:"Garden apartment",imageIndexes:[1]}]);});
  it("does not create fake photos or empty sections",()=>expect(buildOwnerPhotoTour(["blob:pending"],[])).toEqual({images:[],sections:[]}));
});
