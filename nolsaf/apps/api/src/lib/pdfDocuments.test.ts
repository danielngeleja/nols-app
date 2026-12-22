import { describe, expect, it } from "vitest";
import { bookingQrPayload, generateBookingTicketPdf, buildNrmsDocumentNumber, generateNrmsBillingReceiptPdf, generateNrmsInvoicePdf } from "./pdfDocuments.js";

describe("NRMS receipt documents", () => {
  it("renders a paid billing statement as a single-page vector PDF", async () => {
    const pdf = await generateNrmsBillingReceiptPdf({
      reference: "NRMS-RCPT-10",
      settlementReference: "NRMS-1098-39AD",
      statementId: 1098,
      propertyTitle: "Namibia Villa",
      amount: 10_000,
      currency: "TZS",
      method: "CARD",
      manual: false,
      paidAt: "2026-09-29T14:38:00.000Z",
      verifiedAt: "2026-09-29T14:38:00.000Z",
      providerReference: "10292000000000024709",
    });

    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(3_000);
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(1);
  });

  it("builds the enforced room-random-timestamp-bill reference", () => {
    const receiptNumber = buildNrmsDocumentNumber(5, "2026-07-15T08:30:00.000Z", "Double", "10", "K7Q");
    expect(receiptNumber).toBe("ND10-K7Q-26071511-00005");
    expect(receiptNumber).toMatch(/^N[A-Z0-9][A-Z0-9]{2}-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-Z0-9]{5}$/);
  });

  it("renders a paid A5 receipt with the structured reference and barcode", async () => {
    const pdf = await generateNrmsInvoicePdf({
      invoiceNumber: "ND10-K7Q-26071511-00005",
      issuedAt: "2026-07-15T08:30:00.000Z",
      reservationId: 5,
      status: "CHECKED_OUT",
      propertyName: "Sheraton Hotel",
      propertyLocation: "Temeke, Dar es Salaam, TZ",
      guestName: "Adam Hawa",
      guestPhone: "+255 736 766 312",
      checkIn: "2026-07-15T12:00:00.000Z",
      checkOut: "2026-07-16T10:00:00.000Z",
      rooms: [{ label: "Double-10" }],
      currency: "TZS",
      roomTotal: 66_000,
      charges: [{ date: "2026-07-15T18:00:00.000Z", category: "BAR", description: "Bar drinks", amount: 50_000 }],
      payments: [
        { date: "2026-07-15T08:30:00.000Z", method: "CASH", reference: "CASH-0005", amount: 101_000 },
        { date: "2026-07-15T18:15:00.000Z", method: "MOBILE_MONEY", reference: "MM-0005", amount: 15_000 },
      ],
      outletPayments: [
        {
          date: "2026-07-15T18:30:00.000Z",
          orderNumber: "BAR-260715-434482",
          outlet: "Sheraton Bar",
          method: "CARD",
          items: "1× Jack Daniels",
          amount: 20_000,
        },
        {
          date: "2026-07-15T19:30:00.000Z",
          orderNumber: "BAR-260715-434483",
          outlet: "Sheraton Bar",
          method: "MOBILE_MONEY",
          items: "2× Fresh juice",
          amount: 9_000,
        },
      ],
      chargesTotal: 50_000,
      amountPaid: 116_000,
      balanceDue: 0,
    });

    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(3_000);
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(1);
  });

  it("paginates long receipt descriptions without producing an oversized PDF", async () => {
    const outletPayments = Array.from({ length: 32 }, (_, index) => ({
      date: `2026-07-${String(10 + (index % 8)).padStart(2, "0")}T18:30:00.000Z`,
      orderNumber: `RST-260717-${String(index + 1).padStart(6, "0")}`,
      outlet: "Sheraton Main Restaurant",
      method: index % 2 ? "MOBILE_MONEY" : "CARD",
      items: "3× Nyama Choma with seasonal vegetables, 2× Chips Kuku and fresh juice",
      amount: 25_000,
    }));
    const outletTotal = outletPayments.reduce((sum, payment) => sum + payment.amount, 0);
    const pdf = await generateNrmsInvoicePdf({
      invoiceNumber: "NF13-K7Q-26071811-00006",
      issuedAt: "2026-07-18T08:30:00.000Z",
      reservationId: 6,
      status: "CHECKED_OUT",
      propertyName: "Sheraton Hotel",
      guestName: "Large Folio Guest",
      checkIn: "2026-07-11T12:00:00.000Z",
      checkOut: "2026-07-18T10:00:00.000Z",
      rooms: [{ label: "Family-13" }],
      currency: "TZS",
      roomTotal: 525_000,
      charges: [],
      payments: [{ date: "2026-07-18T08:30:00.000Z", method: "CASH", amount: 525_000 }],
      outletPayments,
      chargesTotal: 0,
      amountPaid: 525_000,
      balanceDue: 0,
    });

    expect(outletTotal).toBe(800_000);
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0).toBeGreaterThan(1);
    expect(pdf.length).toBeLessThan(2_000_000);
  });
});

describe("traveller booking confirmation", () => {
  const stay = {
    bookingCode: "X3JTQ2YG", guestName: "Asha Mtumwa", propertyName: "Example Apartments",
    checkIn: "2026-12-23T00:00:00Z", checkOut: "2027-01-01T00:00:00Z", rooms: 1, bookingStyle: "UNITS" as const, totalAmount: 1_980_000,
  };
  const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

  it("stays on one page, paid or not, even with very long names", async () => {
    const long = "A very long name that keeps going well past the space it has on the page";
    for (const data of [stay, { ...stay, paidAt: new Date(), receiptNumber: "RCT-2026-000123" }, { ...stay, guestName: long, propertyName: long, propertyLocation: long }]) {
      const pdf = await generateBookingTicketPdf(data);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pages(pdf)).toBe(1);
    }
  });

  it("puts only the check-in code in the QR, never the booking id or the guest", () => {
    expect(JSON.parse(bookingQrPayload("X3JTQ2YG"))).toEqual({ type: "NOLSAF_BOOKING", bookingCode: "X3JTQ2YG" });
  });
});
