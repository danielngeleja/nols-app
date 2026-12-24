import { Router, RequestHandler } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { getRevenueSeries, getActivePropertiesSeries, getRevenueByType, getActivePropertiesBreakdown, getInvoiceStatus, getInvoiceStages } from "../services/adminStats.js";
import { getBookingKinds } from "../services/adminBookingKinds.js";
import { getMoney } from "../services/adminMoney.js";
import { computeFinanceOverview } from "../lib/financeOverview.js";
import { getRoomInventory } from "../services/adminRoomInventory.js";
import type { SeriesResponse, BreakdownResponse } from "../types/stats.js";

export const router = Router();
router.use(requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler);

/**
 * GET /admin/stats/overview
 * Returns:
 * - grossAmount: sum of invoice.total for APPROVED|PAID (money billed to owners)
 * - companyRevenue: sum of invoice.commissionAmount for PAID (what NoLS earns)
 * - propertiesCount: APPROVED properties
 * - ownersCount: total owners with at least 1 property
 */
router.get("/overview", async (_req, res) => {
  try {
    const overview = await (await import('../services/adminStats.js')).getOverview();
    res.json(overview);
  } catch (err: any) {
    console.error('Error in overview:', err);
    res.status(500).json({ error: 'failed', message: err?.message || String(err) });
  }
});

/**
 * GET /admin/stats/revenue-series?from=&to=&region=
 * Returns daily totals between from/to for invoices with status APPROVED|PAID
 * { labels: ['2025-10-01',...], data: [1234, ...] }
 */
router.get('/revenue-series', async (req, res) => {
  try {
    const { from, to, region } = req.query as any;
    const result: SeriesResponse = await getRevenueSeries(from, to, region);
    res.json(result);
  } catch (err: any) {
    console.error('Error in revenue-series:', err);
    res.status(500).json({ error: 'failed', message: err?.message || String(err) });
  }
});

/** A period of whole days, at most 400. */
function periodOf(query: any) {
  const from = String(query.from ?? ""), to = String(query.to ?? ""), day = /^\d{4}-\d{2}-\d{2}$/;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return { from, to, ok: day.test(from) && day.test(to) && days >= 0 && days <= 400 };
}

/** GET /admin/stats/bookings?from=&to= : transport, long stays and event hire booked in the period. */
router.get("/bookings", async (req, res) => {
  try {
    const { from, to, ok } = periodOf(req.query);
    if (!ok) return res.status(400).json({ error: "Choose a range of up to 400 days." });
    res.json(await getBookingKinds(from, to));
  } catch (err) {
    console.error("Error in stats bookings:", err);
    res.status(500).json({ error: "failed" });
  }
});

/**
 * GET /admin/stats/money?from=YYYY-MM-DD&to=YYYY-MM-DD
 * What guests paid and what NoLSAF earned, per EAT day, both days included.
 * All seven sources. `all=1` adds what NoLSAF earned since the start, as Finance counts it.
 */
router.get("/money", async (req, res) => {
  try {
    const { from, to, ok } = periodOf(req.query);
    if (!ok) return res.status(400).json({ error: "Choose a range of up to 400 days." });
    const [money, ever] = await Promise.all([getMoney(from, to), req.query.all === "1" ? computeFinanceOverview(undefined, undefined, { margin: false }) : null]);
    res.json({ ...money, sinceStart: ever?.totals.nolsafRevenue ?? null });
  } catch (err) {
    console.error("Error in stats money:", err);
    res.status(500).json({ error: "failed" });
  }
});

/**
 * GET /admin/stats/active-properties-series?from=&to=&region=
 * Returns daily counts (cumulative approved properties) to approximate active properties trend
 * { labels: [...], data: [...] }
 */
router.get('/active-properties-series', async (req, res) => {
  try {
    const { from, to, region } = req.query as any;
    const result: SeriesResponse = await getActivePropertiesSeries(from, to, region);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'failed' });
  }
});

/**
 * GET /admin/stats/revenue-by-type?from=&to=&region=&groupBy=propertyType|region
 * Returns guest money received, grouped by property type (default) or region
 * { labels: ['Hotel', ...], data: [1234, ...] }
 */
router.get('/revenue-by-type', async (req, res) => {
  try {
    const { from, to, region, groupBy } = req.query as any;
    const result: SeriesResponse = await getRevenueByType(from, to, region, groupBy === "region" ? "region" : "propertyType");
    res.json(result);
  } catch (err: any) {
    console.error('Error in revenue-by-type:', err);
    res.status(500).json({ error: 'failed', message: err?.message || String(err) });
  }
});

/**
 * GET /admin/stats/room-inventory?from=&to=&region=
 * Rooms declared by type on approved properties, with occupied room-nights and
 * sell-through for the window. See services/adminRoomInventory.ts.
 */
router.get('/room-inventory', async (req, res) => {
  try {
    const { from, to, region } = req.query as any;
    res.json(await getRoomInventory(from, to, region));
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('Error in room-inventory:', err);
    res.status(500).json({ error: 'failed' });
  }
});

/**
 * GET /admin/stats/active-properties-breakdown?region=&groupBy=propertyType|region
 * Returns counts grouped by property type or region
 */
router.get('/active-properties-breakdown', async (req, res) => {
  try {
    const { groupBy = 'propertyType', region } = req.query as any;
    const result: BreakdownResponse = await getActivePropertiesBreakdown(groupBy, region);
    res.json(result);
  } catch (err: any) {
    console.error('Error in active-properties-breakdown:', err);
    res.status(500).json({ error: 'failed', message: err?.message || String(err) });
  }
});

/**
 * GET /admin/stats/invoice-status?from=&to=
 * Returns counts per invoice status in the period
 */
router.get('/invoice-status', async (req, res) => {
  try {
    const { from, to } = req.query as any;
    const result = await getInvoiceStatus(from, to);
    res.json(result);
  } catch (err: any) {
    console.error('Error in invoice-status:', err);
    res.status(500).json({ error: 'failed', message: err?.message || String(err) });
  }
});

/**
 * GET /admin/stats/invoice-stages?from=&to=
 * Invoices issued in the period, by money stage: keeps guest payments apart
 * from payouts delivered to owners and drivers.
 */
router.get("/invoice-stages", async (req, res) => {
  try {
    const { from, to } = req.query as any;
    res.json(await getInvoiceStages(from, to));
  } catch (err: any) {
    console.error("Error in invoice-stages:", err);
    res.status(500).json({ error: "failed" });
  }
});

export default router;
