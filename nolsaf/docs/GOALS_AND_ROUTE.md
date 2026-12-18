# Goals and Route (`/admin/goals`)

Status, 2026-12-18: **phases 1, 2 and 3 built, uncommitted.** Migrations
`20261218120000_company_goals` and `20261218140000_company_signals` were
applied by Daniel; `20261218160000_company_milestones` and
`20261218180000_company_month_reconstruction` are prepared and **not
applied**. See section 18 for what is built and where.

NoLSAF's company goals, the route to them and the warnings along the way, kept
inside the platform and computed from its own books. It replaces the slide deck
for internal performance reviews and prints a sealed monthly pack for them.

The model is a forecasting authority, not a planning tool: it reads the
instruments (the ledgers), projects forward with a stated confidence, issues
warnings by rule, and keeps a record of what it said at the time.

---

## 1. The one rule

**Targets are typed. Actuals are never typed.**

* An admin sets where NoLSAF wants to be and by when.
* Every actual, every forecast, every warning and every milestone is computed by
  the platform from recorded data.
* A number that cannot be computed is either **declared with evidence** (see
  section 3) or shown as **missing**. It is never filled in by hand to make a
  screen look complete.

If a feature in this spec would need someone to type an achieved figure, it is
out of scope.

---

## 2. Words used

| Word | Meaning |
| --- | --- |
| Metric | A number the platform computes, with one written formula and one source. Section 4 is the full list. |
| Goal | A target on one metric, with a deadline, an owner and a direction (at least / at most). |
| Driver tree | A goal broken into the metrics that make it up, down to things a team can act on. |
| Milestone | A named point on the route that is met when an evidence rule over sealed months is true. Never ticked by hand. |
| Forecast | Where a metric is heading, as a range (low, likely, high), from sealed history. |
| Signal | A risk warning raised by a written rule, showing the figures that raised it. |
| Recommendation | A rule-based next step attached to a signal or an off-route driver. |
| Seal | The frozen record of a closed month: actuals, their basis, targets in force, forecasts and signals. |
| Pack | The printed monthly performance report, built only from a seal. |

---

## 3. How much each number can be trusted

Every number on every screen and in every pack carries one of these labels.

| Basis | Meaning | Example |
| --- | --- | --- |
| RECORDED | Read from a ledger NoLSAF writes when the money moves. | Sales commissions, paid payroll, expenses with locked rates |
| ESTIMATED | Computed by a written rule because the real figure is not recorded yet. | Gateway fees before settlement statements are entered |
| DECLARED | A fact the platform cannot see, entered by an admin with evidence (document reference, date, reason). Audited, never edited, superseded by a newer declaration. | Bank cash balance, the valuation multiple range |
| MISSING | Needed by a goal or rule but not available. Shown as a gap, never as zero. | Cash balance before the first declaration |

A goal or forecast inherits the weakest basis of the metrics under it, and says
so ("Forecast uses estimated gateway fees").

---

## 4. Metric catalogue (v1)

Each metric reuses code that already produces the same figure elsewhere, so the
Goals screens can never disagree with Finance or Expenses. All money is TZS. All
months are EAT calendar months.

