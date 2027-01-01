// What a newsletter is made of. The email itself is built in apps/api/src/lib/newsletterMail.ts.

export type Button = "UPDATES" | "STAYS" | "TOURS";
export const BUTTONS: Record<Button, { label: string; page: string }> = {
  UPDATES: { label: "Read more on NoLSAF", page: "Updates" },
  STAYS: { label: "Find a stay", page: "Stays" },
  TOURS: { label: "See the tours", page: "Tours" },
};
export type IssueState = "SCHEDULED" | "SENDING" | "SENT" | "STOPPED";
export type Issue = { reference: string; subject: string; body: string; photoUrl: string | null; button: Button | null; state: IssueState; sendAt: string; startedAt: string | null; finishedAt: string | null; expected: number; by: string | null; sent: number; waiting: number; failed: number; skipped: number };
export type Issues = { items: Issue[]; readers: number; daily: number; mailReady: boolean };
export const readers = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "reader" : "readers"}`;
export const daysToSend = (people: number, daily: number) => Math.max(1, Math.ceil(people / daily));
