// apps/api/src/lib/adminNotificationSettle.ts
//
// Closes an admin alert by itself once the thing it asked about has been
// decided elsewhere, so the inbox never shows "Property submitted for review"
// for a property that was approved weeks ago. The alert is resolved with no
// admin (resolvedById null) and meta.autoResolved saying why; it then clears
// after the usual 7 days like any resolved alert (lib/adminNotificationKinds.ts).
//
// Each rule reads the alert's own record id from meta and checks that record's
// current state. A rule only ever settles: it never reopens or deletes.

import { prisma } from "@nolsaf/prisma";
import { adminKindKey, rowRequiresAction } from "./adminNotificationKinds.js";

const db = prisma as any;
type Settled = Map<number, string>; // source id -> reason

type Rule = { field: string; check: (client: any, ids: number[]) => Promise<Settled> };

const lower = (s: string) => String(s || "").toLowerCase().replace(/_/g, " ");

async function byStatus(rows: Array<{ id: number; status: string }>, ids: number[], decided: (status: string) => string | null, missing: string): Promise<Settled> {
  const out: Settled = new Map();
  const found = new Map(rows.map((r) => [r.id, r.status]));
  for (const id of ids) {
    const status = found.get(id);
    if (status == null) out.set(id, missing);
    else {
      const reason = decided(String(status).toUpperCase());
      if (reason) out.set(id, reason);
    }
  }
  return out;
}