| Key | Metric | Formula and source | Basis today |
| --- | --- | --- | --- |
| `revenue` | NoLSAF revenue | `computeFinanceOverview().totals.nolsafRevenue` | RECORDED (recomputed from source rows until the revenue ledger read switch) |
| `revenue.<stream>` | Revenue by stream | Same, per stream: accommodation, tours, transport, groupStay, subscriptions, longStay, eventHire | RECORDED |
| `gmv` | Guest money through NoLSAF | `totals.gmv` | RECORDED |
| `takeRate` | Take rate | revenue / gmv | RECORDED |
| `contribution` | Contribution | `buildMargin().contribution` (revenue less commissions, referrals, gateway fees, bonuses) | RECORDED, or ESTIMATED while gateway fees are estimated |
| `contributionMargin` | Contribution margin % | `buildMargin().contributionMarginPercent` | as above |
| `net` | Net result | `buildMargin().net` | as above, plus MISSING flags from `notRecorded` |
| `netMargin` | Net margin % | `buildMargin().netMarginPercent` | as above |
| `totalCosts` | Total costs incl. payroll | `monthCoverage().totalCosts` | RECORDED (payroll PROJECTED before a run exists) |
| `coverage` | Revenue / total costs % | `monthCoverage().coveragePercent` | as above |
| `payrollCost` | Payroll cost | `monthCoverage().payroll.amount` | RECORDED when PAID |
| `bookings.<stream>` | Paid bookings | count of the same rows the stream's revenue counts | RECORDED |
| `avgValue.<stream>` | Average booking value | gmv / bookings, per stream | RECORDED |
| `liveSupply` | Properties on sale | approved properties, counted when the month is read (not at its end; noted on closed months) | RECORDED |
| `partnerOnboarded` | Properties onboarded by sales partners | approved properties with a VERIFIED or ACTIVE sales attribution | RECORDED |
| `repeatGuestRate` | Repeat guests % | accommodation guests with an account who paid a booking invoice this month and had paid one before it, over all such guests this month. Walk-in guests without an account are not counted. | RECORDED |
| `commissionShare` | Sales cost per TZS of revenue | (sales commissions + referral earnings) / revenue | RECORDED |
| `cash` | Cash in bank and wallets | latest DECLARED cash position | DECLARED, MISSING until first entered |
| `runwayMonths` | Months of runway | cash / average monthly net loss over the month and up to 2 sealed months before it (blank when not losing money) | DECLARED input |
| `revenueRunRate` | Annual revenue run rate | average monthly revenue of the month and up to 2 sealed months before it, x 12. At a seal this is the 3 months ending with the sealed month, x 4. On the live month it is provisional. | RECORDED |
| `valuation` | Indicative valuation range | revenueRunRate x DECLARED multiple range | DECLARED input, always shown as a range |

Adding a metric is a code change with its formula written here first. Admins
cannot invent metrics from the screen; that is what keeps every goal factual.

---

## 5. Goals

Fields: metric, direction (at least / at most), target value, deadline (EAT
month), owner (an admin), parent goal (for the driver tree), why it matters (one
line), status (ACTIVE, MET, MISSED, RETIRED).

* **Baseline is captured automatically** from the last sealed month when the
  goal is created. It cannot be typed.
* **Changing a target creates a new version** with a reason. The old version
  stays visible. Every seal records which version was in force, so a review can
  see whether a goal was hit or moved.
* **MET / MISSED are set by the platform** at the seal of the deadline month.
* **Retiring** a goal needs a reason and is audited; it stays in history.
* Guidance, shown on the screen: five to eight company goals, each with its
  tree. More than twelve active top-level goals shows a warning.

### Driver tree: the billion-dollar route, worked through

The top goal is a range, never a single figure, because it rests on a declared
multiple:

```
valuation         = revenueRunRate x multiple (DECLARED range, e.g. 5 to 10)
revenueRunRate    = sum over streams of revenue.<stream> x 12
revenue.<stream>  = bookings.<stream> x avgValue.<stream> x takeRate.<stream>
bookings.<stream> = liveSupply x bookings per property      (accommodation)
liveSupply        = partnerOnboarded + self-listed properties
```

So a USD 1B valuation at a 5 to 10 multiple needs about USD 100M to 200M a year
of revenue. At a 10 to 15% take rate that is roughly USD 0.7B to 2B a year of
guest money through NoLSAF. The screen states this gap against today's run rate
in plain figures and shows which level of the tree is furthest behind. It does
not soften it.

---

## 6. Milestones

A milestone is a name plus an evidence rule over sealed months, for example:

* "Covers its costs": `coverage >= 100` for 3 consecutive sealed months.
* "First profitable quarter": sum of `net` over a calendar quarter > 0.
* "1,000 properties on sale": `liveSupply >= 1000` at a seal.
* "Revenue run rate TSh 10B": `revenueRunRate >= 10,000,000,000`.

Rules are built from a fixed set of shapes (threshold at a seal, threshold for N
consecutive seals, sum over a period), so they are checkable and printable.
A milestone is met only by a seal, with a link to the seal that met it. It
cannot be ticked, and once met it stays met. A milestone can be retired with a
reason.

---

## 7. Forecasts

Method v1, deliberately plain so anyone can check it:

* Input: the metric's sealed monthly values. **Fewer than 4 sealed months: no
  forecast**, the screen says "not enough history".
* Trend: a straight-line fit on the logarithm of the value over the last 4 to
  12 sealed months (constant monthly growth). A metric that has a value at or
  below zero in the window (net, contribution) is fitted with a straight line
  on the values instead, and its trend is shown as an amount per month. From
  12 sealed months a seasonal factor per calendar month is applied (log fits
  only): the average miss of the fit in that calendar month.
* Range: low and high from the spread of past errors (the 10th and 90th
  percentile of how far the fit missed), widening with distance.
