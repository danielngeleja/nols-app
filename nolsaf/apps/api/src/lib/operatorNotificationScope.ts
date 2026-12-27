import type { Prisma } from "@prisma/client";
const kind = (path: string, value: string): Prisma.NotificationWhereInput => ({ meta: { path: `$.${path}`, equals: value } });
export const operatorCaseNoticeKinds = ["SUBMITTED", "TRAVELER_EVIDENCE_SUBMITTED", "EVIDENCE_REQUESTED", "APPROVED", "REJECTED", "REFUNDED", "UNPAID_AUTO_CANCELLED", "RECOVERY_REQUIRED", "RECOVERY_RECORDED"];
/** Role scope applies before pagination and to every count and inbox mutation. */
export const operatorNotificationScope: Prisma.NotificationWhereInput = {
  ownerId: null,
  OR: [
      { type: { in: ["agent", "system"] }, OR: [
        ...["notificationKind", "kind"].map(path => ({ AND: [
          { meta: { path: `$.${path}`, string_starts_with: "agent_" } },
          { NOT: { meta: { path: `$.${path}`, string_starts_with: "agent_assignment" } } },
        ] })),
      ] },
      { type: "cancellation", AND: [{ meta: { path: "$.tourBookingId", gt: 0 } }, { OR: operatorCaseNoticeKinds.map(value => kind("kind", value)) }] },
      { type: "system", OR: ["account_document_request", "security_alert", "session_revoked", "password_changed"].flatMap(value => [kind("notificationKind", value), kind("kind", value)]) },
      { type: "system", AND: [{ OR: [kind("notificationKind", "admin_message"), kind("kind", "admin_message")] }, { OR: [kind("recipientRole", "AGENT"), ...["href", "link", "actionUrl"].map(path => ({ meta: { path: `$.${path}`, string_starts_with: "/account/agent/" } }))] }] },
  ],
};
