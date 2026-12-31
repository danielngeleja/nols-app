import { expect, it } from "vitest";
import { whereIn } from "../components/SideMenu";
import { NO_ACCESS, pagesOf, salesMenu } from "./salesMenu";

const full = salesMenu({ isTeamLead: true, isRegionLead: true, topTeamMonth: null, desk: "PENDING_ACCEPTANCE", homes: 2 }, 3, true), bare = salesMenu(NO_ACCESS, 0, true);
it("shows a partner only the sections they have", () => {
  const extra = ["/sales/team", "/sales/region", "/sales/agency", "/sales/event-requests"], of = (menu: typeof full) => pagesOf(menu).map(({ href }) => href);
  expect(of(full)).toEqual(expect.arrayContaining(extra));
  expect(of(bare).filter((href) => extra.includes(href))).toEqual([]);
  expect(of(bare)).toHaveLength(16);
  // Alone in its group, a page stands by itself.
  expect(bare.flatMap(({ rows }) => rows).filter(({ pages }) => pages).map(({ label }) => label)).toEqual(["Owners", "Money", "Documents"]);
});
it("knows where every page stands", () => {
  for (const { href, label } of pagesOf(full)) expect(whereIn(full, href, "/sales").some((name) => name === label || pagesOf(full).some((one) => one.href === href && full.some(({ rows }) => rows.some((row) => row.label === name && row.href === href))))).toBe(true);
  expect(whereIn(full, "/sales/leads/sl_1/events", "/sales")).toEqual(["Owners"]);
  expect(whereIn(full, "/sales/event-requests", "/sales")).toEqual(["Events", "Hired events"]);
  expect(whereIn(full, "/sales/payouts", "/sales")).toEqual(["Money", "Payouts"]);
});
