import { apiRequest } from "../lib/apiClient";
import type { CancelClaim, CancelLookup, CancelRow, StayToCancel } from "./words";

const BASE = "/api/customer/cancellations";

/** The guest's stays that have not begun, each with what comes back if it is cancelled now. */
export const fetchStaysToCancel = (token: string) => apiRequest<{ items: StayToCancel[] }>(`${BASE}/stays`, { token });

/** The same answer for one booking code. The code must belong to the signed-in guest. */
export const lookupCancellation = (token: string, code: string) =>
  apiRequest<CancelLookup>(`${BASE}/lookup?code=${encodeURIComponent(code.trim().toUpperCase().replace(/\s+/g, ""))}`, { token });

/** `percent` is what the guest saw and agreed to. The server refuses when it changed meanwhile. */
export const requestCancellation = (token: string, ask: { reference?: string; code?: string; reason: string; percent: number }) =>
  apiRequest<{ request: { id: number; reference?: string } }>(`${BASE}/request`, { method: "POST", token, body: { ...ask, confirmPolicy: true } });

/** The guest's own requests, newest first. */
export const fetchCancellations = (token: string) => apiRequest<{ items: CancelRow[] }>(BASE, { token });

export const fetchCancellation = (token: string, id: number | string) => apiRequest<{ item: CancelClaim }>(`${BASE}/${encodeURIComponent(id)}`, { token });

/** The guest is coming after all. Only while NoLSAF has not decided. */
export const withdrawCancellation = (token: string, id: number | string) => apiRequest<{ ok: boolean }>(`${BASE}/${encodeURIComponent(id)}/withdraw`, { method: "POST", token });

export const sendCancellationMessage = (token: string, id: number | string, body: string) =>
  apiRequest<{ message: unknown }>(`${BASE}/${encodeURIComponent(id)}/messages`, { method: "POST", token, body: { body } });
