import { fetchOperatorDestination, type OperatorDestination } from "./operatorPayouts";
import { apiRequest } from "@nolsaf/native-ui";
import type { OwnerRevenueInvoice, OwnerRevenueInvoicesResponse } from "./ownerRevenue/types";

export type Release = {
  invoiceReference: string;
  bookingReference: string;
  propertyTitle: string | null;
  amount: number | string | null;
  currency: string;
  stage: string;
  rule: string;
  releaseAt: string;
  reason: string | null;
  paidAt: string | null;
  inProgressAmount?: number;
  paidAmount?: number;
};

export type Transfer = {
  reference: string;
  amount: number;
  currency: string;
  destination: string;
  state: string;
  requestedAt: string | null;
  checkedAt?: string | null;
  sendingAt?: string | null;
  paidAt?: string | null;
  returnedAt?: string | null;
};

type Ledger = {
  enabled: boolean;
  releases: Release[];
  withdrawals?: Transfer[];
  recoveryDue?: number;
  dailyRemaining?: number;
  dailyResetAt?: string;
};

type Account = {
  id: number;
  type: string;
  accountNumber: string;
  provider: string;
  isActive: boolean;
  isVerified: boolean;
  isDefault: boolean;
};

export type PayoutDestination =
  | { payoutPreferred: "BANK"; bankName: string; bankAccountNumber: string; bankBranch?: string }
  | { payoutPreferred: "MOBILE_MONEY"; mobileMoneyProvider: string; mobileMoneyNumber: string };

export type DestinationPreview = {
  challengeToken: string;
  expiresAt: string;
  destination: { type: "BANK" | "MOBILE_MONEY"; accountName: string; accountNumber: string; provider: string };
};

export type Challenge = {
  challengeRef: string;
  method?: "PASSKEY" | "CODE";
  channel: "SMS" | "EMAIL" | "PASSKEY";
  sentTo: string | null;
  publicKey?: unknown;
  expiresAt: string;
  total: number;
  recoveryDeduction?: number;
  destination: string;
};

export type WithdrawalResult = { ok: true; total: number; destination: string; recoveryDeduction?: number };

const base = "/api/owner/payouts";
const providers: Record<string, string> = {
  vodacom: "M-Pesa", mpesa: "M-Pesa", airtel: "Airtel Money", yas: "Mixx by Yas", tigo: "Mixx by Yas",
  halotel: "HaloPesa", halopesa: "HaloPesa", azampesa: "AzamPesa",
};

export function readableDestination(value: string) {
  const [provider, ...rest] = value.split(" ");
  return [providers[provider.toLowerCase()] ?? provider, ...rest].join(" ");
}

export function loadOwnerPayoutLedger(token: string) {
  return apiRequest<Ledger>(`${base}/releases`, { token });
}

export async function loadOwnerPayouts(token: string) {
  const ledger = await loadOwnerPayoutLedger(token);
  try {
    return { ledger, ...await loadPayoutDestinations(token), accountUnavailable: false };
  } catch {
    return { ledger, destination: null, previousDestinations: [], activeUsableFrom: null, accountUnavailable: true };
  }
}

export async function loadPayoutDestinations(token: string) {
  const response = await apiRequest<{ accounts: Account[]; activeUsableFrom?: string | null }>(`${base}/accounts`, { token });
  const verified = response.accounts.filter((item) => item.isVerified && ["BANK", "MOBILE_MONEY"].includes(item.type));
  const active = verified.filter((item) => item.isActive)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id - b.id);
  const selected = active[0];
  const mask = (item: Account) => readableDestination(`${item.provider} •••${item.accountNumber.slice(-3)}`);
  return {
    destination: selected ? mask(selected) : null,
    previousDestinations: verified.filter((item) => !item.isActive).map((item) => ({ id: item.id, label: mask(item) })),
    activeUsableFrom: response.activeUsableFrom ?? null,
  };
}

export function startWithdrawal(token: string, amount: number) {
  return apiRequest<Challenge>(`${base}/withdraw/challenge`, { token, method: "POST", body: { amount } });
}

export function confirmWithdrawal(token: string, challengeRef: string, proof: { code: string } | { passkey: unknown }) {
  return apiRequest<WithdrawalResult>(`${base}/withdraw/confirm`, { token, method: "POST", body: { challengeRef, ...proof } });
}

export async function loadPayoutBanks(token: string) {
  const response = await apiRequest<{ banks: string[] }>("/api/account/payouts/banks", { token });
  return response.banks;
}

