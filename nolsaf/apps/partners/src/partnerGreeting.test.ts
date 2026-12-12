import { expect, it } from "vitest";
import { partnerGreeting } from "./partnerGreeting";
it("uses the signed-in partner's first name and the Tanzania day",()=>{
  expect(partnerGreeting({fullName:"  Agrey Mbilinyi "},new Date("2026-12-10T22:00:00Z"))).toMatchObject({title:"Good morning, Agrey",date:"Friday 11 December"});
});
it("matches the web morning, afternoon and evening boundaries in EAT",()=>{
  expect(partnerGreeting(null,new Date("2026-12-11T08:59:00Z")).title).toBe("Good morning");
  expect(partnerGreeting(null,new Date("2026-12-11T09:00:00Z")).title).toBe("Good afternoon");
  expect(partnerGreeting(null,new Date("2026-12-11T14:00:00Z")).title).toBe("Good evening");
});
it("falls back to the saved name without inventing a partner name",()=>{
  const now=new Date("2026-12-11T17:00:00Z");
  expect(partnerGreeting({fullName:" ",name:"Daniel Ngeleja"},now).title).toBe("Good evening, Daniel");
  expect(partnerGreeting({fullName:null,name:" "},now).title).toBe("Good evening");
});
