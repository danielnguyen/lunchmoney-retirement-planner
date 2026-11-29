# Retirement planning strategy

This document records the planning philosophy the project is intended to support. It is deliberately generic and public-safe: exact ages, balances, income, spending, account identifiers, employers, contribution room, tax evidence, benefit estimates, and other personal facts belong only in the ignored private planner configuration.

The strategy is a decision framework, not a set of hidden planner defaults. The projection engine must calculate only from explicit resolved inputs and must not infer that this strategy applies to every user.

## Objectives

The reference strategy is for a Canadian household or individual considering retirement before all public retirement benefits have begun. The plan should answer four separate questions:

1. Can the configured assets fund the bridge from employment income to later retirement income?
2. Does the plan remain viable under explicitly adverse early-retirement return sequences?
3. Can registered withdrawals be timed more deliberately to improve the lifetime tax path instead of merely minimizing current-year tax?
4. Does the plan still preserve the configured terminal financial-asset objective without relying on unrealized home equity?

A large portfolio balance by itself is not treated as proof that retirement is affordable. Spending, taxes, withdrawal source, return order, public benefits, liabilities, and longevity remain part of the same projection.

## Accumulation strategy

During employment, the strategy is to keep cash roles explicit and then direct genuine investable surplus through registered accounts before taxable overflow, subject to available contribution room and the configured savings policies.

- Keep an explicit operating-cash target for ordinary liquidity.
- Maintain a separately defined emergency reserve rather than treating all cash as investable.
- Honour required liabilities before discretionary saving or investment.
- Apply workplace and personal registered contributions only within modelled room.
- Route personal investing through the configured TFSA, RRSP, and taxable order rather than assuming every positive cash-flow dollar is invested.
- Treat the primary residence and other non-financial assets as net-worth assets, not as retirement-funding assets unless an explicit transaction realizes spendable proceeds.

The planner may model different future employment and savings periods, but it must not infer career changes, future compensation, contribution levels, or housing decisions.

## Retirement bridge strategy

Early retirement creates a period in which employment income has stopped but CPP, OAS, pensions, or other later income may not yet have started. The strategy treats this bridge as a first-class planning period rather than assuming retirement cash flow is uniform from the first retired month onward.

- Spending during the bridge comes from explicit spending phases and liabilities, not a generic percentage of portfolio value.
- CPP and OAS start ages remain explicit scenario inputs; the strategy does not assume that delaying either benefit is always optimal.
- Cash and investment withdrawals must be sufficient on an after-tax basis.
- A plan should expose how much of each bridge year is funded by cash, TFSA, RRSP/RRIF, taxable assets, pensions, and government benefits.
- A plan that succeeds only under a smooth constant-return path should not be described as robust until it has also been evaluated under explicit adverse return sequences.

## Sequence-risk strategy

A deterministic average return hides the timing risk created when poor investment returns occur near the start of retirement while withdrawals are already happening. The planner should therefore support deterministic stress scenarios in addition to its ordinary constant-return projection.

Useful stress cases include:

- a material decline immediately before retirement;
- a material decline during the first retired year;
- a multi-year recovery after an early decline;
- a prolonged low-return period; and
- the same long-run average return delivered in a different order.

These scenarios are stress tests, not probabilities. The project must not convert them into confidence percentages or probability-of-success claims without a separate probabilistic model.

A strategy may also test explicit defensive responses, such as temporarily lower discretionary spending or deliberately retained liquidity, but the planner must not silently activate those responses after a market decline.

## Tax-aware retirement withdrawal strategy

Static account withdrawal priority remains a useful deterministic baseline, but it is not sufficient for lifetime tax planning. A low-income bridge period may create an opportunity to recognize registered income before CPP, OAS, pensions, and mandatory RRIF withdrawals layer together later.

The strategy therefore evaluates deliberate RRSP/RRIF withdrawals separately from withdrawals needed only to pay current spending.

A tax-aware strategy may:

