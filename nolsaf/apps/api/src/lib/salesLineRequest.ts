/**
 * A Sales Partner asking NoLSAF to switch on a line they do not sell yet
 * (lib/salesLines.ts). The request is one open admin alert per partner and
 * line; an admin answers it by changing the partner's lines, which closes the
 * alert and tells the partner (admin.sales.partners.ts, PUT /partners/:id/lines).
 */
import { notifyAdmins } from "./notifications.js";
import { SALES_LINE_LABELS, SALES_LINES, missingLineMessage, partnerLines, type SalesLine } from "./salesLines.js";

export const LINE_REQUEST_KIND = "sales_line_requested";

const openWhere = (salesPartnerId: number, line: SalesLine) => ({
  userId: null,
  ownerId: null,
  resolvedAt: null,
  AND: [
    { meta: { path: "$.notificationKind", equals: LINE_REQUEST_KIND } },
    { meta: { path: "$.salesPartnerId", equals: salesPartnerId } },
    { meta: { path: "$.line", equals: line } },
  ],
});

async function isOpen(db: any, salesPartnerId: number, line: SalesLine): Promise<boolean> {
  return Boolean(await db.notification.findFirst({ where: openWhere(salesPartnerId, line), select: { id: true } }));
}

/** What the partner sells and what they already asked for. A failed lookup only hides "already asked". */
export async function lineState(db: any, salesPartnerId: number): Promise<{ held: SalesLine[]; requested: SalesLine[] }> {
  const held = await partnerLines(db, salesPartnerId);
  const requested: SalesLine[] = [];
  for (const line of SALES_LINES.filter((l) => !held.includes(l))) {
    if (await isOpen(db, salesPartnerId, line).catch(() => false)) requested.push(line);
  }
  return { held, requested };
}

/** The refusal body: the sentence, plus what a screen needs to offer the request. */
export async function lineRefusalBody(db: any, salesPartnerId: number, line: SalesLine) {
  return { error: missingLineMessage(line), code: "SALES_LINE", line, lines: await lineState(db, salesPartnerId) };
}

export type LineRequestResult = "HELD" | "ALREADY" | "SENT" | "FAILED";

export async function requestLine(db: any, salesPartnerId: number, line: SalesLine): Promise<LineRequestResult> {
  if ((await partnerLines(db, salesPartnerId)).includes(line)) return "HELD";
  if (await isOpen(db, salesPartnerId, line)) return "ALREADY";
  const partner = await db.salesPartnerProfile.findUnique({ where: { id: salesPartnerId }, select: { agentCode: true, user: { select: { name: true, fullName: true } } } });
  await notifyAdmins(LINE_REQUEST_KIND, {
    salesPartnerId,
    line,
    lineLabel: SALES_LINE_LABELS[line],
    partnerName: partner?.user?.fullName || partner?.user?.name || null,
    agentCode: partner?.agentCode ?? null,
    href: `/admin/sales/partners${partner?.agentCode ? `?q=${encodeURIComponent(partner.agentCode)}` : ""}`,
  });
  // notifyAdmins never throws, so look: a partner must not be told "asked" when nothing was saved.
  return (await isOpen(db, salesPartnerId, line)) ? "SENT" : "FAILED";
}

/** Closes the requests an admin has just answered by switching these lines on. */
export async function settleLineRequests(db: any, salesPartnerId: number, lines: SalesLine[], adminId: number | null) {
  for (const line of lines) {
    await db.notification.updateMany({
      where: openWhere(salesPartnerId, line),
      data: { resolvedAt: new Date(), resolvedById: adminId, unread: false, readAt: new Date() },
    });
  }
}