export const SETTLE_RULES: Record<string, Rule> = {
  // Closes "Operator profile to review" once an admin has decided on it.
  operator_profile_submitted: {
    field: "agentId",
    check: async (client, ids) => {
      const out: Settled = new Map();
      const agents: Array<{ id: number; operatorProfile: any }> = await client.agent.findMany({ where: { id: { in: ids } }, select: { id: true, operatorProfile: true } });
      const found = new Map(agents.map((a) => [a.id, a.operatorProfile]));
      for (const id of ids) {
        if (!found.has(id)) { out.set(id, "The operator no longer exists."); continue; }
        const p = found.get(id) || {};
        const status = String(p.reviewStatus || p.review?.status || "").toUpperCase();
        if (status && status !== "PENDING") out.set(id, `The profile was ${lower(status)}.`);
      }
      return out;
    },
  },
  // Closes "Tenant ID to check" once an admin decided it, or it was replaced.
  long_stay_tenant_id_submitted: {
    field: "tenantProfileId",
    check: async (client, ids) => byStatus(
      await client.longStayTenantProfile.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The ID check was ${lower(s)}.`), "The ID check no longer exists.",
    ),
  },
  // Closes "Long stay requested" once an admin decided it or it was withdrawn.
  long_stay_access_requested: {
    field: "accessRequestId",
    check: async (client, ids) => byStatus(
      await client.longStayAccessRequest.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The request was ${lower(s)}.`), "The request no longer exists.",
    ),
  },
  // Closes "Monthly renting to review" once the add-on is decided or removed.
  long_stay_addon_pending: {
    field: "propertyId",
    check: async (client, ids) => byStatus(
      (await client.longStayListing.findMany({ where: { propertyId: { in: ids }, kind: "ADDON" }, select: { propertyId: true, addonStatus: true } }))
        .map((r: any) => ({ id: r.propertyId, status: r.addonStatus })), ids,
      (s) => (s === "PENDING" ? null : `The add-on is ${lower(s)}.`), "The add-on was turned off.",
    ),
  },
  long_stay_inspection_needed: {
    field: "inspectionId",
    check: async (client, ids) => byStatus(
      await client.longStayInspection.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => s === "REQUESTED" ? null : `The inspection is ${lower(s)}.`, "The inspection no longer exists.",
    ),
  },
  long_stay_inspection_report: {
    field: "inspectionId",
    check: async (client, ids) => byStatus(
      await client.longStayInspection.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => s === "SUBMITTED" ? null : `The inspection is ${lower(s)}.`, "The inspection no longer exists.",
    ),
  },
  long_stay_enquiry: {
    field: "enquiryId",
    check: async (client, ids) => byStatus(
      await client.longStayEnquiry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => s === "OPEN" ? null : `The enquiry was ${lower(s)}.`, "The enquiry no longer exists.",
    ),
  },
  property_submitted: {
    field: "propertyId",
    check: async (client, ids) => byStatus(
      await client.property.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The property was ${lower(s)}.`), "The property no longer exists.",
    ),
  },
  // Closes "Event hire to review" once an admin approved or returned it, or the owner changed it again.
  event_hire_submitted: {
    field: "eventHireId",
    check: async (client, ids) => byStatus(
      await client.propertyEventHire.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The event hire is ${lower(s)}.`), "The event hire no longer exists.",
    ),
  },
  // Closes "Partner suggests an event page" once an admin published or declined it.
  sales_event_suggested: {
    field: "eventId",
    check: async (client, ids) => byStatus(
      await client.salesEvent.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PROPOSED" ? null : s === "DECLINED" ? "The event was declined." : "The event was published."), "The event no longer exists.",
    ),
  },
  careers_application_submitted: {
    field: "applicationId",
    check: async (client, ids) => byStatus(
      await client.jobApplication.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The application was marked ${lower(s)}.`), "The application no longer exists.",
    ),
  },
  cancellation_submitted: {
    field: "requestId",
    check: async (client, ids) => byStatus(
      await client.cancellationRequest.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (["APPROVED", "REFUND_PENDING", "REFUNDED", "REJECTED", "WITHDRAWN"].includes(s) ? `The cancellation was ${lower(s)}.` : null), "The cancellation no longer exists.",
    ),
  },
  cancellation_message: {
    field: "requestId",
    check: async (client, ids) => byStatus(
      await client.cancellationRequest.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (["REFUNDED", "REJECTED", "WITHDRAWN"].includes(s) ? `The cancellation is closed (${lower(s)}).` : null), "The cancellation no longer exists.",
    ),
  },
  tour_cancellation_submitted: {
    field: "caseId",
    check: async (client, ids) => byStatus(
      await client.tourCase.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (["APPROVED", "REJECTED", "RESOLVED", "WITHDRAWN"].includes(s) ? `The tour case was ${lower(s)}.` : null), "The tour case no longer exists.",
    ),
  },
  owner_payout_claim_submitted: {
    field: "invoiceId",
    check: async (client, ids) => byStatus(
      await client.invoice.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (["PAID", "REJECTED"].includes(s) ? `The payout claim was ${lower(s)}.` : null), "The invoice no longer exists.",
    ),
  },
  owner_payout_claim_overdue: {
    field: "invoiceId",
    check: async (client, ids) => byStatus(
      await client.invoice.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (["PAID", "REJECTED"].includes(s) ? `The payout claim was ${lower(s)}.` : null), "The invoice no longer exists.",
    ),
  },
  transport_payout_claim_submitted: {
    field: "transportBookingId",
    check: async (client, ids) => {
      const rows = await client.transportPayout.findMany({ where: { transportBookingId: { in: ids } }, select: { transportBookingId: true, status: true } });
      return byStatus(rows.map((r: any) => ({ id: r.transportBookingId, status: r.status })), ids,
        (s) => (s === "PAID" ? "The driver was paid." : null), "The driver payout no longer exists.");
    },
  },
  sales_partner_conversion_requested: {
    field: "leadId",
    check: async (client, ids) => byStatus(
      await client.salesLead.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "CONVERSION_REQUESTED" ? null : s === "CONVERTED" ? "The conversion was approved." : "The conversion was returned to the partner."), "The lead no longer exists.",
    ),
  },
  group_stay_request_created: {
    field: "groupBookingId",
    check: async (client, ids) => byStatus(
      await client.groupBooking.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }), ids,
      (s) => (s === "PENDING" ? null : `The group stay moved on (${lower(s)}).`), "The group stay no longer exists.",
    ),
  },
};

type AlertRow = { id: number; unread: boolean; readAt?: Date | null; resolvedAt: Date | null; type?: string | null; meta?: unknown; requiresAction?: boolean | null };

/**
 * Settle the given alerts whose source has been decided. Returns the ids it
 * closed and why, so a caller showing these rows can reflect it at once.
 */
export async function autoSettleAdminNotifications(rows: AlertRow[], now = new Date(), client: any = db): Promise<Map<number, string>> {
  const closed = new Map<number, string>();
  const open = rows.filter((r) => !r.resolvedAt && rowRequiresAction(r) && SETTLE_RULES[adminKindKey(r)]);
  const byKind = new Map<string, AlertRow[]>();
  for (const row of open) {
    const key = adminKindKey(row);
    byKind.set(key, [...(byKind.get(key) ?? []), row]);
  }
  for (const [kind, group] of byKind) {
    const rule = SETTLE_RULES[kind];
    const sourceOf = (row: AlertRow) => Number((row.meta as any)?.[rule.field]);
    const ids = [...new Set(group.map(sourceOf).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) continue;
    let settled: Settled;
    try {
      settled = await rule.check(client, ids);
    } catch (err: any) {
      console.error(`[admin-notifications] settle check ${kind} failed:`, err?.message || err);
      continue;
    }
    for (const row of group) {
      const reason = settled.get(sourceOf(row));
      if (!reason) continue;
      const meta = row.meta && typeof row.meta === "object" && !Array.isArray(row.meta) ? row.meta : {};
      const result = await client.notification.updateMany({
        where: { id: row.id, resolvedAt: null },
        data: {
          unread: false,
          ...(row.unread ? { readAt: now } : {}),
          resolvedAt: now,
          resolvedById: null,
          meta: { ...meta, autoResolved: reason },
        },
      });
      if (result.count === 1) closed.set(row.id, reason);
    }
  }
  return closed;
}

/** Hourly sweep over every open admin alert that has a settle rule. */
export async function sweepAutoSettle(now = new Date(), client: any = db): Promise<{ settled: number }> {
  const rows = await client.notification.findMany({
    where: {
      resolvedAt: null,
      OR: [{ userId: null, ownerId: null }, { ownerId: null, user: { is: { role: "ADMIN" } } }],
    },
    select: { id: true, unread: true, readAt: true, resolvedAt: true, type: true, meta: true, requiresAction: true },
    orderBy: { id: "desc" },
    take: 2000,
  });
  const closed = await autoSettleAdminNotifications(rows, now, client);
  return { settled: closed.size };
}
