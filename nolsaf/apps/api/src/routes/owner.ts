import { type Express, type RequestHandler } from "express";
import requireRole from "../middleware/auth";
import { router as ownerBookingsRouter } from "./owner.booking";
import { router as ownerEmail } from "./owner.email.verify";
import ownerGroupStaysClaimsRouter from "./owner.groupStays.claims";
import ownerGroupStaysRouter from "./owner.groupStays";
import ownerInvoicesRouter from "./owner.invoices";
import ownerPayoutsRouter from "./owner.payouts.js";
import ownerSalesConfirmationsRouter from "./owner.salesConfirmations.js";
import ownerReviewsRouter from "./owner.reviews.js";
import ownerNotificationsRouter from "./owner.notifications";
import { router as ownerPhone } from "./owner.phone.verify";
import { router as ownerProperties } from "./owner.properties";
import { router as ownerPropLayout } from "./owner.properties.layout";
import { router as ownerReports } from "./owner.reports";
import { router as ownerRevenue } from "./owner.revenue";
import ownerAvailabilityRouter from "./owner.availability";
import ownerLongStayRouter from "./owner.longStay.js";
import { ownerEventProgrammesRouter } from "./eventProgrammes.js";
import { ownerProgrammeJoinRouter } from "./eventProgrammeJoin.js";
import { ownerEventHireRouter } from "./eventHire.js";
import ownerApprovedEventHireRouter from "./owner.eventHire.js";
import { ownerEventOperationsRouter } from "./eventHire.operations.js";
import { ownerEventRequestsRouter, ownerEventAvailabilityRouter } from "./eventHire.requests.js";
import ownerNrmsRouter from "./owner.nrms";
import ownerNrmsRoomsRouter from "./owner.nrms.rooms";
import ownerNrmsCalendarRouter from "./owner.nrms.calendar";
import ownerNrmsReservationsRouter from "./owner.nrms.reservations";
import ownerNrmsGroupBlocksRouter from "./owner.nrms.groupBlocks";
import ownerNrmsAgentsRouter from "./owner.nrms.agents";
import ownerNrmsRoomingListRouter from "./owner.nrms.roomingList";
import ownerNrmsGuestsRouter from "./owner.nrms.guests";
import ownerNrmsSmsRouter from "./owner.nrms.sms";
import ownerNrmsBillingRouter from "./owner.nrms.billing";
import ownerPaymentsMerchantRouter from "./owner.payments.merchant.js";
import ownerNrmsReportsRouter from "./owner.nrms.reports";
import ownerNrmsSalesChannelsRouter from "./owner.nrms.salesChannels";
import ownerNrmsSalesPerformanceRouter from "./owner.nrms.salesPerformance";
import ownerNrmsFinanceRouter from "./owner.nrms.finance";
import ownerNrmsFiscalRouter from "./owner.nrms.fiscal";
import ownerNrmsGuideRouter from "./owner.nrms.guide";
import ownerNrmsChannelsRouter from "./owner.nrms.channels";
import ownerNrmsMarketReadinessRouter from "./owner.nrms.market-readiness";
import ownerNrmsInquiriesRouter from "./owner.nrms.inquiries";
import ownerNrmsMessagingRouter from "./owner.nrms.messaging";
import ownerNrmsRateRequestsRouter from "./owner.nrms.rateRequests";
import nrmsPaymentsRouter from "./nrms.payments";
import nrmsOperationsRouter from "./nrms.operations";
import nrmsStockRouter from "./nrms.stock";
import nrmsStockOperationsRouter from "./nrms.stock.operations";
import nrmsStockCountsRouter from "./nrms.stock.counts";
import nrmsStockPurchasingRouter from "./nrms.stock.purchasing";
import nrmsStockPayablesRouter from "./nrms.stock.payables";
import nrmsStockInsightsRouter from "./nrms.stock.insights";

export function registerOwnerPropertyRoutes(app: Express): void {
  app.use("/api/owner/event-hire", ownerApprovedEventHireRouter as RequestHandler);
  app.use("/api/owner/event-hire", ownerEventOperationsRouter as RequestHandler);
  app.use("/owner/properties", ownerProperties);
  app.use("/owner/properties", ownerPropLayout);
  app.use("/api/owner/properties", ownerProperties);
  app.use("/api/owner/properties", ownerPropLayout);
  // Hire for events add-on (docs/SALES_AGENCY_EVENT_HIRE_STRATEGY.md).
  app.use("/api/owner/properties", ownerEventHireRouter as RequestHandler);
  app.use("/api/owner/properties", ownerEventAvailabilityRouter as RequestHandler);
  app.use("/api/owner/event-requests", ownerEventRequestsRouter as RequestHandler);
}

export function registerOwnerReportsRoute(app: Express): void {
  app.use("/api/owner/reports", requireRole("OWNER") as RequestHandler, ownerReports);
}

