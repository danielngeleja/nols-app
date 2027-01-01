import type { RideStart } from "../transport";
import type { NearAsk, NearDates } from "../near/nearPlace";

export type RootStackParamList = {
  Onboarding: undefined;
  Login: undefined;
  ForgotPassword: undefined;
  Register: { ref?: string } | undefined;
  CostCalculator: undefined;
  MyRides: undefined;
  /**
   * Customer record screens receive the row id (for in-app state and older
   * APIs) plus `ref`, the opaque reference the API resolves (bk_, tr_, gs_, rd_).
   * API calls send `ref` when present, so paths do not carry database ids.
   */
  RideDetail: { id: number; ref?: string | null };
  MyBookings: undefined;
  CancelBooking: {
    /** The stay's opaque reference; its code when only that is known, as from a reminder. */
    reference?: string | null;
    bookingCode?: string;
    /** Shown in the header while the lookup resolves. */
    propertyTitle?: string;
  };
  /** The host cannot take the guest: say so, choose another place, and follow the move. `reference` is the stay's opaque one. */
  MoveStay: { reference: string; title?: string };
  MyCancellations: undefined;
  CancellationDetail: { id: number | string };
  AddTransport: {
    bookingId: number;
    bookingRef?: string | null;
    propertyId?: number | null;
    propertyTitle: string;
    /** Where the ride starts, when already said. */
    way?: RideStart;
  };
  /** Pays for a ride added to a booked stay. */
  RidePayment: { id: number; ref?: string | null };
  Account: undefined;
  AccountPreferences: undefined;
  /** Karibu travel story; `focus: "preferences"` scrolls to the preferences card. */
  KaribuStory: { focus?: "preferences" } | undefined;
  PrivacyData: undefined;
  BusinessAccess: undefined;
  Notifications: { notificationId?: number } | undefined;
  SafetyCenter: undefined;
  SavedProperties: undefined;
  AccountSecurity: { mode: "password" | "passkeys" | "2fa" | "applock" | "sessions" | "logins" };
  AccountResources: { mode: "policies" | "help" | "support" };
  Policy: { policy: string };
  /** A part by its id, or only a clause: its part is then found. */
  PolicyPart: { policy: string; part?: string; clause?: string };
  HelpTopic: { topic: string; question?: string };
  TravellerGroups: { tourBookingId?: number; tourBookingRef?: string | null; tourBookingTitle?: string } | undefined;
  GroupStayRequest: undefined;
  MyGroupStays: undefined;
  GroupStayDetail: { id: number; ref?: string | null };
  GroupStayDeposit: { id: number; ref?: string | null };
  ProfileCompletion: { verifyPhone?: boolean } | undefined;
  Payments: undefined;
  VerifiedStays:
    | {
        region?: string;
        propertyType?: "HOTEL" | "LODGE" | "APARTMENT" | "VILLA" | "GUEST_HOUSE" | "BUNGALOW" | "CABIN" | "HOMESTAY" | "CONDO" | "HOUSE";
      }
    | undefined;
  LongStays: undefined;
  /** "New to Tanzania?": name the place you come for, or touch it on the map. */
  PlaceFinder: { per?: "night" | "month"; dates?: NearDates } | undefined;
  /** The stays around that place, on the map. */
  NearStays: { ask: NearAsk; dates?: NearDates };
  /** What NoLSAF should find near it. */
  FindHome: { ask: NearAsk; dates?: NearDates };
  /** Where that request stands, and the places we found. */
  HomeRequest: undefined;
  /** Every event still to come. */
  Events: undefined;
  /** One event. `name` is shown while it loads. */
  Event: { slug: string; name?: string; /** From a shared link: the partner's code, the city and where it was shared. */ by?: string; city?: string; channel?: string };
  /** Tickets bought with a stay. `order` is the opaque key inside their link. */
  EventTickets: { order: string };
  LongStayReservation: {
    property: string;
    title: string;
    availableFrom: string;
    minTermMonths: number;
    maxTermMonths: number | null;
    /** The unit type, where a home lets more than one by the month. */
    roomCode?: string | null;
    /** What the tenant brings, when the owner said it. */
    brings?: string[];
  };
  MyLongStays: undefined;
  LongStayBooking: { ref: string };
  LongStayIdentity: undefined;
  TourPackages: undefined;
  /** `operatorKey` (the opaque public key) is how the operator is loaded; `agentId` is still sent in the booking body. */
  TourOperator: { agentId: number; operatorKey?: string | null; operatorName?: string };
  TourPackageDetail: { agentId: number; operatorKey?: string | null; packageId: string | number | null; operatorName?: string };
  TourBookingReview: { agentId: number; operatorKey?: string | null; packageId: string | number; packageName?: string; operatorName?: string };
  TourBookingPayment: { bookingId: number; accessToken: string };
  MyTours: undefined;
  TourDetail: { id: number; ref?: string | null };
  /**
   * `slug` (title plus the property's public key) is how the API finds a stay;
   * the numeric id is kept for in-app state (saved, availability) and as a
   * fallback for an older API. Always pass the slug when the card has one; a
   * card that has only the slug leaves the id out, and the stay brings it.
   */
  PropertyDetail: { id?: number; slug?: string; title?: string; startBooking?: boolean; /** Open on the monthly rent of a place let both ways. */ monthly?: boolean; /** The dates chosen on the list. */ checkIn?: string; checkOut?: string; /** The event this stay is chosen for. */ eventSlug?: string };
  /**
   * Public certificate view. `token` is the signed `t` value from a
   * /verify/property link, which is also what the printed QR code encodes.
   */
  PropertyVerification: { token: string };
  /**
   * Guest menu. `token` is an NRMS order-point token: a PREVIEW point for
   * read-only browsing, or the guest's own ROOM point while checked in. The
   * server decides which, so the screen never has to trust the caller.
   */
  NrmsMenu: { token: string; title?: string };
  BookingReview: {
    propertyId: number;
    /** Public slug used to load the stay; see PropertyDetail. */
    propertySlug?: string;
    propertyTitle?: string;
    /** roomsSpec index preselected from detail; legacy room type/code is also accepted. */
    roomCode?: string | null;
    /** Preselected dates as YYYY-MM-DD, if the guest already picked them. */
    checkIn?: string | null;
    checkOut?: string | null;
    /** The event the guest came from: the stay is for it even when nobody in the group runs. */
    eventSlug?: string;
  };
  BookingPayment: {
    invoiceId: number;
    accessToken: string;
  };
  Search:
    | {
        destination?: string;
        filter?: "all" | "stays" | "tours" | "places";
        /** They touched a search box, so the keyboard opens at once. */
        typing?: boolean;
        city?: string;
        propertyType?: "HOTEL" | "LODGE" | "APARTMENT" | "VILLA" | "GUEST_HOUSE" | "BUNGALOW" | "CABIN" | "HOMESTAY" | "CONDO" | "HOUSE";
      }
    | undefined;
};
