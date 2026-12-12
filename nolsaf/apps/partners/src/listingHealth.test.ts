import { expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui",()=>({apiRequest:vi.fn()}));
import { listingHealthSummary, normalizePropertyDetails } from "./ownerPropertyDetails";
const raw={id:1,title:"Test listing",description:"A detailed property introduction. ".repeat(8),photos:Array.from({length:5},(_,i)=>`https://photos.example/${i}.jpg`),latitude:-6.8,longitude:39.2,basePrice:80000,rentalMode:"NIGHTLY"};
const property=(extra:Record<string,unknown>={})=>({...normalizePropertyDetails({...raw,...extra}),amenities:["Wifi","Gym","Parking","Laundry","Kitchen"]});
it("uses a saved base nightly rate when there are no room groups, like the web",()=>{
 const health=listingHealthSummary(property());expect(health).toMatchObject({complete:5,total:5,score:100});expect(health.checks.find(c=>c.key==="pricing")).toMatchObject({label:"Nightly rate",ready:true});
});
it("adds lease terms only for explicitly long-stay listings",()=>{
 const nightly=property({longStay:{monthlyRent:1500,minTermMonths:6,upfrontMonths:3},longStayInspection:{status:"PASSED"}});
 expect(nightly.monthly).toBe(false);expect(listingHealthSummary(nightly).checks.some(c=>c.key==="lease")).toBe(false);
 const monthly=property({rentalMode:"LONG_STAY",longStay:{monthlyRent:1500,minTermMonths:6,upfrontMonths:3}});
 expect(listingHealthSummary(monthly)).toMatchObject({total:6,complete:6,score:100});
});
it("shows incomplete lease terms without replacing them with nightly values",()=>{
 const health=listingHealthSummary(property({rentalMode:"LONG_STAY",longStay:{monthlyRent:1500,minTermMonths:6}}));
 expect(health).toMatchObject({complete:5,total:6,score:83});expect(health.checks.find(c=>c.key==="lease")?.ready).toBe(false);
 const missingRent=listingHealthSummary(property({rentalMode:"LONG_STAY",longStay:{minTermMonths:6,upfrontMonths:3}}));
 expect(missingRent.checks.find(c=>c.key==="pricing")?.ready).toBe(false);
});
it("does not treat completeness as an inspection result or approval",()=>{
 const monthly={rentalMode:"LONG_STAY",longStay:{monthlyRent:1500,minTermMonths:6,upfrontMonths:3}};
 for(const status of ["PASSED","FAILED","PENDING",undefined]){
  const health=listingHealthSummary(property({...monthly,status:"PENDING",longStayInspection:{status}}));
  expect(health.score).toBe(100);expect(health.checks.some(c=>/inspection/i.test(c.label))).toBe(false);
 }
});
it("does not give a nightly listing credit when one of its room groups is unpriced",()=>{
 const p=property();const health=listingHealthSummary({...p,rooms:[{pricePerNight:"80000"},{pricePerNight:""}] as typeof p.rooms});
 expect(health.checks.find(c=>c.key==="pricing")).toMatchObject({ready:false,detail:"1 of 2 room groups priced"});expect(health.score).toBe(80);
});
