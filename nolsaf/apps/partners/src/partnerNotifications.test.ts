import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import { changeInbox, fetchInbox, mergeInbox, noticeDay, noticeDestination, parseInbox, topicOf, topicsForRole, Notice } from "./partnerNotifications";
const note: Notice={id:"42",title:"Booking received",body:"New booking",createdAt:"2026-12-10T22:00:00Z",unread:true,meta:{notificationKind:"booking_created"}};
beforeEach(()=>{request.mockReset();});
it("uses authenticated role endpoints and real pagination",async()=>{
 request.mockResolvedValue({items:[note],total:65,totalUnread:65});
 expect((await fetchInbox("session","agent","viewed",3)).items).toEqual([note]);
 expect(request).toHaveBeenCalledWith("/api/agent/notifications?tab=viewed&page=3&pageSize=30",{token:"session"});
});
it("rejects outages, false empty responses and incomplete updates",()=>{
 for(const raw of [{items:[],totalUnread:0},{items:[],total:0,totalUnread:0,error:"offline"},{items:[{...note,unread:undefined}],total:1,totalUnread:1},{items:[],total:-1,totalUnread:0}]) expect(()=>parseInbox(raw)).toThrow();
 expect(parseInbox({items:[],total:0,totalUnread:0})).toEqual({items:[],total:0,totalUnread:0});
});
it("marks read and deletes using server-confirmed writes",async()=>{
 request.mockResolvedValue({ok:true});
 await changeInbox("s","owner","read","42");await changeInbox("s","agent","read-all");await changeInbox("s","owner","delete","42");
 expect(request.mock.calls.map(c=>[c[0],c[1].method])).toEqual([["/api/owner/notifications/42/mark-read","POST"],["/api/agent/notifications/mark-all-read","POST"],["/api/owner/notifications/42","DELETE"]]);
 request.mockResolvedValue({ok:false});await expect(changeInbox("s","owner","read","42")).rejects.toThrow();
 await expect(changeInbox("s","owner","delete","../../read")).rejects.toThrow();
});
it("uses exact web destinations and rejects injected links and invalid identifiers",()=>{
 expect(noticeDestination("owner",{notificationKind:"property_approved",propertyId:17})?.href).toBe("/owner/properties/17");
 expect(noticeDestination("owner",{notificationKind:"booking_created",bookingReference:"bk_0123456789abcdefghijkl"})?.href).toContain("/checked-in/bk_");
 expect(noticeDestination("owner",{kind:"merchant_application_return",applicationId:3,relatedPropertyId:7})?.href).toBe("/owner/nrms/payments?property=7&application=3#application-status");
 expect(noticeDestination("owner",{actionUrl:"/owner/revenue/receipts/19"})?.href).toBe("/owner/revenue/receipts/19");
 for(const meta of [{actionUrl:"https://evil.test/owner/revenue/receipts/19"},{actionUrl:"//evil.test"},{actionUrl:"/owner/revenue/receipts/19?next=evil"},{kind:"property_approved",propertyId:true},{kind:"property_approved",propertyId:-3}])expect(noticeDestination("owner",meta)).toBeNull();
 expect(noticeDestination("agent",{kind:"account_document_request"})?.href).toBe("/account/agent/documents");
 expect(noticeDestination("agent",{kind:"agent_assigned",tourBookingId:5})?.href).toBe("/account/agent/tour-bookings/5");
 expect(noticeDestination("agent",{link:"/owner/properties/7"})).toBeNull();
});
it("groups by metadata without fabricating missing destinations, and keeps Tanzania dates",()=>{
 expect(topicOf(note)).toBe("Bookings");expect(topicOf({...note,meta:{kind:"owner_payout_disbursed"}})).toBe("Payments");
 expect(topicOf({...note,meta:{kind:"nrms_payment_required"}})).toBe("NRMS");expect(noticeDay(note.createdAt)).toBe("11 December 2026");
 expect(noticeDestination("owner",{})).toBeNull();
 expect(mergeInbox([note],[{...note,title:"Updated"},{...note,id:"43"}])).toHaveLength(2);
 expect(mergeInbox([note],[{...note,title:"Updated"}])[0].title).toBe("Updated");
});
it("matches the newer web's long-stay, hired-event and review flows",()=>{
 const tenancyRef="tn_0123456789abcdefghijkl",reference="er_0123456789abcdefghijklmnopqrstuv";
 expect(topicOf({...note,meta:{kind:"long_stay_reservation_received"}})).toBe("Long stays");
 expect(noticeDestination("owner",{kind:"long_stay_reservation_received",tenancyRef})).toEqual({href:`/owner/long-stays/${tenancyRef}`,label:"Review reservation"});
 expect(noticeDestination("owner",{kind:"long_stay_payment",tenancyRef:"../../other"})?.href).toBe("/owner/long-stays");
 expect(topicOf({...note,meta:{kind:"event_hire_request"}})).toBe("Hired events");
 expect(noticeDestination("owner",{kind:"event_hire_request",reference})?.href).toBe(`/owner/properties/events?tab=requests&ref=${reference}`);
 expect(noticeDestination("owner",{kind:"event_hire_returned",propertyId:7})?.href).toBe("/owner/properties/7/events");
 expect(noticeDestination("owner",{kind:"property_review_received"})?.href).toBe("/owner/reviews");
});

it("shows tour topics instead of the property-owner menu for operator accounts", () => {
  expect(topicsForRole("agent")).toEqual(["Tour bookings", "Traveller documents", "Guest cases", "Payout claims", "Packages", "Company", "Security", "Updates"]);
  for (const label of ["Properties", "Long stays", "Hired events", "NRMS"]) expect(topicsForRole("agent")).not.toContain(label);
  expect(topicsForRole("owner")).toContain("Properties");
  expect(topicOf({ ...note, meta: { notificationKind: "agent_traveller_roster_updated", memberId: "member-1" } }, "agent")).toBe("Traveller documents");
  expect(topicOf({ ...note, meta: { kind: "SUBMITTED", caseId: 12 } }, "agent")).toBe("Guest cases");
  expect(topicOf({ ...note, meta: { notificationKind: "agent_payout_approved" } }, "agent")).toBe("Payout claims");
});