export function registerOwnerBusinessRoutes(app: Express): void {
  app.use("/api/nrms/payments", nrmsPaymentsRouter as RequestHandler);
  app.use("/api/nrms/operations", nrmsOperationsRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockOperationsRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockCountsRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockPurchasingRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockPayablesRouter as RequestHandler);
  app.use("/api/nrms/stock", nrmsStockInsightsRouter as RequestHandler);
  app.use("/api/owner/revenue", requireRole("OWNER") as RequestHandler, ownerRevenue);
  app.use("/api/owner/notifications", requireRole("OWNER") as RequestHandler, ownerNotificationsRouter as RequestHandler);
  app.use("/api/owner/availability", ownerAvailabilityRouter as RequestHandler);
  app.use("/api/owner/long-stay", ownerLongStayRouter as RequestHandler);
  app.use("/api/owner/programmes", ownerEventProgrammesRouter as RequestHandler);
  app.use("/api/owner/programmes", ownerProgrammeJoinRouter as RequestHandler);
  // NRMS (doc section 12): rooms router mounted first so /nrms/rooms/* never
  // falls through to the enrollment router's parameterized routes.
  app.use("/api/owner/nrms/rooms", ownerNrmsRoomsRouter as RequestHandler);
  app.use("/api/owner/nrms/calendar", ownerNrmsCalendarRouter as RequestHandler);
  app.use("/api/owner/nrms/reservations", ownerNrmsReservationsRouter as RequestHandler);
  app.use("/api/owner/nrms/group-blocks", ownerNrmsGroupBlocksRouter as RequestHandler);
  app.use("/api/owner/nrms/agents", ownerNrmsAgentsRouter as RequestHandler);
  app.use("/api/owner/nrms/rooming-lists", ownerNrmsRoomingListRouter as RequestHandler);
  app.use("/api/owner/nrms/guests", ownerNrmsGuestsRouter as RequestHandler);
  app.use("/api/owner/nrms/sms", ownerNrmsSmsRouter as RequestHandler);
  app.use("/api/owner/nrms/billing", ownerNrmsBillingRouter as RequestHandler);
  app.use("/api/owner/payments/merchant", ownerPaymentsMerchantRouter as RequestHandler);
  app.use("/api/owner/nrms/reports", ownerNrmsReportsRouter as RequestHandler);
  app.use("/api/owner/nrms/sales-channels", ownerNrmsSalesChannelsRouter as RequestHandler);
  // No requireRole("OWNER") here: the report is guarded per property by
  // sales.analytics.read, which a sales executive holds for their own numbers.
  app.use("/api/owner/nrms/sales-performance", ownerNrmsSalesPerformanceRouter as RequestHandler);
  app.use("/api/owner/nrms/finance", ownerNrmsFinanceRouter as RequestHandler);
  app.use("/api/owner/nrms/fiscal", ownerNrmsFiscalRouter as RequestHandler);
  app.use("/api/owner/nrms/guide", ownerNrmsGuideRouter as RequestHandler);
  app.use("/api/owner/nrms/channels", ownerNrmsChannelsRouter as RequestHandler);
  app.use("/api/owner/nrms/market-readiness", ownerNrmsMarketReadinessRouter as RequestHandler);
  app.use("/api/owner/nrms/inquiries", ownerNrmsInquiriesRouter as RequestHandler);
  app.use("/api/owner/nrms/messaging", ownerNrmsMessagingRouter as RequestHandler);
  app.use("/api/owner/nrms/rate-requests", ownerNrmsRateRequestsRouter as RequestHandler);
  app.use("/api/owner/nrms", ownerNrmsRouter as RequestHandler);
}

export function registerOwnerContactRoutes(app: Express): void {
  app.use("/api/owner/phone", ownerPhone);
  app.use("/api/owner/email", ownerEmail);
}

export function registerOwnerBookingRoutes(app: Express): void {
  app.use("/owner/bookings", ownerBookingsRouter);
  app.use("/api/owner/bookings", ownerBookingsRouter);
  app.use("/owner/invoices", ownerInvoicesRouter as RequestHandler);
  app.use("/api/owner/invoices", ownerInvoicesRouter as RequestHandler);
  app.use("/owner/payouts", ownerPayoutsRouter as RequestHandler);
  app.use("/api/owner/payouts", ownerPayoutsRouter as RequestHandler);
  app.use("/api/owner/sales-confirmations", ownerSalesConfirmationsRouter as RequestHandler);
  app.use("/api/owner/reviews", ownerReviewsRouter as RequestHandler);
  app.use("/owner/group-stays", ownerGroupStaysRouter as RequestHandler);
  app.use("/api/owner/group-stays", ownerGroupStaysRouter as RequestHandler);
  app.use("/owner/group-stays/claims", ownerGroupStaysClaimsRouter as RequestHandler);
  app.use("/api/owner/group-stays/claims", ownerGroupStaysClaimsRouter as RequestHandler);
}
