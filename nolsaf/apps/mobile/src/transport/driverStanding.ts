import { apiRequest } from "../lib/apiClient";

type Answer = { ok: boolean; driver?: { status?: string; reason?: string | null } };

/** approved: may drive. review: the licence is being looked at. stopped: may not drive. unknown: no clear answer. */
export type DriverStanding = "approved" | "review" | "stopped" | "unknown";

/** What NoLSAF says about this driver at this moment, never a saved answer. */
export const fetchDriverStanding = (code: string) => apiRequest<Answer>(`/api/public/driver-verification/${encodeURIComponent(code)}`);

export function driverStanding(answer: Answer): DriverStanding {
  if (!answer.ok || !answer.driver) return "unknown";
  if (answer.driver.status === "ACTIVE") return "approved";
  if (answer.driver.status !== "NOT_ACTIVE") return "unknown";
  return answer.driver.reason === "LICENCE_REVIEW" ? "review" : "stopped";
}
