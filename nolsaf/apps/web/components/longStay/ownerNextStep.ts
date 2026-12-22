export type OwnerBookingTab = "overview" | "agreement" | "handover" | "money" | "activity";

type Booking = {
  status: string;
  leaseSigned?: { landlord: boolean } | null;
  landlordMoveInConfirmed?: boolean;
  needsHandover?: boolean;
  confirmBy?: string | null;
  paymentDueAt?: string | null;
  endDate?: string | null;
  /** Set while the landlord still has to answer a reported problem. */
  replyBy?: string | null;
};

export function ownerNextStep(booking: Booking, today = new Date().toISOString().slice(0, 10)): {
  who: "You" | "Tenant" | "NoLSAF" | "Scheduled" | "Complete";
  text: string;
  tab: OwnerBookingTab;
  deadline?: string | null;
} {
  switch (booking.status) {
    case "OFFERED": return { who: "You", text: "Confirm or decline the reservation", tab: "overview", deadline: booking.confirmBy };
    case "ACCEPTED": return booking.leaseSigned?.landlord
      ? { who: "Tenant", text: "Sign the tenancy agreement", tab: "agreement" }
      : { who: "You", text: "Review and sign the tenancy agreement", tab: "agreement" };
    case "AWAITING_PAYMENT": return { who: "Tenant", text: "Pay the first month and service fee through NoLSAF", tab: "money", deadline: booking.paymentDueAt };
    case "RESERVED": return { who: "Scheduled", text: "Prepare the home and keys for move-in", tab: "handover" };
    case "MOVE_IN": return booking.landlordMoveInConfirmed
      ? { who: "Tenant", text: "Confirm the handover", tab: "handover" }
      : { who: "You", text: "Confirm the move-in balance and handover", tab: "handover" };
    case "DISPUTED": return booking.replyBy
      ? { who: "You", text: "Answer the reported problem", tab: "handover", deadline: booking.replyBy }
      : { who: "NoLSAF", text: "Review the reported problem", tab: "activity" };
    case "OVERDUE":
    case "ENDING":
    case "ACTIVE":
      if (booking.needsHandover) return {
        who: "You", tab: "handover",
        text: booking.endDate && booking.endDate.slice(0, 10) <= today
          ? "Complete your handover record and review move-out"
          : "Record the balance you received at move-in",
      };
      return booking.endDate && booking.endDate.slice(0, 10) <= today
        ? { who: "You", text: "Confirm move-out once the tenant has left", tab: "handover" }
        : { who: "Scheduled", text: booking.status === "ACTIVE" ? "Tenancy in progress" : "Prepare for the scheduled move-out", tab: "handover" };
    case "CANCELLED": return { who: "Complete", text: "Reservation closed", tab: "activity" };
    case "ENDED": return { who: "Complete", text: "Tenancy ended", tab: "money" };
    default: return { who: "Scheduled", text: "See booking activity", tab: "activity" };
  }
}
