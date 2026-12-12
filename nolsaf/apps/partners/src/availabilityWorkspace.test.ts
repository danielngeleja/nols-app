import { beforeEach, expect, it, vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import { eatCalendarDay, nextCalendarDay, readAvailabilityCalendar, readAvailabilitySummary, roomMatchesCalendar, stayCoversDay } from "./availabilityWorkspace";
beforeEach(()=>{request.mockReset();});
it("uses Tanzania calendar days and excludes checkout day",()=>{
  expect(eatCalendarDay("2026-12-10T21:00:00Z")).toBe("2026-12-11");
  expect(stayCoversDay("2026-12-11","2026-12-10T21:00:00Z","2026-12-12T21:00:00Z")).toBe(true);
  expect(stayCoversDay("2026-12-13","2026-12-10T21:00:00Z","2026-12-12T21:00:00Z")).toBe(false);
  expect(nextCalendarDay("2026-12-31")).toBe("2027-01-01");
});
it("matches registered room aliases rather than guessing a shared prefix",()=>{
  const specs=[{roomType:"Other",otherRoomType:"Garden apartment",code:"GDN",roomsCount:2}];
  expect(roomMatchesCalendar("Garden apartment-2","GDN",specs)).toBe(true);
  expect(roomMatchesCalendar("GDN-1","GDN",specs)).toBe(true);
  expect(roomMatchesCalendar("GDNX-1","GDN",specs)).toBe(false);
  expect(roomMatchesCalendar(null,"GDN",specs)).toBe(false);
});
it("sends encoded exclusive date boundaries to the calendar API",async()=>{
  request.mockResolvedValue({bookings:[],blocks:[]});
  await readAvailabilityCalendar("session",7,"2026-12-01","2027-01-01");
  const url=new URL(request.mock.calls[0][0],"http://localhost");
  expect(url.searchParams.get("startDate")).toBe("2026-12-01T00:00:00+03:00");
  expect(url.searchParams.get("endDate")).toBe("2027-01-01T00:00:00+03:00");
});
it("uses the requested room and date range for inventory totals",async()=>{
  request.mockResolvedValue({summary:{totalRooms:3,totalBookedRooms:1,totalBlockedRooms:1,totalAvailableRooms:1},byRoomType:{}});
  await readAvailabilitySummary("session",7,"2026-12-12","2026-12-15","GDN");
  const url=new URL(request.mock.calls[0][0],"http://localhost");
  expect(url.searchParams.get("roomCode")).toBe("GDN");
  expect(url.searchParams.get("endDate")).toBe("2026-12-15T00:00:00+03:00");
});
it("rejects missing API records and totals instead of showing zero availability",async()=>{
  request.mockResolvedValue({});
  await expect(readAvailabilityCalendar("session",7,"2026-12-01","2027-01-01")).rejects.toThrow("records");
  await expect(readAvailabilitySummary("session",7,"2026-12-01","2027-01-01",null)).rejects.toThrow("totals");
});
it("does not request a same-day or reversed stay window",async()=>{
  await expect(readAvailabilitySummary("session",7,"2026-12-12","2026-12-12",null)).rejects.toThrow("end date");
  expect(request).not.toHaveBeenCalled();
});
