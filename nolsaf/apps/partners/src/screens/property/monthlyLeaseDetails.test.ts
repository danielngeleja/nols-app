import { describe, expect, it } from "vitest";
import { monthlyLeaseDetails } from "./monthlyLeaseData";
describe("Monthly lease values are API-backed",()=>{
  it("formats the supplied rent and all individual terms without substituting examples",()=>{
    const view=monthlyLeaseDetails({monthlyRent:1800.25,currency:"USD",minTermMonths:12,upfrontMonths:3,securityDepositMonths:2,maxTermMonths:24,furnished:"SEMI",noticePeriodDays:60,residencyRules:{maxOccupants:3,petsAllowed:true},availableFrom:"2027-04-15",balanceMethods:["BANK"],discounts:{m6:5,m12:10}});
    expect(view).toMatchObject({rent:"USD 1,800.25",minimum:"12 months",upfront:"3 months",deposit:"2 months",maximum:"24 months",furnished:"Semi furnished",notice:"60 days",occupants:"3 people",pets:"Allowed",availableFrom:"15 Apr 2027",payments:"Bank transfer"});expect(view.discounts).toEqual([{label:"6 months or longer",value:"5%"},{label:"12 months or longer",value:"10%"}]);
  });
  it("does not invent lease terms, occupants, pet restrictions or a date for missing data",()=>{const view=monthlyLeaseDetails({});for(const field of ["rent","minimum","upfront","deposit","maximum","furnished","notice","occupants","pets","availableFrom","payments"] as const)expect(view[field]).toBe("Not recorded");});
  it("shows no maximum only when the API explicitly sends null",()=>{expect(monthlyLeaseDetails({maxTermMonths:null}).maximum).toBe("No maximum");expect(monthlyLeaseDetails({}).maximum).toBe("Not recorded");});
  it("distinguishes an explicit zero deposit and false pets flag from missing values",()=>{expect(monthlyLeaseDetails({securityDepositMonths:0,residencyRules:{petsAllowed:false}})).toMatchObject({deposit:"No deposit",pets:"Not allowed"});});
  it("does not guess TZS when a returned monthly rent has no currency",()=>expect(monthlyLeaseDetails({monthlyRent:4500}).rent).toBe("Not recorded"));
  it("rejects invalid numbers, fractional months and impossible dates",()=>expect(monthlyLeaseDetails({monthlyRent:"invalid",minTermMonths:1.5,upfrontMonths:-1,securityDepositMonths:true,availableFrom:"2027-02-30"})).toMatchObject({rent:"Not recorded",minimum:"Not recorded",upfront:"Not recorded",deposit:"Not recorded",availableFrom:"Not recorded"}));
  it("uses current server availability over the original listing availability",()=>expect(monthlyLeaseDetails({availableFrom:"2027-01-01"},{availableFrom:"2027-03-01",reserved:true})).toMatchObject({availableFrom:"1 Mar 2027",availability:"Reserved"}));
});
