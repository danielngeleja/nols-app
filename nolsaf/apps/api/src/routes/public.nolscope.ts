/**
 * NoLScope – Public Cost Estimation API
 * ─────────────────────────────────────────────────────────────────────────────
 * Routes:
 *   GET  /api/public/nolscope/destinations          list all active destinations
 *   GET  /api/public/nolscope/visa-fee/:nationality visa fee for one nationality
 *   GET  /api/public/nolscope/activities?dest=CODE  activities for a destination
 *   POST /api/public/nolscope/preview               compute a quick price, nothing is saved
 *   POST /api/public/nolscope/estimate              compute + persist breakdown
 *   GET  /api/public/nolscope/estimate/:reference   retrieve a saved estimate by its es_ reference
 *
 * All monetary values are in USD unless noted.
 * No authentication required — this is a public planning tool.
 * Estimates are saved to the trip_estimates table for analytics + retrieval.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { Router } from 'express';
import { prisma } from '@nolsaf/prisma';
import { asyncHandler } from '../middleware/errorHandler.js';
import { z } from 'zod';
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { nolscopeEstimateReference, resolveNolscopeEstimateReference } from '../lib/nolscopeEstimateReference.js';
import { daysAhead, fareMultiplier, inForce, seasonRule, tripRules, type PriceRule } from '../lib/nolscopeRules.js';
import { estimateVisitor, isPhoneApp, requestCountry } from '../lib/nolscopeVisitor.js';
import { CHARGE_CATEGORY, isZanzibar, tripCharges } from '../lib/nolscopeCharges.js';
import { answerWithoutDashes } from '../lib/plainDashes.js';

const router = Router();

// ─── rate limiters ────────────────────────────────────────────────────────────

// Strict limiter for compute-heavy estimate creation
const limitNolScopeEstimate = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 20, // phone networks put many people behind one IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { 
    error: 'rate_limited',
    message: 'Too many estimate requests. Please wait 15 minutes before creating another.' 
  },
  keyGenerator: (req) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    return `nolscope-estimate:${ip}`;
  }
});

// Moderate limiter for public read endpoints
const limitNolScopeList = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 60, // 60 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    return `nolscope-read:${ip}`;
  }
});

// ─── validation schemas ───────────────────────────────────────────────────────

const TransportPreferenceSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value;

  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;

  if (normalized === 'private') return 'private-car';
  if (normalized === 'shared') return 'shared-taxi';

  return normalized;
}, z.enum([
  'flight', 'bus', 'private-car', 'ferry', 'shared-taxi', 'any'
], { message: 'Invalid transport preference' }));

const EstimateRequestSchema = z.object({
  nationality: z.string()
    .length(2, 'Nationality must be 2-letter country code')
    .regex(/^[A-Z]{2}$/, 'Nationality must be uppercase ISO 3166-1 alpha-2 code')
    .transform(v => v.toUpperCase()),
  
  destinations: z.array(
    z.object({
      code: z.string()
        .min(2, 'Destination code too short')
        .max(30, 'Destination code too long')
        .regex(/^[A-Z0-9_-]+$/i, 'Invalid destination code format')
        .transform(v => v.toUpperCase()),
      days: z.number()
        .int('Days must be an integer')
        .min(1, 'Minimum 1 day required')
        .max(30, 'Maximum 30 days per destination')
    })
  )
  .min(1, 'At least one destination required')
  .max(10, 'Maximum 10 destinations allowed'),
  
  startDate: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
    // Yesterday is allowed: the traveller's day can end after ours starts.
    .refine(v => { const at = Date.parse(v); return at > Date.now() - 2 * 86_400_000 && at < Date.now() + 3 * 365 * 86_400_000; }, 'Choose a start date from today')
    .optional()
    .transform(v => v ? new Date(v) : undefined),
  
  travelers: z.object({
    adults: z.number()
      .int('Adults must be an integer')
      .min(1, 'At least 1 adult required')
      .max(20, 'Maximum 20 adults allowed'),
    children: z.number()
      .int('Children must be an integer')
      .min(0, 'Children cannot be negative')
      .max(10, 'Maximum 10 children allowed')
      .optional()
      .default(0)
  }),
  
  transportPreference: TransportPreferenceSchema
    .optional()
    .default('any'),
  
  activities: z.array(
    z.string()
      .max(100, 'Activity code too long')
      .regex(/^[A-Z0-9_-]+$/i, 'Invalid activity code format')
  )
  .max(50, 'Maximum 50 activities allowed')
  .optional()
  .default([]),
  
  tier: z.enum(['budget', 'standard', 'luxury'], {
    message: 'Tier must be: budget, standard, or luxury'
  })
    .optional()
    .default('standard')
}).strict(); // Reject unknown fields

// ─── constants ────────────────────────────────────────────────────────────────

/** Nightly accommodation base rates per ADULT (USD) — multiplied by destination's accommodationMultiplier */
const ACCOMMODATION_RATES = {
  budget:   { min: 25,  avg: 40,  max: 65  },
  standard: { min: 70,  avg: 110, max: 165 },
  luxury:   { min: 200, avg: 320, max: 560 },
} as const;

