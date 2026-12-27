import type { AuthUser } from "./types";

export type DriverGateState =
  | "pending_kyc"
  | "action_required"
  | "rejected"
  | "suspended"
  | "terminated"
  | "ok";

/** Approval is determined by the API. Profile and document details stay editable in the app. */
export function getDriverGateState(user: AuthUser): DriverGateState {
  if (user.isDisabled) return "terminated";
  if (user.suspendedAt) return "suspended";
  if (user.kycStatus === "PENDING_KYC") return user.kycNote ? "action_required" : "pending_kyc";
  if (user.kycStatus === "REJECTED_KYC") return "rejected";
  return "ok";
}