- withdraw taxable registered funds during an explicitly configured lower-income window even when immediate spending does not require the full gross withdrawal;
- compare the incremental tax paid now with projected later tax, RRIF minimums, and OAS recovery exposure;
- route after-tax excess cash according to explicit rules, including available TFSA room, taxable investment, reserve replenishment, or retained cash;
- preserve TFSA assets when doing so improves later flexibility, while still allowing TFSA withdrawals when they are the better configured choice; and
- avoid an early registered withdrawal when the lifetime projection does not show a benefit after tax, lost tax deferral, future growth, and terminal assets are considered.

The strategy is not "empty the RRSP early" and is not "always use RRSP before TFSA." The decision must be calculated against the configured scenario. A deliberate withdrawal is justified only when its modelled trade-off is visible.

## Strategy comparisons

When tax-aware withdrawal modelling is implemented, the planner should be able to compare at least these deterministic policies using identical non-withdrawal assumptions:

- the existing static account-priority baseline;
- spending-needs-only withdrawals under an alternative explicit priority;
- a configured registered-income target or tax-bracket ceiling during selected years; and
- a tax-aware strategy that permits registered withdrawals above immediate spending needs and routes the after-tax excess explicitly.

Useful comparison outputs include:

- total modelled lifetime tax;
- OAS recovery tax;
- gross and net registered withdrawals by year;
- RRSP/RRIF balance at conversion and later ages;
- TFSA and taxable balances;
- terminal financial assets;
- any unfunded spending or liability month;
- retirement-funding requirement and margin; and
- the same outputs under each configured return-path stress scenario.

The optimizer, if one is added, must optimize an explicitly named objective. "Tax efficient" is not a sufficient objective by itself because minimizing lifetime tax can conflict with maximizing terminal assets, preserving liquidity, or meeting a terminal balance target.

## Spending strategy

Retirement spending does not have to be flat, but the planner should not assume a universal retirement-spending smile. Known lifestyle changes belong in explicit spending phases.

A configuration may choose higher discretionary spending while health and mobility are strong, lower spending later, and higher essential spending for anticipated care or housing needs. Those are owner assumptions, not demographic forecasts supplied by the planner.

Flexible-spending stress cases should remain scenarios. The ordinary projection must continue to fund the configured spending path rather than assuming the owner will cut spending whenever markets perform poorly.

## Government benefits and RRIFs

CPP and OAS claim ages, benefit amounts, eligibility, indexing, RRSP-to-RRIF conversion, and statutory RRIF minimums remain explicit projection inputs or dated statutory references.

The withdrawal strategy must evaluate how taxable registered income interacts with CPP, OAS, pensions, credits, and OAS recovery. It must not optimize one account in isolation from the annual tax ledger.

## Housing boundary

The strategy does not count unrealized home equity as spendable retirement funding. A later downsizing, sale, purchase, or relocation may materially change the plan, but those proceeds enter retirement funding only through an explicit structured housing transaction.

This keeps the core retirement question conservative: the investment and cash portfolio should stand on its own unless the owner has deliberately configured a housing transition.

## Decision standard

A scenario is useful when the planner can show, from one reconciled monthly engine:

- the retirement bridge is funded;
- required liabilities and configured spending are paid;
- taxes and mandatory registered withdrawals are included;
- the selected withdrawal strategy is explicit;
- the selected deterministic return path is explicit;
- the projection reaches the configured terminal age and balance objective; and
- every material amount can be traced to private configuration, Lunch Money evidence, a dated public reference, or a temporary scenario override.

Deterministic stress tests increase the usefulness of that conclusion, but they still do not establish a statistical probability of success.

## Privacy boundary

This public strategy intentionally contains no real personal financial values. The following must remain private and must not be copied into this document, source code, fixtures, screenshots, commits, logs, pull requests, or public exports:

- exact current or retirement ages tied to a real person;
- account balances or account identifiers;
- salary, employer, or employment history;
- spending totals or merchant history;
- contribution room and contribution amounts;
- mortgage or other debt balances and terms;
- personal CPP or pension estimates;
- tax-return or tax-slip values; and
- private scenario exports.

