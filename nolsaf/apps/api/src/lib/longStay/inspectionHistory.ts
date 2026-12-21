import { prisma } from "@nolsaf/prisma";
import { CHECKLIST, inspectionEvidence } from "./inspection.js";
import { signedVisitPhotoUrl } from "../salesVisitPhotos.js";

// Only the admin view receives partner identifiers, fees and report navigation.
// Correction evidence is separate from the inspector's original on-site photos.
export async function inspectionHistory(propertyId: number, ownerId?: number) {
  const admin = ownerId == null;
  const rows = await prisma.longStayInspection.findMany({
    where: { propertyId, ...(admin ? {} : { property: { ownerId } }) },
    orderBy: { id: "desc" },
    select: {
      publicRef: true, createdAt: true, status: true, reason: true, reviewNote: true, reviewedAt: true,
      validUntil: true, checklist: true, feeAmount: true,
      followUpOf: { select: { publicRef: true } },
      salesPartner: { select: { agentCode: true, user: { select: { name: true, fullName: true } } } },
      corrections: { where: admin ? {} : { ownerId }, orderBy: { id: "desc" },
        select: { note: true, photos: true, createdAt: true } },
    },
  });
  const active = rows.filter(row => row.status !== "CANCELLED");
  const decision = active.find(row => ["PASSED", "FAILED"].includes(row.status));
  // Adopt existing visits in the timeline without changing historical reports.
  // A cancelled visit leaves the last decision in force.
  const parents = new Map<string, string>();
  let previousFailure: string | undefined;
  for (const row of [...rows].reverse()) {
    if (previousFailure) parents.set(row.publicRef, previousFailure);
    if (row.status === "PASSED") previousFailure = undefined;
    if (row.status === "FAILED") previousFailure = row.publicRef;
  }
  return rows.map((row, i) => {
    const failed = row.status === "FAILED";
    const parent = row.followUpOf?.publicRef ?? parents.get(row.publicRef) ?? null;
    const evidence = inspectionEvidence(row.checklist, []);
    const issues = failed ? [...CHECKLIST, ...(evidence.monthlyChecks ?? [])]
      .filter(check => evidence.checklist[check.key] === "FAIL")
      .map(check => ({ label: check.label, note: evidence.findings[check.key]?.note ?? null })) : [];
    return {
      ref: row.publicRef, attempt: rows.length - i, status: row.status, reason: parent && row.reason === "FIRST" ? "REINSPECTION" : row.reason,
      parent, createdAt: row.createdAt, reviewedAt: row.reviewedAt,
      validUntil: row.validUntil, note: failed || admin ? row.reviewNote : null, issues,
      canRequest: admin && failed && active[0] === row,
      canCorrect: !admin && failed && decision === row && active[0]?.status !== "SUBMITTED",
      ...(admin ? {
        partner: row.salesPartner ? { code: row.salesPartner.agentCode, name: row.salesPartner.user.fullName || row.salesPartner.user.name } : null,
        fee: row.feeAmount == null ? null : Number(row.feeAmount),
      } : {}),
      corrections: row.corrections.map(c => ({
        note: c.note, createdAt: c.createdAt,
        photos: Array.isArray(c.photos) ? c.photos.map(id => signedVisitPhotoUrl(String(id))).filter(Boolean) : [],
      })),
    };
  });
}