/** Destination code → park fee table code, for cases where they differ */
const PARK_CODE_ALIASES: Record<string, string> = {
  SELOUS: 'NYERERE', // destination is SELOUS, park fee row uses NYERERE
};

/** Kinds of place where a guide and a driver are tipped each day. */
const SAFARI_TYPES = ['park', 'national-park', 'conservation-area', 'game-reserve'];

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Coerce Prisma Decimal → plain JS number */
const n = (val: unknown): number =>
  val !== null && typeof val === 'object' && 'toNumber' in (val as object)
    ? (val as any).toNumber()
    : Number(val ?? 0);

const r2 = (val: number) => Math.round(val * 100) / 100;

// ─── GET /api/public/nolscope/destinations ────────────────────────────────────

const listDestinations = async (_req: any, res: any) => {
  const destinations = await (prisma as any).tripDestination.findMany({
    where: { isActive: true },
    orderBy: { popularity: 'desc' },
    select: {
      destinationCode: true,
      destinationName: true,
      displayName: true,
      destinationType: true,
      region: true,
      nearestCity: true,
      mainAirport: true,
      accessDifficulty: true,
      bestMonths: true,
      peakMonths: true,
      offPeakMonths: true,
      avgStayDays: true,
      description: true,
      imageUrl: true,
      popularity: true,
    },
  });
  return res.json({ destinations });
};

// ─── GET /api/public/nolscope/visa-fee/:nationality ───────────────────────────

const getVisaFee = async (req: any, res: any) => {
  const nat = String(req.params.nationality ?? '').toUpperCase().trim().slice(0, 5);
  if (!nat) return res.status(400).json({ error: 'nationality is required' });

  let row: any = await (prisma as any).visaFee.findFirst({
    where: { nationality: nat, visaType: 'tourist', isActive: true },
    orderBy: { entries: 'asc' },
  });

  const isFallback = !row;
  if (!row) {
    // Fall back to XX (default rate)
    row = await (prisma as any).visaFee.findFirst({
      where: { nationality: 'XX', visaType: 'tourist', isActive: true },
    });
  }

  if (!row) {
    return res.json({ nationality: nat, amount: 50, currency: 'USD', entries: 'single', durationDays: 90, fallback: true });
  }

  return res.json({
    nationality: nat,
    amount: n(row.amount),
    currency: row.currency ?? 'USD',
    entries: row.entries,
    durationDays: row.durationDays,
    visaType: row.visaType,
    processingTime: row.processingTime,
    description: row.description,
    fallback: isFallback,
  });
};

// ─── GET /api/public/nolscope/activities ─────────────────────────────────────

const listActivities = async (req: any, res: any) => {
  const dest = String((req.query as any)?.dest ?? '').trim();
  const cat  = String((req.query as any)?.category ?? '').trim();

  const where: any = { isActive: true };
  if (dest) {
    const stop = await prisma.tripDestination.findFirst({
      where: { destinationCode: dest.toUpperCase(), isActive: true },
      select: { destinationName: true },
    });
    const names = [...new Set([dest, stop?.destinationName].filter((name): name is string => Boolean(name)))];
    where.OR = names.map((name) => ({ destination: { contains: name } }));
  }
  if (cat) where.category = cat;

  const activities = await (prisma as any).activityCost.findMany({
    where,
    orderBy: { popularity: 'desc' },
    select: {
      activityCode: true,
      activityName: true,
      category: true,
      destination: true,
      averageCost: true,
      minCost: true,
      maxCost: true,
      priceUnit: true,
      duration: true,
      durationHours: true,
      difficulty: true,
      includes: true,
      excludes: true,
      requirements: true,
      description: true,
      popularity: true,
    },
  });

  return res.json({ activities });
};

// ─── POST /api/public/nolscope/estimate ──────────────────────────────────────

