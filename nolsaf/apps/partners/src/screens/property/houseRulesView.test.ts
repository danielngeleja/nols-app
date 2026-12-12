import { beforeEach,expect,it,vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import { normalizePropertyDetails } from "../../ownerPropertyDetails";
import { hydrateProperty,validateHouseRules } from "./propertyContract";
import { houseRulesView } from "./houseRulesView";
import { saveHouseRules } from "./saveHouseRules";
const raw={id:7,title:"Saved hotel",type:"HOTEL",hotelStar:"high",rentalMode:"NIGHTLY",currency:"USD",basePrice:91,totalBedrooms:3,totalBathrooms:2,maxGuests:5,photos:["https://photos.example/one.jpg"],roomsSpec:[{code:"ROOM_A",roomType:"Double",roomsCount:3,pricePerNight:91}],services:{customSetting:"keep",tags:["Gym","Payment: CASH"],houseRules:{customPolicy:"keep",checkIn:"14:00 to 22:00"}}};
let saved: typeof raw;
beforeEach(()=>{request.mockReset();saved=structuredClone(raw);request.mockImplementation(async (_path:string,options:any)=>{if(options?.method === "PUT"){saved={...saved,...options.body};return {id:7,status:"DRAFT"};}return structuredClone(saved);});});
it("shows missing rules as addable rather than inventing saved policies",()=>{
 const view=houseRulesView(normalizePropertyDetails({id:7}));expect(view.configured).toBe(0);expect(view.rules.filter(r=>!r.defaulted).every(r=>r.value===null)).toBe(true);
});
it("uses saved windows, false pet policies and electricity allowances",()=>{
 const view=houseRulesView(normalizePropertyDetails({...raw,services:{houseRules:{checkIn:"14:00 to 22:00",pets:false,quietHours:"22:00 to 06:00",electricity:{mode:"LIMITED",freeUnitsPerDay:10}}}}));
 expect(view.rules.find(r=>r.key==="checkIn")?.value).toBe("14:00 – 22:00");expect(view.rules.find(r=>r.key==="pets")?.value).toBe("Not allowed");expect(view.rules.find(r=>r.key==="quiet")?.value).toBe("22:00 – 06:00");expect(view.rules.find(r=>r.key==="electricity")?.value).toContain("10 units/day");
});
it("keeps nightly arrival/electricity rules separate from long-stay residency terms",()=>{
 const view=houseRulesView(normalizePropertyDetails({...raw,rentalMode:"LONG_STAY",longStay:{monthlyRent:1500,residencyRules:{petsAllowed:true}}}));expect(view.rules.some(r=>["checkIn","checkOut","electricity"].includes(r.key))).toBe(false);expect(view.rules.find(r=>r.key==="pets")?.value).toBe("Allowed");
});
it("validates rules independently of unrelated missing room counts",()=>{
 const draft=hydrateProperty({id:7});expect(validateHouseRules(draft)).toBeNull();draft.houseRules.checkInFrom="25:90";expect(validateHouseRules(draft)).toContain("24-hour");
});
it("rereads the property and saves rules through the authenticated API without changing inventory or currency",async()=>{
 const draft=hydrateProperty(raw);draft.houseRules.checkInFrom="15:00";draft.houseRules.checkInTo="23:00";draft.houseRules.petsAllowed=false;draft.paymentModes=["CARD"];
 await saveHouseRules("session",7,draft);expect(request.mock.calls[0]).toEqual(["/api/owner/properties/7",{token:"session"}]);
 const [path,options]=request.mock.calls[1];expect(path).toBe("/api/owner/properties/7");expect(options).toMatchObject({token:"session",method:"PUT",body:{currency:"USD",basePrice:91,photos:raw.photos,roomsSpec:raw.roomsSpec,totalBedrooms:3,maxGuests:5,houseRules:{checkIn:"15:00 - 23:00",pets:false,customPolicy:"keep"},services:{customSetting:"keep",paymentModes:["CARD"],tags:["Gym","Payment: CARD"]}}});expect(options.body.services).not.toHaveProperty("freeCancellation");
});
it("refuses an invalid rule or a response for another property before writing",async()=>{
 const draft=hydrateProperty(raw);draft.houseRules.checkOutFrom="30:00";await expect(saveHouseRules("session",7,draft)).rejects.toThrow("24-hour");expect(request).not.toHaveBeenCalled();
 draft.houseRules.checkOutFrom="11:00";request.mockResolvedValue({...raw,id:9});await expect(saveHouseRules("session",7,draft)).rejects.toThrow("different property");expect(request).toHaveBeenCalledTimes(1);
});
it("preserves long-stay amounts and custom terms while updating the pet rule",async()=>{
 const terms={monthlyRent:1500,currency:"USD",minTermMonths:6,upfrontMonths:3,customClause:"keep",residencyRules:{petsAllowed:false,maxOccupants:4}};
 const saved={...raw,rentalMode:"LONG_STAY",longStay:terms};request.mockImplementation(async (_path:string,options:any)=>options?.method === "PUT"?{id:7}:{...saved,...(request.mock.calls.find(call=>call[1]?.method === "PUT")?.[1]?.body||{})});const draft=hydrateProperty(saved);draft.longStay.petsAllowed=true;draft.houseRules.petsAllowed=true;await saveHouseRules("session",7,draft);
 expect(request.mock.calls[1][1].body.longStay).toMatchObject({...terms,residencyRules:{petsAllowed:true,maxOccupants:4}});
});
