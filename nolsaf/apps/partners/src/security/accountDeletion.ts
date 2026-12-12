import { apiRequest } from "@nolsaf/native-ui";
export type DeletionBlocker = { code: string; title: string; count: number; action: string; href: string };
export type DeletionReview = { eligible: boolean; confirmationName: string; blockers: DeletionBlocker[]; checkedAt: string };
export function parseDeletionReview(value: unknown): DeletionReview {
  const r = value as DeletionReview;
  if (!r || typeof r.eligible !== "boolean" || typeof r.confirmationName !== "string" || typeof r.checkedAt !== "string" || !Number.isFinite(Date.parse(r.checkedAt)) || !Array.isArray(r.blockers)
    || r.blockers.some(b => !b || typeof b.code !== "string" || !b.code || typeof b.title !== "string" || !b.title || typeof b.action !== "string" || !b.action || typeof b.href !== "string" || !b.href.startsWith("/") || b.href.startsWith("//") || !Number.isSafeInteger(b.count) || b.count < 1)
    || r.eligible !== (r.blockers.length === 0) || (r.eligible && !r.confirmationName.trim())) throw new Error("The server could not confirm whether your account can be closed. Refresh the review.");
  return r;
}
export async function fetchDeletionReview(token: string) {
  const response = await apiRequest<{ ok: boolean; review: unknown }>("/api/account/deletion-review", { token });
  if (response?.ok !== true) throw new Error("Could not load the account closure review.");
  return parseDeletionReview(response.review);
}
export async function closeAccount(token: string, confirmationName: string) {
  const response = await apiRequest<{ ok?: boolean }>("/api/account", { token, method: "DELETE", body: { confirmationName: confirmationName.trim() } });
  if (response?.ok !== true) throw new Error("The server did not confirm account closure. Refresh the review before trying again.");
}