const calculateEstimate = async (req: any, res: any, preview: boolean) => {
  // ── input validation with Zod ──────────────────────────────────────────────
  const validation = EstimateRequestSchema.safeParse(req.body);
  
  if (!validation.success) {
    const errors = validation.error.format();
    return res.status(400).json({ 
      error: errors.startDate ? 'Choose a start date from today.' : 'Invalid request data',
      details: errors,
      message: 'Please check your input and try again.'
    });
  }
  
  const body = validation.data;

  // ── extract validated data ──────────────────────────────────────────────────
  const nationality = body.nationality;
  const destInputs = body.destinations;
  const startDate = body.startDate || new Date();
  const adults = body.travelers.adults;
  const children = body.travelers.children || 0;
  const totalPax = adults + children;
  const totalDays = destInputs.reduce((s, d) => s + d.days, 0);
  const travelMonth = startDate.getUTCMonth() + 1;
  const transportPref = body.transportPreference || 'any';
  const tier = body.tier || 'standard';
  const requestedActivityCodes = body.activities || [];

  if (preview && (destInputs.length > 2 || requestedActivityCodes.length)) {
    return res.status(400).json({ error: "Preview supports up to two stops and no activities." });
  }

  const destCodes = destInputs.map((d) => d.code.toUpperCase());

  // ── fetch all reference data in parallel ────────────────────────────────────
  const [destinations, visaRows, gateRows, allTransport, activityRows, pricingRules] = await Promise.all([
    (prisma as any).tripDestination.findMany({ where: { destinationCode: { in: destCodes }, isActive: true } }),
    (prisma as any).visaFee.findMany({ where: { nationality: { in: [nationality, 'XX'] }, visaType: 'tourist', isActive: true } }),
    (prisma as any).parkFee.findMany({ where: { OR: [{ isActive: true }, { category: CHARGE_CATEGORY }] } }),
    (prisma as any).transportCostAverage.findMany({ where: { isActive: true } }),
    requestedActivityCodes.length > 0
      ? (prisma as any).activityCost.findMany({ where: { activityCode: { in: requestedActivityCodes }, isActive: true } })
      : Promise.resolve([]),
    (prisma as any).pricingRule.findMany({ where: { isActive: true }, orderBy: { priority: 'desc' } }),
  ]);

  const parkFees = gateRows.filter((row: any) => row.category !== CHARGE_CATEGORY);

  // ── build lookup maps ────────────────────────────────────────────────────────
  const destMap    = new Map<string, any>(destinations.map((d: any) => [d.destinationCode, d]));
  const parkFeeMap = new Map<string, any>(parkFees.map((p: any) => [p.parkCode, p]));

  const missing = destCodes.filter((c) => !destMap.has(c));
  if (missing.length > 0)
    return res.status(400).json({ error: `Unknown destination codes: ${missing.join(', ')}. Use GET /api/public/nolscope/destinations for valid codes.` });

  // ── visa ──────────────────────────────────────────────────────────────────────
  const visaRow = visaRows.find((v: any) => v.nationality === nationality)
    ?? visaRows.find((v: any) => v.nationality === 'XX');

  const visaAmountPerAdult = visaRow ? n(visaRow.amount) : 50;
  const visaTotal = r2(visaAmountPerAdult * adults); // children typically free / different rate

  // ── pricing rules — seasonal multiplier ────────────────────────────────────
  const now = new Date();
  const rules: PriceRule[] = pricingRules.filter((r: any) => inForce(r, now));
  // Each stop has its own season (Zanzibar peaks in January, the parks in August).
  const seasons = new Map<string, PriceRule | null>(destCodes.map((code) => [code, seasonRule(rules, travelMonth, destMap.get(code))]));
  const generalSeason = seasonRule(rules, travelMonth);
  const seasonName: string = (generalSeason ?? [...seasons.values()].find(Boolean))?.seasonName ?? 'standard';
  // A large group pays less, a trip that starts within days pays more.
  const bookingRules = tripRules(rules, totalPax, daysAhead(startDate, now));
  const bookingMultiplier = bookingRules.reduce((sum, r) => sum * n(r.priceMultiplier), 1);
  const appliedRules = [...new Set([...seasons.values(), ...bookingRules].filter((r): r is PriceRule => Boolean(r)))];

  // ── park fees ─────────────────────────────────────────────────────────────────
  let pfMin = 0, pfAvg = 0, pfMax = 0;
  const parkFeeDetail: any[] = [];

  // EAC citizens get resident rates (TANAPA policy)
  const isResident = ['TZ', 'KE', 'UG', 'RW', 'BI'].includes(nationality.toUpperCase());
  
  // Vehicle entry fees only apply if using private car (foreign-registered vehicles)
  // Safari operators include vehicle costs in their packages; flights bypass this
  const includeVehicleFees = transportPref === 'private-car';

  for (const di of destInputs) {
    const code    = di.code.toUpperCase();
    const dest    = destMap.get(code)!;
    const lookupCode = PARK_CODE_ALIASES[code] ?? code;
    const pf      = parkFeeMap.get(lookupCode);

    if (!pf) continue; // city or island destination — no park entry fee

    const adultFee   = isResident ? n(pf.adultResidentFee) : n(pf.adultForeignerFee);
    const childFee   = isResident ? n(pf.childResidentFee ?? 0) : n(pf.childForeignerFee ?? 0);
    const vehicleFee = includeVehicleFees ? n(pf.vehicleFee ?? 0) : 0;
    const guideFee   = n(pf.guideFee ?? 0);
    const effectiveDays = pf.minimumDays ? Math.max(di.days, pf.minimumDays) : di.days;

    const personTotal  = (adultFee * adults + childFee * children) * effectiveDays;
    const vehicleTotal = vehicleFee * effectiveDays;            // 1 vehicle per group
    const guideTotal   = pf.requiresGuide ? guideFee * effectiveDays : 0;
    const subtotal     = personTotal + vehicleTotal + guideTotal;

    pfMin += subtotal * 0.95;
    pfAvg += subtotal;
    pfMax += subtotal * 1.10;

    parkFeeDetail.push({
      destination:  code,
      parkName:     pf.parkName,
      days:         effectiveDays,
      adultFeePerDay: adultFee,
      rateCategory: isResident ? 'resident' : 'foreigner',
      personFees:   r2(personTotal),
      vehicleFee:   vehicleTotal > 0 ? r2(vehicleTotal) : undefined,
      guideFee:     guideTotal  > 0 ? r2(guideTotal)   : undefined,
      subtotal:     r2(subtotal),
      ...(pf.minimumDays && di.days < pf.minimumDays
        ? { note: `Minimum ${pf.minimumDays} park days required; ${di.days} nights provided` }
        : {}),
    });
  }

  // ── transport between consecutive destinations ──────────────────────────────
  let trMin = 0, trAvg = 0, trMax = 0;
  const transportDetail: any[] = [];

  for (let i = 0; i < destInputs.length - 1; i++) {
    const from = destMap.get(destInputs[i].code.toUpperCase())!;
    const to   = destMap.get(destInputs[i + 1].code.toUpperCase())!;

    // Possible name strings to match the transport_cost_averages table
    const fromNames = Array.from(new Set([from.destinationName, from.nearestCity].filter(Boolean)));
    const toNames   = Array.from(new Set([to.destinationName,   to.nearestCity  ].filter(Boolean)));

    const matchesRoute = (t: any) => {
      const fwd = fromNames.includes(t.fromLocation) && toNames.includes(t.toLocation);
      const rev = toNames.includes(t.fromLocation) && fromNames.includes(t.toLocation);
      return fwd || rev;
    };

    // Filter by preferred transport type; fall back to any if no match
    let candidates: any[] = allTransport.filter((t: any) =>
      matchesRoute(t) && (transportPref === 'any' || t.transportType === transportPref)
    );
    if (candidates.length === 0) {
      candidates = allTransport.filter(matchesRoute);
    }

    if (candidates.length === 0) {
      transportDetail.push({
        from: from.destinationCode,
        to:   to.destinationCode,
        status: 'no-data',
        note: `No transport route found between ${from.destinationName} and ${to.destinationName}. Verify fares directly with operators.`,
      });
      continue;
    }

    // Pick cheapest average among candidates matching preferred type; tiebreak by confidence desc
    candidates.sort((a, b) => n(a.averageCost) - n(b.averageCost) || n(b.confidence) - n(a.confidence));
    const chosen = candidates[0];

    const multiplier  = fareMultiplier(seasons.get(to.destinationCode) ?? null, n(chosen.peakMultiplier), n(chosen.offPeakMultiplier));
    const isPerVehicle = chosen.transportType === 'private-car';

    const unitMin = n(chosen.minCost)     * multiplier;
    const unitAvg = n(chosen.averageCost) * multiplier;
    const unitMax = n(chosen.maxCost)     * multiplier;

    // Per-vehicle fares: flat per group. All others: per person.
    const legMin = isPerVehicle ? unitMin : unitMin * totalPax;
    const legAvg = isPerVehicle ? unitAvg : unitAvg * totalPax;
    const legMax = isPerVehicle ? unitMax : unitMax * totalPax;

    trMin += legMin;
    trAvg += legAvg;
    trMax += legMax;

    transportDetail.push({
      from:          from.destinationCode,
      to:            to.destinationCode,
      type:          chosen.transportType,
      provider:      chosen.provider ?? undefined,
      durationHours: chosen.durationHours ? n(chosen.durationHours) : undefined,
      priceUnit:     isPerVehicle ? 'per-vehicle' : 'per-person',
      unitCostAvg:   r2(unitAvg),
      legCostAvg:    r2(legAvg),
      requiresBooking: chosen.requiresBooking,
      bookingLeadDays: chosen.bookingLeadDays ?? undefined,
      note:          chosen.description ?? undefined,
    });
  }

  // ── gateway transport for single-destination trips ──────────────────────────
  // If only one destination, add base transport from main gateway
  if (destInputs.length === 1) {
    const dest = destMap.get(destInputs[0].code.toUpperCase())!;
    const gateway = dest.mainAirport?.includes('Zanzibar') || dest.region === 'Zanzibar'
      ? 'Dar es Salaam'
      : dest.mainAirport?.includes('Kilimanjaro')
      ? 'Kilimanjaro Airport'
      : 'Dar es Salaam';

    const destNames = Array.from(new Set([dest.destinationName, dest.displayName, dest.nearestCity].filter(Boolean)));
    const gatewayRoutes = allTransport.filter((t: any) =>
      (t.fromLocation === gateway && destNames.includes(t.toLocation)) ||
      (t.toLocation === gateway && destNames.includes(t.fromLocation))
    );

    if (gatewayRoutes.length > 0) {
      let candidates = gatewayRoutes.filter((t: any) =>
        transportPref === 'any' || t.transportType === transportPref
      );
      if (candidates.length === 0) candidates = gatewayRoutes;

      candidates.sort((a, b) => n(a.averageCost) - n(b.averageCost) || n(b.confidence) - n(a.confidence));
      const chosen = candidates[0];

      const multiplier = fareMultiplier(seasons.get(dest.destinationCode) ?? null, n(chosen.peakMultiplier), n(chosen.offPeakMultiplier));
      const isPerVehicle = chosen.transportType === 'private-car';

      const unitMin = n(chosen.minCost) * multiplier;
      const unitAvg = n(chosen.averageCost) * multiplier;
      const unitMax = n(chosen.maxCost) * multiplier;

      // Round-trip (to destination + return)
      const legMin = isPerVehicle ? unitMin * 2 : unitMin * totalPax * 2;
      const legAvg = isPerVehicle ? unitAvg * 2 : unitAvg * totalPax * 2;
      const legMax = isPerVehicle ? unitMax * 2 : unitMax * totalPax * 2;

      trMin += legMin;
      trAvg += legAvg;
      trMax += legMax;

      transportDetail.push({
        from: gateway,
        to: dest.destinationCode,
        type: chosen.transportType,
        provider: chosen.provider ?? undefined,
        durationHours: chosen.durationHours ? n(chosen.durationHours) : undefined,
        priceUnit: isPerVehicle ? 'per-vehicle' : 'per-person',
        unitCostAvg: r2(unitAvg),
        legCostAvg: r2(legAvg),
        requiresBooking: chosen.requiresBooking,
        bookingLeadDays: chosen.bookingLeadDays ?? undefined,
        note: `Transport both ways between ${gateway} and ${dest.destinationName}`,
      });
    }
  }

  // ── activities ────────────────────────────────────────────────────────────────
  let acMin = 0, acAvg = 0, acMax = 0;
  const activityDetail: any[] = [];
  const unrecognised: string[] = [];

  if (requestedActivityCodes.length > 0) {
    const foundCodes = new Set(activityRows.map((a: any) => a.activityCode));
    unrecognised.push(...requestedActivityCodes.filter((c) => !foundCodes.has(c)));

    for (const act of activityRows) {
      const at = [...destMap.values()].find((d: any) => String(act.destination).toLowerCase().includes(String(d.destinationName).toLowerCase()));
      const multiplier  = fareMultiplier(at ? seasons.get(at.destinationCode) ?? null : generalSeason, n(act.peakMultiplier), n(act.offPeakMultiplier)) * bookingMultiplier;
      const isPerPerson = act.priceUnit !== 'per-vehicle' && act.priceUnit !== 'per-group';

      const unitMin = n(act.minCost)     * multiplier;
      const unitAvg = n(act.averageCost) * multiplier;
      const unitMax = n(act.maxCost)     * multiplier;

      const totalMin = isPerPerson ? unitMin * adults : unitMin;
      const totalAvg = isPerPerson ? unitAvg * adults : unitAvg;
      const totalMax = isPerPerson ? unitMax * adults : unitMax;

      acMin += totalMin;
      acAvg += totalAvg;
      acMax += totalMax;

      activityDetail.push({
        activityCode:  act.activityCode,
        activityName:  act.activityName,
        destination:   act.destination,
        category:      act.category,
        priceUnit:     act.priceUnit,
        unitCostAvg:   r2(unitAvg),
        totalCostAvg:  r2(totalAvg),
        includes:      act.includes,
        requirements:  act.requirements ?? undefined,
      });
    }
  }

  // ── accommodation estimate ────────────────────────────────────────────────────
  let accMin = 0, accAvg = 0, accMax = 0;
  const accommodationDetail: any[] = [];
  const base = ACCOMMODATION_RATES[tier];

  for (const di of destInputs) {
    const dest = destMap.get(di.code.toUpperCase())!;
    const accMult = n(dest.accommodationMultiplier);

    // The place's own level, its season, and the group or late-booking rule
    const season = seasons.get(dest.destinationCode);
    const seasonMultiplier = (season ? n(season.priceMultiplier) : 1) * bookingMultiplier;
    const nightMin = base.min * accMult * seasonMultiplier;
    const nightAvg = base.avg * accMult * seasonMultiplier;
    const nightMax = base.max * accMult * seasonMultiplier;

    const stayMin = nightMin * di.days * adults;
    const stayAvg = nightAvg * di.days * adults;
    const stayMax = nightMax * di.days * adults;

    accMin += stayMin;
    accAvg += stayAvg;
    accMax += stayMax;

    accommodationDetail.push({
      destination:          di.code.toUpperCase(),
      nights:               di.days,
      tier,
      perNightPerAdultAvg:  r2(nightAvg),
      subtotalAvg:          r2(stayAvg),
    });
  }

  // ── tips & gratuities ─────────────────────────────────────────────────────────
  // Culturally expected in Tanzania: safari guides, drivers, hotel/lodge staff
  // Safari parks: $15-20/day (guide + driver), Accommodation: $3-5/night, Activities: $5 each
  const safariDays = destInputs.filter((d) => {
    const dest = destMap.get(d.code.toUpperCase());
    return dest && SAFARI_TYPES.includes(dest.destinationType ?? '');
  }).reduce((sum, d) => sum + d.days, 0);

  const guideTipsMin = safariDays * 12;  // $12/day minimum for guide+driver
  const guideTipsAvg = safariDays * 17;  // $17/day average
  const guideTipsMax = safariDays * 22;  // $22/day maximum

  const accommodationTipsMin = totalDays * 2;  // $2/night for staff
  const accommodationTipsAvg = totalDays * 4;  // $4/night average
  const accommodationTipsMax = totalDays * 6;  // $6/night maximum

  const activityTips = activityDetail.length * 5;  // $5 per activity guide

  const tipsMin = r2(guideTipsMin + accommodationTipsMin + activityTips);
  const tipsAvg = r2(guideTipsAvg + accommodationTipsAvg + activityTips);
  const tipsMax = r2(guideTipsMax + accommodationTipsMax + activityTips);

  // ── government charges ── required on arrival, or paid where you stay
  const charges = tripCharges(
    gateRows.filter((row: any) => row.category === CHARGE_CATEGORY),
    destInputs.map((d) => ({ zanzibar: isZanzibar(destMap.get(d.code.toUpperCase())), nights: d.days })),
    nationality, adults, children,
  );

  // ── travel insurance (recommended) ────────────────────────────────────────────
  // Typically 5-7% of trip cost, covers medical, cancellation, luggage, safari incidents
  // A visitor who must buy the government policy is not charged for a second one.
  const baseSubtotal = charges.insured ? 0 : visaTotal + pfAvg + trAvg + acAvg + accAvg;
  const insuranceMin = r2(baseSubtotal * 0.05);  // 5%
  const insuranceAvg = r2(baseSubtotal * 0.06);  // 6%
  const insuranceMax = r2(baseSubtotal * 0.07);  // 7%

  // ── totals ────────────────────────────────────────────────────────────────────
  const totalMin = r2(visaTotal + pfMin + trMin + acMin + accMin + tipsMin + insuranceMin + charges.total);
  const totalAvg = r2(visaTotal + pfAvg + trAvg + acAvg + accAvg + tipsAvg + insuranceAvg + charges.total);
  const totalMax = r2(visaTotal + pfMax + trMax + acMax + accMax + tipsMax + insuranceMax + charges.total);
  const perAdultAvg = r2(totalAvg / adults);

  // Confidence: lower if some transport legs have no data
  const noDataLegs = transportDetail.filter((t) => t.status === 'no-data').length;
  const confidence  = r2(Math.max(0.45, 0.90 - noDataLegs * 0.15));

  // ── data freshness ────────────────────────────────────────────────────────────
  // Derive the latest admin-verified timestamps from already-fetched reference data
  const _maxTs = (rows: any[], ...fields: string[]): string | null => {
    let max = 0;
    for (const row of rows) {
      for (const f of fields) {
        const v = row[f] ? new Date(row[f]).getTime() : 0;
        if (v > max) max = v;
      }
    }
    return max > 0 ? new Date(max).toISOString() : null;
  };
  const fvisa      = _maxTs(visaRows,     'lastVerified', 'updatedAt');
  const fpark      = _maxTs(parkFees,     'lastVerified', 'updatedAt');
  const ftransport = _maxTs(allTransport, 'lastUpdated',  'updatedAt');
  const factivity  = activityRows.length > 0 ? _maxTs(activityRows, 'updatedAt') : null;
  const fpricing   = _maxTs(pricingRules, 'updatedAt');
  const allFreshTs = [fvisa, fpark, ftransport, fpricing].filter(Boolean).map(s => new Date(s!).getTime());
  const dataFreshness = {
    lastUpdatedAt: allFreshTs.length > 0 ? new Date(Math.max(...allFreshTs)).toISOString() : null,
    updatedBy: 'NoLSAF Research Team',
    categories: { visaFees: fvisa, parkFees: fpark, transport: ftransport, activities: factivity, pricingRules: fpricing },
  };

  const responsePayload: any = {
    currency: 'USD',
    travelers: { adults, children, total: totalPax },
    totalDays,
    destinations: destCodes,
    route: destInputs.map((d) => ({ code: d.code.toUpperCase(), days: d.days })),
    startDate: startDate.toISOString().slice(0, 10),
    travelMonth,
    season: seasonName,
    tier,
    transportPreference: transportPref,

    breakdown: {
      visa: {
        perAdult:       visaAmountPerAdult,
        total:          visaTotal,
        entries:        visaRow?.entries       ?? 'single',
        durationDays:   visaRow?.durationDays  ?? 90,
        processingTime: visaRow?.processingTime ?? 'on-arrival',
        note:           visaRow?.description   ?? undefined,
      },

      parkFees: {
        total:  r2(pfAvg),
        range:  { min: r2(pfMin), max: r2(pfMax) },
        detail: parkFeeDetail,
        note:   isResident
          ? `EAC/Resident rates applied (${nationality.toUpperCase()})${includeVehicleFees ? ' · Vehicle entry fees included' : ''}`
          : `International visitor rates applied${includeVehicleFees ? ' · Vehicle entry fees included' : ''}`,
      },

      transport: {
        total:  r2(trAvg),
        range:  { min: r2(trMin), max: r2(trMax) },
        detail: transportDetail,
      },

      activities: {
        total:  r2(acAvg),
        range:  { min: r2(acMin), max: r2(acMax) },
        detail: activityDetail,
        ...(unrecognised.length > 0 ? { unrecognisedCodes: unrecognised } : {}),
        ...(requestedActivityCodes.length === 0
          ? { note: 'No activities requested. Add activity codes from GET /api/public/nolscope/activities to include them.' }
          : {}),
      },

      accommodation: {
        total:  r2(accAvg),
        range:  { min: r2(accMin), max: r2(accMax) },
        detail: accommodationDetail,
        note:   'Estimate only. Safari lodges/camps often include meals. Prices vary by property, season, and availability.',
      },

      tips: {
        total:  tipsAvg,
        range:  { min: tipsMin, max: tipsMax },
        detail: {
          safariGuidesDrivers: safariDays > 0 ? r2(guideTipsAvg) : undefined,
          accommodationStaff: r2(accommodationTipsAvg),
          activityGuides: activityTips > 0 ? activityTips : undefined,
        },
        note:   'Culturally expected in Tanzania. Tips for safari guides, drivers, hotel/lodge staff, and activity guides.',
      },

      travelInsurance: {
        total:  insuranceAvg,
        range:  { min: insuranceMin, max: insuranceMax },
        percent: 6,
        note:   'Highly recommended. Covers medical emergencies, trip cancellation, lost luggage, and safari-related incidents.',
      },

      governmentCharges: { total: charges.total, range: { min: charges.total, max: charges.total }, detail: charges.detail, note: charges.note },

      // NoLSAF adds no fee. Kept at zero for phone apps that still read it.
      serviceCharge: { percent: 0, total: 0, range: { min: 0, max: 0 } },
    },

    totalMin,
    totalAvg,
    totalMax,
    perAdultAvg,
    confidence,

    appliedRules: appliedRules.map((r) => ({
      ruleName:    r.ruleName,
      seasonName:  r.seasonName,
      multiplier:  n(r.priceMultiplier),
      description: r.description,
    })),

    dataFreshness,
    generatedAt: new Date().toISOString(),
  };

  if (preview) return res.json(responsePayload);

  // ── persist to trip_estimates ─────────────────────────────────────────────
  // Best-effort — never fail the response if the DB write fails
  let savedId: number | null = null;
  try {
    const validUntil = new Date(startDate);
    validUntil.setDate(validUntil.getDate() + 30); // estimate valid for 30 days

    // endDate = startDate + totalDays
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + totalDays);

    // The account when signed in; otherwise a digest that names nobody. No IP address is kept.
    const userId    = (req as any).user?.id   ?? null;
    const sessionId = estimateVisitor(req, res);
    const visit     = { from: isPhoneApp(req) ? 'app' : 'web', country: requestCountry(req) };

    const saved = await (prisma as any).tripEstimate.create({
      data: {
        destination:         destCodes.join(', ').slice(0, 120),
        destinationType:     destCodes.length > 1 ? 'multi' : (destMap.get(destCodes[0])?.destinationType ?? 'unknown'),
        startDate:           startDate,
        endDate:             endDate,
        travelers:           totalPax,
        accommodationLevel:  tier,
        transportPreference: transportPref === 'any' ? null : transportPref,
        nationality:         nationality,
        currency:            'USD',
        requestedActivities: requestedActivityCodes.length > 0 ? requestedActivityCodes : undefined,

        totalCost:  totalAvg,
        confidence: confidence,
        // `report` keeps what the shareable printable report needs beyond the
        // breakdown (traveller split, nights per stop, rules, freshness), so a
        // reference link reproduces the estimate exactly as it was calculated.
        breakdown:  { ...responsePayload.breakdown, report: { ...reportSnapshot(responsePayload), visit } },
        minCost:    totalMin,
        maxCost:    totalMax,

        currentSeason:  seasonName,
        offPeakCost:    null,
        offPeakSavings: null,

        validUntil,
        dataSourcesUsed: ['nolscope-seed-data', 'pricing-rules'],

        userId,
        sessionId,
      },
      select: { id: true },
    });
    savedId = saved.id;
  } catch (err: any) {
    // The traveller still gets the estimate, but a lost record must be seen.
    console.error('[nolscope] estimate not saved', err?.code || err?.name || 'error', String(err?.message || '').split('\n').pop());
  }

  return res.status(201).json({
    ...responsePayload,
    estimateId: savedId,
    reference: savedId ? nolscopeEstimateReference(savedId) : null,
  });
};