export async function verifyPayoutDestination(token: string, draft: PayoutDestination) {
  const response = await apiRequest<{ ok?: boolean; data?: DestinationPreview & { capabilities?: { nameLookupVerified?: boolean } } }>("/api/account/payouts/verify", { token, method: "POST", body: draft });
  const data = response?.data;
  if (response?.ok !== true || !data || typeof data.challengeToken !== "string" || !data.challengeToken.trim() || data.capabilities?.nameLookupVerified !== true || data.destination?.type !== draft.payoutPreferred || ![data.destination?.accountName, data.destination?.provider, data.destination?.accountNumber].every(value => typeof value === "string" && !!value.trim())) throw new Error("The provider did not verify the account holder. No payout details were saved.");
  if (!Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now()) throw new Error("Verification expired. Verify the account holder again before saving.");
  return data;
}

export async function savePayoutDestination(token: string, challengeToken: string, expected?: DestinationPreview["destination"]): Promise<OperatorDestination> {
  // Submit only the one-use server challenge. Never send a typed account-holder name.
  const response = await apiRequest<{ ok?: boolean; data?: { payoutAccount?: OperatorDestination } }>("/api/account/payouts", { token, method: "PUT", body: { challengeToken } });
  const saved = response?.data?.payoutAccount;
  if (response?.ok !== true || !saved || saved.isVerified !== true || !Number.isSafeInteger(saved.id) || saved.id <= 0 || !["BANK", "MOBILE_MONEY"].includes(saved.type) || ![saved.accountName, saved.provider, saved.accountNumber].every(value => typeof value === "string" && !!value.trim())) throw new Error("The server did not confirm your payout destination. Reload before trying again.");
  const same = (a: DestinationPreview["destination"], b: DestinationPreview["destination"]) => a.type === b.type && a.accountName === b.accountName && a.provider === b.provider && a.accountNumber === b.accountNumber;
  if (expected && !same(saved, expected)) throw new Error("The saved payout account does not match the verified preview. Reload your destination before continuing.");
  const current = await fetchOperatorDestination(token);
  if (!current || current.id !== saved.id || !same(current, saved)) throw new Error("Your saved payout account could not be confirmed. Reload before trying again.");
  return current;
}

export async function loadLegacyPayoutClaims(token: string, finished: boolean, beforeId?: number) {
  const query = new URLSearchParams({ scope: "legacy", status: finished ? "PAID,REJECTED" : "DRAFT,REQUESTED,VERIFIED,APPROVED,PROCESSING", take: "30" });
  if (beforeId) query.set("beforeId", String(beforeId));
  const result = await apiRequest<OwnerRevenueInvoicesResponse>(`/api/owner/revenue/invoices?${query}`, { token });
  return {
    items: (result.items ?? []).filter((item) => item.invoiceNumber?.startsWith("OINV-")),
    next: result.hasMore ? result.nextBeforeId ?? null : null,
  };
}

export function loadPayoutStatement(token: string, reference: string) {
  return apiRequest<OwnerRevenueInvoice>(`/api/owner/invoices/${encodeURIComponent(reference)}`, { token });
}

export function submitLegacyPayoutClaim(token: string, id: number) {
  return apiRequest<{ status: string }>(`/api/owner/invoices/${id}/submit`, { token, method: "POST" });
}

export function payoutTotals(ledger: Ledger) {
  const amount = (value: number | string | null | undefined) => Math.max(0, Number(value) || 0);
  const sum = (stages: string[]) => ledger.releases.reduce((total, item) => total + (stages.includes(item.stage) ? amount(item.amount) : 0), 0);
  const transfers = (ledger.withdrawals ?? []).filter((item) => ["PREPARING", "CHECKING", "SENDING"].includes(item.state));
  const ready = sum(["READY"]);
  return {
    ready,
    unlocking: sum(["UNLOCKING", "WAITING"]),
    onHold: sum(["ON_HOLD"]),
    inProgress: transfers.length ? transfers.reduce((total, item) => total + amount(item.amount), 0)
      : ledger.releases.reduce((total, item) => total + Math.max(amount(item.inProgressAmount), ["PROCESSING", "SENDING", "UNDER_REVIEW"].includes(item.stage) ? amount(item.amount) : 0), 0),
    available: Math.max(0, Math.floor(Math.min(amount(ledger.dailyRemaining), ready - amount(ledger.recoveryDue)))),
  };
}
