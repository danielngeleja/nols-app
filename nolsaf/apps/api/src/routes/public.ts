import { type Express, type RequestHandler } from "express";
import { maybeAuth } from "../middleware/auth.js";
import clientErrorsRouter from "./clientErrors";
import publicAvailabilityRouter from "./public.availability";
import publicAppDistributionRouter from "./public.appDistribution";
import publicBookingRouter from "./public.booking";
import publicBookingsRouter from "./public.bookings";
import publicCareersApplyRouter from "./public.careers.apply";
import publicCareersRouter from "./public.careers";
import publicDriverVerificationRouter from "./public.driverVerification";
import publicSalesCardsRouter from "./public.salesCards.js";
import { publicSalesDistributionRouter } from "./sales.distribution.js";
import { publicSalesEventsRouter } from "./sales.events.js";
import { publicEventEntriesRouter } from "./eventProgrammeSell.js";
import { publicEventDeskRouter } from "./eventProgrammeRun.js";
import publicNearRouter from "./public.near.js";
import publicLongStayRouter from "./public.longStay.js";
import publicVisitRequestsRouter from "./public.visitRequests.js";
import { router as publicEmailVerify } from "./public.email.verify";
import publicGroupStayReceiptRouter from "./public.groupStayReceipt";
import publicInvoicesRouter from "./public.invoices";
import publicNewsletterRouter from "./public.newsletter";
import publicMessageStopRouter from "./public.messageStop";
import publicVisitStepsRouter from "./public.visitSteps";
import publicNolScopeRouter from "./public.nolscope";
import publicNrmsMenuRouter from "./public.nrmsMenu";
import publicNrmsGuestRouter from "./public.nrmsGuest";
import publicNrmsPriceRouter from "./public.nrmsPrice";
import publicNrmsAgentAuthRouter from "./public.nrmsAgentAuth";
import publicNrmsRoomingListRouter from "./public.nrmsRoomingList";
import publicNrmsMasterFolioPaymentRouter from "./public.nrmsMasterFolioPayment";
import publicNrmsCalendarRouter from "./public.nrmsCalendar";
import publicNrmsProFormaRouter from "./public.nrmsProForma";
import publicNrmsSupplierOrderRouter from "./public.nrmsSupplierOrder";
import publicOwnerPayoutReceiptsRouter from "./public.ownerPayoutReceipts";
import publicPayslipsRouter from "./public.payslips";
import publicAgentsRouter from "./public.agents";
import publicPickupPointsRouter from "./public.pickupPoints";
import publicPodcastsRouter from "./public.podcasts";
import publicPropertiesRouter from "./public.properties";
import publicPropertySharesRouter from "./public.propertyShares.js";
import publicTrustVerificationRouter from "./public.trustVerification.js";
import publicReportsRouter from "./public.reports";
import publicServiceAvailabilityRouter from "./public.service-availability";
import publicSupportRouter from "./public.support";
import publicTourBookingsRouter from "./public.tourBookings";
import publicTourVisaItinerariesRouter from "./public.tourVisaItineraries";
import publicTourismSitesRouter from "./public.tourismSites";
import publicTripSharesRouter from "./public.tripShares";
import publicUpdatesRouter from "./public.updates";

export function registerPublicEmailVerifyRoute(app: Express): void {
  app.use("/api", publicEmailVerify);
}

export function registerPublicCareerRoutes(app: Express): void {
  app.use("/api/careers/apply", publicCareersApplyRouter);
  app.use("/api/public/careers", publicCareersRouter);
}

export function registerPublicContentRoutes(app: Express): void {
  app.use("/api/public", maybeAuth as RequestHandler);
  app.use("/api/client-errors", maybeAuth as RequestHandler, clientErrorsRouter);
  app.use("/api/public/support", publicSupportRouter);
  app.use("/api/public/app-distribution", publicAppDistributionRouter);
  app.use("/api/public/updates", publicUpdatesRouter);
  app.use("/api/public/newsletter", publicNewsletterRouter);
  app.use("/api/public/message-stop", publicMessageStopRouter);
  app.use("/api/public/visit-steps", publicVisitStepsRouter);
  app.use("/api/public/podcasts", publicPodcastsRouter);
  app.use("/api/public/booking", publicBookingRouter);
  app.use("/api/public/bookings", publicBookingsRouter);
  app.use("/api/public/service-availability", publicServiceAvailabilityRouter);
  app.use("/api/public/invoices", publicInvoicesRouter);
  app.use("/api/public/owner-payout-receipts", publicOwnerPayoutReceiptsRouter);
  app.use("/api/public/payslips", publicPayslipsRouter);
  app.use("/api/public/reports", publicReportsRouter);
  app.use("/api/public/group-stays/receipt", publicGroupStayReceiptRouter);
  app.use("/api/public/pickup-points", publicPickupPointsRouter);
  // Mounted on its own path so share tokens never collide with the
  // /:idOrSlug matcher inside the properties router.
  app.use("/api/public/verify", publicTrustVerificationRouter);
  app.use("/api/public/property-shares", publicPropertySharesRouter);
  app.use("/api/public/properties", publicPropertiesRouter);
  app.use("/api/public/tourism-sites", publicTourismSitesRouter);
  app.use("/api/public/trip-shares", publicTripSharesRouter);
  app.use("/api/public/nolscope", publicNolScopeRouter);
  app.use("/api/public/nrms/guest", publicNrmsGuestRouter);
  app.use("/api/public/nrms/price", publicNrmsPriceRouter);
  // Mounted before the menu router so /nrms/rooming-lists/* never falls through
  // to its parameterized routes.
  app.use("/api/public/nrms/rooming-lists", publicNrmsRoomingListRouter);
  app.use("/api/public/nrms/master-folio-payments", publicNrmsMasterFolioPaymentRouter);
  app.use("/api/public/nrms/pro-formas", publicNrmsProFormaRouter);
  app.use("/api/public/nrms/supplier-orders", publicNrmsSupplierOrderRouter);
  // Also ahead of the menu router, whose /:token routes would otherwise swallow it.
  app.use("/api/public/nrms/calendars", publicNrmsCalendarRouter);
  // Ahead of the menu catch-all so /nrms/agent/* is not swallowed by /:token routes.
  app.use("/api/public/nrms/agent", publicNrmsAgentAuthRouter);
  app.use("/api/public/nrms", publicNrmsMenuRouter);
  app.use("/api/public/agents", publicAgentsRouter);
  app.use("/api/public/tour-bookings", publicTourBookingsRouter);
  app.use("/api/public/tour-visa-itineraries", publicTourVisaItinerariesRouter);
  app.use("/api/public/driver-verification", publicDriverVerificationRouter);
  app.use("/api/public/sales-cards", publicSalesCardsRouter);
  app.use("/api/public/sales-portfolios", publicSalesDistributionRouter);
  app.use("/api/public/event-stays", publicSalesEventsRouter);
  app.use("/api/public/event-entries", publicEventEntriesRouter);
  app.use("/api/public/event-desk", publicEventDeskRouter);
  app.use("/api/public/near", publicNearRouter);
  // Owners asking for a NoLSAF visit (docs/SALES_VISIT_REQUESTS.md).
  app.use("/api/public/visit-requests", publicVisitRequestsRouter);
  app.use("/api/public/long-stay", publicLongStayRouter);
}

export function registerPublicAvailabilityRoute(app: Express): void {
  app.use("/api/public/availability", maybeAuth as RequestHandler, publicAvailabilityRouter as RequestHandler);
}
