import { describe, expect, it } from "vitest";

import { noticeDays, noticeKind, noticeTime, noticeWay } from "./notice";
import type { NotificationItem } from "./types";

const make = (over: Partial<NotificationItem>): NotificationItem => ({ id: 1, title: "Update", body: "", createdAt: "2026-12-26T20:08:00Z", unread: true, ...over });

describe("notifications", () => {
  it("knows what a message is about", () => {
    expect(noticeKind(make({ title: "New sign-in to your account" }))).toBe("signIn");
    expect(noticeKind(make({ title: "Event hire request" }))).toBe("event");
    expect(noticeKind(make({ meta: { notificationKind: "long_stay_reserved" } }))).toBe("longStay");
    expect(noticeKind(make({ meta: { notificationKind: "group_stay_update" } }))).toBe("group");
    expect(noticeKind(make({ type: "ride" }))).toBe("ride");
    expect(noticeKind(make({}))).toBe("other");
  });

  it("opens the screen a message names, or the page of its kind", () => {
    expect(noticeWay(make({ meta: { action: { screen: "RideDetail", params: { id: 5 } } } }))).toMatchObject({ screen: "RideDetail", params: { id: 5 } });
    expect(noticeWay(make({ title: "New sign-in to your account" }))).toMatchObject({ screen: "AccountSecurity", params: { mode: "sessions" } });
    // A stay that is being moved opens on its move, not on the list.
    expect(noticeWay(make({ type: "booking", meta: { kind: "booking_move_choose", bookingId: 7, bookingReference: "bk_abc" } }))).toEqual({ screen: "MoveStay", params: { reference: "bk_abc" }, label: "See the move" });
    expect(noticeWay(make({ type: "booking", meta: { kind: "booking_relocated", bookingReference: "bk_abc" } }))).toMatchObject({ screen: "MoveStay", label: "See my new place" });
    expect(noticeWay(make({ type: "booking", meta: { kind: "booking_move_choose" } }))).toMatchObject({ screen: "MyBookings" });
    // The answer to a home request carries a link for the website; the app has its own page.
    expect(noticeWay(make({ type: "home_request", meta: { link: "/public/properties?twiga=open" } }))).toMatchObject({ screen: "HomeRequest" });
    expect(noticeWay(make({ meta: { action: { screen: "Payments" } } }))).toBeNull();
  });

  it("opens only our own pages", () => {
    const link = (value: unknown) => noticeWay(make({ meta: { link: value } }));
    expect(link("/account/event-requests/ev_1")).toMatchObject({ link: "/account/event-requests/ev_1" });
    expect(noticeWay(make({ title: "Event hire request", meta: { href: "/account/event-requests?tab=requests&ref=ev_1" } }))).toMatchObject({ link: "/account/event-requests?tab=requests&ref=ev_1" });
    for (const bad of ["https://bad.example/account/", "//bad.example", "/account//bad.example", "/account/../admin", "/admin/x", "javascript:alert(1)", 4, null]) expect(link(bad)).toBeNull();
  });

  it("puts messages under their day in Tanzania", () => {
    const now = Date.parse("2026-12-27T08:00:00Z");
    const items = ["2026-12-26T21:30:00Z", "2026-12-26T20:08:00Z", "2026-12-07T21:09:00Z", "2025-11-29T02:44:00Z"].map((createdAt) => ({ createdAt }));
    expect(noticeDays(items, now).map((day) => day.title)).toEqual(["Today", "Yesterday", "8 Dec", "29 Nov 2025"]);
    expect(noticeTime("2026-12-26T20:08:00Z")).toBe("23:08");
  });
});