Public examples and tests should use obviously synthetic values. The ignored private YAML remains the authoritative place for a real user's strategy parameters.
## Implemented configured comparison

Issue #36 adds explicit `static_priority` and `planned_registered_bridge` choices
and an independent annual after-tax lifestyle target. The bridge amount is a
configured scenario, not an automatically optimized amount. Compare its lifetime
taxes and terminal liquidation assets with static priority, including adverse
paths and the terminal floor. A tax reduction alone is not evidence of improvement.
The [README](../README.md#retirement-spendable-cash-and-registered-bridge-withdrawals)
defines monthly indexing, partial periods, infeasibility and surplus routing.

## Career transitions, Coast and Barista scenarios

An optional `careerTransition` within an existing `scenarioComparison` definition
sets employment, spending and explicit saving overrides from a transition age through
full retirement. Earlier baseline phases are preserved. Retirement spending keeps
its existing age boundaries; the first applicable retirement phase extends back
to an earlier retirement date. No baseline inputs are mutated. Add an unchanged
baseline definition (`spending: []`, `personalContributions: []`,
`contributionPolicy: configured_fixed_plan`) alongside alternatives.

The existing comparison offers reduced-income, Coast, Barista and combined
Coast-to-Barista starters. They illustrate half the first baseline employment
amounts, the configured working spending schedule, inflation-paced growth and zero
employer match. Accumulation and Barista keep configured personal cash-funded
saving and surplus routing; Coast removes saving and retains only needed liquidity.
Explicit per-account saving terms replace the personal plan in that interval; a
zero amount stops it. Unspecified workplace withholding is not carried forward. These are editable illustrations, not market averages, forecasts or
recommendations. Missing baseline taxable/eligible earnings use visible zero
placeholders that must be replaced before relying on the plan. Split and name phases, choose accumulation/Coast/Barista, and edit
income, spending, savings, full retirement and a lower CPP benefit test. A positive
result is conditional on those assumptions, including the active return path.

Each interval includes its start and excludes its end. Phases must be contiguous,
non-overlapping, ordered and aligned to projection months. Transition must fall
within the baseline working life; full retirement cannot exceed the horizon.
Career income and contributions are expressed in today's dollars, inflated using
the actual configured inflation path up to the phase start, then indexed using
that phase's annual growth. Existing baseline indexing remains unchanged.

Coast verification inspects actual monthly flows. Retirement investment deposits
(including required withholding, optional saving, employer additions and automatic
surplus investing) or withdrawals during Coast prevent verification. Required
outflows and both reserve and operating liquidity targets must be funded. Optional
cash-funded savings can be capped to zero under the cash-constrained policy; this
is disclosed in planned versus actual deposits. Required savings and withheld
amounts cannot remain unallocated. A Coast label alone never establishes success. Savings after the first Coast phase
also prevent verification, even if a later phase is named accumulation or Barista.
To avoid certifying a plan that depends on growing cash savings, a second run of
the same engine consumes uncommitted surplus above protected liquidity from the
first Coast phase through full retirement. It must meet working-life cash needs
and the retirement terminal floor without that saving. Its funding margin is shown
separately; the actual scenario ledger and balances remain unchanged.

Barista permits intentional spending-funded withdrawals only inside selected
Barista intervals. Withdrawals outside those working-life intervals, cash-funded
investments exceeding current available income, unfunded expenses, unserved debt
or a reserve breach fail the plan. Working-life cash feasibility is separate from
full-horizon viability, which also requires the shared retirement requirement and
terminal floor to pass. When any career scenario is selected, all comparison
allocation ledgers cover the full horizon, including the unchanged baseline.

### Hypothetical job terms

Choose either independent net/taxable/RRSP-room-eligible earnings or explicitly
select the Ontario gross-pay estimate. Net overrides are deposited cash **after**
payroll deductions and employee withholding; the engine never taxes that cash a
second time. Taxable employment still informs the annual tax brackets and benefit
recovery. RRSP-eligible earnings, pension adjustments and other room reductions are
separate and feed the existing registered-room ledger.

The gross estimate uses the existing annual Canada/Ontario income-tax model and
[CRA's January 2026 Ontario tables](https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4032-payroll-deductions-tables/t4032on-jan/t4032on-january-general-information.html)
and [2026 payroll formulas](https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/payroll-deductions-t4127-payroll-deductions-formulas/t4127-jan-122nd-edition-effective-january-1-2026/t4127-jan-payroll-deductions-formulas-computer-programs.html).
It deducts employee CPP at 5.95% between $3,500 and $74,600, CPP2 at 4% between
$74,600 and $85,000, and EI at 1.63% up to $68,900. The supported age range is
18–64; other ages require explicit overrides.

This is an annual planning approximation, not payroll software: annualized net pay
is divided by 12, including partial years. It does not recompute annual caps across
jobs, partial-year refunds, or tax relief from CPP/EI credits, enhanced CPP or RRSP
deductions. The supported tax model therefore gives conservative net estimates.
For reproducible 2026 single-person cases with no other income or deductions:

| Annual gross | Estimated deposited cash before employee savings |
|---|---|
| $30,000 | $25,088.61 |
| $60,000 | $46,453.14 |
| $85,000 | $62,460.87 |

These are model outputs, not CRA paycheque quotes. The estimate is calculated in
2026 dollars and indexed as a phase amount; future payroll rules are not forecast.
The UI shows dated provenance, limitations and resolved net/taxable/eligible inputs.

Savings select existing contribution routes: in simple mode, personal TFSA for
cash-funded saving (then the existing waterfall), or workplace RRSP for withholding.
Employee and employer amounts are separately editable. Estimated gross mode
subtracts employee withholding once; net overrides already include it. Employer
match tax treatment is unavailable in estimated mode, so a nonzero employer amount
requires explicit net, taxable and eligible overrides that include those terms.
An illustrative dollar-for-dollar match can be entered as equal employee/employer
amounts, but is not presented as an employer promise or market average. Pension
valuation, unknown insurance benefits and taxable benefit valuation are unavailable;
enter their known cash costs and taxable effects through explicit overrides.

CPP entitlement is not recomputed from hypothetical earnings. The configured CPP
estimate remains under user control; a 0–1 multiplier offers an explicit lower
benefit sensitivity test. OAS, pension, liabilities, taxes, room, reserves, terminal
floor and deterministic return paths continue through the same monthly engine.

### Persistence and privacy

Comparison edits and preset selection stay temporary. Permanent definitions belong
in the owner's private Git-managed YAML. Use the existing explicit sync, or the
existing Save config action where enabled; no automatic writes or sync occur.
The commented example in `config/planner.example.yaml` shows the complete shape.
Comparison definitions and free-text employment/savings descriptions remain outside
the existing export allowlist. No new export or storage mechanism is introduced.
Conditional FIRE-date and required-income analyses are described below.

## Conditional milestone search

The dashboard's opt-in milestone search reuses dated Coast/Barista
career assumptions and the same forward monthly simulation. It checks candidates
chronologically without a monotonicity assumption. The selectable grid is 1, 3 or
12 months, includes its final boundary, and has a maximum of 601 dates per strategy
and path, within 30 seconds and 2 million charged horizon-months per request.
Budget exhaustion is unavailable, not a failed financial condition. The range ends at the earlier of baseline and chosen full retirement:
the model does not invent accumulation employment beyond the configured baseline.

The original employment/saving/spending schedules remain intact before transition.
Coast also consumes uncommitted surplus above protected liquidity; the candidate
cannot rely on retained future cash to fund retirement. Barista permits spending
withdrawals but still checks cash-funded investing and required workplace terms.
Full FIRE stops employment and contributions at the candidate, including the
opening month, and starts the existing retirement spending assumptions then.
Retirement phases retain their later age boundaries, as in career comparison.
The floor is the configured unliquidated financial-asset floor, not home equity.

Candidate evidence includes every earlier failed grid date and terminal financial
assets. No result certifies intervening untested months. Different milestone
ordering is valid. Baseline constants and explicit dated return/inflation stress
paths are reported separately; neither is probabilistic. Sources, effective date,
job terms, CPP multiplier and active baseline controls are shown with the results.
The configured CPP estimate is not a forecast of entitlement from career earnings.
CPP multipliers apply to the whole projection. If a changed multiplier would alter
CPP payable during accumulation before a candidate (including its month-end claim
boundary), that milestone is unavailable. Set the multiplier to 1 to preserve
baseline CPP; dated CPP adjustments are not supported. Opening-month transitions
and candidates before CPP becomes payable still support changed multipliers.

The milestone search adds no independent financial engine or inverse income solver. Forward checks
skip the unrelated inverse asset-requirement search. A simulation error makes the
milestone unavailable rather than producing a date. Existing exports do not include
these temporary definitions, candidate results or free-text job assumptions.

## Career independence: required employment income

Select **Calculate income by transition age** to compare lower-paid employment
against lifetime funding needs. Choose the full-retirement age and an
accumulation or Barista job template (all intervals must use the same strategy). The explicit Ontario illustration starts
with no match or required savings; edit the assumptions before relying on it.
Configured `scenarioComparison` career templates are reusable. Internal phase
boundaries remain at their selected ages; only edge dates extend to the candidate
and full-retirement ages. The searched salary replaces each interval’s gross; growth, spending, pension
adjustments, savings, CPP and surplus treatment remain selected assumptions.

The curve uses annual gross and estimated deposited net in today's dollars,
even when the main report shows future dollars. The existing dated 2026 Ontario
estimate supplies taxable and room-eligible earnings alongside net cash. Net
shown at transition is after payroll and employee withholding, before incremental tax on other
income. Independent net/taxable/eligible overrides cannot establish a salary
relation and are unavailable. Gross estimates with employer matches or employment
outside ages 18–64 are also unavailable; no new payroll model is introduced.
Future net is indexed to transition then grown locally, rather than recomputing
future tax brackets or payroll rules. The existing payroll limitations apply.

Each trial uses the same monthly engine and funding constraints as career/FIRE
analysis: debt, taxes, spending, reserves, required contributions, authorized
withdrawals and the terminal financial-asset floor. Accumulation forbids working
withdrawals; Barista permits spending withdrawals during its interval only.
Cash-funded investment cannot depend on asset withdrawals. Actual accumulation
before the candidate is retained; the CPP timing guard still applies. Career
independence can precede Coast while still depending on ongoing saving.

The dashed living-cost comparator is the gross income needed for every selected
career month's expenses from current income, after payroll/employee withholding,
with other income offsets. It includes essential/discretionary spending, debt,
events and incremental tax, but excludes extra saving, reserve building and
retirement funding. It observes the same actual candidate flows, including taxes
from those flows; it is not a separate optimized budget. It may be higher than
the lifetime requirement when Barista spending withdrawals are authorized.

Each path/date samples 17 evenly spaced salaries within the selected cap before
binary refinement. A positive result is a tested passing boundary whose adjacent
lower grid salary fails, conditional on monotone feasibility. Observed reversals
make the result unavailable; unsampled feasible islands are not ruled out and
no global minimum is certified. Zero is the non-negative lower bound. No passing
sample under the cap does not prove impossibility or an unbounded requirement.
Resolution is 1, 10, 100 or 1,000 annual gross dollars, with a maximum cap of
1,000,000. The visible initial cap of 200,000 and resolution of 100 are editable
computational settings, not employment forecasts.

Transition grids are 1, 3 or 12 months, include the last eligible month, and stop
before chosen full retirement and no later than baseline retirement. At most 61
dates, 2 million charged horizon-months and 30 seconds are allowed per request. Exhausted
work is shown as unavailable points rather than silently omitted. Constant fallback
returns/inflation and configured dated stress paths are separate; no stress path
is invented. These are deterministic comparisons, not probability guarantees.

The dashboard exposes exact amounts, tested boundaries, source/limitations and
active baseline overrides. Refresh and edits clear stale curves. Press Calculate
after editing; changes do not launch requests while typing, and another calculation
cannot be submitted while one is pending. The response keeps range endpoints,
boundary evidence and the number of salaries sampled instead of every trial. This temporary
analysis adds no persistence or export schema: ordinary anonymized JSON/CSV still
describe the configured forward projection, excluding temporary job terms/results.


For both FIRE and required income, reserves must be funded at transition and
through remaining employment. A historical buildup may recover before transition;
opening-month replenishment cannot substitute for opening reserves. From full
retirement, cash reserves participate in ordinary withdrawals. Required spending,
tax and debt must remain funded and the configured terminal financial-assets floor
still applies. A permanent post-retirement cash floor is not imposed.


## Reading the analysis pages

Career independence compares the annual gross salary tested to fund the retirement
plan with the salary tested to cover working-life costs alone. Estimated take-home
uses the existing illustrative Ontario payroll calculation. It is not a job offer
or a precise partial-year tax return. Personal saving targets follow the plan's
allocation and are limited by affordable cash and contribution room; the default
illustration adds no employer match. A search ceiling only bounds computation.

The primary selector and curve use annual job-change dates with at least 12 working
months remaining. Every other tested date stays in Calculation details, including
failures and unavailable calculations. A final one-month candidate is an annualized
rate for that month, not another year of employment or salary needed at retirement.
The audit's gross-rate equivalent is annual gross divided by 12 before indexing;
it is not a claim about actual partial-year take-home or an achievable career move.

FIRE dates are the earliest tested passes under the selected assumptions. Coast
means work pays spending while retirement saving stops; Barista permits assets to
supplement earnings; Full FIRE means employment stops. A Coast/Barista result at
full retirement has no remaining paid-work interval. Missing milestones include
the returned dated funding constraint and action, not just a solver status.

Spending capacity keeps essential spending fixed and adjusts discretionary spending
jointly across the selected retirement periods. Amounts above/below planned spending
show the practical budget difference. These are conditional model results, not
independent budgets for each period or safety guarantees.

### Synthetic boundary investigation for #58

`nearFundedAnnualTaxInputs` is public synthetic data: ages 40–42 working and 42–75
retired, annual Canadian tax, configured savings/allocation and a $424,243.03 ending
asset target. It does not represent the owner's finances. All financial rules and
API outputs remain unchanged by the presentation correction.

| Check | Executed result (today dollars unless noted) |
| --- | --- |
| Ordinary plan ending assets | $419,243.03; $5,000 below the selected floor |
| Full FIRE at age 42 | Same ending assets within one cent; terminal-floor failure |
| All milestone searches | No passing candidate; all three final boundaries fail the floor |
| Spending capacity | $3,993.90/month versus $4,000 planned: $6.10 below plan |
| Age 41, 12 working months left | Tested annual gross $120,900 |
| Age 41.9167, December 2027, one working month left | Tested annualized gross $165,400 |
| Actual December interval | Gross $14,340.18 nominal after indexing; deposited employment $9,648.81 nominal, then $563.26 incremental engine tax; no unmet spending |
| Ordinary projection with $165,400 annualized rate | Ending assets $424,243.15, $0.12 above floor; inverse output agrees within one cent |
| Adjacent $165,300 annualized rate | Ending assets $424,233.12, $9.91 below floor |
| Cap at $165,300 / cap at $600,000 | Final point not found / same $165,400 passing boundary |

The one-month gross-rate equivalent is $13,783.33 before indexing; only one month
is earned. The annual net illustration is not multiplied into a fictitious year
of deposits. The observer test reconciles its one actual deposited month, and the
ordinary projection independently verifies the passing and adjacent failing
candidate. The high annualized rate is numerically explainable, not demonstrated
realistic earning capacity. No financial defect requiring a policy change was
established by these cases.

A paired funded case lowers the ending target by $5,000 from ordinary ending assets:
ordinary funding, Full FIRE at the boundary and capacity all pass. The existing
pre-transition reserve and recovered-reserve tests remain in the full suite.
The near-funded case shows why small monthly budget differences can coexist with
no milestones; it does not diagnose a private plan or justify relaxing safeguards.

Production browser evidence uses synthetic baselines and the real projection route.
See [Overview](screenshots/issue-58/overview-1440.png),
[career](screenshots/issue-58/income-1440-completed.png),
[FIRE](screenshots/issue-58/fire-1440-completed.png), and
[capacity](screenshots/issue-58/capacity-1440-completed.png), plus each page's
`*-1440-drawer.png` and `*-1440-near-funded.png` captures in the same directory.

### Front-loaded saving and result interpretation (#60)

Each career point asks a separate question: keep the configured plan until that
job-change date, then earn the tested salary until full retirement. Connecting
those points does not recommend a rising salary trajectory. An underfunded baseline
can leave a larger catch-up requirement per remaining earning year. Funded extra
saving early can reduce that later requirement; increasing a contribution target
without enough deposited income or room does not establish extra accumulation.
Use existing employment-income and contribution phases in Planner Config to compare
an early higher-income/saving interval, then recalculate the analysis. No new input,
recommended salary, or optimization strategy is introduced.

The synthetic regression uses ages 40–50 working, retirement through 85, Canadian
annual taxes, registered room, taxable distributions and actual inflation indexing.
It compares a baseline ending target $5,000 or $150,000 above the ordinary result
with five early years of $12,000 additional annual deposited pay, $18,000 additional
taxable pay, and a $1,000/month TFSA contribution phase, indexed at 2%. These are
explicit synthetic net/taxable inputs, not a claim of a gross-pay relationship.

| Ending target gap | Baseline gross at transition 45 / 49 | With additional early saving at 45 / 49 |
| --- | --- | --- |
| $5,000 | $118,000 / $120,700 | $95,200 / $71,700 |
| $150,000 | $136,500 / $223,200 | $111,100 / $87,800 |

Every boundary has a failing $100-lower salary. Monthly ledgers preserve the entire
pre-transition path and show higher accumulated assets after the funded early phase.
Transition pay divided by actual inflation agrees with the existing payroll estimate.
The full ordinary forward result agrees within one cent **when the same contribution
policy is applied**. Inverse career analysis caps optional personal saving to available
cash; an ordinary fixed-contribution plan can continue that saving from assets. The
latter is a different policy, and its terminal result is explicitly compared in the
test, not silently treated as equivalent. Required saving, reserves and unauthorized
withdrawal protections remain unchanged. Existing benefit, withheld-contribution,
room, employer-match-unavailable and CPP timing tests remain in the suite. No narrow
engine defect was established; these fixtures do not diagnose the owner's plan or
complete the outstanding CRA cross-check and deployed acceptance under #48.

FIRE now shows a common failure once when all three strategies return the same
funding problem at the full-retirement boundary. A monthly amount is the first
reported monthly problem for that tested scenario, not a summed lifetime funding
gap or evidence of asset depletion. An ending-balance gap is separately labelled.
Mixed outcomes stay separate; exact candidate evidence remains in Calculation
details, without a tested-date tile visualization in ordinary use.

Capacity categories come from the baseline's classified transaction audit, aggregated
by category across accounts. Historical monthly averages are not future allocations.
Active spending overrides and phase multipliers remain separate; differing totals
are disclosed without distributing overrides to categories. A single discretionary
scale preserves the configured phase shape. Synthetic tests increase a later
essential allowance and verify lower discretionary room across both selected periods.
The export allowlist is unchanged and excludes these temporary analysis summaries.

Production captures: [career](screenshots/issue-60/income-1440-completed.png),
[FIRE near miss](screenshots/issue-60/fire-milestones-1440-near-funded.png),
[mixed unavailable/failure](screenshots/issue-60/fire-1440-mixed-unavailable.png),
[capacity phase comparison and categories](screenshots/issue-60/capacity-1440-completed.png),
and [near-funded capacity](screenshots/issue-60/spending-capacity-1440-near-funded.png).
These use synthetic fixtures and the real production projection API. The evidence
record also includes 390px compatibility and shared drawer checks. The independent
reviewer still needs to repeat fresh first use on the submitted head.
