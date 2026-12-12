import { beforeEach, expect, it, vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import { hydrateProperty } from "./propertyContract";
import { normalizePropertyDetails } from "../../ownerPropertyDetails";
import { saveHouseRules } from "./saveHouseRules";
import { houseRulesView } from "./houseRulesView";
import { normalizeHouseRules, readPropertyHouseRules, serializeHouseRules, houseRuleExtras } from "../../../../web/lib/houseRules";

const listing={id:7,title:"Real saved listing",type:"HOTEL",hotelStar:"high",rentalMode:"NIGHTLY",status:"APPROVED",currency:"USD",basePrice:91,description:"<p>Keep this saved description.</p>",totalBedrooms:3,totalBathrooms:2,maxGuests:5,latitude:-6.1,longitude:39.2,regionId:null,ward:null,photos:["https://photos.example/one.jpg"],roomsSpec:[{code:"ROOM_A",roomType:"Double",roomsCount:3,pricePerNight:91}],services:{customSetting:"keep",tags:["Gym"],houseRules:{customPolicy:"keep"}}};
let stored:any,dropWrite=false;
beforeEach(()=>{
 stored=structuredClone(listing);dropWrite=false;request.mockReset();
 request.mockImplementation(async (_url:string,options:any)=>{
  if(options?.method==="PUT"){
   if(!dropWrite)stored={...stored,...structuredClone(options.body),status:"DRAFT"};
   return{id:7,status:"DRAFT"};
  }
  return structuredClone(stored);
 });
});
const body=()=>request.mock.calls.find(call=>call[1]?.method==="PUT")?.[1].body;
function completeRules(){
 const d=hydrateProperty(stored);
 d.houseRules={...d.houseRules,checkInFrom:"14:00",checkInTo:"22:00",checkOutFrom:"07:00",checkOutTo:"11:00",petsAllowed:false,petsNote:"Ask before bringing an animal",smokingPolicy:"outside",smokingNotAllowed:true,quietFrom:"22:00",quietTo:"07:00",overnightGuests:"limited",overnightNights:4,electricity:{mode:"LIMITED",freeUnitsPerDay:13,perDayTzs:4500},other:"Return the keys at departure",cancellationPolicy:"FREE"};
 d.paymentModes=["CARD","MOBILE_MONEY"];d.freeCancellation=true;return d;
}
it("adds rules, reads them back, and exposes the same saved values to app and web",async()=>{
 const baseline=hydrateProperty(stored),draft=completeRules();await saveHouseRules("session",7,draft,baseline);
 expect(request.mock.calls.map(call=>call[1]?.method||"GET")).toEqual(["GET","PUT","GET"]);
 expect(body()).toMatchObject({currency:"USD",basePrice:91,description:listing.description,photos:listing.photos,roomsSpec:listing.roomsSpec,hotelStar:4});expect(body()).not.toHaveProperty("regionId");
 const web=readPropertyHouseRules(stored),app=hydrateProperty(stored);
 expect(web).toMatchObject({checkInFrom:"14:00",checkInTo:"22:00",checkOutFrom:"07:00",checkOutTo:"11:00",petsAllowed:false,smokingPolicy:"outside",quietFrom:"22:00",quietTo:"07:00",overnightNights:4,electricity:{freeUnitsPerDay:13},customPolicy:"keep"});
 expect(app.houseRules).toMatchObject({checkInFrom:web!.checkInFrom,checkOutTo:web!.checkOutTo,petsAllowed:web!.petsAllowed,quietFrom:web!.quietFrom,overnightNights:web!.overnightNights});
 const appRules=houseRulesView(normalizePropertyDetails(stored));expect(appRules.rules.find(r=>r.key==="electricity")?.value).toContain("13 units/day");expect(houseRuleExtras(stored)).toContainEqual({label:"Cancellation",value:"Free cancellation offered"});
});
it("preserves modern rules when the web edits a basic field and the app reloads",async()=>{
 await saveHouseRules("session",7,completeRules());const web=readPropertyHouseRules(stored)!;
 stored.services.houseRules=serializeHouseRules({...web,checkOutTo:"12:00"});stored.houseRules=stored.services.houseRules;
 const app=hydrateProperty(stored);expect(app.houseRules).toMatchObject({checkOutTo:"12:00",smokingPolicy:"outside",quietFrom:"22:00",overnightNights:4,electricity:{mode:"LIMITED",freeUnitsPerDay:13}});expect(stored.services.houseRules.customPolicy).toBe("keep");
});
it("clears saved rules and legacy aliases without resurrecting old values",async()=>{
 await saveHouseRules("session",7,completeRules());
 const baseline=hydrateProperty(stored),draft=hydrateProperty(stored);
 draft.houseRules={checkInFrom:"",checkInTo:"",checkOutFrom:"",checkOutTo:"",petsAllowed:null,petsNote:"",smokingNotAllowed:null,smokingPolicy:"",overnightGuests:"",quietFrom:"",quietTo:"",other:"",cancellationPolicy:""};draft.paymentModes=[];
 await saveHouseRules("session",7,draft,baseline);
 expect(stored.services.houseRules).toEqual({customPolicy:"keep"});expect(stored.services).not.toHaveProperty("freeCancellation");
 expect(readPropertyHouseRules(stored)).toMatchObject({checkInFrom:"",petsAllowed:null,smokingPolicy:"",smokingNotAllowed:null,quietFrom:""});expect(hydrateProperty(stored).houseRules).toMatchObject({petsAllowed:null,smokingNotAllowed:null,overnightNights:undefined,electricity:undefined});
});
it("does not replace missing saved values with visitor, pet, rent or cancellation defaults",async()=>{
 stored.rentalMode="LONG_STAY";stored.longStay={monthlyRent:1500,currency:"USD",minTermMonths:6,customClause:"keep"};
 const baseline=hydrateProperty(stored),draft=hydrateProperty(stored);draft.houseRules.quietFrom="23:00";draft.houseRules.quietTo="06:00";
 await saveHouseRules("session",7,draft,baseline);
 expect(body()).not.toHaveProperty("longStay");expect(body()).not.toHaveProperty("rentalMode");expect(stored.services.houseRules).not.toHaveProperty("overnightNights");expect(stored.services.houseRules).not.toHaveProperty("pets");expect(stored.services).not.toHaveProperty("freeCancellation");expect(stored.longStay.monthlyRent).toBe(1500);
});
it("keeps unrelated changes made on web after the app editor opened",async()=>{
 const baseline=hydrateProperty(stored),draft=hydrateProperty(stored);draft.houseRules.petsAllowed=false;
 stored.currency="EUR";stored.basePrice=104;stored.description="Fresh web description";stored.services.houseRules.quietHours="23:00 to 06:00";stored.services.customSetting="fresh web value";
 await saveHouseRules("session",7,draft,baseline);
 expect(body()).toMatchObject({currency:"EUR",basePrice:104,description:"Fresh web description",services:{customSetting:"fresh web value",houseRules:{quietHours:"23:00 to 06:00",pets:false}}});
});
it("does not send a write or move an unchanged approved listing into draft",async()=>{
 await saveHouseRules("session",7,hydrateProperty(stored));expect(request).toHaveBeenCalledTimes(1);expect(stored.status).toBe("APPROVED");
});
it("refuses to report success if the server acknowledges but does not persist a change",async()=>{
 const draft=hydrateProperty(stored);draft.houseRules.petsAllowed=true;dropWrite=true;await expect(saveHouseRules("session",7,draft)).rejects.toThrow("different house rules");
});
it("rejects an unconfirmed response instead of closing as saved",async()=>{
 request.mockImplementation(async (_url:string,options:any)=>options?.method==="PUT"?{ok:false,id:7}:stored);
 const draft=hydrateProperty(stored);draft.houseRules.petsAllowed=true;await expect(saveHouseRules("session",7,draft)).rejects.toThrow("did not confirm");
});
it.each(["14:00–22:00","14:00 - 22:00","From 14:00 to 22:00"])("reads app and web time-window forms consistently: %s",value=>{
 const rules={checkIn:value,checkOut:"BY 11:00",pets:"false",smoking:"false",quietFrom:"23:00",quietTo:"06:00"};const p={...listing,services:{houseRules:JSON.stringify(rules)}};
 const app=hydrateProperty(p),web=normalizeHouseRules(rules)!;
 expect(app.houseRules).toMatchObject({checkInFrom:web.checkInFrom,checkInTo:web.checkInTo,checkOutFrom:web.checkOutFrom,checkOutTo:web.checkOutTo,petsAllowed:false,smokingNotAllowed:false,quietFrom:"23:00",quietTo:"06:00",overnightNights:undefined});
});
it.each([0,1001,Infinity,2.5])("rejects an electricity allowance the real API would change: %s",async units=>{
 const draft=hydrateProperty(stored);draft.houseRules.electricity={mode:"LIMITED",freeUnitsPerDay:units};await expect(saveHouseRules("session",7,draft)).rejects.toThrow("electricity units");expect(request).not.toHaveBeenCalled();
});
it("requires both ends of quiet hours, but permits overnight quiet periods",async()=>{
 const draft=hydrateProperty(stored);draft.houseRules.quietFrom="22:00";await expect(saveHouseRules("session",7,draft)).rejects.toThrow("both the start and end");draft.houseRules.quietTo="06:00";await expect(saveHouseRules("session",7,draft)).resolves.toBe(7);
});

it("does not overwrite a conflicting web edit to the same rule",async()=>{
 const baseline=hydrateProperty(stored),draft=hydrateProperty(stored);draft.houseRules.petsAllowed=false;
 stored.services.houseRules.pets=true;
 await expect(saveHouseRules("session",7,draft,baseline)).rejects.toThrow("changed after this editor opened");expect(body()).toBeUndefined();
});
it("does not replace missing listing currency with a hardcoded TZS value",async()=>{
 const draft=hydrateProperty(stored);draft.houseRules.petsAllowed=true;delete stored.currency;
 await expect(saveHouseRules("session",7,draft)).rejects.toThrow("currency is missing");expect(body()).toBeUndefined();
});
it("refuses to erase unreadable saved inventory",async()=>{
 const draft=hydrateProperty(stored);draft.houseRules.petsAllowed=true;stored.roomsSpec="invalid saved JSON";
 await expect(saveHouseRules("session",7,draft)).rejects.toThrow("inventory could not be read");expect(body()).toBeUndefined();
});