function reportSnapshot(payload: any) {
  return {
    travelers: payload.travelers,
    route: payload.route,
    totalDays: payload.totalDays,
    startDate: payload.startDate,
    travelMonth: payload.travelMonth,
    transportPreference: payload.transportPreference,
    perAdultAvg: payload.perAdultAvg,
    appliedRules: payload.appliedRules,
    dataFreshness: payload.dataFreshness,
    generatedAt: payload.generatedAt,
  };
}

// ─── GET /api/public/nolscope/estimate/:reference ────────────────────────────
// Shareable report data, looked up by the opaque es_ reference only. Plain row
// ids are refused so saved estimates cannot be enumerated.

const getEstimate = async (req: any, res: any) => {
  const reference = String(req.params.reference || '');
  const id = resolveNolscopeEstimateReference(reference);
  if (!id) return res.status(404).json({ error: 'Estimate not found' });

  const row = await (prisma as any).tripEstimate.findUnique({
    where: { id },
    select: {
      id: true,
      startDate: true,
      accommodationLevel: true,
      nationality: true,
      currency: true,
      totalCost: true,
      confidence: true,
      breakdown: true,
      minCost: true,
      maxCost: true,
      currentSeason: true,
      validUntil: true,
      createdAt: true,
    },
  });

  if (!row) return res.status(404).json({ error: 'Estimate not found' });

  // Increment view count in background — don't await. Staff looking is not a view.
  if (req.user?.role !== 'ADMIN') (prisma as any).tripEstimate.update({
    where: { id },
    data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
  }).catch(() => {});

  const { report = {}, ...breakdown } = (row.breakdown ?? {}) as any;
  const route = Array.isArray(report.route) ? report.route : [];
  return res.json({
    reference,
    currency: row.currency,
    nationality: row.nationality,
    travelers: report.travelers ?? null,
    totalDays: report.totalDays ?? route.reduce((s: number, r: any) => s + (Number(r?.days) || 0), 0),
    destinations: route.map((r: any) => r.code),
    route,
    startDate: report.startDate ?? (row.startDate ? new Date(row.startDate).toISOString().slice(0, 10) : null),
    travelMonth: report.travelMonth ?? null,
    season: row.currentSeason,
    tier: row.accommodationLevel,
    transportPreference: report.transportPreference ?? 'any',
    breakdown,
    totalMin: row.minCost != null ? n(row.minCost) : null,
    totalAvg: n(row.totalCost),
    totalMax: row.maxCost != null ? n(row.maxCost) : null,
    perAdultAvg: report.perAdultAvg ?? null,
    confidence: n(row.confidence),
    appliedRules: Array.isArray(report.appliedRules) ? report.appliedRules : [],
    dataFreshness: report.dataFreshness ?? null,
    generatedAt: report.generatedAt ?? new Date(row.createdAt).toISOString(),
    validUntil: row.validUntil,
    // Estimates saved before the report snapshot existed cannot be reproduced in full.
    complete: Boolean(report.travelers && route.length > 0),
  });
};

// ─── register routes ──────────────────────────────────────────────────────────

router.use(answerWithoutDashes);
router.get('/destinations',          limitNolScopeList, asyncHandler(listDestinations));
router.get('/visa-fee/:nationality', limitNolScopeList, asyncHandler(getVisaFee));
router.get('/activities',            limitNolScopeList, asyncHandler(listActivities));
router.post('/preview', limitNolScopeList, asyncHandler((req, res) => calculateEstimate(req, res, true)));
router.post('/estimate', limitNolScopeEstimate, asyncHandler((req, res) => calculateEstimate(req, res, false)));
router.get('/estimate/:reference',   limitNolScopeList, asyncHandler(getEstimate));

export default router;