* Shown with: the monthly growth the goal **needs** from today versus the growth
  the trend **shows**, which is the clearest single line in the system.
* Route status per goal, at its deadline:
  * **On route**: target at or below the likely value (for "at least").
  * **At risk**: target inside the range, above the likely value.
  * **Off route**: target outside the range.
* Every forecast is stored in the seal, so in six months the review can compare
  what was predicted with what happened. The forecast accuracy itself is shown.
  As built: from phase 3 each seal stores the next 3 months' forecast for
  revenue, net, total costs, bookings, GMV and every active goal's metric.
  Once those months are sealed, the Goals screen scores them: how many fell
  inside the range, and the average miss against the likely value.

No machine learning and no AI-generated forecasts in v1.

---

## 8. Risk signals

Each rule has a written condition, a default threshold an admin can change
(audited, versioned like a goal), a severity, and the figures it shows.

| Rule | Condition (default) | Severity |
| --- | --- | --- |
| Short runway | `runwayMonths < 6` | HIGH (< 3: CRITICAL) |
| Cash not declared | no cash declaration in the last 45 days | MEDIUM |
| Costs outrunning revenue | total costs grew faster than revenue 3 sealed months running | HIGH |
| Revenue falling | revenue down 2 sealed months running | HIGH |
| Stream concentration | one stream > 60% of revenue | MEDIUM |
| Partner concentration | one owner or operator > 20% of revenue | MEDIUM |
| Sales cost creep | `commissionShare` above the policy ceiling | MEDIUM |
| Estimated figures | gateway fees ESTIMATED, or `notRecorded` costs exist, in the month | LOW |
| Unlocked FX | expenses without a locked rate in the month | LOW |
| Money at risk | unrecovered tour payout recoveries above a set amount | MEDIUM |
| Goal off route | any active goal Off route | HIGH for a top-level goal |
| Refunds rising | refunds as a % of GMV above its 6-month average by half | MEDIUM |
| Month not sealed | last month not sealed by day 10 (live month only) | MEDIUM |

As built (`apps/api/src/lib/companyRoute.ts`):

* Defaults: runway 6 / 3 months, cash 45 days, costs 3 months, revenue 2
  months, stream 60%, partner 20%, **sales cost ceiling 15% (a placeholder
  until Daniel sets it, decision 5)**, money at risk TSh 1,000,000, refunds 1.5x,
  seal by day 10. Each has an allowed range; out-of-range stored values fall
  back to the default.
* Thresholds live in `systemsetting.companySignalThresholds`. Every change
  needs a reason and writes an audit row with before and after; that audit
  trail is the version history shown on the Signals screen.
* Partner concentration compares the largest single owner (paid booking
  invoices' commission) or tour operator (paid tour bookings' commission) to
  NoLSAF revenue. No partner identity is stored in the figures or the seal.
* Refunds are completed `PaymentRefund` rows in the month, in TZS. The rule
  needs at least 3 earlier months with a rate before it can fire.
* Estimated figures fires on any data quality entry except cash and unlocked
  FX (those have their own rules).
* The live month is judged against the seals, plus a draft of last month while
  it is unsealed, so month-on-month rules never compare across a gap. A closed
  month is judged as at its last moment, not today.

A signal is raised when its condition is true at a seal (and shown as
provisional on the live month). Each one links to the page that acts on it.
Signals can be acknowledged with a note; they cannot be deleted, and they clear
only when the condition stops being true. An acknowledgement holds while the
signal stays raised without a break from the month it was made in; if the
signal clears and comes back, it needs a new note. Months between the latest
seal and the live month are not yet judged, so they do not break it.

---

## 9. Recommendations

Rule-based and traceable, never free text from a model:

* Attached to a signal or an off-route goal.
* Names the driver in the tree that moved the most, with its figures: "Revenue
  goal at risk. Accommodation bookings fell 18% while average value held, so the
  gap is volume. Properties on sale fell by 40 this quarter."
* Links to where the work happens (Sales visit requests, pricing, Expenses).
* When no rule fires, the screen says so. It never invents advice.

As built (`apps/api/src/lib/companyAdvice.ts`), each recommendation names its rule:

| Rule | Attached to | What it says |
| --- | --- | --- |
| Driver that moved most | Goal off route, Revenue falling | the driver in the tree (`DRIVERS`) that moved most the wrong way, last 3 sealed months against the 3 before (or the latest month against the one before with under 6 months); if none fell, that the target needs faster growth than the drivers show |
| Stream that fell most | Revenue falling | the revenue stream with the largest fall |
| Cost that grew most | Costs outrunning revenue | payroll against costs other than payroll |
| Loss that gives the runway | Short runway | the monthly loss at which today's cash lasts the short-runway line plus one month |
| Next stream to grow | Stream concentration | the second-largest stream and its share |
| Sales cost over the ceiling | Sales cost creep | how far over the ceiling it is, in TZS |

