import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
import { getEmailVerificationEmail, getPasswordChangedConfirmationEmail, getPasswordResetEmail } from "./authEmailTemplates.js";
import * as booking from "./bookingEmailTemplates.js";
import { nrmsStaffInviteEmail } from "./nrmsStaffEmails.js";
import { resumeFault, resumeName } from "./resumeFile.js";
import { sanitizeText } from "./sanitize.js";
import { tourGuestExtras } from "./tourGuestExtras.js";

const EVIL = `Asha <a href="https://fake.example">Pay here</a><img src=x onerror=alert(1)>`;
const OPEN = `Asha <a href=https://fake.example `;

describe("text a stranger typed", () => {
  it.each([
    ["Asha <b>Juma</b>", "Asha Juma"],
    ["<script>alert(1)</script>", "alert(1)"],
    ["<<b>script>x", "script>x"],
    ["<<a href=x", "a href=x"],
    ["<a href=https://fake.example ", "a href=https://fake.example "],
    ["<img src=x onerror=alert(1)//", "img src=x onerror=alert(1)//"],
    ["<\u0000script", "script"],
    ["invoice\u202Efdp.exe", "invoicefdp.exe"],
    ["we are < 5, I <3 it & 4 > 2", "we are < 5, I <3 it & 4 > 2"],
    ["line one\nline two\ttab", "line one\nline two\ttab"],
    ["Zoë Ng'ambo-Mwita 👨‍👩‍👧", "Zoë Ng'ambo-Mwita 👨‍👩‍👧"],
  ])("%j becomes %j", (given, kept) => expect(sanitizeText(given)).toBe(kept));

  it("never leaves the start of a tag, and stays quick on a huge value", () => {
    for (const v of [EVIL, OPEN, "<<<<svg/onload=1", "<!--x", "</p", "<?php"]) expect(sanitizeText(v)).not.toMatch(/<[a-z/!?]/i);
    const start = Date.now();
    for (const v of ["<".repeat(100_000), "<a".repeat(50_000), "<a>".repeat(33_000)]) sanitizeText(v);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("emails", () => {
  const day = new Date("2027-01-06T00:00:00Z");
  const base = { bookingId: 1, checkIn: day, checkOut: day, startDate: day, paidAt: day, totalAmount: 10, depositAmount: 10, netPayable: 10, travelerCount: 2, roomsNeeded: 2, currency: "TZS" };
  const sent = (typed: string) => {
    const words = { guestName: typed, propertyName: typed, ownerName: typed, operatorName: typed, tourTitle: typed, destination: typed, cancelReason: typed, refundNote: typed, checkinCode: typed, bookingCode: typed, invoiceNumber: typed, receiptNumber: typed, paymentMethod: typed };
    return [
      ...Object.values(booking).filter((make): make is any => typeof make === "function").map((make: any) => make({ ...base, ...words })),
      getEmailVerificationEmail(typed, "https://www.nolsaf.com/v"), getPasswordResetEmail(typed, "https://www.nolsaf.com/r"),
      getPasswordChangedConfirmationEmail({ name: typed, email: typed, changedAt: day, device: typed, ipAddress: typed, securityUrl: "https://www.nolsaf.com/s" }),
      nrmsStaffInviteEmail({ staffName: typed, propertyTitle: typed, role: typed, outletName: typed, assignedByName: typed, confirmUrl: "https://www.nolsaf.com/c" }),
    ].map((mail) => mail.html as string);
  };

  it.each([EVIL, OPEN])("shows %j as plain words, never as a link or picture", (typed) => {
    const mails = sent(typed);
    expect(mails).toHaveLength(12);
    for (const html of mails) {
      expect(html).toContain("Asha &lt;a href=");
      expect(html).not.toMatch(/<(a|img)[^>]*(fake\.example|onerror)/i);
    }
  });

  it("keeps an ordinary name readable, and the subject as typed", () => {
    const mail = booking.getOwnerNewBookingEmail({ ...base, ownerName: "Neema", propertyName: "Mama's & Sons" });
    expect(mail.subject).toBe("New booking at Mama's & Sons");
    expect(mail.html).toContain("Mama&#39;s &amp; Sons");
    expect(mail.html).not.toContain("&amp;amp;");
  });
});

describe("extras on a tour booking", () => {
  it("drops every note that only NoLSAF may write", () => {
    const planted = { pickupValidation: { status: "VERIFIED" }, pickupValidationOperator: {}, timelineParticipants: [{ userId: 9 }], timelineEventRatings: {}, activityProgress: {}, groupMembers: [{}], paymentAccess: {}, revenueHistory: [], agentCompletionRating: 5, travellerDocuments: [{ url: "https://fake.example" }] };
    expect(tourGuestExtras({ ...planted, sex: "F" })).toEqual({ sex: "F" });
  });

  it("keeps what the website and the phone app send", () => {
    const sent = { departureAirport: { id: "jro", label: "Kilimanjaro International", shortLabel: "Kilimanjaro", city: "Moshi", iataCode: "JRO", lat: -3.42, lng: 37.07 }, hotelLodgeBooking: { wantsToBookViaNolsaf: true }, sex: "M" };
    expect(tourGuestExtras(sent)).toEqual(sent);
    expect(tourGuestExtras({ departureAirport: null, sex: null })).toEqual({ departureAirport: null, sex: null });
  });

  it.each([undefined, null, "x", 7, [1], { departureAirport: "JRO" }, { departureAirport: { id: { $gt: "" }, label: [] } }, JSON.parse('{"__proto__":{"pickupValidation":1}}')])("answers %j without failing", (value) => {
    const read = tourGuestExtras(value) as any;
    expect(read.departureAirport ?? null).toBeNull();
    expect(read.pickupValidation).toBeUndefined();
  });
});

describe("a CV", () => {
  const PDF = "application/pdf", DOC = "application/msword", DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const zip = (...names: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(names.join(" "))]);
  const ole = (...names: string[]) => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), ...names.map((n) => Buffer.from(n, "utf16le"))]);

  it("accepts real files", () => {
    expect(resumeFault(PDF, Buffer.from("%PDF-1.7 hello"))).toBeNull();
    expect(resumeFault(DOCX, zip("[Content_Types].xml", "word/document.xml"))).toBeNull();
    expect(resumeFault(DOC, ole("WordDocument"))).toBeNull();
  });

  it.each([
    ["a program called cv.pdf", PDF, Buffer.from("MZ\x90\x00 This program")],
    ["a web page called cv.pdf", PDF, Buffer.from("<html><script>alert(1)</script>")],
    ["an Excel file called cv.docx", DOCX, zip("xl/workbook.xml")],
    ["a Word file called cv.pdf", PDF, zip("word/document.xml")],
    ["an empty file", PDF, Buffer.alloc(0)],
    ["a Word file with macros", DOCX, zip("word/document.xml", "word/vbaProject.bin")],
    ["an old Word file with macros", DOC, ole("WordDocument", "_VBA_PROJECT")],
    ["another type", "text/html", Buffer.from("%PDF-1.7")],
  ])("refuses %s", (_what, type, bytes) => expect(resumeFault(type, bytes)).toEqual(expect.any(String)));

  it("gives the file a safe name", () => {
    expect(resumeName("../../etc/Asha CV.pdf")).toBe("Asha CV.pdf");
    expect(resumeName("C:\\x\\cv\u202Efdp.exe\r\n")).toBe("cvfdp.exe");
    expect(resumeName("<>")).toBe("cv");
  });
});
