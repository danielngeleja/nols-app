import { describe, expect, it } from "vitest";
import { accountHref, bookingKey, bookingReturnPath, forgetBookingDetails, isBookingReturn, keepBookingDetails, linkBookingTabs, readBookingDetails, secureAccountHref, stayInAddress, tourReturnPath, type GuestDetails } from "./bookingDetails";
import { validatedPostAuthTarget } from "./postAuthRouting";

const guest: GuestDetails = { name: "Sample Guest", phone: "+255700000000", email: "", nationality: "Kenyan", sex: "Female", ride: null };
const box = () => { const all = new Map<string, string>(); return { getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v), removeItem: (k: string) => void all.delete(k) }; };

describe("booking details through sign in", () => {
  it("come back for the same property only", () => {
    const store = box();
    expect(keepBookingDetails("inn-1", guest, true, store, 1000)).toBe(true);
    expect(readBookingDetails("inn-1", store, 2000)?.guest).toEqual(guest);
    expect(readBookingDetails("inn-2", store, 2000)).toBeNull();
    expect(readBookingDetails(undefined, store, 2000)?.asked).toBe(true);
    forgetBookingDetails(store);
    expect(readBookingDetails("inn-1", store, 2000)).toBeNull();
  });
  it("are dropped after two hours or when broken, and never break the page", () => {
    const store = box();
    keepBookingDetails("inn-1", guest, true, store, 0);
    expect(readBookingDetails("inn-1", store, 2 * 60 * 60 * 1000)).toBeNull();
    expect(store.getItem("nolsaf:booking-details")).toBeNull();
    store.setItem("nolsaf:booking-details", "{broken");
    expect(readBookingDetails("inn-1", store, 1)).toBeNull();
    expect(keepBookingDetails("inn-1", guest, true, null)).toBe(false);
  });
  it("reach another tab of this browser for the same booking only", async () => {
    const next = "/public/booking/confirm?property=inn-1", first = box(), second = box(), other = box();
    keepBookingDetails("inn-1", guest, true, first);
    const stop = [linkBookingTabs(next, first), linkBookingTabs(next, second), linkBookingTabs("/public/booking/confirm?property=inn-2", other)];
    await expect.poll(() => readBookingDetails("inn-1", second)?.guest).toEqual(guest);
    expect(other.getItem("nolsaf:booking-details")).toBeNull();
    stop.forEach((end) => end?.());
  });
  it("work for a tour, and never mix two tours", () => {
    const store = box(), path = tourReturnPath("?agentKey=op1&packageId=p1&ag=x", 6), key = bookingKey(new URLSearchParams(path.split("?")[1]));
    expect(path).toBe("/public/booking/tour-confirm?agentKey=op1&packageId=p1&ag=x&travelers=6");
    expect(isBookingReturn(path)).toBe(true);
    keepBookingDetails(key, { ...guest, tour: { date: "2027-02-10", airport: "jro" } }, true, store);
    expect(readBookingDetails(key, store)?.guest.tour).toEqual({ date: "2027-02-10", airport: "jro" });
    expect(readBookingDetails(bookingKey(new URLSearchParams("agentKey=op1&packageId=p2")), store)).toBeNull();
    expect(bookingKey(new URLSearchParams("agentKey=op1"))).toBe("");
  });
  it("keep the way back through the owner security step", () => {
    expect(secureAccountHref("/public/booking/confirm?property=inn-1")).toBe("/account/secure-your-account?next=%2Fpublic%2Fbooking%2Fconfirm%3Fproperty%3Dinn-1");
    expect(secureAccountHref("https://bad.test")).toBe("/account/secure-your-account");
  });
  it("return to the dates and room chosen last, with no personal detail in the address", () => {
    const path = bookingReturnPath("?property=inn-1&checkIn=2027-02-06&checkOut=2027-02-08&roomIndex=0", { checkIn: "2027-02-07", checkOut: "2027-02-09", adults: 2, children: 1, pets: 0, rooms: 1 }, { code: "SUITE", index: null });
    expect(path).toBe("/public/booking/confirm?property=inn-1&checkIn=2027-02-07&checkOut=2027-02-09&adults=2&children=1&pets=0&rooms=1&roomCode=SUITE");
    expect(isBookingReturn(path)).toBe(true);
    expect(isBookingReturn("//bad.test/public/booking/confirm?x")).toBe(false);
    expect(isBookingReturn("/public/group-stays")).toBe(true);
    expect(isBookingReturn("/public/group-stays?returnTo=%2Fpublic%2Fevents%2Fx")).toBe(true);
    expect(isBookingReturn("/public/group-stays-x")).toBe(false);
    for (const role of ["USER", "CUSTOMER", "OWNER", "DRIVER", "AGENT", "ADMIN"]) {
      const login = new URL(accountHref("login", path), "https://sample.test").searchParams;
      expect(validatedPostAuthTarget(login.get("next"), login.get("role") ?? "", role)).toBe(path);
    }
  });
  it("read the stay from the address, and show nothing when the dates are unclear", () => {
    const read = (query: string) => stayInAddress(new URLSearchParams(query));
    expect(read("checkIn=2026-12-28&checkOut=2026-12-30&adults=2")).toEqual({ main: "28 to 30 Dec", sub: "2 nights, 2 guests" });
    expect(read("checkIn=2026-12-31&checkOut=2027-01-01")).toEqual({ main: "31 Dec to 1 Jan", sub: "1 night, 1 guest" });
    expect(read("checkIn=2026-12-27T21:00:00.000Z&checkOut=2026-12-29T21:00:00.000Z&adults=2&children=1")).toEqual({ main: "28 to 30 Dec", sub: "2 nights, 3 guests" });
    for (const query of ["", "checkIn=2026-12-30&checkOut=2026-12-28", "checkIn=x&checkOut=2026-12-28", "checkIn=2026-13-45T99:00&checkOut=2026-12-28"]) expect(read(query)).toEqual({});
  });
});