The other signals carry no recommendation; the screen says no rule applies.

---

## 10. The monthly seal

* On the 1st EAT day of a month a **draft** of the previous month is built.
  Late entries (gateway statements, bills) can still land.
* An admin **seals** it with the finance verification grant and a reason, from
  the 3rd day onward. The seal stores: every metric value with its basis, the
  goal versions in force, forecasts, signals, milestone results, and a SHA-256
  hash of the whole record.
* A sealed month never changes. A correction recorded after the seal (a
  reversed expense, a late refund) is shown in the next month's pack as a
  **restatement line** with its amount and reason. History is not rewritten.
* If a month is not sealed by the 10th, a signal is raised.

---

## 11. The performance pack (print)

* Built only from a sealed month. Reprinting gives the same document, with the
  seal hash and the EAT time of the seal in the footer.
* Sections: route at a glance (top goals, route status); revenue and margin
  bridge; costs and coverage; each goal with its tree, chart and forecast
  range; milestones met and next; signals and recommendations; restatements;
  data quality (every ESTIMATED, DECLARED and MISSING figure listed).
* Same controls as the other finance exports: finance grant required, every
  print recorded, fails closed if the record cannot be written.
* Printed from the browser with print styles (A4), no PowerPoint.

---

## 12. Screens

A self-contained workspace in the Sales dark-band language, own sidebar:

| Screen | Purpose |
| --- | --- |
| Route | One page: run rate vs. the top goal, route status of each goal, open signals, next milestone, data quality strip |
| Goals | The goals and their trees; goal detail with chart, forecast range, version history |
| Milestones | The route as a timeline: met (with seal), next, retired |
| Signals | Open and acknowledged signals with their figures and recommendations |
| Months | Drafts and seals, the seal action, restatements, the pack |
| Declared facts | Cash and the valuation multiple, with evidence |

As built, the signal thresholds are edited on the Signals screen, not a
separate Settings screen, and forecast accuracy is a card on the Goals screen.

---

## 13. Data (new tables, migration prepared and not applied until approved)

| Table | Holds |
| --- | --- |
| `company_goal` | goal identity, metric key, direction, owner, parent, status |
| `company_goal_version` | target, deadline, reason, created by/at; append only |
| `company_milestone` | name, rule (JSON of a fixed shape), status, met seal |
| `company_declared_fact` | kind (CASH, VALUATION_MULTIPLE), value or range, as-of date, evidence reference, reason, recorded by; append only |
| `company_month_seal` | month, status (DRAFT, SEALED), snapshot JSON, hash, sealed by/at |
| `company_signal_ack` | signal key, month, note, by/at |
| `company_month_reconstruction` | month, figures JSON, hash, reason, built by/at; past months before the first seal, never changed |

Signal thresholds live in `systemsetting.companySignalThresholds` with an
audited history. The tables and the column are in `20261218120000_company_goals`,
`20261218140000_company_signals`, `20261218160000_company_milestones` and
`20261218180000_company_month_reconstruction`. Every write
is ADMIN-only, blocked for impersonated sessions, needs the finance grant and a
reason, and writes an audit row in the same transaction.

---

## 14. What it will not do

* Accept a typed actual, or let anyone tick a milestone.
* Show a single-figure valuation.
* Forecast from fewer than 4 sealed months.
* Generate advice that no rule produced.
* Edit a sealed month.

---

## 15. Gaps to close, and how the system shows them meanwhile

| Gap | Effect | Shown as |
| --- | --- | --- |
| Revenue ledger not yet the read source | revenue is recomputed from source rows and could shift if a source row changes before the seal | the seal freezes it from the first seal onward |
| Gateway fees estimated until statements are recorded | contribution and net are ESTIMATED | basis label and the "Estimated figures" signal |
| Running costs not all recorded | net looks better than it is | `notRecorded` list in the pack's data quality section |
| No company cash figure in the platform | runway cannot be computed | MISSING until the first cash declaration |
| Few sealed months at launch | no forecasts for the first months | "not enough history" until 4 seals exist |

Reconstructed history (built 2026-12-18, decision 4): past months are rebuilt
from today's books so the first forecast is not four months away. The rules:

