import { expect,it,vi } from "vitest";
vi.mock("@nolsaf/native-ui",()=>({apiRequest:vi.fn()}));
import { reportCsv } from "./reportCsv";
import { EMPTY_REPORT_DATA } from "./ownerReports";
it("exports actual external payments and includes every stay record category",()=>{const csv=reportCsv("stays",{...EMPTY_REPORT_DATA,stays:{bookings:[{id:1,ownerBaseAmount:0}],external:[{id:2,guestName:'Guest, "Example"',currency:"USD",amountPaid:45}],groupStays:[{id:3,groupType:"School"}],auctionClaims:[{id:4,status:"ACCEPTED"}]}},{from:"2026-12-01",to:"2026-12-11",groupBy:"day"});expect(csv).toContain('"Guest, ""Example"""');expect(csv).toContain('"USD"');expect(csv).toContain('"groupStays"');expect(csv).toContain('"auctionClaims"');expect(csv).toContain('"0","TZS"');});
it("neutralizes formula-like text in spreadsheets",()=>{const csv=reportCsv("customers",{...EMPTY_REPORT_DATA,customers:{topCustomers:[{name:"=UNTRUSTED()",stays:1,spend:20}]}},{from:"2026-12-01",to:"2026-12-11",groupBy:"day"});expect(csv).toContain("'=UNTRUSTED()");});
