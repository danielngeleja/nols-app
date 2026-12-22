/** Who is told when a long stay is frozen or decided, and in which inbox. */
import { prisma } from "@nolsaf/prisma";
import { notifyOwner, notifyUser } from "../notifications.js";
import { loadDisputeCases } from "./disputeCase.js";

type Party = "TENANT" | "LANDLORD";

function eatLabel(date: Date) {
  return `${date.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
}

/** A freeze: the other side hears it, and both do when an admin froze it. Never throws. */
export async function tellFrozen(tenancy: any, title: string | null, by: Party | "ADMIN") {
  try {
    const [cases, fresh] = await Promise.all([
      loadDisputeCases(prisma, [tenancy.id]),
      prisma.tenancy.findUnique({ where: { id: tenancy.id }, select: { payoutStatus: true } }),
    ]);
    const found = cases.get(tenancy.id);
    for (const side of ["LANDLORD", "TENANT"] as const) {
      if (side === by) continue;
      const asked = found?.respondent === side && found.replyBy;
      const data = {
        tenancyRef: tenancy.publicRef, propertyTitle: title, payoutHeld: fresh?.payoutStatus === "REVIEW",
        // Named only to the side that must answer it, or to the one who reported it.
        problem: asked || found?.reporter === side ? found?.label ?? null : null,
        replyBy: asked ? eatLabel(found!.replyBy!) : null,
      };
      if (side === "LANDLORD") await notifyOwner(tenancy.landlordId, "long_stay_problem_owner", data);
      else await notifyUser(tenancy.tenantId, "long_stay_problem", data);
    }
  } catch (error: any) {
    console.error("[longStay] freeze notice failed:", error?.message ?? error);
  }
}

/** The decision, to both sides. The admin's note is not passed on. Never throws. */
export async function tellDecision(tenancy: any, title: string | null, decision: { to: string; money: string }) {
  const data = { tenancyRef: tenancy.publicRef, propertyTitle: title, ...decision };
  await notifyOwner(tenancy.landlordId, "long_stay_decision_owner", data).catch(() => undefined);
  await notifyUser(tenancy.tenantId, "long_stay_decision", data).catch(() => undefined);
}