- Only months before the first real seal. With no seal yet, up to the month
  before last, because last month is the first real seal. At most 24 months
  back. A reconstruction at or after the first seal is ignored everywhere.
- Built oldest first, each month seeing the ones before it (run rate), once,
  with a hash, a reason and one `COMPANY_HISTORY_RECONSTRUCTED` audit row.
- Figures counted as of today (`liveSupply`, `partnerOnboarded`) are MISSING,
  and every month carries a "reconstructed" data quality line.
- Used for forecasts, route status, trends, signal comparisons and the
  accuracy backtest. **Never** for milestones, goal baselines or settling a
  goal: those read seals only.
- A seal records which reconstructed months it leaned on
  (`reconstructedMonths`), and its pack says so.
- Labelled **reconstructed** on every screen, never presented as a seal made
  at the time. Built in Months and packs.

The accuracy card also shows a **backtest**: the forecast method replayed at
every past month with at least 4 months before it, scored against the months
that followed. It is a test of the method, not a record of forecasts made at
the time, and is available as soon as there is history.

---

## 16. Phases

| Phase | Delivers | Done when |
| --- | --- | --- |
| 1 | Metric catalogue, goals with versions and trees, declared facts, monthly draft and seal, Route and Goals screens, the pack | A month can be sealed and printed, and every figure matches Finance and Expenses for the same month |
| 2 | Forecasts with ranges, route status, signals, Signals screen | Each signal rule has a test with figures that raise and clear it |
| 3 | Milestones with evidence rules, recommendations, forecast accuracy | A milestone is met by a seal in a test, and every recommendation names its rule |

---

## 17. Decisions needed from Daniel

1. The first five to eight company goals and their deadlines.
2. The valuation multiple range to declare, and whether valuation appears at all
   in v1 or only revenue run rate.
3. Who may seal a month: any finance admin, or one named admin (today Daniel is
   the only finance admin).
4. ~~Whether to reconstruct past months so forecasts start at launch.~~ Built,
   section 15; which month to start from is chosen when rebuilding.
5. The policy ceiling for `commissionShare` and the runway thresholds.
6. Whether the pack is internal only, or also has a board version with fewer
   operating details.

---

## 18. What is built

| Area | Where | Notes |
| --- | --- | --- |
| Metric catalogue and month figures | `apps/api/src/lib/companyMetrics.ts` | every metric in section 4, plus `inputs` for the signals (refunds, unlocked FX, money at risk, top partner) |
| Forecasts, route status, signal rules | `apps/api/src/lib/companyRoute.ts` | pure functions, no database |
| Milestone rules | `apps/api/src/lib/companyMilestones.ts` | AT_SEAL, CONSECUTIVE (2 to 24 months, a gap in seals breaks the run), PERIOD_SUM (calendar quarter or year, judged at the seal of its last month; amounts and counts only) |
| Recommendations, forecast accuracy | `apps/api/src/lib/companyAdvice.ts` | pure functions, driver tree in `DRIVERS` |
| Reconstructed history, backtest | `apps/api/src/lib/companyReconstruction.ts` | window, months to build, today-only figures blanked, history merge, backtest |
| API | `apps/api/src/routes/admin.goals.ts` at `/api/admin/goals` | catalogue, route, goals, months, facts, seal, pack, signals, signals/ack, thresholds, milestones, milestones/:ref/retire, accuracy (recorded and backtest), reconstructions |
| Seal contents | snapshot JSON | figures, goals, facts, restatements; from phase 2 routes, signals, thresholds; from phase 3 recommendations, milestones judged, forecasts 3 months ahead. Older seals simply lack the newer keys. |
| Screens | `apps/web/app/(admin)/admin/goals/` | Route (route status, signals and milestones cards), Goals (route tag, forecast band, accuracy card), Milestones (timeline, add, retire), Signals (recommendations, acknowledge, thresholds), Months, Declared facts, Pack (route column, milestones, signals with recommendations) |
| Tests | `companyMetrics`, `companyRoute`, `companyMilestones`, `companyAdvice`, `companyReconstruction` tests and `__tests__/adminGoals.routes.test.ts` (69 across the six files) | every signal rule raises and clears; a milestone is met by a seal in a test; every recommendation names its rule; a reconstructed month never meets a milestone (phase 2 and 3 done-when) |

Not yet checked: the phase 1 done-when, that every figure matches Finance and
Expenses for the same month, needs a real month on a database with the
migrations applied.

Not built: a board version of the pack (decision 6).
