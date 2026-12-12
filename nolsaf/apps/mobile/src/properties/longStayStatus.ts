export function stayStatus(status: string, signed: boolean) {
  switch (status) {
    case "OFFERED": return "Waiting for landlord";
    case "ACCEPTED": return signed ? "Waiting for landlord to sign" : "Review and sign lease";
    case "AWAITING_PAYMENT": return "Payment due";
    case "RESERVED": return "Reserved";
    case "MOVE_IN": return "Move-in";
    case "ACTIVE": return "Active lease";
    case "DISPUTED": return "Problem under review";
    case "ENDING": return "Lease ending";
    case "OVERDUE": return "Move-out overdue";
    case "ENDED": return "Completed";
    case "CANCELLED": return "Cancelled";
    default: return "Reservation";
  }
}
