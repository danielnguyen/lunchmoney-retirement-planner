# Project Roadmap

## Purpose and product standard

Lunch Money Retirement Planner is intended to be a high-confidence deterministic calculator. Given accurate source data and explicit assumptions, it should calculate the stated scenario consistently, reconcile important results, retain provenance, and avoid material hidden behaviour.

This standard is distinct from probability-of-success reporting. A deterministic projection does not establish a success probability. Sequence-of-returns analysis, Monte Carlo simulation, and other probabilistic methods remain later capabilities.

Public planning material, examples, and tests must remain synthetic and must not contain private financial scenarios, account details, employer information, credentials, or identifying data.

## Status summary

| Order | Capability | Status | Delivery |
|---|---|---|---|
| 1 | Government benefits | Completed | [PR #8](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/8) |
| 2 | Surplus allocation policy | Completed | [PR #9](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/9) |
| 3 | Registered-account room and contribution waterfall | Completed | [PR #10](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/10) |
| 4 | Net worth, real estate, and debt amortization | Completed | [PR #11](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/11) |
| 5 | Employment-income today-dollar semantics correction | Completed | [PR #14](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/14) |
| 6 | Operating-cash target and automatic excess sweep | Completed | [PR #15](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/15) |
| 7 | General spending phases | Completed | [PR #16](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/16) |
| 8 | Retirement funding requirement and terminal balance | Completed | [PR #24](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/24) |
| 9 | RRIF minimum withdrawals and Canadian retirement taxes | Completed | [#25 annual tax](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/25), [#26 RRIF](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/26), [#27 non-registered tax](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/27) |
| 10 | Deterministic return paths and sequence-risk scenarios | Completed | [#33](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/33) |
| — | Inverse retirement spending capacity (#35) | In progress | — |
| 11 | Tax-aware retirement withdrawal strategies | In progress (#36) | Draft pending |
| 12 | Structured housing transitions | Planned | — |

Status and delivery metadata for the active implementation belongs in [`implementation-index.md`](./implementation-index.md). The numbered order above is planning shorthand only; product and implementation names must describe their financial capability.

The accepted order is ranked by trustworthiness value and dependency. Known semantic correctness defects come before new modelling breadth. Explicit cash policy comes before interpreting projected asset totals. Spending phases define the retirement cash-flow path required by the funding-requirement calculation. The retirement requirement is complete for the supported deterministic tax boundary only when annual Canadian tax, statutory RRIF minimums, and simplified Canadian non-registered taxation are explicitly active; compatibility combinations remain provisional. Deterministic shock paths remain distinct from probability-of-success reporting. Tax-aware retirement withdrawals follow sequence-risk modelling so strategy comparisons can use the same explicit return paths, annual tax ledger, RRIF rules, and non-registered tax state without silently reinterpreting account withdrawal priority.

## Completed foundation

### Core baseline and projection foundation

The completed foundation provides:

- read-only Lunch Money ingestion for accounts, categories, recurring items, and paginated transactions;
- explicit account and category mappings through ignored local configuration;
- a deterministic monthly, single-person projection with nominal and today-dollar views;
- account-level balances, returns, allocations, contributions, and withdrawal priority;
- employment income represented as net deposited cash, with distinct cash-funded and income-withheld contribution semantics;
- explicit employment-income and account-contribution phases with inclusive starts, exclusive ends, and phase-local funding, indexing, or growth;
- calendar-anchored partial-year reporting and exact retirement-boundary snapshots;
- start-to-retirement bridges and annual ledgers that reconcile to shared projection results;
- cash-flow audit evidence grouped by category and account;
- accessible explanations, provenance, temporary overrides, reset behaviour, and deterministic legacy normalization; and
- typed allowlisted JSON plus a conventional rectangular annual CSV with source identifiers and credentials removed.

Resolved typed inputs and projection results are the durable source of truth for the dashboard, charts, explanations, ledger, and exports.

### Government benefits

[PR #8](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/8) made CPP and OAS explicit, dated, inspectable retirement-income inputs.

- CPP supports an owner-supplied official estimate, an explicit configured amount, or a clearly labelled dated Canadian reference fallback. The amount-at-65 basis, claim age, early or delayed adjustment, indexing, source, and effective date remain visible.
- OAS retains its dated amount-at-65 basis, explicit full or partial eligibility, qualifying Canadian-residence years after age 18 and resulting fraction where applicable, claim-age adjustment, indexing, and the permanent increase after the age-75 boundary.
- Generic maximum, average, or reference amounts are never presented as personal entitlements, and zero benefits require explicit evidence or a visible warning.
- Calculations, explanations, dashboard values, ledger rows, and exports use the same resolved benefit results, tax treatment, and provenance.

### Surplus allocation policy

[PR #9](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/9) replaced account-order-dependent positive-cash handling with an explicit reserve and excess-allocation policy.

- The policy identifies the cash accounts counted toward a today-dollar indexed reserve target and the account that receives reserve refills.
- Remaining excess follows the resolved strategy, while projection-only investment accounts open at zero, retain explicit return/allocation/withdrawal assumptions, and remain distinct from imported Lunch Money balances. Invalid policy destinations block projection.
- Targeted event inflows remain isolated from unrelated monthly cash, policy deposits reconcile by destination, and internal routing does not create financial assets.
- Dashboard controls, explanations, annual rows, JSON, and rectangular CSV use shared policy results with deterministic export aliases.

### Registered-account room and contribution waterfall

[PR #10](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/10) added one global TFSA room pool, one global RRSP room pool, and room-constrained contribution routing.

- Starting room is explicit, dated, and authoritative for the projection-start position rather than inferred from balances or added to the current year twice. Annual room generation, carry-forward, TFSA next-year withdrawal restoration, RRSP eligible earned income, dated statutory caps, pension adjustments, and other reductions remain inspectable.
- Workplace RRSP contributions receive first claim on global RRSP room and unsupported overflow remains unallocated.
- Personal investing defaults to TFSA, personal RRSP, then taxable; personal cash never uses the workplace RRSP. An opt-in `tfsa_only` personal phase stops at available TFSA room and keeps its cash-backed excess in operating cash, outside same-month reserve redirection and automatic sweeps (#97).
- Reserve-building savings remain cash until the indexed combined target is reached and redirect through the personal order at the exact crossing boundary.
- Only explicit savings plans are invested. Unplanned positive cash remains operating cash, and a missing real taxable destination resolves to a deterministic zero-balance projection-only account.
- Simple intent-based configuration and advanced routing compatibility are mutually exclusive, deterministic, and resolved before calculation.

### Net worth, real estate, and debt amortization

[PR #11](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/11) established a complete balance-sheet contract while keeping retirement funding separate from net worth.

- Financial accounts, non-financial assets, and liabilities are distinct resolved concepts. Total net worth is financial assets plus non-financial assets minus liabilities, and home equity is residence value minus linked mortgage. Retirement-funding assets contain only cash and investments; residence equity remains unavailable to withdrawals.
- A primary residence may come from one imported real-estate account or an explicit fallback valuation, with mutually exclusive sources and explicit appreciation.
- Positive liabilities require explicit payoff treatment. Amortizing schedules preserve rate convention, payment amount and frequency, monthly equivalent, effective date, lump sums, interest, principal, closing balance, and payoff date.
- Required liability payments are funded before ordinary spending or cash-funded savings. Principal reduces financial assets and liabilities together without being counted as consumption; interest remains an expense; payments stop at payoff.
- Historical mortgage payments are replaced exactly once. Dedicated categories, an explicit already-excluded assertion, or exact normalized payee-plus-source matching are mutually exclusive handling choices. Exact matching occurs before ordinary category and reviewed-recurring classification so unrelated mixed-category spending remains intact.
- Financial-assets, liability-schedule, balance-sheet, and total-net-worth results reconcile within one cent and feed the same dashboard, explanations, annual rows, JSON, and CSV.

### Dated mortgage renewals (#85)

Extend the amortizing schedule with explicit monthly contractual renewals and
post-term assumptions. Carry imported and prior closing principal without new
borrowing or inferred prepayments. Preserve legacy schedules, historical payment
replacement, funding order, residence equity and typed export privacy. Explain
term provenance and monthly boundaries; MCP uses the same as-of-month resolver.
Initial-term controls retain their explicit binding; later terms remain in
configuration. Public acceptance uses synthetic references across two boundaries,
negative coverage/payment cases and production browser/HTTP checks. Private
income reconciliation and owner financial acceptance under #82/#48 remain separate.

## Completed capability: Employment-income today-dollar semantics correction

### Goal

Make future employment-income phases honour the documented today-dollar contract at the projection start rather than silently rebasing their amounts at each phase boundary.

### Model contract

- `annualNetCashToday` and other employment-income fields explicitly labelled as today-dollar amounts use the projection start as their real-value reference date.
- A future phase with annual growth equal to inflation produces the configured today-dollar amount in each complete future year.
- Phase-local growth begins from the correct elapsed time since the projection start while phase selection remains inclusive at the start and exclusive at the end.
- Partial first and final phase years use the existing calendar-month semantics without a hidden full-year shift.
- RRSP-room eligible earned income follows the same documented today-dollar basis as the employment cash amount unless a distinct basis is explicitly introduced and named.
- Any retained legacy interpretation is a visible, deterministic compatibility mode and never silently changes an existing field’s meaning.

### Presentation, provenance, and exports

- Explanations identify the configured today-dollar amount, projection-start reference date, active phase, growth assumption, inflation assumption, and resulting nominal and real amount.
- Dashboard values, annual rows, bridges, JSON, and CSV consume the corrected shared projection result.
- Scenario output clearly distinguishes the resolved baseline from active inputs and lists every active override delta.

### Acceptance criteria

- A synthetic future phase configured with equal growth and inflation remains constant in today dollars across complete future years.
- A zero-growth future phase declines in today dollars only through inflation, without an additional phase-start rebasing error.
- Integer-age, fractional-age, mid-year, partial-year, and adjacent-phase boundaries are covered by synthetic tests.
- Employment cash, eligible earned income, room generation, annual ledgers, bridges, explanations, JSON, and CSV agree within one cent.
- Existing public examples and migrations retain deterministic, documented behaviour without private data.

## Completed capability: Operating-cash target and automatic excess sweep

### Goal

Separate the amount intentionally retained for normal operating cash from the emergency reserve and route cash above both explicit targets through the existing registered-account contribution waterfall.

### Model contract

- The policy distinguishes an indexed operating-cash target from the indexed combined reserve target.
- Every cash account has an explicit role: operating cash, reserve member, reserve refill destination, or an allowed combination.
- Cash first satisfies required outflows, then configured contribution plans, then the operating and reserve targets according to an explicit order.
- Unplanned positive cash above the applicable targets may be retained or swept through the existing personal TFSA, personal RRSP, and taxable order.
- The exact target-crossing month is calculated without double-counting existing cash or creating financial assets through internal routing.
- A sweep never consumes cash needed for a required liability payment, current-month spending, configured contribution, or configured minimum operating balance.

### Presentation and exports

- Dashboard, explanations, annual rows, JSON, and CSV expose the operating target, reserve target, balances counted toward each target, retained amount, swept amount, destination accounts, and any unfunded target amount.
- Active overrides and compatibility behaviour remain explicit and share-safe.

### Acceptance criteria

- Cash below either applicable target is not swept.
- Cash above both targets is swept at the exact monthly boundary under the selected policy.
- The retained operating balance, reserve balance, and invested excess reconcile within one cent.
- Synthetic tests cover overlapping cash roles, exact target crossings, partial months, insufficient cash, registered-room exhaustion, taxable overflow, and retain-versus-sweep policies.
- Existing configurations that retain unplanned cash preserve that behaviour through an explicit compatibility value rather than a silent default.

## Completed capability: General spending phases

### Goal

Model non-debt lifestyle expenses that change over time without coupling them to liability amortization or inferring personal life events.

Essential and discretionary spending must remain distinct throughout baseline resolution, monthly projection, presentation, explanations, and exports.

### Model contract

- Spending is represented by optional time-bounded phases with independent essential and discretionary multipliers.
- Each phase has an inclusive start and exclusive end aligned to projection months.
- Each multiplier applies to the corresponding live trailing Lunch Money baseline: `1` keeps the current amount, while `0.60` means 60% of that baseline.
- The established global inflation assumption indexes the multiplied baselines; spending phases do not introduce a second phase-local inflation path.
- Omitted configuration normalizes visibly into one full-projection compatibility phase with `1 / 1` multipliers, preserving historical behaviour.
- Configuration may represent known transitions such as employment-related costs, temporary household costs, later-life healthcare or care costs, and other owner-specified lifestyle changes.
- The planner never predicts career, family, health, care, or lifestyle events automatically.
- Resolved typed spending inputs remain the source of truth; presentation layers do not independently reconstruct phase selection or growth.

### Boundaries and validation

- Phase selection changes at the exact configured projection-month boundary.
- Configured phases continuously cover `currentAge` through `projectionEndAge`; overlaps and gaps are rejected rather than resolved by ordering or silent fallback.
- Phase ages and multipliers must be finite, non-negative, internally consistent, and within established project bounds.
- Inclusive-start and exclusive-end semantics must hold for integer and fractional ages and for mid-calendar-year transitions.
- Essential and discretionary multipliers remain independent while sharing the same validated phase boundaries and preserving separate totals.
- The planner must not infer phase boundaries from transaction cadence, payees, account names, employment changes, or demographic assumptions.

### Baseline and compatibility behaviour

- Lunch Money remains evidence for current non-debt essential and discretionary spending.
- Debt payments and liability schedules remain outside general spending phases. Historical mortgage payments replaced by a liability schedule must not re-enter essential or discretionary spending.
- Investment contributions and internal transfers are not lifestyle spending.
- Configured future phases reconcile to their explicit multipliers, live baseline evidence, and separate provenance.
- Existing scalar live spending inputs remain the observed baseline. Omitted phase configuration is deterministic, visible, documented, and normalized into the same resolved phase model before projection.
- Missing or incompatible evidence must produce a clear validation or unavailable-evidence state rather than an invented amount.

### Projection, presentation, and export behaviour

- Monthly spending changes exactly when a configured phase starts or ends.
- Partial first and final years remain anchored to calendar months, and annual totals include only the active months in each phase.
- Nominal and today-dollar views apply the same phase timing and differ only through the established inflation/display semantics.
- Financial-asset and net-worth bridges subtract the same non-debt spending results used by the monthly projection.
- Dashboard summaries, annual charts, ledger rows, explanations, JSON, and CSV consume the shared projected spending results.
- Explanations distinguish the live baseline, active essential and discretionary multipliers, global inflation, source, and effective boundary.
- JSON remains typed and anonymized; CSV remains one rectangular annual scalar table without nested phase objects or private labels.
- Temporary controls, reset, and refresh behaviour must preserve the existing provenance contract if phase assumptions are exposed as overrides.

### Non-goals

This capability does not add:

- automatic career, family, healthcare, care, or lifestyle forecasting;
- mortgage, debt-amortization, refinancing, or property-cost submodels;
- RRIF minimum withdrawals or a progressive Canadian tax engine;
- stochastic, sequence-of-returns, or probability-of-success modelling; or
- a generic event or rules engine.

### Acceptance criteria

- Essential and discretionary spending change at exact inclusive-start, exclusive-end monthly boundaries.
- Partial first years, partial final years, and fractional-age transitions use the projection’s existing calendar semantics.
- Gaps and overlaps cannot silently select or omit spending.
- Every configured phase has explicit multipliers and an inspectable source; omitted configuration has a visible compatibility-default source.
- Debt payments, liability schedules, contributions, and transfers are not duplicated as lifestyle spending.
- Current scalar baseline compatibility resolves deterministically into one full-projection `1 / 1` phase.
- Monthly results, annual presentation, explanations, nominal and real bridges, JSON, and CSV agree within one cent.
- Synthetic tests cover boundary months, gaps, overlaps, independent multipliers, global inflation, partial years, compatibility, privacy, and reconciliation.
- No personal transition is inferred automatically.

## Completed capability: Retirement funding requirement and terminal balance

### Goal

Derive the minimum financial assets required at the retirement boundary for the configured spending, benefits, taxes, liabilities, longevity, account composition, and ending-balance objective, then compare that requirement with projected retirement assets.

### Requirement contract

- The owner explicitly configures the terminal age and minimum ending financial-assets balance in today dollars.
- Residence value and home equity remain excluded from retirement funding unless a structured housing transition explicitly makes proceeds available.
- The requirement uses the same monthly retirement projection, spending phases, liability schedules, government benefits, withdrawal priorities, tax model, and surplus policy as the ordinary projection.
- Cash, TFSA, RRSP or RRIF, and non-registered dollars are not treated as interchangeable. The solved requirement uses an explicit retirement-boundary account composition or a documented scaling rule based on the projected composition.
- The solver finds the minimum retirement-boundary funding amount that satisfies required outflows and the terminal balance without hidden rounding cushions.
- Until the Canadian retirement-tax capability is complete, any result using the flat-rate compatibility model is clearly labelled provisional and must not be described as fully tax-aware.

### Outputs

Expose, in today dollars:

- projected financial assets at retirement;
- required financial assets at retirement;
- margin or shortfall;
- configured terminal age and terminal balance;
- retirement-boundary account composition used by the solver;
- the binding depletion or terminal constraint; and
- the active spending, benefit, tax, liability, return, and housing assumptions.

The configured round-number goal remains available as an owner marker but is not presented as the derived retirement requirement.

### Acceptance criteria

- The solver converges deterministically to the minimum passing amount within one cent or an explicitly documented numerical tolerance smaller than the display precision.
- Adding one cent below the accepted requirement fails the configured criterion in synthetic boundary tests.
- Projected-versus-required margin uses the same retirement date and today-dollar basis.
- Requirement results recompute when spending, benefits, taxes, returns, liabilities, terminal criteria, account composition, or active overrides change.
- Dashboard, explanations, annual results, JSON, and CSV do not present a configured goal as a derived requirement.
- Synthetic tests cover zero and nonzero terminal balances, different account compositions, mortgage overlap, public-benefit starts, flat-tax compatibility, and unavailable or infeasible scenarios.

## Completed capability: RRIF minimum withdrawals and Canadian retirement taxes

### Goal

Model mandatory registered-account withdrawals and a materially more realistic deterministic Canadian retirement-tax path.

### RRIF conversion and minimum withdrawals

- Convert RRSP treatment to RRIF treatment at the configured conversion age.
- Calculate statutory minimum withdrawals from dated age-based factors with source and effective-date provenance.
- Ensure actual annual withdrawals are never below the applicable minimum while allowing larger withdrawals when cash flow requires them.
- Tax RRIF withdrawals as ordinary income.
- Route cash remaining after spending and tax through the active surplus policy.
- Make the RRIF milestone reflect actual conversion and withdrawal behaviour rather than a label alone.

### Tax model

Replace the single flat effective retirement-income rate with a deterministic Canadian model that includes at least:

- annual federal brackets and configured provincial brackets;
- the basic personal amount;
- the age amount where applicable;
- the pension-income amount where applicable;
- CPP and OAS taxation;
- RRSP and RRIF taxation;
- TFSA tax-free treatment; and
- OAS recovery tax based on relevant taxable income, including registered withdrawals.

Non-registered taxation may initially use explicit simplified assumptions for interest, eligible dividends, capital gains, and adjusted cost base. Every simplification must be labelled, sourced, and tested.

### Tax-year semantics

- Accumulate taxable income by calendar tax year rather than independently applying annual rules each month.
- Apply annual brackets, credits, and recovery tax to the relevant tax year.
- Reconcile annual tax to the projection’s cash flows and withdrawal decisions.
- Handle partial first and final years explicitly without silently applying a full-year assumption.
- Keep nominal statutory inputs, reference years, indexation, and future forecasts inspectable.

### Explanations and exports

For each annual period, expose:

- taxable income by source;
- deductions and credits modelled;
- federal and provincial tax;
- OAS recovery tax;
- total tax and effective tax rate; and
- RRIF minimum and actual withdrawal.

Dashboard, explanations, annual rows, JSON, and rectangular CSV must use the same tax and RRIF results. Statutory sources, reference dates, forecast assumptions, and compatibility behaviour must retain provenance and share-safe aliases.

### Acceptance criteria

- RRIF minimum withdrawals begin at the configured statutory age and use dated factors.
- Actual RRIF withdrawals are never below the required minimum, while larger cash-flow withdrawals remain possible.
- Excess RRIF cash follows the surplus policy.
- RRIF, RRSP, CPP, and OAS taxable income is included correctly; TFSA withdrawals remain tax-free.
- OAS recovery tax includes applicable taxable registered withdrawals.
- Federal tax, provincial tax, credits, recovery tax, and total tax reconcile by annual period within one cent.
- Partial-year and tax-year boundary behaviour is explicit and tested.
- Tax rules, dated references, simplifications, and forecasts remain visible in provenance, explanations, and exports.
- The flat-rate model remains only as explicitly labelled deterministic compatibility or is removed through a documented migration.

## Next capability: Deterministic return paths and sequence-risk scenarios

### Goal

Test explicitly configured adverse return sequences without presenting a probability-of-success claim.

### Model contract

- Accounts may use a constant annual return or an explicit dated monthly or annual return path.
- Return paths apply through the shared monthly projection and never through chart-only or report-only calculations.
- The owner may configure deterministic scenarios such as a decline immediately before retirement, a decline immediately after retirement, a slow recovery, or a prolonged low-return period.
- Inflation assumptions remain separate from investment returns and may also use an explicit deterministic path when configured.
- Constant-return compatibility remains visible and deterministic.

### Acceptance criteria

- Identical long-run average returns with different orderings produce appropriately different withdrawal outcomes.
- Return-path boundaries, partial years, account-specific paths, rebalancing assumptions, and retirement transitions are tested with synthetic data.
- Monthly balances, annual rows, bridges, explanations, JSON, and CSV consume the same path-driven returns and reconcile within one cent.
- Results are labelled deterministic scenarios, not probabilities, confidence levels, or forecasts.

## In-progress capability: Tax-aware retirement withdrawal strategies

### Goal

Evaluate deliberate retirement withdrawals across cash, TFSA, RRSP/RRIF, and non-registered accounts using the existing annual Canadian tax, RRIF, contribution-room, surplus-routing, and retirement-requirement engines, without silently replacing the owner's configured withdrawal order.

The public planning intent is summarized in [`docs/retirement-strategy.md`](../docs/retirement-strategy.md). Exact personal strategy parameters remain private configuration.

### Model contract

- Existing static `withdrawalPriority` remains a deterministic baseline and compatibility path. Enabling tax-aware behaviour requires an explicit resolved strategy.
- A strategy may make taxable registered withdrawals above the net cash immediately required for spending when an explicitly configured retirement-income target or tax constraint calls for them.
- Every deliberate RRSP or RRIF withdrawal enters the same annual tax ledger as spending-driven withdrawals and affects later RRIF balances, minimums, credits, and OAS recovery.
- After-tax cash above current required outflows is never discarded or assumed spent. It follows an explicit destination policy through available TFSA room, taxable investment, reserve replenishment, or retained cash, reusing the established surplus and contribution-room boundaries.
- A converted RRIF never receives a contribution back from its own withdrawal surplus.
- Strategy comparison uses identical spending, benefits, liabilities, return path, inflation, account returns, tax references, and terminal criteria. Only the withdrawal strategy changes unless another input is explicitly overridden.
- The retirement-requirement solver resumes the same withdrawal strategy used by the ordinary projection rather than solving against a different account-order assumption.
- A strategy objective must be explicit. The planner must not label a strategy "optimal" merely because it pays less tax in one year.

### Strategy comparison outputs

For each deterministic withdrawal strategy, expose at least:

- gross and after-tax withdrawals by account type and tax year;
- taxable income by source;
- federal and provincial tax, OAS recovery tax, and total modelled tax;
- RRSP/RRIF, TFSA, taxable, and cash balances at material boundaries;
- RRIF balance at conversion and mandatory-withdrawal amounts afterward;
- terminal financial assets and retirement-funding margin or shortfall;
- any unfunded required outflow or early projection stop; and
- the active deterministic return path used for the comparison.

The dashboard and exports may compare named strategies, but the projection engine remains the only place where withdrawal, tax, account, and routing arithmetic is performed.

### Acceptance criteria

- An omitted tax-aware strategy preserves the existing static-priority projection numerically and visibly.
- A deliberate registered withdrawal may exceed immediate spending need, but its gross amount, incremental tax, after-tax cash, destination, and later balance effects reconcile within one cent.
- TFSA recycling never exceeds modelled room and next-year TFSA withdrawal restoration remains consistent with the existing room ledger.
- Later CPP, OAS, pension, RRIF minimum, and OAS recovery interactions use the existing annual tax result rather than a separate optimizer-only tax approximation.
- A strategy that lowers bridge-year tax but raises lifetime modelled tax or reduces terminal assets does not receive a hidden success label; the trade-off remains visible.
- Static-priority, alternative-priority, and deliberate registered-income synthetic cases can be compared under both constant and adverse deterministic return paths.
- Retirement-requirement candidates, annual rows, explanations, JSON, and CSV consume the same strategy-driven withdrawals and reconcile within one cent.
- No global optimum, probability of success, or personalized recommendation is claimed unless a future implementation defines and proves the corresponding objective and search boundary.

### Non-goals

This capability does not add household or spouse tax allocation, pension splitting, full tax-return preparation, arbitrary deductions, AMT optimization, probabilistic returns, inferred withdrawal ages, or an automatic instruction to empty registered accounts early.

## Planned capability: Structured housing transitions

### Goal

Model an explicit sale, purchase, downsize, relocation, or mortgage transition without treating home equity as continuously spendable retirement funding.

### Model contract

- A transition specifies its date, affected property and liability, sale proceeds or purchase price, transaction costs, mortgage payoff or origination, and destination or source of remaining cash.
- Residence value becomes retirement funding only when a configured transaction produces spendable proceeds.
- Property appreciation, mortgage schedules, closing costs, bridge periods, and post-transition housing spending remain explicit.
- Generic one-time events do not silently perform coordinated asset, liability, and cash-flow changes.
- The planner never predicts a move, sale, purchase, partner contribution, or downsize automatically.

### Acceptance criteria

- Sale proceeds reconcile to property value less linked liability payoff and configured transaction costs.
- A purchase or refinance creates the configured asset and liability at the exact boundary without duplicating cash flows.
- Home equity remains excluded before the transition and only realized net proceeds become retirement funding afterward.
- Synthetic tests cover sale-only, purchase-only, same-month sale and purchase, downsize, insufficient cash, mortgage payoff, and cancelled or invalid transitions.
- Dashboard, explanations, bridges, annual rows, JSON, and CSV use the same structured transition results.

## Cross-cutting requirements

### One source of truth

- Calculations consume resolved typed inputs.
- UI components and explanation layers do not recreate financial formulas.
- Dashboard, charts, ledger, explanations, and exports consume the same projection result.

### Reconciliation

- Material balances and flows reconcile within one cent at relevant monthly, annual, retirement, and aggregate boundaries.
- A success label appears only after every required equality passes.
- Missing evidence produces an honest validation or unavailable-evidence state.

### Provenance and compatibility

- Every material resolved value retains source type, source description, effective date, active override where applicable, and compatibility fallback where applicable.
- Every scenario, dashboard summary, explanation, and export identifies whether it represents resolved baseline inputs or active inputs and lists active override deltas.
- Compatibility is retained only when deterministic, visible, tested, and documented.
- Schema migrations are explicit and do not silently reinterpret financial meaning.

### Privacy and exports

- Private YAML remains ignored by Git and excluded from Docker build contexts.
- Public documentation, fixtures, screenshots, commits, logs, and pull-request text use synthetic, non-identifying data only.
- JSON remains typed and allowlisted.
- CSV remains one rectangular annual table without embedded objects, arrays, metadata preambles, or multiple schemas.
- Raw source-system identifiers, account numbers, credentials, statements, private labels, and private configuration text do not cross export boundaries.
- Account, phase, benefit, debt, room, and tax references use deterministic export-local identifiers.

### Validation

Each implementation pull request must run and report:

- unit and regression tests;
- typecheck and lint;
- production build;
- Docker image build and Docker Compose validation;
- relevant synthetic end-to-end checks;
- one-cent reconciliation checks; and
- JSON and nominal/real CSV privacy checks.

Private financial data must never appear in fixtures, screenshots, logs, commits, documentation, or pull-request text.

## Deterministic-confidence exit criteria

The accepted deterministic roadmap is complete when an accurately configured scenario can demonstrate that:

- today-dollar employment-income semantics remain consistent across current and future phase boundaries;
- government benefits are explicit, dated, and officially sourced or clearly labelled as references;
- positive cash follows explicit operating, reserve, savings, and investment policies;
- registered contributions never exceed modelled room;
- net worth includes non-financial assets and liabilities, debts amortize, and debt-linked payments end at payoff;
- non-debt expenses change at configured lifecycle boundaries;
- projected retirement funding is compared with a derived requirement using explicit terminal criteria and account composition;
- RRIF minimums and annual Canadian retirement taxes are modelled consistently;
- configured adverse return paths use the same reconciled projection without probability claims;
- tax-aware retirement withdrawal strategies use the same annual tax, RRIF, room, routing, and requirement engines and expose their lifetime trade-offs;
- structured housing transitions realize home equity only through explicit transactions;
- starting assets, accumulation, retirement balances, withdrawals, spending, taxes, liabilities, and ending assets reconcile;
- every major result traces to Lunch Money evidence, local configuration, dated public reference data, or a temporary override;
- baseline inputs, active inputs, and override deltas are never conflated; and
- no material financial behaviour depends on account ordering, silent fallbacks, or inferred personal events.

At that point, the planner may be described as a high-confidence deterministic calculator when its inputs and assumptions are accurate. Probabilistic confidence remains a separate product claim and roadmap.

## Later roadmap

The following remain separate later capabilities:

- transaction-coverage and exclusion reconciliation;
- Monte Carlo simulation;
- historical rolling-return analysis;
- probability-of-success reporting;
- household and spouse modelling;
- automatic career, spending, or life-event forecasting; and
- full tax-return fidelity.

These items may be promoted as priorities evolve, but probabilistic modelling must remain distinct from deterministic projection confidence.
## Configurable scenario comparison (Issue #37)

Compare an owner-configured list of named scenarios using the same refreshed baseline
and canonical monthly engine. Explicit selectors reference existing working-life
spending phases and cash-funded personal contribution phases. Annual lifestyle
budgets preserve essential spending; multiplier changes are explicit. No financial
defaults, new events, mortgage offers or independent solver are inferred. Issue #46
adds explicitly selected editable career presets below.

An opt-in cash-constrained policy protects configured reserves and caps personal
contributions using actual remaining cash. Fixed plans retain their configured
amounts and disclose infeasibility. Monthly cash reconciliation, annual working-life
allocation, funded versus withdrawal-financed deposits, real-dollar asset paths,
retirement/terminal balances, debt payoff and funding shortfalls are domain results.
The dashboard shows active inputs, sources, temporary edits and unavailable results.

Definitions live only in the existing optional YAML section and browser edits;
persistence uses the existing Save config action. Exports remain allowlisted and
exclude comparison data. Optional inverse spending capacity is implemented separately
in #35; withdrawal optimization in #36 remains separate. Synthetic configuration, engine, dashboard/API and
privacy regressions plus the repository's full validation commands gate review.

## Inverse retirement discretionary spending capacity (#35)

Purpose: quantify affordable retirement lifestyle spending under the active
deterministic scenario using projected retirement assets and the existing
retirement candidate evaluator. The analysis is optional and temporary.

Scope: projection domain types/solver and existing monthly engine seams, the
projection API, a dashboard analysis component, focused synthetic tests, README,
architecture documentation and this implementation index. Private configuration,
credentials, CI permissions, dependencies, persistence, withdrawal optimization,
Monte Carlo, housing transitions and deployment are excluded.

Select explicit spending phases entirely within retirement. Preserve essentials,
unselected phases and relative discretionary proportions. Search in cents of the
largest selected configured monthly discretionary amount; apply its common scale
to every selected phase. Display each phase's today-dollar monthly lifestyle and
delta, since a single monthly amount cannot describe a shaped spending path.
Reject empty, zero-base, overlapping-working-life or missing selections. Zero
spending infeasibility, missing finite bounds, numerical failure and observed
nonmonotonic behavior produce explicit statuses, never an invented capacity.
The monotone search is deterministic, with sampled monotonicity checks and an
adjacent-cent boundary check; it is not a global optimization proof for arbitrary
discontinuous tax paths, a probability of success or a safe withdrawal rate.

Reuse the retirement continuation (including tax-year state, liabilities, benefits,
RRIF, contribution room and nonregistered cost basis) without rescaling assets.
The active terminal floor, ages, return/inflation path and static withdrawal order
remain authoritative. Compatibility tax modes remain visibly provisional.
Existing saved-plan and browser JSON/CSV exports continue to describe configured
forward projections, excluding temporary capacity analysis and its private phase
identifiers. No capacity calculation occurs unless requested.

Validation: synthetic analytical and adjacent-cent cases, engine parity, phase
shape/essential preservation, lifecycle and scenario changes, negative cases,
dashboard/API and export privacy regressions; npm test/typecheck/lint/build,
Docker build and Compose config. Independent review is required on the pushed
head; merge and deployment remain owner actions.

### Issue #36 implementation boundary

Explicit configured bridge withdrawals and an independently indexed net lifestyle
target use the existing monthly simulation. A full-horizon static-priority
comparison includes terminal liquidation through the same annual tax/ACB path.
This is a configured comparison, not an optimizer. The fixed consumption target
makes inverse phase-capacity analysis explicitly unavailable until removed; the
bridge strategy alone remains compatible with the existing inverse solver.
Validation and exact-head independent review are recorded in the implementation index.

## Career transitions and editable FIRE presets (#46)

Extend the existing comparison and Planner Config with explicit transition and
full-retirement ages, named contiguous accumulation/Coast/Barista intervals,
independent net/taxable/RRSP-eligible income, spending, cash-funded and withheld
savings, required/optional terms, and editable employee/employer amounts. Explicit
preset selection provides conservative zero-match illustrations and optional
Ontario gross-to-net estimates, with dated sources and visible unsupported terms.
No separate dashboard, engine, solver, persistence service or employer forecast.

Coast verification uses actual monthly deposits/withdrawals and liquidity, and
requires lifetime viability without continued retirement saving during Coast.
Barista withdrawals are permitted only in selected intervals; withdrawal-funded
investing, unpaid required terms, expenses, debt, reserve breaches and terminal-floor
failures are not success. Show working-life feasibility separately from lifetime
viability. Reuse the existing annual tax, room, benefit, debt and requirement seams;
keep CPP user-controlled with an optional explicit lower-benefit test.

Scope: src/config, src/domain, affected comparison components/styles, synthetic
tests, example config, README, strategy and existing planning docs. Preserve default
behavior and export privacy; no dependencies, credentials, CI permission changes,
private data, deployment or automatic writes. Validate focused UI-to-engine and
cash-flow cases, full tests/typecheck/lint/build, Docker, Compose, production HTTP
and synthetic mobile controls. #47 conditional milestones and #48 minimum-income
search remain out of scope until predecessor acceptance and merge.

## Conditional FIRE milestones (#47)

Opt-in dashboard analysis tests dated career transitions through the existing
monthly engine. Coast and Barista reuse explicitly selected dated
`scenarioComparison` career definitions of one strategy or editable illustrative presets; Full
FIRE has zero employment and saving from its candidate month. The chosen full
retirement age and CPP assumptions are explicit. No income inverse search,
optimization, private configuration, new dependency or deployment is included.

Search every candidate chronologically on the selected 1-, 3- or 12-month grid,
including the opening month and final eligible boundary. Bound the range by the
earlier of baseline retirement and chosen full retirement, with at most 601
candidates per strategy/path. Stop at the first pass without assuming monotonic
feasibility. Report all earlier tested failures; never certify untested dates.
A missing employment template or simulation error is unavailable, not a milestone.

Preserve accumulation before transition. Reuse career materialization, monthly
flows, tax/benefits, liabilities, protected liquidity and the configured terminal
financial asset floor. Coast consumes uncommitted surplus during its interval so
future retirement cannot depend on continued cash saving. Barista permits spending
withdrawals, but no withdrawal-funded investing or unserved required terms. Full
FIRE uses retirement spending from its candidate and supports the opening boundary
without an extra month of salary. Unfunded debt stops the candidate, not the search.
Home equity is not spendable financial assets.

Constant fallback returns/inflation form the baseline. Separately test explicitly
configured dated paths as stress; no stress is invented and configured paths need
not be adverse. Cards distinguish modeled-start conditions, conditional future
dates, no passing date and unavailable results. Existing annual balance-sheet and
account charts show their calendar-year markers; accompanying text gives exact
candidate months. Assumptions and tested evidence remain available on the dashboard.
Refresh/input edits invalidate stale results. JSON/CSV exports remain unchanged.

Scope: affected projection domain/types, projection API, dashboard/career controls,
styles, synthetic tests/fixtures, example config, README and existing docs/plan.
Opening-boundary simulation and age validation are directly implicated by the
required already-met Full FIRE case. Validation includes independent earlier
candidate failures, non-monotonic grids, different ordering, engine parity,
benefits/debt/reserves/tax/floor/path changes, controls/API and export privacy,
plus all repository checks. Independent exact-head review and hosted Docker remain
required; only the owner may mark ready, merge or deploy.

## Career independence income curve (#48)

Add an opt-in income-by-transition-age curve beside the existing dashboard
analyses. Reuse the career materializer and monthly funding checks, with explicit
full retirement, growth, spending, contribution/benefit and CPP assumptions. A
set of accumulation intervals may continue saving; only a selected Barista interval
authorizes working-life spending withdrawals. This is not a Coast/FIRE threshold.

Solve annual gross income in today's dollars only where the existing Ontario
estimate supplies a consistent net/taxable/room-eligible relation. Independent
net overrides, employer matching tax treatment and unsupported payroll ages are
unavailable, not inferred. Preserve actual pre-transition cash and tax inputs,
including the existing guard against retroactive CPP multiplier changes.

Show estimated deposited net, a monthly living-cost funding comparator, separate
constant-baseline and explicit stress curves, unavailable points, active assumptions,
search bounds and tested evidence. Use bounded sampled numerical search with an
explicit annual gross resolution, passing candidate and adjacent lower failure.
Detect observed feasibility reversals; do not claim a global minimum across
unsampled islands or probabilistic safety. Zero, cap exhaustion and unavailable
results remain distinct. Existing projection/export behavior stays unchanged.

Scope: affected projection domain, existing projection route, dashboard components
and styles, synthetic tests, example configuration and existing README/docs/plan.
The shared FIRE forward-check extraction is directly implicated to avoid duplicating
funding constraints. No dependencies, payroll engine, optimization of other inputs,
private data, deployment or workflow changes. Validate analytical boundaries,
full-engine parity, taxes/room/withholding, debt/reserves/floors, explicit stress,
real-dollar semantics, UI/API overrides, browser responsiveness and export privacy,
plus npm test/typecheck/lint/build, Docker and Compose. Owner retains merge/deploy.

For both income and FIRE candidates, optional personal saving capped by cash or
registered room is not an unfunded required outflow. Preserve ordinary accumulation
flows, mandatory withholding and required career contributions. Per the resolved
#48 owner decision, historical reserve buildup may recover before transition;
require funded reserves at transition and throughout the remaining working life.
Per #52, full retirement then uses ordinary drawdown: cash reserves can fund
required spending, tax and debt, subject to the configured terminal asset floor. At projection start, check opening balances before the first
salary, return or event; first-month replenishment is not pre-transition recovery.
Do not waive a later deficit because an earlier one recovered.
Carry each trial's first failing month, category, today-dollar shortfall or
disallowed funding, and actionable explanation through the API and collapsed
evidence. Keep core results and retirement controls prominent; ordinary salary
scenario controls remain discoverable separately from the inverse salary result.


## FIRE and career-income acceptance correction (#52)

Preserve configured working spending in illustrative presets through existing
dated career phases. Preserve personal cash-funded saving and its indexing/routing
unless an interval overrides that account; a zero override stops it. Preserve
simple reserve-building plans during remaining employment. Workplace withholding
and employer match require explicit terms. Coast removes baseline saving and still
passes the strict no-saving counterfactual; no new config schema is introduced.

Income templates may contain multiple dated intervals of the same strategy. Each
candidate keeps internal phase boundaries and extends only the edge terms to the
selected transition/retirement dates. Its single searched today-dollar gross is
applied to each interval; estimated net shown is for the transition interval.

Keep the full annual grid, sampling, fresh passing/adjacent checks, cent-accurate
withdrawal solver and request budgets. Profile and remove redundant report work,
liquidation previews and duplicate embedded-tax calculations. Return compact range
and boundary evidence with sample counts; unavailable/budget-limited work must not
be reported as financial failure. Explicit Calculate buttons submit edits together
and prevent overlapping submissions within each analysis. Ordinary projections and
exports retain their contracts. Separate pages remain deferred. #48 stays open for
owner acceptance after deployment; independent exact-head review is required.

## Results-first analysis pages (#54)

The owner-approved presentation work supersedes the earlier page-redesign deferral.
Keep Overview as the default and provide Career independence, FIRE milestones and
Spending capacity as navigable views within the existing dashboard. Preserve active
inputs, temporary overrides and in-memory analysis state across navigation without
new projection requests. No analysis views mount on Overview.

Summaries use returned financial outputs only. Career selection uses an exact
returned date, never interpolation or an automatic comparison with another
retirement target. FIRE retains conditional milestone dates and dashboard markers.
Spending capacity shows existing monthly phase outputs. Each analysis requires an
explicit Calculate action after edits; evidence, charts and advanced assumptions
start collapsed. No calculation, API, schema, persistence or export changes.

Scope: existing dashboard/analysis components, one small view selector, CSS,
directly implicated synthetic tests/browser harness and README/docs/plan. Validate
summary parity, unavailable and capped work, busy/stale state, navigation and
privacy, desktop/mobile production captures and the full repository gates.
#48 remains open for owner deployed financial acceptance independently of #54.


## Simple first-use analysis (#56)

Supersede the opt-in and explicit-template prerequisites above for the three
existing analysis pages. Calculate is the only action required for a configured
active plan. Career independence defaults to the active full-retirement age and
editable illustrative Ontario payroll/no-match terms, with the existing annual
search and a 500,000 gross ceiling visible in Advanced settings. Show an available
actual tested age when possible; selection never interpolates or recalculates.

FIRE exposes the retirement target and two hypothetical annual gross salaries
(Coast 100,000 and Barista 60,000 initially), clearly identified as illustrations.
Use existing career presets and request fields across applicable dated phases;
preserve spending/investment schedules and explicitly selected advanced terms.
Full FIRE needs no hypothetical salary. Capacity selects all eligible explicit
retirement periods initially and leads with each returned monthly lifestyle total
and difference from configured spending. No eligible period gets a simple explanation.

Keep one primary action and concise conditional answers. Advanced controls and
calculation evidence are collapsed. Preserve exact engine statuses/amounts, strict
Coast/Barista rules, overview markers, temporary shared state, explicit requests
and privacy. No engine/API/schema/dependency/persistence changes. Validate fresh
one-click flows, edits and stale/busy/failure states, advanced overrides, exact API
parity, production desktop/mobile screenshots, keyboard/overflow/navigation and
exports, plus the full repository gates. Independent exact-head review must repeat
first use without instructions or opening advanced controls. #48 remains separate
for owner deployed financial acceptance; no merge or deployment authority.


## Understandable analysis results (#58)

Supersede the collapsed-chart and inline Advanced settings presentation above.
Reuse Overview report surfaces, chart colors/currency axes and keyboard-accessible
help, and extract its existing RightSideDrawer for all three analysis settings.
Keep charts visible and technical evidence in one flat secondary disclosure.
Preserve separate navigation, temporary state, explicit Calculate and stale-result
invalidation. No new persistence, financial policy, API/schema or dependencies.

The primary career chart/selector shows annual transitions with at least a full
working year remaining. Retain every fractional/short-period result in audit,
label its working months, annualized rate and monthly gross-rate equivalent;
do not infer actual partial-year take-home from that annual rate. A numerical
search ceiling is not realistic earning capacity. No salary applies at retirement.
Explain whole-plan funding versus current living costs, illustrative payroll and
no employer match, inherited optional savings/room and configured allocation.

FIRE explains the dated constraint and returned amount when no candidate passes;
when all failures concern ending assets, show the smallest tested shortfall.
Spending capacity explains fixed essentials, adjustable discretionary spending,
the difference from plan and joint solving across selected periods.

Scope: existing analysis views/hooks, shared drawer/explanation seam, stylesheet,
directly implicated synthetic UI/financial/browser tests, documentation and index.
Validate npm test/typecheck/lint/build, Docker/Compose, production browser and
export privacy; inspect synthetic desktop pages and open drawers beside Overview.
Test one-month annualization, adjacent failures/cap changes, ordinary/FIRE/capacity
parity and retained reserve safeguards. Owner acceptance under #48 stays open;
independent exact-head review and owner-controlled merge/deployment remain required.

## Career funding tradeoffs and concise summaries (#60)

Career points are separate hypothetical transitions preserving the configured path
before each date. A rising required salary may reflect an underfunded baseline and
fewer earning years; compare additional early employment and contribution phases
through the existing engine. Do not force a declining curve or label taxable income
as baseline gross pay. Verify Canadian-tax long-horizon boundaries, monthly ledgers,
real-dollar indexing and ordinary forward policies before diagnosing a defect.

FIRE leads with the desired age and concise outcome. Consolidate matching failures
at the full-retirement boundary once per path. Describe the returned dated amount
as a monthly funding problem or ending-balance gap as appropriate, never inferred
asset depletion or a lifetime gap. Keep tested-date evidence only in the flat audit.
Use neutral failure styling. Capacity shows historical classified category amounts
grouped across accounts, separately from active overrides and phase allowances.
Explain common discretionary scaling without inventing future category allocations.

Scope: existing analysis components and shared baseline audit plumbing, CSS,
directly implicated synthetic tests/browser captures and existing docs. Preserve
engine, API, exports, persistence and dependencies. Full repository checks and
production browser/API/privacy evidence remain required. #48 stays open; independent
exact-head review and owner-controlled merge/deployment remain required.

## Practical job and retirement decisions (#62)

Career independence evaluates an entered annual salary, job-change age and
retirement goal with the existing career materializer, Ontario payroll estimate
and monthly funding checks. Show deposited take-home at job start and actual
monthly investment/cash deposits. Check annual retirement ages (plus the goal and supported endpoint)
through the lesser of age 65 and the plan horizon, including ages beyond the
original retirement target. Stop at unavailable evidence; never infer an earliest
age across an unchecked date. Check annual later job changes within the current
working plan for the selected goal. No salary applies at retirement.

An optional temporary extra-monthly-saving comparison uses an existing personal
contribution route before the selected change. Preserve original dated deposits
and indexing. Compare actual investment deposits month by month against unchanged
saving, reject borrowing and reserve deterioration, and report the largest monthly
missing increment. Already-invested surplus cannot count twice. Limited cash or
room produces no claimed improvement. Funded comparisons reuse the same retirement
and waiting searches; they do not change employment income or saved configuration.

The inverse salary chart remains optional in Advanced settings with its existing
bounds and short-period audit. Existing income API callers remain compatible;
`jobEvaluation` is an additive option on the same projection route. Both paths
retain the 30-second / two-million-month budget and existing financial policies.

FIRE leads with stopping saving, working less and stopping work. Dates and distinct
funding failures remain tied to returned evidence; matching failures appear once.
Spending capacity leads with monthly amounts, differences from the plan, bills and
needs versus lifestyle and wants, and actual historical category examples. Future
category amounts are not invented. All three keep explicit Calculate, temporary
state, the existing drawer, flat audit, navigation and export privacy.

Scope: existing analysis views/CSS/hooks, career and projection helpers/route,
direct synthetic tests and production captures, and roadmap/index. No financial
policy, dependencies, persistence, private configuration, tax rewrite, workflow,
merge or deployment changes. #48 remains open for deployed financial acceptance.


## Concrete retirement funding adjustments (#64)

Separate cash readiness to change jobs from lifetime retirement funding. An opening
reserve gap is a one-time amount. For an immediate transition, explicitly add that
amount as hypothetical external cash to the configured cash targets, then rerun
all funding checks and the retirement-age search. Preserve the actual-plan result
and its verified later job-change alternatives. A reserve failure alone never
proves retirement impossible; unsupported or incomplete conditional checks remain
unavailable. Do not count existing cash twice or relax later reserve protection.

For the selected Full FIRE target, reuse its materialized scenario and current
retirement requirement/joint spending-capacity solvers. Show additional assets at
retirement in today's dollars with the projected account mix and a lower funded
monthly retirement budget where available. Preserve essentials and joint phase
proportions; forward-check practical whole-dollar reference budgets. Earlier
working-life funding failures block sufficient-adjustment claims. Do not invent
monthly saving from a terminal gap or treat Coast salary as accumulation. Keep
baseline and explicit stress separate and within existing simulation bounds.

Scope: existing career/FIRE views, shared projection/solver seams, directly relevant
synthetic tests/browser workflow and roadmap/index. Financial rules, configuration,
exports, dependencies and owner-controlled deployment remain unchanged. Required
validation includes all repository checks, production browser/API and privacy,
hosted exact-head Docker when local access is denied, and independent review.

## Whole-planner financial decisions (#65)

Use the same effective plan across Overview, FIRE, Career and Spending. A temporary
job plan can be selected across pages only after its entire ordinary monthly ledger
matches the career evaluator. Keep saved configuration unchanged, label the scenario
and provide a return to the saved plan and temporary controls. Controls that change
the underlying plan invalidate the job selection.

| Ordinary task | Minimal interaction | Concrete answer |
|---|---|---|
| What retirement am I on track for? | Overview: Check retirement budget | Projected/required retirement assets and planned/forward-verified monthly budgets by age; constant-return comparison when a dated path exists |
| How far from stopping saving or work? | FIRE: Calculate | Tested milestone dates, solved Coast living-cost salary, representative retirement asset comparisons and conditional Coast invested-asset additions |
| What job can I take, and what must I save first? | Enter salary, change age and retirement age; Calculate | Affordable extra-saving search with adjacent lower verification, actual investment increments, retirement/waiting alternatives, and a salary alternative when supported |
| What lifestyle can I afford? | Use a verified job/saving plan across pages; Spending: Calculate | Planned versus affordable monthly needs and wants by age, with unchanged historical categories |

Reuse existing bounded salary/asset/budget searches and forward funding checks.
Coast asset remedies add hypothetical invested balances at the transition through
existing taxable accounts, proportionally to their projected balances (equal shares
if empty). They never bypass registered contribution-room rules or fund cash reserves.
They are additional-asset remedies, not universal minimum balances or instructions
to contribute that amount. Already-funded Coast cases report the passing projected
balance without claiming a lower minimum. Funding blockers retain their reasons.
Barista displays real average employment, other income, withdrawals, living costs
and remaining tax over the actual finite interval; no interval means no income split.

Scope: existing analysis/dashboard components, existing projection and career helpers,
projection route, directly relevant synthetic tests/browser harness, screenshots and
existing documentation/index. No new financial engine, dependencies, persistence,
tax/reserve policy, private inputs, CI credentials/permissions or deployment changes.
Retain the 30-second/two-million-month request limits and all required repository,
production browser, export privacy, Docker/Compose and independent review gates.

Supported limits must remain explicit: the saving search finds an affordable scheduled
increase with actual additional deposits, not a hypothetical pre-change pay rise or
spending cut; no such amount is invented when cash/room prevents funding. Ordinary
reports cannot adopt a job whose special cash rules produce a different ledger.
Full FIRE does not extrapolate employment beyond the configured path; Career labels
continued selected job terms for later retirement comparisons. #48 remains open for
owner financial acceptance and CRA cross-check.

## Financial context and independent choices (#68)

Present the answer, related supporting amounts and verified choices on all four
existing pages. FIRE dates are independent alternatives under the existing plan
until each date, never a combined sequence. A passing Coast investment balance is
sufficient under the tested assumptions, not a claimed minimum. Show Barista income,
withdrawals and costs as monthly averages over the tested interval, including zero
withdrawals. Career separates actual funding from hypothetical external reserve
cash and puts verified timing, saving or salary alternatives next to the chosen goal.
Overview and Spending relate assets and monthly lifestyles to gaps and choices;
keep personal targets distinct from model requirements and historical categories
separate from future allowances. Preserve charts, controls, underlying series,
detailed evidence, temporary-plan semantics and all financial calculations.

Validation uses synthetic production desktop before/after evidence, API parity,
negative and unavailable cases, the existing repository gates and export privacy.
Independent exact-head comprehension review and owner deployed acceptance remain
separate. #48 and documented #65 calculation limitations are unchanged.


## Positive-work FIRE milestones (#70)

Coast and Barista candidates must precede the chosen retirement age so their job
terms apply to a positive working interval. Full FIRE retains its final boundary;
an earlier baseline endpoint remains eligible for employment when the chosen goal
is later. Preserve the chronological grid, forward checks, budgets and separate
return paths. No passing employment date means no tested earlier job-change or
stop-saving option under the selected pay and terms. Show independently funded
full retirement separately, without implying a combined path or a global minimum.

Scope: candidate eligibility, existing FIRE card presentation, directly affected
synthetic tests and roadmap/index. Funding math, assumptions, charts, controls,
exports and #65 limits remain unchanged. Carry forward #68 comprehension evidence;
require API-backed desktop low-salary and valid-job regressions, existing checks,
and independent exact-head review. Owner retains merge and deployment.


## Combined financial risk and resilience (#72)

Add a fifth explanation-first analysis page using the active resolved plan and
selected retirement age. Distinguish cash-cushion use, forced investment draws,
unfunded required expenses and a missed retirement ending-asset goal. Preserve
ordinary withdrawal, tax, contribution-room, debt and reserve policies.

Compose editable dated account shocks, explicit hypothetical recovery and
unemployment/reemployment through the existing return-path and career seams.
Preserve cash/property and configured non-overlapping paths; reject overlaps.
Show zero/single/combined scenarios, a selectable calculated matrix, monthly
chart/ledger evidence and bounded candidate comparisons for duration, shock,
spending, external reserve additions, salary and retirement delay. Disclose tested
range/spacing, unavailable cases, CPP/payroll limits and no global/probabilistic
claim. No live fetch, persistence, private inputs or separate financial engine.

Allowed changes: existing projection route and financial seams, dedicated risk
composition/presentation modules, existing analysis navigation/styles, directly
implicated synthetic tests/browser captures and README/architecture/roadmap/index.
Required validation: focused analytical/parity and API/UI negative cases, complete
repository checks, production desktop/mobile and export privacy, hosted exact-head
Docker if local socket access is denied, and independent review. No new dependency,
CI permission/credential change, merge or deployment. #48 acceptance stays separate.


### Risk & Resilience visual correction (#74)

Default unemployment isolates the gap from the active dated career path, retaining
later earnings, saving and room terms and indexing anchors. Explicit gross/net
alternatives remain opt-in; retirement extensions need explicit future work terms.
Lead with reserve-target percentage shortfall, cash/target gauge, observed time to
forced draw or unpaid expenses, and the selected retirement outcome. Compare the
four scenarios visually, expose material salary differences, and label retirement
funding versus end-of-plan balance/floor in dated today-dollar units. Keep matrix,
breaking points and tested mitigation effects compact; collapse full risk register,
samples, formulas and monthly ledgers. Validate with synthetic multi-phase engine,
API and desktop/mobile production-browser evidence, retaining #72 safeguards.

## Career-based FIRE comparison (#75)

Lead the existing FIRE page with prospective annual gross salaries and a job-change
age. Each salary funds its own career; compare expected full retirement with the
first tested date that also passes selected Risk & Resilience cases. Keep the
preferred age as a separate reference and the original goal-based analysis
accessible. Reuse Career's fixed-salary evaluator, annual date grid, one-year
minimum work interval and age-65/plan-horizon bound. Preserve original inputs
before the job change and explicit new-job terms afterwards, including dated
personal saving rather than assumed extra deposits or employer match.

Coast and Barista are independent alternatives, each preserving the selected
career until its own transition. Test explicit editable Coast pay with no saving
or living-cost withdrawals; test separate Barista pay/terms with withdrawals
allowed. Show both transition and retirement dates and actual monthly funding.
If no transition funds the preferred date, test the final supported retirement
endpoint as one disclosed later alternative, not a joint optimum. Exclude the
zero-work retirement endpoint from employment transitions.

Reuse the corrected risk materializer and evaluator on the same dated salary
career at each potentially passing retirement date. Require all selected cases
to fund required expenses, mandatory plan conditions, the ending goal and the
reserve from job change (including its opening boundary). Keep recovered prior
reserve buildup eligible. Selected scenarios, timing, recovery, reemployment and
spending changes stay explicit; no selection means resilience is untested.
Inapplicable or unavailable earlier checks prevent an earliest-date claim.

Use one shared 30-second/two-million-month request budget, cached expected trials,
and no nested income/asset inverse solves. Preserve configured returns, existing
charts, the goal analysis, other pages and typed export privacy. Validate actual
production desktop/mobile behavior, ordinary monthly parity and independent
exact-head review. #48 owner financial acceptance remains separate.

## Private saved-plan MCP connection (#78)

Offer an opt-in `/mcp` in the existing service for a concise fresh saved-plan summary
and temporary fixed-salary career comparisons. Require a dedicated endpoint token,
Origin validation, bounded requests/work/results and a personal owner-only tunnel.
Reuse existing baseline, projection, Career/FIRE date grid and privacy boundaries;
allow only typed salary/age inputs and selected amounts, assumptions, dates and
warning codes in outputs. Preserve first-passing dates and unavailable results,
one fresh baseline per comparison and unchanged saved state. No full inputs,
exports, config, private labels, writes or generic proxy are exposed through MCP.
Validate real built HTTP using an MCP client and synthetic data, failure/privacy
cases, projection/Career parity, freshness and immutability, plus repository checks.
Independent exact-head review remains required; live connection and deployment
are a separate owner-controlled rollout with verified owner-only access.


## Saved-plan analysis and chart tools over MCP (#80)

Extend the same private connection with targeted saved assumptions, bounded annual
projection points and the existing FIRE, Career Independence, Spending Capacity
and Risk & Resilience calculations. Reuse dashboard engines and return safe typed
allowlists with units, dates, source/status and reported defaults. Keep exact
monthly transitions, separate FIRE alternatives, preferred/later endpoints,
explicit risk terms and verified inverse boundaries. Neutral spending period
numbers are discoverable through assumptions. Series and risk detail paginate
without filling or omitting periods silently. Preserve the two original tools,
fresh baseline per call, read-only state, authentication, privacy and work budgets.
Synthetic engine parity, real production MCP-client calls, repository checks and
independent exact-head review are required. #48 deployed owner acceptance remains
separate; this adds no service, UI, export path, credentials or deployment.
