// Which inbox a sales notification lands in. The Sales workspace lists only
// type "sales", so a partner alert typed anything else is never seen there.
import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { createUserNotification } from "./notifications.js";

async function typeOf(template: string) {
  const create = vi.fn(async ({ data }: any) => data);
  await createUserNotification({ notification: { create } } as any, 5, template, {});
  return create.mock.calls[0][0].data.type;
}

describe("sales notification inbox", () => {
  it.each([
    "sales_partner_commission_available",
    "sales_referral_released",
    "sales_referral_rejected",
    "sales_pick_removed",
    "sales_tour_removed",
    "sales_distribution_paused",
    "sales_assisted_listing_approved",
    "sales_region_lead_appointed",
    "sales_partner_team_member_added",
    "sales_partner_team_member_removed",
    "sales_team_visit_flagged",
  ])("%s reaches the Sales workspace", async (template) => {
    expect(await typeOf(template)).toBe("sales");
  });

  it.each([
    "sales_owner_confirmation_requested",
    "sales_owner_confirmation_reminder",
    "sales_team_invite_declined",
  ])("%s goes to a non-partner's normal inbox", async (template) => {
    expect(await typeOf(template)).toBe("system");
  });
});
