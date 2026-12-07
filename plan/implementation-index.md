# Implementation Index

This document is the operational handoff for roadmap delivery. Detailed capability contracts live in [`roadmap.md`](./roadmap.md); repository-wide contribution rules live in [`AGENTS.md`](../AGENTS.md).

Public tracking must remain generic and must not contain private financial values, account details, employer information, identifying dates, private configuration, credentials, or real exported data.

## Selected historical spending exceptions (#139)

### PR #140 remaining hosted dashboard timeout

- Continued from clean `5a87b7dd158ad395c4833a41fe9b9b443dd7d7ff` on the existing
  branch/PR. Reverified Issue/PR/repository identities, body hash, owner label
  event and head. Shared policy remains `9dcd0db`; reread AGENTS, WORKFLOW,
  AUTHORITY, ENGINEERING and both integration guides, plus applicable project rules.
  PR #140 remains the only open implementation PR.
- Hosted validation `47780173912` reported 1,258 passing tests and one
  five-second timeout in malformed-YAML draft/override preservation. Hosted
  Docker `47780174078` passed. The previous two dashboard timeouts no longer
  failed; the earlier-career correction remains unchanged.
- Local profiling found about one second in the two Inflation label searches.
  Testing Library resolves labels across every element even with a selector.
  The test now follows the native label/control association and asserts role,
  accessible name and visibility directly; YAML queries use the textbox role.
  All draft, override, preview-error and drawer-identity assertions remain,
  as do the existing timeout, suite configuration and CI gates. No production
  code, workflow, dependency or financial fixture changes.

- Validation: all 1,259 tests in 78 files passed (89.98s). The isolated failing
  case improved from 2.24s to 1.30s locally. Removed an unsupported query option
  caught by typecheck, then reran the focused test and typecheck successfully.
  Lint, build, Compose and diff checks passed. Production exception dashboard/API
  comparison and existing export/Explain acceptance passed. Local Docker build
  was attempted but denied socket access; new-head hosted CI/Docker and independent
  review remain required. No timeout, assertion or mandatory gate was waived.

### PR #140 earlier career transition correction

- Recovered clean `openhands/issue-139` at `f8795b5033d7eebece5f1fc4ef15528c7bc999f1`.
  Verified repository/Issue/PR identities, current label event `38457622442`,
  trusted body hash `59eb5bb350026f217dae1f0574add098e835ece38f153f5b44ebb6ed6866fdd3`
  and exact starting head before editing. Re-read shared AGENTS, WORKFLOW,
  AUTHORITY, ENGINEERING and both integrations at `9dcd0db`, plus target rules,
  roadmap/index, architecture, PR review comment 7475875812 and hosted checks.
- Reproduced the review's first lower-pay month: 300 instead of 100. An optional
  career-phase `spendingExceptionPhaseId` now selects an existing saved spending
  phase's aggregate deductions from the career phase start. The scenario keeps its
  own multipliers. Omission retains saved dates; invalid references are rejected.
  Ordinary saved projections, historical records and private export boundaries
  remain unchanged. No UI editor or automatic inference of a phase selection.
- Synthetic saved-YAML/API regression: months 0–5 consume 300; selected career
  treatment consumes 100 starting at month 6. Saved consumption remains 300 until
  month 12, then 25. Observed history stays at 1,800 total / 150 monthly. Ordinary
  comparison results match the materialized projection, including annual flows.
- Hosted CI run `47776366092` failed only three five-second dashboard budgets:
  terminal override provenance, blocking reload/repair, and malformed YAML draft
  preservation. They passed locally before correction (1.90s, 2.36s, 2.43s).
  Scoped controls to the open drawer and queried named sections directly instead
  of traversing the report accessibility tree. Dialog name/visibility, engine,
  save/reload assertions and existing time limits remain intact. This addresses
  avoidable query work; hosted validation still must assess the revised head.
- Final validation: all 1,259 tests across 78 files passed with plain `npm test`
  (96.40 seconds), including the three dashboard cases. Typecheck, lint, production
  build, Compose and diff checks passed. Production browser/API exception comparison
  and existing HTTP/export regressions passed. Local Docker build was attempted and denied at its socket;
  the starting head's hosted Docker passed, but cannot validate this correction.
  No waiver, merge or deployment is claimed.


- Started from clean main `07b8bae9b357aad8c4f2fb0fb0d8b082c3c5205c` on
  `openhands/issue-139`; no open implementation PR. Live issue SHA-256 matched
  `519dae6f2fa1357145278dceb8ed7d4e7593b63ac40013f5991623ceb1a2f593` at intake
  and before publication. Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING,
  ChatGPT and OpenHands integration at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`,
  target AGENTS, roadmap/index, architecture, #16, #96, #135 and #133.
- Scope: optional private configuration, existing spending resolution and dependent
  projection/scenario calculations, Explain, typed export, synthetic tests and
  existing documentation. No new dependencies, integrations, MCP tools, private
  data, deployment, #48 or #90 work.
- Exact transaction selectors resolve to aggregate monthly deductions only for
  included positive purchases in the current window. Deductions precede spending
  multipliers; duplicate selectors fail validation. Historical totals, income,
  balances and events stay intact. Career pay changes preserve spending boundaries.
- Synthetic production dashboard/API: history remains 150/month; saved projected
  consumption changes from 300 to 25/month. An earlier career pay change retains
  the deduction boundary and applies its multiplier to the remaining 50/month.
  Export checks retain aggregates and exclude selectors and raw records.
- Validation: 1,259 tests across 78 files passed with `npm test`; typecheck, lint,
  build, Compose and diff checks passed. Production acceptance passed with
  `node --import tsx tests/mcp-http.ts --exceptions-only` and
  `node --import tsx tests/export-http.ts`. Focused tests cover all-phase and
  phase-specific monthly outputs, expiry, six-month normalization, compatibility,
  ineligible records, duplicate rules and saved YAML/API/export behavior.
- Initial validation exposed an overly broad date filter and an Explain formatter
  error; corrected without changing historical derivation. A formula assertion
  and production fixture date/JSON-whitespace assertions were updated. Three
  dashboard tests timed out during the overlapping first validation run; the
  final full suite passed without changing their assertions or time limits.
- Docker build was attempted and denied access to the local socket. Hosted
  exact-head CI/Docker and automation-owned independent review remain required.
  No mandatory-check waiver, merge, readiness or deployment is claimed.

## Aligned annual cash sources and essential needs (#137)

- PR #138 follow-up starts at `6453e61592d7b06d0c8ab6fce92310f93624c2a6`.
  Verified the saved request, issue body, label event and exact PR head; shared
  policy remains at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`.
  The correction uses resolved inflation factors, including annual/monthly paths,
  to gate the existing real mortgage breakdown. Guidance follows row availability.
  The single-mortgage regression reproduces $13,441.39 aggregate real cash versus
  $13,142.86 period-end mortgage cash: the difference is no longer shown as debt.
  Nominal, absent/paid-off and effective zero-inflation cases remain supported.
- Follow-up validation: 1,253 tests across 77 files passed, plus typecheck,
  lint, production build, Compose and production export/privacy checks. The
  focused production browser/API/Explain/CSV harness passed annual and monthly
  inflation paths with zero fallback, both dollar bases, desktop/mobile widths,
  and temporary mortgage edits. Each path retained 32 matching CSV downloads.
  [Path evidence](../docs/screenshots/issue-137/inflation-paths/comparison.json)
  records rendered values and Explain cells at implementation `ba2b463`;
  adjacent captures show unavailable real details and nominal zero other debt.
  The harness also checks guidance visibility from the selected period’s result.
  An empty-table expectation and a Chromium profile cleanup race were corrected
  before the passing rerun. Docker build remains blocked by local socket access;
  no waiver, deployment or merge is claimed. Independent review and current-head
  hosted CI remain owned by automation.
- Started from clean main `6abff514590a4faabc072999ab6102d9ace2192a` on
  `openhands/issue-137`, with no competing open PR. Verified live issue SHA-256
  `88c7fda17f46f32b767dab99b1668fa51e2e89eb6460937e8d248ed5c08fbb1c`.
  Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and OpenHands integration
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; planner AGENTS, roadmap,
  implementation index, architecture, #133 and #122/#124/#126 prior art.
- Scope: existing dashboard/presentation/Explain, relevant synthetic tests and
  acceptance harness, architecture and this index. No forecast formulas, schemas,
  configuration, dependencies, integrations, MCP tools or export allowlist changes.
  #48, #90, private financial acceptance and owner deployment remain separate.
- The funding and outflow views share a selectable period, exact dates, partial
  status and dollar basis from the active projection. Summary CSVs retain rendered
  cells. Deposited pay, withdrawals, additional tax and income-withheld saving are
  distinct. The essential subtotal includes required primary-mortgage cash; its
  interest/principal, voluntary principal and other debt are separate included
  details, not additional outflows. Explain reuses the same labels and values.
- Supported-value limitation: annual per-loan real schedules use period-end
  conversion, while real cash totals use monthly conversion. With varying effective
  inflation factors within the displayed period and
  mortgage payments, the mortgage cash breakdown/essential subtotal is explicitly
  unavailable in today's dollars; nominal values reconcile to the schedules.
  Absent/paid-off mortgages still show consumption alone. Existing aggregate
  liability payments and cash totals remain available in both bases.
- Validation: all 1,250 tests across 77 files passed (`npm test -- --maxWorkers=2`),
  along with final typecheck/lint, production build, Compose and production
  export/privacy (`node --import tsx tests/export-http.ts`). The focused production
  run (`node --import tsx tests/mcp-http.ts --outflow-only`) passed at implementation
  commit `96ed2cc23d07379ef7f5704b5953a84f1e7a7c7f`. It verifies every summary
  row/period and both bases against the API, a temporary mortgage edit in both
  bases, all Explain cells, existing MCP contracts, flat/annual tax, withheld and
  cash-funded saving, two liabilities, lump sums, partial/stopped periods and
  saved-plan isolation. All 32 real keyboard CSV downloads matched rendered cells.
- Inspected the retained desktop/mobile captures. The summary tables wrap labels
  and keep amounts visible at 390px and 1440px without horizontal page overflow.
  [Desktop nominal uses](../docs/screenshots/issue-137/saved-nominal-1440-cash-uses-summary.png),
  [mobile nominal uses](../docs/screenshots/issue-137/saved-nominal-390-cash-uses-summary.png),
  [today-dollar availability](../docs/screenshots/issue-137/saved-real-390-cash-uses-summary.png),
  [temporary sources](../docs/screenshots/issue-137/temporary-nominal-390-cash-sources-summary.png),
  [API/browser/MCP comparisons](../docs/screenshots/issue-137/comparison.json), and
  [CSV evidence](../docs/screenshots/issue-137/cash-flow-csv.json) are synthetic.
- The first suite found two stale expectations (funding prose and table inventory);
  both were updated before the passing full rerun. The new real schedule test
  exposed the conversion limitation above; no financial formula was changed.
  The initial two-loan HTTP fixture needed its explicit historical-payment source;
  that fixture was corrected without relaxing validation. Mobile capture inspection
  prompted scoped label wrapping before the final passing production run.
- Local Docker build was attempted and denied access to the Docker socket.
  Hosted exact-head Docker/CI and automation-owned independent review remain
  required before merge. No waiver, merge or deployment is claimed.

## Observed and projected monthly spending (#135)

- Started from clean main `6eefe1da641c09c1dade750c35f7316776a4e80e` on
  `openhands/issue-135`, with no open implementation PR. The live issue matched
  SHA-256 `a65b66ff7c407b8756bdb25eb9b58b502faeaba1cdd5475816ea630dcba49214`.
  Read shared AGENTS, workflow, authority, engineering and OpenHands guidance at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target AGENTS, relevant roadmap/index,
  architecture, #133 and spending/funding/outflow/account prior art #102, #122,
  #124, #126 and CSV dependency #134.
- Scope: existing baseline model/derivation, dashboard and presentation, affected
  synthetic tests/acceptance harness, architecture and this index. No financial
  assumptions/formulas, configuration/schema migrations, integrations, dependencies,
  MCP tools, private data, deployment, #48 acceptance or #90 work.
- The Spending link opens a comparison of signed observed monthly consumption,
  existing baseline averages and active projected period monthly averages. It
  preserves window bounds, the trailing-month denominator, source precision and
  zero included activity without claiming complete data. Projected rows divide
  resolved consumption by actual simulated months and retain the selected dollar
  basis. Cash funding/outflow and mortgage payments remain unchanged.
- The existing Download table CSV control includes the comparison. A regression
  proves adding monthly evidence leaves the share-safe projection snapshot equal
  to the same baseline without that evidence; no export allowlist changed.
- Validation: all 1,243 tests across 77 files passed (`npm test -- --maxWorkers=2`).
  Final focused baseline/layout checks passed all 93 tests, including the added
  export equality assertion. Typecheck, lint, production build and Compose passed.
  Production browser acceptance (`node --import tsx tests/mcp-http.ts --spending-only`)
  covers signed source totals, partial/full periods, both bases, a temporary
  spending edit with fixed history, and keyboard CSV downloads at 1440/390px.
  Production HTTP export/privacy and existing balanced-saving, fixed-expense and
  historical-spending cases passed (`node --import tsx tests/export-http.ts`).
- Initial test runs exposed a synthetic contribution-route setup error and the
  expected table/chart inventory changes. Initial browser attempts exposed drawer
  opening/visibility synchronization errors. Corrected the harness and assertions;
  no financial behavior or validation budget was weakened.
- Local Docker build was attempted and denied access to the Docker socket.
  Hosted Docker/CI and automation-owned independent exact-head review remain
  required before merge. No waiver, merge or deployment is claimed.

### PR #136 review corrections

- Resumed the clean `openhands/issue-135` checkout at requested head
  `29294d79e134b737fb716cdd6bc095858324a1ea`. Read current Issue #135,
  PR reviews, both inline findings, coordinator discussion and checks directly
  from GitHub. The reviewed head's hosted validation and Docker passed; neither
  is evidence for the revised head. Shared policy remains at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; rechecked target instructions,
  relevant roadmap/index, architecture and the affected code.
- Reproduced the layout finding with a new production-browser assertion:
  expanding the table increased desktop document width from 1,425px to 1,537px
  with no local scroll. Reused the existing `table-shell` wrapper. The revised
  browser check passes at 1,440px and 390px: expansion does not widen the page,
  and the rightmost columns are reachable through the table's own scroll area.
- Reproduced missing cent adjustments with six monthly converted purchases and
  signed fractional refunds in both categories. The comparison now includes an
  explicit per-category window rounding adjustment when necessary. It follows
  displayed currency rounding, including negative half cents, and is excluded
  from the spending chart. Source precision, existing baseline averages,
  projection math and share-safe exports are unchanged.
- Production browser acceptance passed with fractional-cent source rows,
  partial/full years, both bases, a temporary edit and unchanged historical
  values. The rendered observed rows plus adjustments reconcile exactly to
  synthetic totals of CAD 146.04 essential and CAD 36.03 discretionary. Actual
  keyboard CSV downloads match every rendered cell at both viewport widths.
- Validation: focused presentation tests (12) passed, typecheck, lint, production
  build, Compose, production spending browser/CSV and HTTP export/privacy checks
  passed. All 1,245 tests across 77 files passed
  (`npm test -- --maxWorkers=2`).
- Local Docker build was attempted and denied socket access. Revised-head hosted
  checks and independent acceptance remain required; no waiver or deployment.

### PR #136 current-head CI correction

- Inspected reviews, inline comments, discussion and the failed validation log at
  requested head `efe490ec5f4252604cc411dcc3971ab8f08c2666`. Validation run
  `47708146089` reported three scenario-config dashboard test timeouts; all other
  1,242 tests passed. The same head's hosted Docker check passed. The prior layout
  and fractional-cent findings remain addressed by that head.
- Scoped the three affected tests' accessible queries to the header, active
  drawer and separate confirmation dialog. Wait for the drawer to reopen after
  confirmation before inspecting its applied summary. This follows the existing
  save-conflict test and avoids repeatedly scanning the growing projection tables.
  Real dashboard/engine rendering, all assertions, timeout limits, CI commands and
  worker settings remain unchanged. No production behavior or financial logic changed.
- Validation: plain `npm test` passed all 1,245 tests across 77 files in 102.01s.
  Typecheck, lint, production build and Compose passed. Production spending browser
  acceptance (both bases, temporary edit, responsive table and CSV), eight HTTP
  export/privacy checks and the existing funding/outflow browser regressions passed.
  Local Docker build was attempted and denied socket access; revised-head hosted
  checks and independent acceptance remain required. No checks were waived.

## Current-table CSV downloads (#132)

- Draft [PR #134](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/134).
- Implementation on `openhands/issue-132`, based on `d3774e9fe02b7eec7c5c5da238f5d77e524e6ef7`.
- One shared client-side component supplies a native CSV action at all 16 table
  render sites, including every Explain data section. Downloads read current
  rendered labels and cells, preserve display order and formatting, and exclude
  hidden metadata and empty-state placeholders. Table filenames use the existing
  date convention. Financial calculations, saved configuration, MCP contracts and
  existing projection JSON/annual CSV contracts remain unchanged.
- Synthetic unit coverage inventories renderer sites and checks escaping, empty
  tables, current values, and filenames. Production Chromium coverage compares
  real keyboard downloads against table cells at desktop/mobile widths, including
  selected Risk outcomes and saved/configured/temporary scenarios. Evidence is
  retained under `docs/screenshots/issue-132`.
- Existing JSON and annual CSV responses matched the base byte for byte for six
  fixed-date synthetic cases. Production HTTP export/privacy checks passed.
- Validation: all 1,240 tests passed (`npm test -- --maxWorkers=2`); typecheck,
  lint and production build passed. Production browser/API/MCP validation passed
  with 1,222 keyboard downloads across funded, edited-comparison,
  taxable and shortfall fixtures, at 1440px and 390px.
- Independent review of `11785e5` found a browser-harness synchronization race:
  the edited-scenario response was recorded before its selection action rendered.
  The harness now waits for that action to be visible and enabled before clicking;
  the original CSV, scenario parity and saved-plan isolation assertions remain.
  The complete production acceptance rerun passed all four fixtures and 1,222
  downloads; all four CSV evidence records exactly matched the retained evidence.
  Full tests (1,240), typecheck, lint, build and export/privacy checks passed again.
- Local Docker build is blocked by denied access to `/var/run/docker.sock`;
  Compose validation passed. Hosted CI and Docker passed for `11785e5`.
  Revised-head hosted checks and independent exact-head review remain required
  before merge. No waiver or deployment.

## Decision-tool browser/API/MCP parity (#130)

- Draft [PR #131](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/131).

- Started from merged main `ea42828528987cdd9f9d2fd1b56abe30e43a69c0`
  on `openhands/issue-130`, with no open implementation PR. The live issue matched
  the approved SHA-256 `5ec7afbda729eacff6e11b2afc393021039ceb03d728e83885cc6003e5373b56`.
  Main CI and Docker had passed. Read shared AGENTS, workflow, authority,
  engineering and ChatGPT/OpenHands rules at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`,
  target AGENTS, roadmap/index, architecture, #82 inventory and #128 prior art.
- Scope: the four existing decision adapters, safe scenario/selector mapping,
  optional shared-budget callbacks, synthetic tests/browser evidence, architecture
  and this index. No new financial formulas, defaults, dependencies, schema or
  saved configuration changes, workflows, deployment, CSV, #48 or #90 work.
- FIRE now exposes asset progress, funding alternatives and bounded tested-date
  evidence. Career exposes the monthly curve and fixed-salary/saving/reserve
  plans. Spending includes configured lifestyle totals and effective constraints.
  Risk includes comparisons, boundaries, complete selected matrix/mitigation
  outcomes and bounded monthly detail. All use the existing domain calculations.
- Explicit saved, configured comparison, temporary job and edited temporary
  comparison identities use the browser's materializers. Career terms use safe
  account aliases; private labels, IDs and full inputs are excluded. Fingerprints
  bind source, inputs and all controls. Temporary reads never save the plan.
- Catalog discovery now follows standard MCP cursor pagination with local schema
  references. A regression caught expanded discovery exceeding the 32 KiB limit;
  pagination preserves that limit, the 16 KiB result limit and 8 KiB request cap.
  Shared simulation callbacks prevent temporary-plan reconstruction from resetting
  the existing 30-second/two-million-month calculation budget.
- [Matched ordinary API evidence](../docs/screenshots/issue-130/api-compatibility.json):
  all 21 projection and decision responses were byte-identical to base across
  funded, shortfall and dated-path fixtures (1,930,352 bytes; SHA-256
  `0fe844891afb32d6361316869c538c336fd13b1daa171230bc4be8aeb05d67ff`).
- [Production comparisons](../docs/screenshots/issue-130/comparison.json) and
  synthetic screenshots cover the four views, five retirement periods, complete
  selected risk ledgers, matrix/mitigation selection, temporary job application,
  an edited comparison salary, funding failures, continuation invalidation and
  saved-file isolation. The 27 observations identify source commit
  `f9c2995ba2839ca1292cb2be1d395be45c5ab3b0`, including every nested
  spending page. These
  panels display today's CAD; none offers a nominal-basis control.
- Initial delivery validation: all 1,230 tests across 76 files, typecheck, lint, production
  build, production export/privacy checks and Compose configuration passed.
  The full production MCP harness passed all twenty tools, browser/API parity,
  authorization, continuation, saved isolation, privacy and budget exhaustion.
  Local Docker build was attempted and denied at the daemon socket.
  No access bypass or test waiver. Hosted Docker passed the first published head.
  CI exposed the aggregate monthly-curve test exceeding its five-second timeout;
  split it into six independently checked pages and a fingerprint case without
  changing the timeout or coverage. All 13 focused cases, the complete suite,
  typecheck, lint and hosted CI/Docker passed on `ff57572`. Independent review then identified unreachable nested
  FIRE spending pages because the two dimensions shared one offset.
  Automation owns review dispatch and labels;
  merge/deployment and #48 financial acceptance remain owner-controlled.

- Review correction: `offset` now pages retirement rows in both FIRE progress and
  funding; `spendingOffset` independently pages their spending evidence. Either
  positive offset requires the original fingerprint. The catalog and architecture
  document the continuation contract. No calculation, browser, saved-config,
  ordinary API, workflow or deployment changes.
- The regression traverses six retirement rows and six spending periods with
  baseline/stress paths, preserves row identity, compares every spending cell,
  rejects stale/missing fingerprints and verifies saved isolation. The production
  harness now follows nested pages in both views. All 108 focused tests,
  all 1,233 tests across 76 files, typecheck, lint, build, Compose and export
  privacy passed. The 21 ordinary API responses still match the recorded base
  hash byte for byte. Refreshed production evidence and the full twenty-tool
  MCP harness passed, including authorization, source/selector invalidation,
  privacy, saved isolation and sanitized deadline errors. Local Docker remains
  denied at its socket. Final hosted
  checks and independent exact-head review remain separate gates. The first
  revision CI run timed out in the aggregate progress test (1,232 others passed).
  Each outer page is now an independent case, reusing identical nested responses
  within that case; all cell, continuation and isolation assertions and the
  five-second timeout are preserved. All 17 focused cases, typecheck and lint
  pass; the full suite and current-head CI are rerunning. Final results are
  recorded on the PR.

## Saved retirement outlook and readiness evidence (#128)

- Started from merged main `3f2883d65795f5a47d998c6269e7a47906d299e5`
  on `openhands/issue-128`, with no open implementation PR or uncommitted work.
  Live issue SHA-256 matched
  `9671edf896c04c9e6ee574a7e730b7b78acfe78fc2d01760439b60dc2da8f120`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 and #126/PR #127 prior art.
- Scope: shared overview/readiness presentation, read-only MCP adapter/catalog,
  synthetic unit/production Chromium/API/MCP tests, architecture and this index.
  No formula, schema, private configuration, dependencies, workflow, deployment,
  integration, CSV, #48 or #90 changes. Required validation: tests, typecheck,
  lint, build, Docker, Compose, production browser parity and export privacy.
- `saved_retirement_evidence` returns exact saved outlook fields and readiness
  cards/spending alternatives with units, dates and source identity. Snapshot
  values honor display basis; savings/targets/minimum/readiness stay today's CAD.
  Four-row readiness pages bind inputs, source window and selectors. Temporary
  browser scenarios/controls are explicitly unavailable, and private solver text
  and raw IDs stay internal. Existing detailed evidence tools remain authoritative.
- Validation: all 1,213 tests across 75 files passed with two workers. Typecheck,
  lint, production build, Compose configuration and diff checks passed. The full
  production MCP harness passed all twenty tools, including authorization,
  source/selector invalidation, sanitized deadline exhaustion and existing
  funding, outflow, assets, liability, tax, RRIF, reserve, withdrawal and scenario
  regressions. Export privacy passed eight HTTP cases, six TFSA-only/savings
  cases, three fixed-expense cases and two historical-spending cases.
- Eight ordinary projection/readiness API responses across four matched synthetic
  fixtures were byte-identical to merged base: 324,551 bytes, SHA-256
  `63669005d29c4e8d680c19569e9114c3b2fb65815ac954f7041c03828952b141`.
  [Compatibility record](../docs/screenshots/issue-128/api-compatibility.json).
- Production Chromium/API/MCP comparisons cover every outlook figure in both
  bases, readiness cards and every spending cell (including five rows across
  pages), configured and constant-return paths, funded/adjustment/blocked/
  unavailable cases, depleted/stopped projections and nonzero personal targets.
  An unsaved career salary edit/selection and a mortgage control edit change the browser but
  leave the complete saved MCP responses and saved file unchanged. Retained
  [comparison data](../docs/screenshots/issue-128/comparison.json) records the
  source commit and build, actual first pages and separately collected rows.
  Application code is unchanged since `bea5cfb`; the final capture uses `e832aa3`.
- Synthetic fixture corrections preserved the normal configuration constraints
  (employment room inputs, strictly later retirement and funded working-life
  liability payments). Browser capture now distinguishes scenario-comparison
  requests from ordinary projections and retries only Chromium profile cleanup.
  No financial behavior, assertion or timeout budget was relaxed.
- Local Docker build was denied at its socket; no bypass or waiver. Hosted
  exact-head CI/Docker and independent review remain required. Automation owns
  review dispatch and labels; merge/deployment and #48 acceptance remain
  owner-controlled.

- Delivery: [draft PR #129](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/129).
  Current-head hosted checks and independent review are tracked on that PR.

| Synthetic browser evidence | Capture |
|---|---|
| Saved outlook, today's dollars | [Outlook](../docs/screenshots/issue-128/funded-real-outlook.png) |
| Saved outlook, nominal supporting figures | [Nominal](../docs/screenshots/issue-128/funded-nominal-outlook.png) |
| Five spending alternatives | [Readiness](../docs/screenshots/issue-128/funded-readiness.png) |
| Constant-return comparison | [Comparison](../docs/screenshots/issue-128/configured-path-constant-readiness.png) |
| Stopped projection | [Stopped](../docs/screenshots/issue-128/stopped-real-outlook.png) |
| Blocked funding | [Blocked](../docs/screenshots/issue-128/blocked-configured-path-readiness.png) |
| Unavailable comparison | [Unavailable](../docs/screenshots/issue-128/unavailable-configured-path-constant-readiness.png) |
| Temporary career selection | [Temporary](../docs/screenshots/issue-128/funded-temporary-career.png) |

## Saved account, allocation and annual ledger evidence (#126)

- Started on `openhands/issue-126` from merged main
  `f214fff2b4228bcf606dc54a3e3dab644937aaf4`, with a clean checkout and no open PRs.
  Accepted issue SHA-256:
  `953d997d2890b03af1f74f61dcaf0d0184e207048ba853d8e1de40553ee4c773`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target rules, roadmap/index,
  architecture and #82/P1 and #124 prior art. The accepted brief resolves the
  prior FIRE scope question: saved milestones remain available and browser-only
  FIRE markers are explicitly unavailable.
- Scope: shared existing presentation mappings, read-only MCP adapter/catalog,
  synthetic tests/browser evidence, architecture and this index. No formula,
  schema, private configuration, dependencies, workflows, deployment, integration,
  CSV, #48 or #90 changes. Required checks: tests, typecheck, lint, production
  build, Docker, Compose, Chromium/API/MCP and export privacy.
- `saved_asset_evidence` exposes account balances/goal/milestones, selected-year
  allocation, visible ledger and supporting ledger Explain cells. Shared ledger
  columns preserve conditional TFSA-only fields. Account aliases retain duplicate
  name identities; selectors/source fingerprints bind four-row pages. Missing
  cells, zero assets, partial/stopped periods and FIRE unavailability are explicit.
- Validation: all 1,204 tests across 74 files passed with two workers; typecheck,
  lint, production build and Compose passed. The first full run had two existing
  UI timeouts during concurrent heavy checks; the full rerun passed without
  changing tests or timeout budgets. Production export privacy passed eight
  export cases, six TFSA-only/savings cases, three fixed-expense cases and two
  historical-spending cases.
- Production Chromium compared every account tooltip, saved milestone and visible
  ledger cell in both bases, two selected allocation years and Explain values,
  conditional personal-saving columns, partial/stopped periods and zero assets.
  API/shared-presentation/MCP comparisons cover every returned cell, pagination,
  changed sources/selectors, safe aliases, limits and temporary FIRE/edit isolation.
  Retained [comparison data](../docs/screenshots/issue-126/comparison.json) names
  the implementation commit and build. Browser harness corrections preserved
  Recharts' sorted tooltip order and waited for visible pie labels. The zero-asset
  fixture clears both loan balance and its lump-sum schedule; normal validation
  rejected the inconsistent earlier fixture.
- Matched ordinary projection API responses are byte-identical to base
  `f214fff2b4228bcf606dc54a3e3dab644937aaf4` for the existing projection fixture
  and one- and 36-month simple-saving fixtures. Combined response payload:
  1,005,040 bytes, SHA-256
  `7130539a460b60c154c8eb1066e9a2b0c1d72d7aaa43ab0f547843bf291efd75`.
- The complete production MCP harness passed all nineteen tools, existing
  comparison/tax/RRIF/reserve/withdrawal regressions, authorization and sanitized
  deadline failures, including the new asset tool. Delivery is
  [draft PR #127](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/127).
  Current-head hosted CI/Docker results and independent review are tracked there.
  Hosted Docker passed on `f321e59`; local Docker was denied at the socket.
  No bypass or mandatory-check waiver was attempted. Independent exact-head
  review, owner merge/deployment and private financial acceptance remain separate.

## Saved annual cash-outflow chart and Explain evidence (#124)

- Started from clean merged main `68520a7be2a38898b87d1c3b84b3917358f417c7`
  on `openhands/issue-124`, with no competing open PR. Accepted issue SHA-256:
  `421946ef8cae94b531ddfd7f7822a8bc0d5052c734c23b882a70d01eb8f15d33`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 evidence plan, #122 prior art and #48 boundaries.
- Scope: existing outflow chart/Explain presentation, read-only MCP adapter and
  catalog, focused synthetic unit and production browser/API/MCP tests,
  architecture and this index. No formulas, schemas, configuration, chart design,
  dependencies, workflows, integrations, deployment, #48 acceptance or #90 changes.
  Required validation remains tests, typecheck, lint, build, Docker, Compose,
  production Chromium/API/MCP and export privacy.
- `saved_outflow_evidence` returns annual chart components, their displayed sum,
  period dates/status, principal/interest and withheld-contribution distinctions,
  or shared supporting Explain cells. Four-row pages bind source and selectors.
  Account/event/phase aliases replace private labels before projection; IDs stay
  internal. Scheduled bills retain both resolved dollar bases; phase evidence
  preserves baseline funding type and start-inclusive/end-exclusive boundaries.
  A shared cash-funded account table distinguishes those deposits from the
  existing all-deposit table. Existing registered-room, reserve, liability and
  tax evidence remain authoritative for their overlapping detailed bridges.
- Validation: all 1,199 tests across 73 files, typecheck, lint, production build,
  Compose and diff checks passed. Production Chromium outflow tooltip and every
  Explain cell matched ordinary API/MCP in both dollar bases. HTTP evidence covers
  recurring bills, one-time outflows, regular/lump-sum principal and interest,
  both tax modes, cash-funded and withheld deposits, partial/stopped periods,
  unavailable ranges, paging, changed selectors/sources, privacy and temporary
  browser isolation. All eighteen tool contracts and existing production
  regressions passed, including sanitized whole-request deadline failures with
  no partial evidence. Production export checks passed eight privacy cases,
  six savings cases, three fixed-expense and two historical-spending cases.
- Initial checks caught an outdated Explain-column assertion and synthetic
  fixtures that exhausted cash before a reported stopped period or left no cash
  for planned investing. Corrected the expectations/fixtures without changing
  application funding rules or weakening assertions or budgets.
- Restored generated next-env output; dependency/build artifacts are ignored.
  Exact tested head is recorded in the PR. Local Docker build was attempted and
  denied at its socket; no bypass or waiver. Hosted exact-head Docker and
  independent review remain required. Owner retains merge/deployment and #48
  private acceptance; automation owns labels and independent-review dispatch.

### PR #125 retained browser evidence

- Recovered clean `990495543abf79f6b59f4a4909bd5dc1210bd76a` and read the current
  review, discussion, inline comments and checks. Review `6207674558` found no
  demonstrated code defect; its outstanding finding was missing retained live
  evidence. There were no inline comments or failing checks. Hosted CI
  `47593672693` and Docker `47593672608` passed on that reviewed head. Shared
  policy remains at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`.
- Extended only the existing outflow test harness to retain opt-in production
  Chromium screenshots and observed browser/API/MCP data. No application,
  financial, privacy-boundary or workflow change. The capture waits for chart
  animation, scrolls to the total column and preserves the cash table's period
  column. Existing assertions and time budgets remain unchanged.
- Reproduce after `npm run build` with
  `OUTFLOW_EVIDENCE_DIR=docs/screenshots/issue-124 node --import tsx tests/mcp-http.ts`.
  The JSON records the source commit, build ID, Chromium version, viewport,
  rendered tooltip/cells, API expectations and paginated MCP rows. Synthetic
  `synthetic-private-*` labels deliberately exercise MCP redaction; they are
  artificial fixture labels, not personal data. No full configuration or
  credentials are retained.

| Live capture | Today's dollars | Nominal dollars |
|---|---|---|
| Outflow tooltip | [Capture](../docs/screenshots/issue-124/real-tooltip.png) | [Capture](../docs/screenshots/issue-124/nominal-tooltip.png) |
| Explain total column | [Capture](../docs/screenshots/issue-124/real-total.png) | [Capture](../docs/screenshots/issue-124/nominal-total.png) |
| Cash-funded account table | [Capture](../docs/screenshots/issue-124/real-cash-contributions.png) | [Capture](../docs/screenshots/issue-124/nominal-cash-contributions.png) |

[Observed browser/API/MCP comparisons](../docs/screenshots/issue-124/comparison.json)
retain every cell, including columns outside the horizontally scrolled captures.
Captures were generated at `46fb333893e0ce2f33d48033e6b49b6eaf25719e`;
application code is identical to reviewed `9904955`. The following commit only
retains these artifacts and this index. All six screenshots were visually checked.
The 2028 total is 134,134.34 in today's dollars and 138,624.84 nominal;
the JSON reconciles the tooltip, complete Explain cells and all 16 MCP view/basis
comparisons, with private synthetic labels absent from MCP rows.

Revision validation:

- `npm test`: all 1,199 tests in 73 files passed in isolation. An earlier run
  overlapping build/browser work timed out in one existing dashboard test;
  no assertions or test timeout were changed.
- Typecheck, lint, production build, Compose configuration and diff checks passed.
- Full production MCP/Chromium HTTP suite passed at `c8294ca`, including all
  eighteen tools and sanitized deadline failures. After the screenshot-only
  timing/scroll refinement, the capture run at `46fb333` passed outflow, funding
  and home/liability checks, then was terminated with exit 143 before the
  remaining regressions finished. It is not recorded as a second full-suite pass.
- Export HTTP passed eight privacy, six savings, three fixed-expense and two
  historical-spending cases.
- Local Docker build was denied socket access; no bypass or waiver. Original-head
  hosted Docker and CI passed; hosted checks and independent review must evaluate
  the revised head before merge. Automation retains review dispatch and labels.

## Saved annual cash funding chart and Explain evidence (#122)

- Started from clean merged main `f40e3b9192e975041d7183f1d88aea1ae7f3846f`
  on `openhands/issue-122`, with no competing open PR. Accepted issue SHA-256:
  `d0dfc24b0ae36d0a791d8815a5c8794bbf35421424d488125f02a90f51b66d36`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 evidence plan and the #92/#108/#114/#48 boundaries.
- Scope: shared funding Explain presentation, read-only MCP adapter/catalog,
  focused synthetic unit and production browser/API/MCP tests, architecture and
  this index. No formulas, chart redesign, schemas, private inputs, dependencies,
  workflows, integrations, deployment or #90 changes. Validation is the required
  full suite, typecheck, lint, build, Docker, Compose and production export/MCP.
- `saved_funding_evidence` returns the annual chart breakdown and shared Explain
  in both dollar bases, including other external inflows and gross/net totals.
  Four-row pages preserve dates and partial/stopped status; fingerprints bind
  saved inputs, source window and selectors. Employment aliases preserve distinct
  phases without private labels. External income, asset withdrawals and the
  chart tax line retain their existing distinct meanings.
- Validation: 1,195 tests across 72 files, typecheck, lint, production build,
  Compose and diff checks passed. Production Chromium funding tooltip and every
  Explain cell matched ordinary API/MCP in both bases. Flat and annual tax,
  dated receipts, benefits, employment transitions, funded withdrawals, partial
  and stopped periods, unavailable ranges, paging, changed selectors/sources,
  privacy and temporary browser isolation passed. All seventeen tool contracts
  and existing production regressions passed; deadline exhaustion returns a
  sanitized whole-request error without partial evidence. Production export
  checks passed eight privacy cases, six savings cases, three fixed-expense and
  two historical-spending cases.
- Initial checks caught a union-type test access, contribution phases extending
  beyond the shortened fixture, the expanded Explain/catalog expectations,
  invalid-argument HTTP rejection handling, and an unfunded first working month
  in the stopped fixture. Corrected tests without relaxing application validation,
  assertions or budgets. The final full suite and production HTTP run passed.
- Restored generated next-env output; dependency/build artifacts are ignored.
  Exact tested head is recorded in the PR. Local Docker build was attempted and
  denied at the socket; no bypass or waiver. Hosted exact-head Docker and
  independent review remain required. Owner retains merge, deployment and #48
  private acceptance; automation owns labels and review dispatch.

## Saved home equity and liability schedule evidence (#120)

- Started from clean merged main `de37a663010a6f145d63039958b5806bf12040c6`
  on `openhands/issue-120`, with no competing open PR. Accepted issue SHA-256:
  `a34a4d930706794061c62e66be40c23f755db88ee985d02af76f27e2031b97f3`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 evidence plan and merged mortgage/debt PRs #86/#88.
- Scope: shared liability Explain/term mappings, read-only MCP adapter/catalog,
  synthetic unit and production Chromium/API/MCP tests, architecture and this
  index. No formula, mortgage assumption, schema, property source, integration,
  chart design, risk, private finance, dependencies, workflows, deployment or #90
  changes. Validation commands remain the repository-required suite, typecheck,
  lint, build, Docker, Compose and production MCP/export checks.
- `saved_home_liability_evidence` returns annual home/debt balances and payment
  flows, the retirement snapshot, loan Explain/payoff rows or nominal dated
  terms. Four-row pages preserve basis, period boundaries, partial/stopped states
  and saved-input/source/selector identity. Neutral loan aliases remove labels
  and identifiers. Home equity stays excluded from funding; principal is not
  counted again as consumption. The full projection's existing reconciliation
  accompanies the selected evidence.
- Validation: 1,192 tests across 71 files passed on the isolated full rerun;
  typecheck, lint, production build, Compose and diff checks passed. Production
  Chromium/API/MCP verified the new chart tooltip, retirement figures, annual
  loan Explain and nominal terms in both bases, plus payoff, other debt,
  no residence/linked mortgage, partial/stopped periods, ranges, pagination,
  stale sources/selectors, privacy and temporary browser mortgage-edit isolation.
  All sixteen tool contracts and existing tax/RRIF/reserve/withdrawal/comparison
  production regressions passed, including sanitized deadline failure without
  partial evidence. Production export checks passed eight privacy cases, six
  savings cases, three fixed-expense and two historical-spending cases.
- Initial synthetic tests caught an invalid pre-retirement stopped case and a
  wrong status expectation. HTTP testing caught a config account-type mismatch,
  an empty employment phase, and browser interactions that assumed a period-label
  tooltip and slider rather than this chart's year label and number input. These
  fixtures/interactions were corrected without application changes or relaxed
  assertions/budgets. One existing dashboard test timed out during overlapping
  validation; the full isolated rerun passed without changing that test.
- Generated next-env output was restored; dependency/build artifacts are ignored.
  Exact tested head is recorded in the PR. Local Docker build was attempted and
  denied at the socket. No bypass or waiver;
  hosted exact-head Docker and independent review remain required. Owner retains
  merge, rollout and #48 private acceptance; automation owns labels/review dispatch.

## Saved reserve targets and surplus allocation evidence (#118)

- Started from clean merged main `e9fe1b3fb3ebbe85530d0621f8dac3f5b862cbc6`
  on `openhands/issue-118`, with no competing open PR. Accepted issue SHA-256:
  `5a9a83650697705690b4cc7e81f36f82a04d3b6e1ee6eabf7c1e10dd9ff9f1bc`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 evidence plan and the #92/#94/#110 prerequisite contracts.
- Scope: shared annual surplus Explain presentation, read-only MCP adapter/catalog,
  synthetic tests and production browser/API/MCP evidence, architecture and this
  index. No financial formulas, references, policy, private inputs, YAML schema,
  dependencies, workflows, deployment, integration or #90 changes.
- `saved_reserve_evidence` returns annual snapshots and flows, annual Explain
  cells, or safe account roles/allocations in either dollar basis. Four-row pages
  preserve period labels/dates/status and require saved-input/source/selector
  identity on continuation. Operating/reserve overlap is explicit; advanced
  simple-only evidence is null. Temporary browser changes remain separate.
- Validation: all 1,187 tests across 70 files, typecheck, lint, production build,
  Compose and diff checks passed. Production Chromium reserve tooltip and every
  annual Explain cell matched ordinary API/MCP in both dollar bases. HTTP cases
  cover overlapping/independent roles, underfunded targets, retained/swept cash,
  advanced unavailable fields, partial/stopped periods, annual ranges, paging,
  changed saved inputs/source/window/selectors and temporary browser isolation.
  Reserve deadline exhaustion returns a sanitized error without partial evidence.
  All fifteen tool contracts and existing tax/RRIF/withdrawal/comparison browser
  regressions passed. Production export checks passed eight privacy cases, six
  savings cases, three fixed-expense and two historical-spending cases.
- Initial tests caught an invalid advanced waterfall fixture and a shared budget
  counter in the test setup. Production checks caught a tooltip pointer measured
  during smooth scrolling and a simple residence role retained in the advanced
  fixture. Corrected these fixtures/interactions without changing application
  behavior, weakening assertions or extending budgets; the complete HTTP suite
  then passed. Scratch files and generated next-env changes were removed.
- Local Docker build was attempted and denied access to its socket. No bypass
  or waiver; hosted exact-head Docker/CI and independent review remain required.
  Owner retains merge, rollout and #48 private acceptance. Automation owns labels
  and independent-review dispatch.

## Saved RRIF conversion and minimum evidence (#116)

- Started from clean merged main `0db93267fda17dedff8ca28ef0c23007bf5e39bb`
  on `openhands/issue-116`, with no competing open PR. Accepted issue SHA-256:
  `08a44c60602a8c51722173621f6be2f24f59cffbd3f47262d1ce845729816cfb`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 evidence plan, #108/#114/#48 and merged #26's RRIF contract.
- Scope: shared RRIF Plan details/Explain mappings, read-only MCP adapter/catalog,
  focused synthetic fixtures, browser/API/MCP and privacy regressions, architecture
  and this index. No formulas, references, tax/funding logic, private inputs, YAML,
  dependencies, workflows, integrations, deployment or #90 changes.
- `saved_rrif_evidence` exposes latest summary, annual display amounts, nominal
  per-account lifecycle/minimum evidence and nominal Explain rows. Four-row pages
  preserve dates/statuses and saved input/source/selector identity. Numeric aliases
  omit account identifiers and labels. Compatibility retains displayed aggregates
  while explicitly marking statutory evidence unavailable. Browser overrides stay
  separate from saved reads.
- Validation: all 1,182 tests across 69 files, typecheck, lint, production build
  and Compose passed. Production Chromium/API/MCP matched RRIF Plan details in
  both display bases and every nominal Explain cell. Account evidence, pagination,
  changed saved inputs/selection, response/privacy bounds and temporary conversion
  overrides preserving saved MCP/YAML passed. A short saved case verifies ordinary
  partial satisfaction followed by December settlement, establishment and
  partial/stopped periods. The built MCP deadline test returns a sanitized failure
  without partial evidence. Existing tax, taxable, withdrawal and comparison
  browser regressions and all fourteen tool contracts remain covered.
- Production export checks passed eight privacy cases, six savings cases, three
  fixed-expense and two historical-spending cases. Initial checks caught a source
  assertion tied to the old inline mapping, a retirement slider that did not change
  this fixture's RRIF ledger, and incomplete synthetic configuration fields.
  Corrected the tests/fixtures without relaxing production validation or budgets.
- Local Docker build was attempted and denied access to its socket. No bypass or
  waiver; hosted exact-head Docker/CI and independent review remain required.
  Owner retains merge, rollout and #48 private acceptance; automation owns labels
  and review dispatch. Generated next-env output was restored and scratch files
  removed; dependency/build output is ignored.

## Saved annual tax calculation and funded-tax bridge (#114)

- Started from clean merged main `b16a87f3466100887e614eab6a9812c673ef9352`
  on `openhands/issue-114`, with no competing open PR. Accepted issue SHA-256:
  `836d17b9ccb5fad11f2a1397143bf6c894bc9aec5a7533b28df4bca36ff5ec16`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 plan, #108/#112/#48 and merged #25's annual tax contract.
- Scope: annual tax Explain and Plan details evidence selectors, bounded read-only
  MCP adapter/catalog, synthetic regression and production browser/API/MCP tests,
  architecture and this index. No tax formulas, reference policy, private inputs,
  export allowlist, saved YAML, dependencies, workflows or deployment changes.
- `saved_annual_tax_evidence` exposes summary, annual calculation/funding and Explain
  views in nominal tax-year CAD. Four-row pages preserve partial/stopped dates,
  opening context, reference and coverage provenance, provisional status and
  full/embedded/funded/recognized tax. Flat compatibility keeps its displayed
  estimate with progressive fields null; missing years have no rows. Fingerprints
  bind saved inputs, source window and selectors. Browser overrides remain separate.
- Focused tests cover API/Explain parity, opening and embedded employment income,
  taxable distributions, OAS, stopped periods, flat/missing evidence, continuation,
  privacy and sanitized budget exhaustion. Initial synthetic fixtures violated
  compatibility, cost-basis and surplus-destination validation; corrected those
  inputs without relaxing production validation or assertions.
- Validation: all 1,168 tests across 68 files, typecheck, lint, production build
  and Compose passed. Production Chromium/API/MCP matched every annual tax Explain
  and latest Plan details cell in both display bases, with opening/embedded income,
  distributions and OAS recovery. Pagination, changed selection/saved-input rejection,
  flat/missing years, response/privacy bounds and temporary tax overrides preserving
  saved MCP/YAML passed. All thirteen MCP tools and existing withdrawal/comparison
  browser regressions passed. Production export checks passed eight privacy cases,
  six savings cases, three fixed-expense and two historical-spending cases.
- Local Docker build was attempted and denied access to its socket.
  No bypass or waiver; hosted exact-head Docker/CI and independent review remain
  required. Owner retains merge, rollout and #48 private acceptance. Automation
  owns review dispatch and labels. Generated next-env output was restored;
  dependencies and build output remain ignored.

## Saved taxable account values and tax-cost evidence (#112)

- Started from clean merged main `9efd895d76aafa96b2f150e1f967abc6759be44e`
  on `openhands/issue-112`, with no competing open PR. Accepted issue SHA-256:
  `3a53e04753379c5df034395efdabd434c573a7ef9b05a8ba343a404d43beb5a5`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82/P1 plan, #106/#108/#48 and merged #27's tax model contract.
- Scope: shared taxable Plan details/Explain mapping, typed read-only MCP adapter
  and catalog, focused synthetic fixtures/browser/API/MCP regressions, architecture
  and this index. No tax calculations, private configuration, exported allowlists,
  dependencies, workflow permissions, integrations, deployment or #90 changes.
- `saved_taxable_evidence` supplies latest summary, annual totals, account rows,
  native nominal Explain rows and taxable assumptions. Eight-row pages carry
  dates, period status, dollar basis and a saved-input/source/selection fingerprint.
  Numeric aliases remain stable within that saved selection. Opening ACB and
  annual fractional yields retain their units. Compatibility and missing evidence
  stay explicit; temporary browser changes leave saved reads unchanged.
- Validation: all 1,158 tests across 67 files passed, including budget exhaustion
  without partial evidence. Typecheck, lint, production build and Compose passed.
  Production Chromium/API/MCP matched taxable summary/account cells in both bases,
  native nominal Explain rows and opening ACB/yield disclosures. Pagination,
  stale-plan rejection, privacy and a temporary override changing browser results
  without changing saved MCP/YAML passed. All twelve MCP tools and existing
  withdrawal/scenario-comparison browser regressions passed. Production export
  checks passed eight privacy cases, six savings cases, three fixed-expense and
  two historical-spending cases.
- Initial tests caught a loss fixture that sold too late and a production fixture
  missing its personal-taxable role. Corrected synthetic inputs without weakening
  assertions. A production run passed taxable checks then timed out in a later
  existing withdrawal browser case while a rebuild overlapped its server. The
  complete rerun against finished assets passed without an overlapping build.
- Local Docker build was attempted and denied access to `/var/run/docker.sock`.
  Compose validation passed. No bypass or waiver; hosted exact-head Docker/CI and
  independent review remain required. Owner controls merge, rollout and #48
  private acceptance. Automation owns labels and review dispatch. Generated
  next-env output was restored; dependencies and build output remain ignored.

## Balanced savings reconciliation (#110)

- Started from clean merged main `8e08aa64306bc2d36d5bae8c3640d2f2d198a578`
  on `openhands/issue-110`, with no open competing PR. Accepted issue SHA-256:
  `87a44c4c01b4bf679db12fb4bcc7f4bcdab09a94687a10958c833579d7b61714`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, relevant roadmap,
  index, architecture, #82/#97/#98/#48 and projection history.
- Scope: savings reconciliation validation in the existing engine, synthetic
  fixture/API/browser/HTTP regressions, architecture and this index. No financial
  formulas, cash routing, tolerance, public schemas, private data, configuration,
  dependencies, workflow permissions, deployment or #90 changes.
- Reproduced the ordinary endpoint's 400: “Simple savings policy failed to
  reconcile for 2026 real.” Annual validation now reads raw nominal/real
  accumulators; retirement validation reads the final working month's raw flows.
  Monthly checks and `round(abs(difference)) > 0.01` remain unchanged. The same
  endpoint now returns 200; removing the bill also succeeds.
- Six focused regressions cover both dollar bases, partial start/end periods,
  final-working-month snapshots, nonzero personal/workplace/reserve/sweep flows,
  fixed nominal bills and a second set of synthetic inputs. Independent five-cent
  cash, deposit and target mismatches still throw. The original rounded annual
  view still fails the validator, proving the test reaches the defect.
- An isolated diagnostic compared complete results against the base engine with
  only its savings assertions disabled: identical outputs for 7/12/17 months.
  Removed diagnostic files afterward. No financial calculation or output changed.
- Validation: all 1,146 tests across 66 files, typecheck, lint, production build
  and Compose config passed. Production HTTP passed three balanced fixed-bill/
  TFSA-only cases, three existing TFSA-only cases, eight export/privacy checks,
  three fixed-expense and two historical-spending cases. Production Chromium
  rendered the new balanced-plan ledger and existing partial/limited/unfunded
  TFSA cases with API parity; inspected the synthetic ledger capture. Production
  MCP passed all eleven tools, authorization, pagination, privacy, saved isolation
  and browser/API/MCP comparison/withdrawal parity in both dollar bases.
- Local Docker build was attempted and denied access to `/var/run/docker.sock`.
  No workaround or waiver. Hosted exact-head Docker/CI and independent review
  remain required. Owner rollout and #48 private replay/financial acceptance are
  separate pending steps. Only synthetic inputs were used.

## Saved withdrawal comparison and cash evidence (#108)

- Started from clean main `1ba54fa2079ddcbebaa24862ab1cc5f2b590c4d7` on
  `openhands/issue-108` in a separate checkout, with no open competing PR.
  Accepted issue SHA-256:
  `684f477a4c536208eee1466ea4f8fcde713b3cc590a1667646b6f1cf953db667`.
  Read shared AGENTS/workflow/authority/engineering/OpenHands at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture and relevant #82, #36, #106 and #48 context.
- Scope: shared withdrawal table presentation, typed read-only MCP adapter/catalog,
  existing simulation budget hook, focused synthetic tests, architecture and index.
  No financial formulas, saved YAML, private data, dependencies, workflows,
  external integration, deployment or #90 changes.
- The dashboard and `saved_withdrawal_evidence` share comparison and annual rows.
  Comparison remains today's CAD; annual rows preserve selected basis, reported
  dates/months, tax funding, cash sources and subset distinctions. Empty tables,
  missing rows and null terminal outcomes retain their meanings. Twelve-row pages
  and saved-input/source fingerprints support bounded, checked continuation.
- Both terminal-liquidation simulations now use the existing budget callback;
  exhaustion produces a sanitized whole-request error without partial evidence.
- Validation: all 1,140 tests across 65 files passed on the isolated full rerun.
  Typecheck, lint, production build and Compose config passed. Production
  Chromium/API/MCP matched every displayed comparison and annual cash cell for
  static/planned strategies in both bases, including partial years, nonzero
  tax/OAS/RRIF and shortfall. Pagination, stale-plan rejection and temporary
  browser edits preserved saved MCP results and YAML. All eleven MCP tools retain
  authorization, response-size and privacy checks; export HTTP passed eight
  privacy checks plus three TFSA, three fixed-expense and two historical cases.
- Initial tests caught inconsistent synthetic opening ACB/tax dates and missing
  investment opening-income zeros; corrected the fixtures. The stopped-result
  case now uses a retired plan rather than failing before retirement. Concurrent
  validation caused two timeouts; shortened only the new budget fixture's horizon
  and reran the full suite without competing jobs. Assertions and limits remain.
- Local Docker build was attempted and denied access to `/var/run/docker.sock`.
  No bypass or waiver. Hosted exact-head CI/Docker and independent review remain
  required. Owner retains merge, rollout and #48 private financial acceptance;
  automation owns labels. Generated next-env output is restored; dependencies
  and build output remain ignored.

## Shared selected career comparison (#106)

- Repository: `danielnguyen/lunchmoney-retirement-planner`; branch
  `openhands/issue-106`; clean main base
  `cb5cf4866ae1ba9a8d46b2a9c5625bc0262e8bab`. Accepted issue SHA-256:
  `aaa9c35a94bb9fdaf1c1e47a543f2e2b1bf98222996e0e46394650e94b9b2276`.
  Shared policy read at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, plus target
  AGENTS, roadmap/index, architecture, #82 and merged #104. No competing open PR.
- Scope: existing dashboard/comparison selection, resolved projection policy and
  career/FIRE composition, typed export allowlist, synthetic tests and these docs.
  Reuses existing calculators. No financial formulas, saved YAML fields/writes,
  MCP schemas, dependencies, workflows, private data, integration or deployment.
- Career comparisons now drive the shared temporary plan. Name and source appear
  across pages; alternatives retain the unselected base. Unavailable/stale rows
  cannot apply. Reset, controls and refresh clear selection. Existing Career
  Independence selection retains its source and ordinary-ledger verification.
- Validation: all 1,127 tests across 64 files passed. The final focused comparison,
  active-plan monthly-flow parity and config-dashboard suite passed 17 tests.
  Typecheck, lint, production build and Compose passed. Production export HTTP
  passed eight privacy checks, three TFSA-only cases, three fixed-expense cases
  and two historical-spending API/Explain cases.
- Production Chromium/API/MCP checks cover saved and browser-edited career
  selection, an explicit zero-income gap, partial periods, normal ledger values,
  independent A/B selection, downstream analysis inputs, unavailable and stale
  rows, reset/refresh, existing Career Independence selection, share-safe export
  scope and unchanged saved YAML/MCP evidence. All ten MCP tools retain their
  authorization, pagination, response-budget and privacy checks.
- Initial validation exposed no-op materialization compatibility and late-response
  handling; corrected both without weakening assertions. An early HTTP attempt
  preceded build completion; rerunning after build resolved startup. Chromium's
  temporary-profile cleanup raced a child exit; bounded filesystem cleanup retries
  preserve the test outcome. The legacy browser fixture initially exhausted RRSP
  room for mandatory workplace deposits before its job change; increased only the
  synthetic opening room to exercise the successful sharing path, retaining the
  separate shortfall/unavailable cases. No calculation budget or assertion was
  relaxed.
- Local Docker build was attempted and denied at the socket. No access workaround
  or waiver. Hosted exact-head CI/Docker and automation-owned independent review
  remain required. Owner retains merge, rollout and private acceptance (#48).
  Generated next-env output is restored; dependency/build output remains ignored.

## Saved scenario comparison evidence (#104)

- Verified the accepted issue body hash and shared policy at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS, roadmap/index,
  architecture, #82 and the linked P1 plan. No competing open PR. Started from
  clean main `3fb1f80b58ef3e2f772b972721e20242a4f7413b` on
  `openhands/issue-104` in a checkout separate from the automation bundle.
- Scope: existing comparison calculation budget hook, MCP scalar adapter/catalog,
  synthetic unit/API/browser/HTTP acceptance, architecture and this index.
  No financial formulas, private configuration, exports, existing tool contracts,
  dependencies, workflows, credentials, integration, deployment or merge changes.
- `saved_scenario_comparison` reads saved definitions with one refreshed baseline
  through `calculateComparison`. Four scorecard scenarios or twelve selected
  cash-flow/trajectory rows per page retain statuses, nulls, real-dollar values,
  working/full horizons and partial-month counts. Numbered aliases and a digest of
  resolved inputs, definitions/order and source window support safe continuation;
  a supplied stale digest is rejected. No domain labels, definitions, employment
  details or arbitrary warnings/errors cross the allowlist.
- At most twenty saved definitions use the shared calculation budget. Missing
  comparisons are explicitly empty; invalid selectors and oversized sets fail
  safely. Browser edits remain separate and never change the saved MCP inputs.
- Validation: all 1,120 tests across 63 files passed; typecheck, lint, production
  build and Compose config passed. Production HTTP/Chromium verified six saved
  scenarios in both allocation horizons, calculated/infeasible/unavailable states,
  all rendered scorecard/ledger/trajectory cells, partial periods, trajectory
  endpoints, deterministic pages, stale-definition/baseline rejection and temporary
  browser edits without saved-file or MCP-result changes. All ten MCP tools passed
  authorization, response-budget and privacy checks. Eight production HTTP export
  checks plus TFSA, fixed-expense and historical-spending API regressions passed.
- Initial acceptance failures identified an unfunded-liability fixture instead of
  the intended spending shortfall, invalid excluded-account fixture syntax,
  Chromium directory setup, selector escaping and a wait that matched Recharts'
  empty accessibility statuses. Corrected the synthetic harness without changing
  financial behavior, safeguards or time limits; the complete rerun passed.
- Restored generated next-env output; build and dependency output remain ignored.
  Local Docker build was attempted and denied access to `/var/run/docker.sock`;
  no bypass or waiver. Hosted exact-head Docker/CI and independent review remain
  required before readiness.
  Automation owns review requests and labels; owner retains merge/deployment and
  private financial acceptance.

### PR #105 review corrections

- Recovered the clean requested head `73e2eb324407080ba70b4c4006aa31f9f3da7018`
  on `openhands/issue-104`. Read current review, both inline findings, discussion
  and checks directly from GitHub. Hosted CI and Docker passed on that head;
  no failing hosted check required diagnosis. Shared policy remains at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; #105 is the only open PR.
- Reproduced the budget findings with failing deterministic HTTP-handler tests:
  expiry after a successful trajectory page returned a false empty continuation,
  and expiry at Coast verification turned a passing result into infeasibility.
  Budget callback failures now escape both comparison catches and reach the
  existing sanitized MCP request-error boundary without returning any page.
  Genuine scenario failures and all existing execution limits remain unchanged.
- Moved standalone static staging before server launch in the production MCP
  harness. Removed staging from the later browser helper so a warm rerun cannot
  mask missing startup assets. Scope is the existing comparison execution hook,
  affected synthetic tests/harness and architecture/index; no financial formulas,
  private configuration, workflow, dependency or deployment changes.
- Validation: 118 focused tests and the full 1,122-test suite (63 files) passed.
  Typecheck, lint, a clean production build and Compose validation passed. Confirmed
  standalone static assets were absent before the first MCP harness invocation;
  that first invocation passed all ten tools and production Chromium/API/MCP
  comparison parity, pagination, privacy and temporary-edit isolation. Eight HTTP
  export checks plus TFSA, fixed-expense and historical-spending regressions passed.
- Local Docker build remains denied at the socket; no privilege bypass or waiver.
  Restored generated next-env output. Revised-head hosted checks and independent
  re-review remain separate from these implementer corrections.

## Saved spending audit evidence (#102)

- Verified the accepted issue hash, shared policy at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target instructions, roadmap,
  #82 sequencing and existing Explain/MCP audit implementation. No open PRs;
  started from clean main `f8ff618241e97be415b015ad165d688c75693361` on
  `openhands/issue-102`, separate from the automation bundle.
- Scope: shared spending Explain builder, existing reconciliation topic/schema,
  fingerprint, synthetic baseline/browser/MCP regressions, architecture and index.
  No financial math, private data/configuration, dependencies, workflow, export
  redesign, temporary-scenario access, integration, deployment or merge changes.
- Both spending Explain selections and `spending_history` reuse signed audit
  totals, counts, source treatment and monthly averages. Generic group aliases
  preserve the privacy boundary; observed nominal CAD and the full historical
  window remain explicit in both modes. Existing bounded pagination is retained.
- Validation: 1,115 tests across 62 files passed; the final strengthened fingerprint
  regressions passed all 72 focused baseline/reconciliation tests. Typecheck, lint,
  production build and Compose passed. Production Chromium checked both spending
  Explain selections in both modes on the same saved baseline as production MCP
  HTTP; all nine MCP tools and privacy/authentication checks passed. Eight HTTP
  export/privacy checks and existing TFSA/expense/historical API cases passed.
- Synthetic HTTP evidence: essential signed total 140.02 and discretionary 25.01,
  with included/historical-only accounts, debit/refund rows, an excluded category,
  transfer and matched mortgage repayment. Unit tests cover multi-page traversal,
  rounding, stable repeats, changed window/classification/treatment/count evidence,
  and hostile text/ID filtering. No financial formulas changed.
- Local Docker build was attempted and denied socket access. Hosted Docker/CI
  remain required on the published head, without a waiver or privilege bypass.
  Private acceptance and independent exact-head review remain separate gates;
  automation owns review requests and labels. No merge or deployment performed.

## TFSA-only personal saving (#97)

- Verified the accepted issue body hash, shared rules at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target rules, roadmap/index,
  architecture, #82 sequence and merged dependency #100/#96. Started from clean
  main `2da3c4f14b4c720a7530675412f1b1b803dca858` with no competing PR,
  on `openhands/issue-97` in a separate checkout from the automation bundle.
- Scope: personal-saving phase configuration/compiler, allocation, shared
  ledger/Explain/MCP evidence and share-safe export, synthetic tests and current
  planning docs. No private inputs, external integration, new tax rules,
  dependencies, workflows, deployment or configuration activation.
- Optional `contributionRule: tfsa_only` limits the selected personal phase to
  TFSA room and available cash. Its cash-backed excess stays in operating cash
  before reserve and automatic sweep allocation; independent dollars retain their
  existing routes. Omission/`waterfall` preserves prior behavior. Later available
  room resumes saving. The additive retained-cash ledger field distinguishes
  cash retained from the unfunded portion of unallocated saving.
- Synthetic API-to-Explain tests cover full/partial/zero room, insufficient/zero
  cash, January room and withdrawal restoration, phase boundaries, both cash
  policies, independent workplace/reserve/sweep allocation, indexing and both
  dollar bases. Account movements, cash and room reconcile to cents. Schema
  rejection, old YAML, compiled provenance and export aliases are covered.
  Schema 13.0 and existing CSV columns remain unchanged; JSON adds the enum and
  numeric evidence. Private opt-in requires a separate saved-config change.
- Validation: full suite passed 1,106 tests across 61 files (85.04 seconds).
  The final focused suite has 13 cases, including stricter invalid-value checks
  and both-basis reconciliation added after that full run. Typecheck, lint and
  rebuilt production output passed. Production HTTP passed three new TFSA-only
  projection/Explain cases plus eight export checks and the existing scheduled
  expense/historical-spending cases. Production MCP passed all nine tools,
  authorization, evidence pagination/parity and privacy. Compose config passed.
- Local Docker build was attempted and denied access to its socket. No bypass or
  waiver; hosted Docker/CI on the published head and independent review remain
  required. Initial test fixture/assertion errors were corrected without changing
  financial checks or time budgets. Generated next-env output is restored and
  build/dependency artifacts are ignored. Owner retains merge/deployment control;
  automation owns review requests and workflow labels.

### PR #101 normal-ledger review correction

- Recovered clean `openhands/issue-97` at requested head
  `884bcd96a9f73b18939a079082dba9153572a62a`. Read #97, current PR discussion,
  independent review and inline comments (none). Shared-policy revision remains
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`. Both hosted validate and Docker
  passed on that original head; there were no failing-check logs to diagnose.
- The coordinator and independent reviewer identified the same P1: ordinary
  ledger rendering omitted the existing planned/deposited/retained personal
  values. Added those three columns only when a TFSA-only phase is configured,
  using resolved annual rows and cent precision. A short explanation distinguishes
  actual retained cash from unfunded saving and identifies personal deposits as
  a subset of actual contributions. Default columns and CSV schema are unchanged.
- Five rendered-dashboard tests use the projection API for partial room,
  insufficient cash with/without retained cash, zero cash and default layout.
  Production Chromium verifies four corresponding journeys against real HTTP
  results, including horizontal access to all three columns. Synthetic captures
  were inspected; partial-room output is 1,000 planned / 400.25 invested / 599.75
  retained, and limited cash is 1,000 / 100.25 / 99.75. No private inputs used.
- Validation: all 1,112 tests across 62 files passed (88.60 seconds), typecheck,
  lint, production build, Compose config and production HTTP export/TFSA/expense/
  historical-spending checks passed. Local Docker build was attempted and denied
  socket access; hosted Docker and CI must pass again on the revised head.
  Independent exact-head review remains separate. No financial engine, export
  serializer, dependency, workflow, label, merge or deployment changes.

## Historical spending from excluded account balances (#96)

- Verified the issue body hash against the accepted brief; clean main
  `f2e38f6f617b8ae3c633a8cdff6c34c32ea61b11`, merged #99 and no competing PR.
  Work is isolated on `openhands/issue-96`. Read shared AGENTS, authority,
  workflow, engineering and OpenHands integration at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target rules, roadmap/index,
  architecture, #82 dependency status and affected baseline/config/audit code.
- Scope: optional account-mapping boolean, existing expense derivation and
  audit presentation, synthetic fixtures/tests, production HTTP harness and
  current documentation. No private inputs, deployment, dependencies, workflow,
  new financial assumptions or separate MCP capability.
- `includeHistoricalSpending: true` admits only essential/discretionary historical
  transactions from an excluded source. Balances, income, saving, debt payments
  and recurring estimates remain excluded. Existing window requests, signed
  amounts, category exclusions and deduplication apply. Explain identifies the
  source treatment; local provenance records the explicit opt-in and window date.
  Omitted/false mappings and included-account behavior remain compatible.
- Synthetic saved-YAML/baseline/projection API and Explain checks reconcile the
  same fixture before/after opt-in: monthly essential/discretionary 20/0 becomes
  100/40, with identical opening assets and liabilities. Canonical/legacy numeric
  mapping, separate manual/Plaid sources, dated window boundaries, repayments,
  refunds, unmapped categories, negative-total rejection and privacy are covered.
  See [architecture](../docs/architecture.md#historical-spending-from-excluded-accounts-96).
- Validation: all 1,094 tests across 60 files passed (70.82 seconds), plus
  typecheck, lint, production build and Compose config. Production HTTP passed
  eight export checks, three existing scheduled-expense cases and two new
  historical-spending projection/API-to-Explain cases. Production MCP passed
  all nine tools, authorization, pagination, parity and privacy checks.
- Initial synthetic fixture validation exposed incompatible debt-payment handling;
  the fixture now uses the supported category route. Initial test-only typecheck
  errors were corrected. No validation, financial rule or time limit was weakened.
  Generated next-env output was restored; dependency/build outputs are ignored.
- Local Docker build was attempted and denied at its socket; no bypass or waiver.
  Hosted Docker/CI and independent exact-head review remain automation-owned
  publication gates. Owner controls merge, deployment and private activation.

## Fixed recurring expenses (#98)

- Live issue hash matched the accepted brief; #95 merged and no competing PR
  was open. Read shared AGENTS/workflow/authority/engineering/OpenHands rules at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, planner rules, roadmap/index,
  architecture, linked #82 findings and existing event calculation/export code.
- Scope: existing future-event configuration and resolved types, monthly dated
  outflow calculation, shared Explain and chart caption, export allowlists,
  synthetic tests and existing documentation. No private inputs, imports, debt
  formulas, contribution policy, dependencies or deployment changes.
- One fixed nominal rule supports inclusive first/end dates with monthly or
  14-day cadence. Projection output supplies per-due-date nominal/today-dollar
  evidence. Existing today-dollar events, schema 13.0 and CSV columns remain.
- Validation: full suite passed 1,088 tests in 59 files (82.59 seconds).
  The final schedule/export/FIRE regression run passed 86 tests. Typecheck, lint,
  production build and Compose passed. Production HTTP passed eight export
  privacy checks and three forecast-start cases through the normal projection
  endpoint and shared Explain builder. Local Docker build was attempted and
  denied at the socket; no bypass or waiver. Hosted Docker remains pending.
- Initial focused failures were fixture setup issues (shortened employment
  horizon and stale export account references) and an expected config rejection
  occurring earlier than the new validator. Corrected fixtures and asserted the
  actual rejection without weakening checks. Existing export/FIRE tests received
  type-only narrowing for the new event union; their behavior is unchanged.
- Boundary semantics and synthetic configuration are documented in
  [architecture](../docs/architecture.md#fixed-nominal-expense-schedules-98).
- Owner controls merge/deployment; automation owns exact-head hosted checks and
  independent review. Existing private acceptance and external-account holds remain.

## Registered room and routing over read-only MCP (#94)

- Intake issue SHA-256 matched `a9b9ca3e4c3a0a8cd3488c4ecfa35f669f38f0db3ca25eb5264e6e00f47a930c`.
  Clean main `9e4bc5b5c6c7bb3f090ce0fec8401f226f6b3750`, no competing PR;
  isolated checkout on `openhands/issue-94`. Shared AGENTS/workflow/authority/
  engineering/OpenHands rules read at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`;
  target rules, roadmap/index, architecture, linked #82 findings and merged #93
  reviewed. Existing property/external-account holds remain unchanged.
- Scope: shared registered-room Explain builder, existing bounded reconciliation
  query and account bridge, synthetic tests/harnesses, architecture and index.
  Added `registered_room` topic, safe as-of/period evidence, nominal regulatory
  room and selected-basis contributions. Account routing joins reuse the existing
  account bridge with planned/unallocated amounts and reconciliation differences.
  Fixed the stale blanket RRIF-minimum caveat. No formulas, policy, dependencies,
  private inputs, configuration, workflow, deployment or merge changes.
- Validation: full suite passed 1,070 tests in 58 files (67.13 seconds); a later
  pagination regression passed with all 12 focused reconciliation tests.
  Typecheck, lint and production build passed. Production MCP HTTP checked both
  bases, shared room rows, continuation, changed-source fingerprints, bounds,
  authorization and privacy. Production Chromium checked the rendered room
  tables in both bases across a partial first year, alongside existing income,
  funding/account and ledger assertions. All eight export HTTP privacy checks
  passed. Fixtures also cover next-January TFSA restoration, RRSP cap/reductions,
  unallocated contributions, unavailable/zero room and cent-reconciled routing.
- Initial synthetic failures were fixture/harness errors: an invalid opening
  date, simple waterfall left in an advanced scenario, and an invalid-range
  expectation that needed to assert HTTP rejection. Corrected without changing
  validation or financial behavior. Local Docker build was denied at the socket;
  Compose passed. No access workaround attempted.
- Dependency/rollout compatibility and query joins are documented in
  [architecture](../docs/architecture.md#registered-room-and-routing-evidence-94).
  Existing nine tools remain; connected clients refresh discovery after rollout.
  Automation owns hosted exact-head CI/Docker and separate independent review.
  Owner controls readiness, merge, deployment and private #82/#48 acceptance.

## Income and surplus reconciliation evidence (#92)

- Intake: issue SHA-256 matched
  `ffe6680fc6d87bbc79055625ef581ffbb27b339af21de3853fcd1f4db2b627aa`;
  clean main `d3f42aba84eb7cc0acbfb7f471af5cae7da76ff6`, no competing PR.
  Dedicated checkout and `openhands/issue-92`; automation bundle untouched.
  Read current shared AGENTS/workflow/authority/engineering/OpenHands integration
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target AGENTS/roadmap/index,
  architecture, linked #82 findings, merged #91 disposition and affected source/tests.
- Scope: existing baseline audit, shared Explain evidence and read-only MCP;
  additive account movement tracking at existing resolved balance updates,
  focused synthetic tests, production harnesses and existing docs/index. Tracking
  adds no financial formula or policy. No private inputs, dependency/workflow,
  deployment, merge, unrelated P1 work or configuration changes.
- Income evidence preserves signed monthly history and baseline annualization;
  recurrence/taxability remain unknown. Annual funding separates simple-policy
  deposits, reserve redirection, sweeps and retention. Account balances trace
  deposits/withdrawals/returns, real revaluation and explicit cent rounding.
  Missing evidence is distinct from zero. Surplus funded reuses the dashboard
  and CSV series definition. Shared safe tables provide Explain/MCP parity.
- Retrieval and private corroboration limits are documented in
  [architecture](../docs/architecture.md#saved-baseline-income-and-funding-evidence-92).
  MCP pages are bounded and have a source/input fingerprint; changed fingerprints
  require restarting pagination. Client discovery refresh follows deployment.
- Validation: all 1,063 tests across 58 files passed (71.76 seconds); typecheck,
  lint and production build passed. Production browser/API/MCP validation passed
  with 1,222 keyboard downloads across funded, edited-comparison,
  taxable and shortfall fixtures, at 1440px and 390px. After normalizing negative zero, 109 focused
  tests passed again. Production Chromium checked rendered income/path/funding/
  account tables and the unchanged ledger; real HTTP MCP exercised all nine tools,
  both bases, source reads, pagination/parity, authorization and privacy. All eight
  production HTTP export checks passed. Initial assertions exposed independent
  component rounding and JSON negative-zero representation; explicit rounding
  evidence and normalized zero correct those presentation differences without
  changing financial values. One export harness startup overlapped a rebuild;
  rerunning against the completed build passed.
  Local Docker build was denied at its socket; Compose passed. Hosted exact-head
  Docker/CI and independent review remain automation-owned publication checks.
  Owner controls readiness, merge, deployment and private #82/#48 acceptance.

### PR #93 review corrections

- Recovered clean requested head `eed294565177620bb17b46eabf55c985fcb16521`
  on `openhands/issue-92`. Read current review, both inline threads, owner range
  correction, discussion and checks. Exact-head hosted CI and Docker passed;
  no failed hosted check required a fix. Shared policy remains at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; #93 is the only open PR.
- Reproduced fractional converted-group loss, unchanged provenance fingerprint
  and out-of-range projected events with failing synthetic regressions. Preserve
  unrounded aggregates until presentation and report group/month display rounding
  adjustments. Hash the shared safe income-path rows, including source/effective
  date, and filter numeric event calendar years. Undated phases and the original
  full-window summary remain visible. No projection formula, policy or access change.
- New regression oracles cover six fractional groups, a two-month rounding
  remainder, identical numeric inputs with different source provenance, a changed
  effective date, and a 2027-only event query containing 2027/2028 source events.
  The production MCP harness exercises source-only configuration changes and an
  explicit event-year expectation, beyond shared-builder parity.
- Validation: 135 focused tests and then all 1,066 tests across 58 files passed
  (full suite 61.83 seconds), along with typecheck, lint and production build.
  Real HTTP MCP passed including explicit event-range and source-only fingerprint
  probes; all eight export HTTP checks and production Chromium Explain tables
  passed. An earlier full-suite run overlapping the build hit two existing
  five-second dashboard timeouts; the uncontended rerun passed without changing
  assertions or timeouts. Local Docker remains denied at its socket; Compose
  passed. New-head hosted
  checks and independent review remain with automation; owner controls deployment
  and private acceptance.

## Canadian calculation benchmark and dashboard/MCP parity (#89)

- Intake: verified issue SHA-256 `5163dc6fd4cb50567f1bf22cf6dc8942dbdbd4c9ef18d62bafe48b975bd02a89`,
  no competing open PR, clean main `d7c895a8c6d62e28630195ace17c11c0503caad3`.
  Work is isolated on `openhands/issue-89` in a new repository checkout.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target AGENTS, relevant roadmap,
  report model, architecture/index, #89/comments, #82, #48, #83, #85, #87 and
  #88 merge/review/check evidence; affected tax, benefits, RRIF, projection,
  room, MCP, export and production harness source/tests.
- Scope: two synthetic fixtures, focused independent arithmetic tests, existing
  browser and MCP HTTP harnesses, public-safe captures and existing docs/index.
  No production logic, private input, policy, dependency, workflow, credential,
  deployment or merge changes. #88 is merged with final-head approval and CI/Docker;
  its paid-off mortgage correction is retained.
- [Benchmark evidence](../docs/architecture.md#canadian-calculation-benchmark-and-dashboardmcp-parity-89)
  records primary references, retrieved PDF hashes, executable Decimal arithmetic,
  expected/actual values and zero cent-rounded deltas. Reuses #83 routing, #85
  renewal, #87 debt and existing registered-room cases. No calculation defect
  demonstrated. Initial fixture mistakes (unsupported opening RRIF conversion
  context and nonexistent period month-count field) were corrected without
  changing production rules. Browser input identity initially compared an
  undefined optional property with omitted JSON; the fixture now omits it.
- Production browser/API and live MCP agree for identical resolved annual-tax
  inputs, all ten series measures in both bases, summary and goal-FIRE outcomes.
  Preferred age 62 is policy-blocked by required saving in 2028 despite positive
  terminal assets; Full FIRE at 38 fails the reserve, 39 passes on a 12-month grid.
  Zero transaction-derived lifestyle spending and all evidence gaps are explicit.
  Three retained ledger captures were visually inspected; they are synthetic.
- Local validation: full suite passed 1,054 tests across 57 files; typecheck,
  lint, production build, Compose, production Chromium/MCP and eight HTTP
  export/privacy checks passed. The final full run took 89.40 seconds. Legacy
  MCP mode and existing mortgage/revolving production browser modes also passed. Docker build was attempted and denied at the
  local socket; no bypass. Exact-head hosted Docker/CI and independent approval
  remain publication gates, owned by the existing automation.
- Hosted CI and Docker passed implementation head `c10ea413`; Docker also passed
  the OAS documentation clarification at `9e6bfd98`. CI at that clarification
  timed out in the unchanged dirty-draft dashboard test, including one retry.
  Scoped that test's queries to the existing header/drawer, following the same
  file's validation-failure case. Assertions, interactions and the 10-second
  timeout are unchanged; the focused eight-test suite and all 1,054 tests
  passed locally (66.43 seconds), as did typecheck and lint.
- Owner controls readiness, merge and deployment. #48 acceptance and private
  income/debt reconciliation remain open. This audit certifies neither personal
  benefit entitlement nor a retirement date, and makes no probability claim.

## Revolving balance and payment audit (#87)

- Started from clean main `4494bd4dff0e3ab064dcc658791e5dd193b2a37e` on
  `openhands/issue-87`; no open PR competed at intake. Issue SHA-256 matched
  `6cfa0f39af381b085a57499651f952b990325c55788138fad2ca6bbb1293b149`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands guides
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target AGENTS, relevant
  roadmap/index/architecture, #87/comments, #82 current debt/private acceptance
  handoff, #86 merge/check/review disposition, baseline/reader/config/projection,
  warning/export seams and associated tests. Read the v2 balance-sign reference,
  installed SDK types and MVP/debt history (`f67b4a7`, `d8f7dc4`).
- #86 merged at the intake main after CI/Docker and independent approval of
  `b5c2eafb5428accc6819cbefc3c80b4e3ce0b8c8`. Deployment and private-term
  verification remain separate. #87 permits this independent synthetic audit;
  private income reconciliation and #48 owner acceptance remain unresolved.
- Scope: source-aware liability sign normalization, local signed provenance,
  immediately affected warning/export allowlists, focused baseline tests,
  existing production browser harness and docs/evidence. No new debt product,
  credit capacity, account matching heuristic, private configuration, dependency,
  workflow, credential, merge or deployment changes.
- Reproduced manual and synced -120 credit balances as erroneous 120 debt before
  the correction. After: zero debt, explicit omitted-credit warning, original
  signed evidence retained locally. Positive mortgage principal and negative
  cash/depository overdrafts remain supported. Unsupported negative source types
  block. Zero-balance revolving facilities and paid-off primary mortgages resolve
  to zero treatment; unconsumable lump sums block. A paid-off primary mortgage
  stays linked to its residence without future payments. The focused regression
  reproduced baseline validation failure on the original PR head and checks
  both zero payments and full home equity after the correction.
- Synthetic matrix covers manual/synced credit/loan/other liability signs,
  non-base currency, unused limit, overdraft, exclusions, stale/relink evidence,
  separate mortgage ownership, repeated/pending/mirrored records, purchases,
  separate scheduled interest, recurring items, source mapping and safe export.
  No payment-engine defect was demonstrated under the existing explicit mapping
  contract. The architecture section supplies a private reconciliation checklist.
- Independent Decimal reference: 3,000 opening, exactly 1% monthly, payment 300
  gives 30 interest, 270 principal and 2,730 closing. Full-year interest 176.95,
  payments 3,176.95 and closing cash/net worth 5,623.05 after 1,200 lifestyle
  spending reconcile within one cent. Monthly baseline-to-projection assertions
  and production HTTP/browser outputs agree; #85 renewal tests remain green.
- Validation: `npm test` passed 1,049 tests in 56 files (63.09 seconds), typecheck,
  lint and production build passed. Production browser/API/MCP validation passed
  with 1,222 keyboard downloads across funded, edited-comparison,
  taxable and shortfall fixtures, at 1440px and 390px. The focused suite was rerun after correcting
  the synthetic depository record to use the synced source. Fixture setup errors
  (contribution routes and required residence) were corrected without relaxing
  production validation. Eight production HTTP export checks passed. Production
  Chromium/HTTP exercised the revolving schedule and explanation with empty
  browser storage; the retained synthetic capture was visually inspected.
- Compose passed. Local Docker build was attempted and denied at its socket;
  no bypass. Exact-head hosted CI/Docker and independent review remain required
  publication checks. Automation owns review requests and labels; owner controls
  ready, merge, deployment and private acceptance.

## Dated mortgage renewal terms (#85)

- Intake main `7fcad431181a945261b4cf2128ec3d1c2507f477`, clean checkout on
  `openhands/issue-85`, no competing PR. Live issue SHA-256 matched
  `f1cbc699018b84dba5955a6deb322874d9075a67bc52a4427867e4dfbcaa9a4f`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands guides
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target AGENTS, relevant roadmap,
  index, architecture, #85/comments, #82 mortgage/dependency handoffs, #84 merge
  disposition, existing configuration/baseline/projection/explanation/control,
  MCP/export seams and associated tests. Consulted the linked FCAC methodology.
- #83 was delivered by PR #84, merged on 2026-12-04 at the intake main revision
  above. Its synthetic audit and display correction are merged; private income
  reconciliation and #48 deployed acceptance remain separate. The accepted #85
  brief permits this independent synthetic mortgage capability to proceed.
- Scope: optional initial contract end and dated renewal terms in existing
  amortizing configuration; shared monthly resolution and validation, affected
  explanation/control labels, MCP assumptions, safe export, synthetic fixtures,
  browser evidence and existing documentation. No private inputs/configuration,
  borrowing, daily payment calendar, revolving inventory, dependencies, workflows,
  credentials, merge or deployment changes.
- New terms carry prior closing principal, apply interest and the regular payment
  once, then explicit prepayment. Legacy schedules retain their existing result.
  Assumptions and exclusive monthly boundaries are explicit. Initial controls
  edit the labelled initial term only. A narrowly scoped loan-drawer wrapping
  correction keeps agreement descriptions readable.
- Independent Python Decimal (precision 50) agrees with the planner on both
  renewal boundaries: 172,510.05 first close, 725.50 renewal interest, 164,840.22
  second close, 598.95 assumed interest, 164,139.17 next close. See the architecture
  section and mortgage-renewal tests for calculations and monthly reconciliation.
  Renewed exact-source historical payment replacement is independently checked.
- Final full suite passed 1,041 tests in 56 files (61.21 seconds). Focused cases cover
  config parsing, baseline conversion, both conventions, legacy identity, later
  projection start, coverage/date/payment errors, prepayment, payoff, funding,
  Explain/MCP parity and export privacy. Typecheck, lint and production build
  passed; Compose passed. Eight production export HTTP checks passed. Built MCP
  client acceptance passed for all eight tools and both FIRE modes, including
  dated terms loaded through real configuration, as-of-month assumptions,
  safe exports and restoration of the legacy summary.
- Production Chromium exercised current, renewed, assumed and legacy schedules
  against the actual projection HTTP route and domain/MCP outputs. Captures and
  synthetic evidence are in `docs/screenshots/issue-85/`; run with
  `MORTGAGE_EVIDENCE_DIR=docs/screenshots/issue-85 node --import tsx tests/employment-income-browser.ts`.
  A first harness attempt selected the tooltip instead of Explain; the corrected
  explicit Explain selector passes. Retained captures are visually inspected.
- Local Docker build was attempted and denied at the socket; no bypass or waiver.
  Exact-head hosted CI/Docker and independent review remain publication gates.
  Automation owns review requests and workflow labels; owner controls ready,
  merge and deployment. No personal financial acceptance is claimed.

## Income and first-year surplus audit (#83)

- Intake main `b9c1aad5435ab0fbc4138b1d0f11555e9dd0d774`, clean dedicated
  checkout on `openhands/issue-83`, no competing PR. Issue body matched required
  SHA-256 `59098e2401c2d0dd21ddf1306665c7607028b9710cc0005686b54ea2ce85019a`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING, ChatGPT/OpenHands guides at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target AGENTS, relevant roadmap/index,
  architecture, #83/comments, #82 handoff, relevant #48/#65/#80 decisions,
  baseline/reader, projection, explanations, MCP and associated tests/history.
- Purpose: distinguish verified calculation defects from historical-income and
  prospective-pay assumptions using synthetic evidence. Allowed changes are
  existing explanations, focused baseline/projection/explanation tests and these
  existing docs. No private records/configuration, new income policy, engine
  formulas, dependencies, integration, deployment or later #82 work.
- Audit found no annualization/routing arithmetic defect. Confirmed narrow
  explanation defect: combined reserve redirection and unplanned sweep labeled
  reserve-plan investing. Corrected only labels/meaning; regression fails before
  correction and passes after with identical financial values (1,100 reserve
  redirection + 2,500 sweep = 3,600 surplus-funded deposits).
- Synthetic cases and private evidence contract are in the architecture audit
  section. Initial scratch audit passed 12 cases; initial unchanged suite passed
  1,008 tests. Scratch fixture errors were corrected (obsolete route, nonexistent
  account-return field, and double-counted surplus subset); they were not engine
  defects. Durable focused tests retain annualization, exclusions, monthly and
  annual reconciliation, returns/withdrawals, phase/event and income sensitivity.
- Final validation: 1,020 tests in 55 files passed (72.04 seconds), typecheck,
  lint, production build and Compose passed. Production desktop journey at
  1440px, eight HTTP export checks, and MCP-client acceptance for all eight
  tools/both FIRE modes passed with synthetic inputs and privacy checks.
  Local Docker build was attempted and denied at the socket; no bypass.
  Independent exact-head review and hosted CI/Docker remain publication gates;
  automation owns workflow labels.
  Owner controls merge/deployment; #48 private acceptance remains unvalidated.

### PR #84 displayed-ledger correction

- Read the current review, inline comments (none), discussion and checks at exact
  head `182119729315bab7c8c0a554a8ce4ccaaf6371fc`. Hosted validate/Docker passed;
  the review correctly found the visible ledger still called combined surplus
  “Reserve-plan investing.” Shared policy remains `9dcd0db`; main `b9c1aad`.
- Corrected the existing dashboard header to match Explain. This directly
  implicated presentation file and browser evidence are a bounded completion of
  the original correction, with no financial/input/export-policy changes.
- Moved the existing synthetic savings fixture unchanged into a shared test
  fixture so the existing production browser harness exercises the same case.
  The new `SURPLUS_EVIDENCE_DIR` mode fails on the old rendered header and checks
  the ledger and open explanation against the real projection HTTP response:
  1,100 reserve redirection + 2,500 sweep = 3,600 surplus, with assets still 6,800.
- Synthetic captures and their numeric/HTTP evidence are retained under
  `docs/screenshots/issue-83/`; run after building with
  `SURPLUS_EVIDENCE_DIR=docs/screenshots/issue-83 node --import tsx tests/employment-income-browser.ts`.
- Revision validation: all 1,020 tests in 55 files passed (60.47 seconds),
  typecheck, lint, production build and Compose passed. The focused production
  ledger/Explain regression and eight export HTTP/privacy checks passed. Both
  retained captures were visually inspected. Local Docker build again hit socket
  permission denial; revised-head hosted Docker and independent review remain
  required. No private acceptance or deployment is claimed.

## Saved-plan analysis MCP expansion (#80)

- Branch `openhands/issue-80` starts from current main
  `f6f124a8d8c5e4975aab2799e147032498a67ee9`; no other implementation PR was open.
  The live issue matched SHA-256
  `a99ef4c8c4559c049e9a6ecb670576feb02306a36f90dcc7b08a2cb11b6d0867`
  at intake and again before publication. The separate checkout survived `npm ci`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides
  at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; read target contribution rules,
  relevant roadmap/index and architecture/operator docs, #48, #78, #79 and affected
  MCP, projection, presentation, inverse solver, career/risk source and tests.
- Scope: six new typed MCP adapters, existing catalog dispatch, one optional exact
  transition age in the existing income solver, synthetic tests and existing docs.
  No financial formulas, UI, dependencies, credentials, workflows, persisted config
  or export contracts changed. #48 owner deployed acceptance remains separate.
- Targeted assumptions expose resolved values and safe source/date provenance,
  neutral spending selectors and dated return/inflation rates. Projection pages
  reuse chart/engine aggregates with real/nominal and incomplete-period semantics.
  FIRE preserves separate alternatives and preferred/later/resilient results;
  income and spending reuse verified inverse boundaries. Risk preserves configured
  resumption or explicit reemployment, reserve/withdrawal timing and paged detail.
- Each handler resolves one fresh saved baseline and uses explicit output fields.
  Existing auth-before-read, no-store, admission, body/result limits and calculation
  budgets remain. New tests exercise private markers, invalid/oversized requests
  and results, missing data, exact ages, stress paths, payload bounds, engine parity,
  budget exhaustion and unchanged following summary/YAML.
- Production MCP-client acceptance passed for all eight tools and both FIRE modes.
  Eight export HTTP/privacy checks and existing production desktop Career/FIRE/
  Spending plus desktop/mobile career-FIRE and Risk journeys passed. Fixtures and
  all runtime inputs were synthetic. Build, typecheck, lint and Compose passed.
- Checks caught fixture shape/normalization errors and a long pagination test
  repeatedly doing unrelated annual-tax inverse work. Its valid 55-year fixture
  now isolates pagination with the same assertions and timeout. An existing config
  editor test timed out when build and the full suite overlapped; final validation
  runs the suite alone, without relaxing limits or changing that test.
- Final `npm test`: 1,008 tests in 55 files passed in 59.69 seconds. Local Docker
  build was attempted and denied at the socket; no bypass or waiver. Hosted exact-head CI,
  Docker and independent review remain gates recorded on the PR. The configured
  automation owns review requests and labels; owner retains ready/merge/deployment.

## Private saved-plan MCP delivery (#78)

- Branch `openhands/issue-78` starts from merged #77 on current main
  `f46ccd24cfc2995b19ff2e1f425c08c3d2cc3fb2`; no competing PR was open.
  The live issue body matches the accepted SHA-256
  `1ecfae375f01ec6bc1c52014c77005a545e7790f083fee8f5a9e73b0daf3be07`.
- Shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides
  were read at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, along with target
  rules, roadmap/index, architecture, #39/#75 and relevant source/tests.
  The original checkout disappeared before publication. This single recovery
  verified a new clean checkout survived `npm ci` before editing.
- Scope: opt-in `/mcp`, narrow server adapters, an optional upstream abort signal,
  pinned MCP SDK/Zod dependencies, synthetic tests, Compose/env wiring and existing
  docs/roadmap/index. No financial formulas, dashboard, export contracts, private
  config, CI permissions, tunnel creation or deployment changed.
- Both typed tools authenticate before data access and use one fresh server
  baseline. The summary allowlist excludes raw inputs, exports, identifiers and
  free text. Career comparisons reuse the fixed-salary evaluator and chronological
  grid, retaining earlier/later/not-found/unavailable outcomes and shared budgets.
  Cloned inputs avoid the existing projection validator's normalization side effect.
- Coverage includes disabled/equal/export-only credentials, Origin and HTTP/protocol
  refusals, oversized/stalled bodies, one active call, upstream cancellation,
  no-store, fresh baseline parity, earlier/later/no date salary comparisons, safe
  errors, output size/privacy and unchanged following summary/configuration.
- Final local validation: all 978 tests in 54 files passed (62.54 seconds),
  plus typecheck, lint, production build and Compose. Built MCP client acceptance
  and eight export HTTP/privacy checks passed. Production Career/FIRE/Spending
  desktop and career-FIRE desktop/mobile regression journeys passed. Published
  exact-head CI/review evidence is recorded in the PR.
  Local Docker build was attempted and denied at the socket; hosted exact-head
  Docker remains required. Independent review is pending through the configured
  automation, which owns review requests and workflow labels. Owner retains
  readiness, merge, live private connection and deployment decisions.

## Prior career-FIRE delivery (#75, merged #77)

- Issue #75 implements career-based FIRE on `openhands/issue-75`, from current
  main `3f5543bc6807f0343573b4fd69870bced44d6258`. PR #76 merged at that revision;
  #74 closed completed after independent approval of `5650d060f219f0a5af6b6e8ddc951149ef17821a`
  and passing hosted validation/Docker. Its original delivery record follows.
- No competing implementation PR was open. Live #75 body matched SHA-256
  `d6f82d635210a7015060872b0e0efe3ab7a4c514f53f4d99a3093257fa0b8f3b`.
  Shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides were
  read at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`; target rules, roadmap/index,
  architecture, relevant predecessor issues and #76 review were inspected.
- The first checkout disappeared before validation or publication. This single
  recovery used a fresh clean checkout and verified it survived dependency
  installation. No original changes, branch or PR survived; retry limits remain.
- Scope: shared fixed-salary evaluator/grid extraction, bounded career-FIRE
  orchestration and request/result types, existing projection route and FIRE page,
  styles, focused synthetic tests/browser captures and existing documentation.
  Dedicated domain/view files keep composition separate from financial formulas;
  no engine, payroll policy, dependency, CI, export or private-data changes.
- Comparisons retain pre-job inputs and explicit new-job terms, with actual cash
  and investment saving. Full retirement can precede/follow the preferred age.
  Coast/Barista are independent dated alternatives; a later endpoint search names
  its own retirement date. Expected trials are cached and selected risk cases use
  the same career; unavailable earlier checks block earliest-date claims.
- Validation: 933 tests in 53 files passed (67.79 seconds). After strengthening
  the phase-crossing fixture, all 14 career-FIRE domain cases passed again.
  Typecheck, lint, production build and Compose validation passed. Local Docker
  build was attempted and denied at its socket; no bypass or waiver was used.
- Production Chromium passed at 1440px and 390px against actual projection HTTP:
  three unfamiliar salaries, two job-change ages, user salary edit, selected
  risks, old goal analysis, page navigation, stale/error state, focus, overflow
  and browser-storage privacy. The existing desktop Career/FIRE/Spending journey,
  twenty Risk & Resilience desktop/mobile cases and eight HTTP export checks
  also passed. Final synthetic captures were visually inspected in
  [issue-75 evidence](../docs/screenshots/issue-75/evidence.json).
- Tests verify fixed-salary Career parity, adjacent failure, pre-job/pre-transition
  monthly flows, contribution/asset/spending equality, earlier/later/no retirement,
  fractional endpoints, independent later partial paths, zero/positive withdrawals,
  configured returns, phase-crossing shocks and explicit reemployment overrides.
  They distinguish missing risk selections, inapplicable windows, partial budget
  exhaustion and positive terminal assets that fail mandatory saving or reserve.
- In the ten-year synthetic example, annual gross salaries 17,000 / 53,700 /
  113,900 yield no Full FIRE date / age 45 / age 43 against preferred age 44.
  A 30% loss with no catch-up and six months unemployment delays the funded dates
  to 46 / 44. Browser captures use the separate visible 20%/12-month recovery
  settings. These are synthetic examples, not personal financial forecasts.
- Measured three-salary/all-three-risk comparisons: ten-year horizon 182 ms,
  75 simulations/9,000 months; 55-year horizon 10,497 ms, 599 simulations/395,340
  months. Both retain the shared 30-second/two-million-month limits. Later partial
  searches test only the final supported retirement target, not a joint optimum.
- Checks caught composed interval-ID collisions, a missing risk-case filter in an
  independent test, a disclosure-dependent focus assertion and desktop table
  overflow. Corrections preserve financial rules, test assertions and budgets.
  The risk evaluator adds an optional observer only; #74 semantics are unchanged.
- Independent exact-head review and hosted Docker remain required. Automation owns
  review requests and labels; owner controls ready/merge/deployment. #48 deployed
  financial acceptance remains separate.

## PR #77 review correction

- Reviewed PR #77 at `aee3b7800e103d3109786d4a2cc900561b869d5f`, including
  all reviews, inline comments, discussion and checks. The one current finding
  identified required new-job saving omitted before Coast/Barista transitions.
  Hosted validation and Docker passed that head; they did not catch this defect.
- Scope is the existing career-FIRE orchestration/shared funding evaluator,
  focused regression tests and existing architecture/index documentation. No
  engine formulas, risk semantics, UI, dependencies or workflow changes.
- The partial candidate now supplies the dated preceding job terms to its single
  forward funding check. Required saving is checked against the actual composed
  monthly ledger before and after the transition. Optional room-capped saving
  remains optional. Requirements replaced at the transition do not veto a funded
  partial path just because the full-job-through-retirement path fails.
- Both Coast and Barista regressions independently materialize monthly ledgers:
  the missing synthetic CAD 1,000 January contribution fails required saving;
  the same optional contribution permits age 43 transition/age 44 retirement.
  A second dated job phase verifies that replaced later requirements are excluded.
  Inputs stay immutable and no additional simulations or search budget are needed.
- Revision validation: all 935 tests in 53 files passed (88.86 seconds), plus
  typecheck, lint and production build. Production desktop/mobile career-FIRE,
  the existing Career/FIRE/Spending browser journey and eight HTTP export checks
  passed. Compose validation passed. Local Docker build was denied at the socket;
  revised-head hosted Docker remains pending. Independent review is still required; automation owns its request and workflow labels. No owner
  financial acceptance, readiness change, merge or deployment is implied.

## PR #76 merged implementation record

- PR #73 merged as `8e6d4e83f04e45bda4d12bdc89807a218b8c83a2`.
  Draft [PR #76](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/76)
  addresses Issue #74 on `openhands/issue-74`, from that clean main revision.
  Tested implementation: `a33d034ea047dd61faa6a2121bdcf136d5d230b2`; this follow-up
  only records the published PR link. No competing PR was open at execution start.
- The live #74 body matched SHA-256
  `fd8e0ebdee7efd2bef8d4bf261c3243ea914bfcb72e2a6869658fabf2220cbf7`.
  Read issue/comments, #72, #73 merge/body, target AGENTS, roadmap/index,
  architecture/return-path documentation and affected engine/UI/tests. Read shared
  AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides at
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3` through repository APIs.
- Scope: risk domain/UI/styles, directly affected projection seams and synthetic
  tests/browser captures, README/architecture/roadmap/index. No new dependencies,
  live/private data, configuration writes, CI changes, merge or deployment.
- Configured-path mode preserves employment and saving indexing outside the gap;
  explicit overrides retain their intentional different future salary. Retirement
  delay with no explicit future terms is unavailable. Results now show reserve
  progress, practical dated liquidity consequences, distinct retirement/end amounts,
  scenario and mitigation charts, a color-and-text matrix and collapsed evidence.
- Final local validation: 917 tests in 51 files passed (`npm test`, 82.36 seconds);
  36 focused risk tests also passed. Typecheck, lint, production build, Compose,
  ten real-HTTP production-browser cases at 1440px and 390px, and eight production
  HTTP export/privacy checks passed. The 55-year synthetic plan tests exact gap
  boundaries, lower later pay, global/local saving and income anchors, independent
  room growth, simple/advanced saving, zero withholding, zero-duration identity,
  deliberate overrides, no mutation and API/matrix parity.
- Production-browser evidence covers adequate/below-target reserves, forced draw,
  missed goal, unpaid expenses, unavailable overlap, multi-phase default, higher/
  lower alternative pay and no recovery. Numeric chart captions match HTTP
  margins; income changes have both signs. Matrix/mitigation selection, stale/error
  behavior, keyboard focus, horizontal overflow and storage privacy are checked.
- Visually inspected final desktop/mobile reserve, failure, matrix, breaking-point,
  mitigation and changed-income comparison captures. A separate production build
  of merged #73 used equivalent synthetic short-horizon cases: default-visible text
  falls about 70–77% (82% for unavailable), measured with browser `innerText`; exact counts and captures
  are in [issue-74 evidence](../docs/screenshots/issue-74/text-comparison.json).
  Full samples, register, tax/room caveats, formulas and ledgers remain expandable.
- Intermediate checks caught outdated wording assertions, a fixture normalization
  side effect and labels below the repository's 14px floor; these were corrected.
  A suite overlapped a source/test edit; the stable final rerun passed all 917.
  No assertions, financial checks, test budgets or font-size safeguards were waived.
- Local Docker build was attempted and denied at the socket. Exact-head hosted
  Docker and independent visual/domain review remain required; automation owns
  review requests and labels. #48 and owner-only merge/deployment remain separate.

## PR #73 original implementation record

- Draft [PR #73](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/73)
  implements Issue #72 on `openhands/issue-72`, based on clean current main
  `24cceead03377c2cba83e7974f43dcf1d8a512e0` (PR #71 merged). No open PR existed
  at execution start. The live issue hash matched the trusted contract.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides
  at `f3e619116a87fa872269460aa70c74ef9157ee4f`, target AGENTS, roadmap/index,
  architecture/return-path documentation, relevant career/monthly engine and tests,
  predecessor merge and #48's continuing owner acceptance boundary.
- Risk scenarios clone active inputs and reuse existing career, return-path,
  monthly evidence and bounded forward-check seams. No saved plan or private data
  was accessed. Tests and browser fixtures are synthetic.
- All 899 tests in 51 files passed with two workers (65.52 seconds). After a
  final wording clarification distinguishing an existing reserve gap from reserve
  use, all 18 focused risk tests passed again. Typecheck, lint, production build,
  Compose and eight production HTTP export/privacy checks passed.
- Production Chromium at 1440px and 390px passed with real projection HTTP
  responses: maintained goal, reserve use/recovery, forced investment draw,
  missed terminal goal, required spending shortfall, unavailable path overlap,
  matrix selection, stale/error state, keyboard focus, overflow and storage privacy.
  Summary and matrix captures were visually inspected; synthetic captures and
  server-summary evidence are in `docs/screenshots/issue-72`.
- Earlier full runs identified the existing exact four-page navigation and heading
  lists; both assertions now include the fifth page. No assertion or timeout was
  weakened. Browser harness navigation and screenshot scroll synchronization were
  corrected before the final passing runs.
- Validation: all 1,240 tests passed (`npm test -- --maxWorkers=2`); typecheck,
  lint and production build passed. Production browser/API/MCP validation passed
  with 1,222 keyboard downloads across funded, edited-comparison,
  taxable and shortfall fixtures, at 1440px and 390px.
- Local Docker build is blocked by socket permission denial; hosted exact-head
  Docker is required. Automation owns independent review and label transitions.
  Owner retains ready/merge/deployment and #48 acceptance.

## PR #73 correction pass

- Started from clean requested head `e23093175ee7fd6bb341c5d7379ae0cbde0a4578`
  on the existing branch. Read live issue/comments, PR reviews, inline finding,
  discussion and check runs. The issue hash still matches its accepted brief;
  this is the only open implementation PR. Both starting-head hosted checks
  (`validate`, `docker`) succeeded; no failing run was present.
- Read current shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands
  integration guidance at `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3`, target
  AGENTS, roadmap/index, architecture and return-path documentation.
- Addressed all five current findings: independent shock-start runway, suppression
  of margins after unpaid expenses, refined observed boundary brackets with dated
  consequences, quantified baseline-relative risk register, and quantified helpful
  mitigations including tested spending-plus-external-cash combinations.
- Regressions cover recovered historical deficits, existing/later reserve breaches,
  positive balances after unpaid bills, passing cash mitigation, month/shock/cash/
  salary adjacent brackets with standalone engine parity, nonmonotonic results,
  unavailable probes, unchanged inputs and combined-control reconciliation.
- All 906 tests in 51 files passed (77.02 seconds); final 25 focused risk tests
  passed. Typecheck, lint and production build passed. Compose validation passed;
  local Docker again failed at socket permission, without a bypass.
- Production Chromium checks at 1440px and 390px passed against the real POST
  route, including positive later balances after unpaid bills, restored funding
  with external cash, refined brackets, visible mitigation benefit, stale/error
  states, keyboard access, overflow and storage privacy. All eight production
  HTTP export/privacy checks passed. Refreshed synthetic captures include boundary,
  mitigation and failed-versus-restored funding views; visual inspection confirmed
  the shortfall leads the summary and mitigation benefit is explicit.
- Refreshed reviews during the pass: four additional inline threads reproduce the
  same product findings; these are covered by the corrections above. Zero-exposure
  register and pre-existing deficit cases are explicitly tested. No findings were
  dismissed and no checks were waived.
- Independent review and hosted checks must evaluate the revised exact head.
  Existing owner-only ready/merge/deployment and #48 acceptance remain unchanged.

## PR #73 CI correction

- Resumed clean exact head `526044a323222b50cfc15380421dd78a61f34a49` on the
  existing branch. Refreshed live issue/comments, reviews, inline threads,
  discussion and check runs. The accepted issue hash and shared-policy revision
  `9dcd0db96b69cf8f9db7a32314d50e0c8bcd05e3` are unchanged; the instructions
  read in the previous correction remain current. No new review finding appeared.
- Hosted validation run `46829225690` failed only because the save-conflict
  dashboard test exceeded its existing 5,000 ms limit (5,074 ms); the other 905
  tests passed. Starting-head Docker run `46829225668` passed.
- Narrowed the remaining Planner Config button queries to the application header
  and inflation queries to the open drawer in that test. This avoids traversing
  the financial tables behind the drawer. The real dashboard/engine, assertions,
  five-second timeout, workflows and financial implementation are unchanged.
- Focused local execution passed before the edit in 2,545 ms and after in
  1,723 ms; the CI timeout was not reproduced locally. The unchanged `npm test`
  command then passed all 906 tests in 51 files (74.53 seconds). Typecheck, lint,
  production build and Compose passed. Production browser checks at 1440px and
  390px and all eight HTTP export/privacy checks passed against that build.
- Local Docker build was attempted and denied at the socket. Hosted checks and
  independent review must assess the revised exact head. The existing synthetic
  captures remain applicable because this correction changes only test queries.

## PR #71 merged delivery record

- Merged [PR #71](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/71)
  implements Issue #70 on `openhands/issue-70` from current main `26738aa`
  (merged PR #69). No open implementation PR existed at execution start.
- Shared rules read at `f3e619116a87fa872269460aa70c74ef9157ee4f`; live issue
  matched the trusted SHA-256. Read target rules, roadmap/index, relevant source,
  #47, #48, #65 and PR #69 review. Dedicated clean checkout; synthetic inputs only.
- Coast and Barista exclude the chosen zero-work retirement boundary. Full FIRE,
  earlier baseline bounds, forward funding and configured paths are preserved.
  Failed job cards name the salary/terms and goal, and explain independently funded
  retirement as a separate option.
- Monthly and annual regressions failed before the fix: a $60,000 job passed only
  at age 42 with zero work, while Full FIRE passed at 40. After the fix, no job date
  is returned. Coverage includes fractional ages, earlier baseline endpoints with
  positive work, genuine later-than-Full Coast, no passing dates, configured paths,
  unchanged funding parity, API/UI and production desktop acceptance.
- All 881 tests in 49 files passed with two workers (65.24 seconds). The initial
  full run overlapped build/browser work and hit three existing scenario-config
  timeouts; a standalone retry ended with signal 143 before results. No assertions
  or timeouts were relaxed. Typecheck, lint, production build, Compose and eight
  production HTTP export/privacy checks passed. Production Chromium at 1440px
  passed with real projection API responses: failed $60,000 job, valid $150,000
  job with 24 working months, unchanged charts with no false Barista marker,
  unavailable cases, navigation, print and browser-storage checks. Both affected
  screenshots were visually inspected. The first browser attempt asserted chart
  state before navigation completed; the corrected render wait passed.
  Local Docker build is denied at its socket; hosted exact-head Docker is required. Automation owns independent review requests
  and labels. Owner retains merge/deployment and #48 financial acceptance.
- Carry forward PR #69's independent comprehension review at `4af0026`, which
  approved the existing four-page presentation after
  unfamiliar production desktop/API checks. #70 adds focused affected desktop
  cases; it does not restart unrelated acceptance or close documented #65 limits.

## PR #67 review correction

- Starting head: `80036c701dd7b1b5d79104aefe24339b8084da9e`; one current
  independent finding, no failing hosted checks at that head.
- A Coast salary cap now leaves dated unsuccessful salary samples and continues
  the chronological grid. The result card qualifies the date because unsampled
  salaries at earlier dates were not ruled out. Unsupported terms and exhausted
  calculation budgets still stop the search.
- Synthetic exceptional-expense regression verifies the later passing date,
  unchanged accumulation ledger, no pre-transition withdrawals, no Coast saving
  or withdrawals, and unchanged inputs. The real API/UI regression shows both
  the later date and its qualification. Automatic and manual budget tests pass.
- Validation: all 863 tests in 49 files (44.70 seconds), 53 focused tests,
  typecheck, lint, production build, Compose,
  production Chromium walkthrough, and all eight HTTP export checks passed.
  Local Docker build remains blocked by socket permissions; hosted checks and
  independent review must cover the revised head. Full-suite results are recorded
  on the PR. One full run alongside browser checks hit an existing config-sync
  test's five-second limit; assertions and timeouts were not changed.
- The existing whole-planner acceptance limitations remain outstanding; this
  correction does not claim unfamiliar-plan acceptance or completion of #65.

## PR #67 CI correction

- Starting head `cc0d46a5135a8be9fe2f9de0cbe4f8f2cb48a946`: hosted Docker
  passed; CI retry failed only the config-sync browser-action test at five seconds.
- Measured the synthetic projection transport before changing it: approximately
  13–69 ms per call, compared with 1.18 seconds locating controls and about
  0.96 seconds in completion polling during the instrumented interaction.
  The projection transport and full financial calculation therefore remain intact.
- Narrowed the long form's button queries to its header and selected the sync
  status by role/label attributes. Explicit role, accessible-name and visibility
  assertions accompany the button selectors. All real-handler, atomic-write,
  refreshed-baseline, duplicate-click, retry and focus assertions remain, as do
  the existing test and wait timeouts. No production or CI workflow changes.
- Focused first-case runtime fell from 3.39 seconds to 1.06 seconds; all four
  focused cases passed. All 863 tests passed under full-suite load (56.22 seconds),
  with the first config-sync case taking 1.49 seconds. Typecheck, lint, build,
  Compose, production browser and eight HTTP export checks passed. Local Docker
  socket access was denied; hosted results are recorded on PR #67.
  Independent exact-head review and unfamiliar-plan desktop acceptance remain
  required; the earlier documented #65 limitations are unchanged.

## PR #67 active-plan readiness correction

- Starting head `39b2345adeeb1379b743cfd7aed8962480ffab7f`: hosted checks
  passed; independent review found that Overview incorrectly rejected working
  withdrawals in a verified shared Barista plan.
- Readiness now evaluates the unchanged ordinary active ledger and forward-checks
  its proposed budget under the same rules. Full FIRE milestones and asset progress
  retain their unchanged-accumulation withdrawal restriction. Required outflows,
  mandatory withholding, transition reserves and terminal floors remain checked.
- Real projection POST regressions share a synthetic low-pay Barista plan, reconcile
  Career and ordinary terminal assets with Overview's assets/budget, and independently
  forward-check the proposed budget. Negative cases retain reserve, outflow and
  terminal-floor failures; source inputs remain unchanged.
- The production browser sharing case now selects Barista terms, shares the job,
  verifies funded Overview readiness and its budget, and visits FIRE and Spending
  with identical temporary inputs. This regression is not the independent
  unfamiliar-plan first-use acceptance, which remains outstanding along with the
  previously documented #65 limitations. All 865 tests passed (49.87 seconds),
  along with typecheck, lint, build, Compose, the expanded production Chromium
  journey and eight HTTP export/privacy checks. Local Docker socket access was
  denied; hosted exact-head validation is recorded on the PR.

## Planned implementation sequence

| Order | Capability | Primary dependency | Status | Pull request |
|---|---|---|---|---|
| 1 | Government benefits | Phased income model | Completed | [#8](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/8) |
| 2 | Surplus allocation policy | Government benefits | Completed | [#9](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/9) |
| 3 | Registered-account room and contribution waterfall | Surplus allocation policy | Completed | [#10](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/10) |
| 4 | Net worth, real estate, and debt amortization | Registered-account contribution model | Completed | [#11](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/11) |
| 5 | Employment-income today-dollar semantics correction | Existing employment-income phase model | Completed | [#14](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/14) |
| 6 | Operating-cash target and automatic excess sweep | Surplus allocation and contribution waterfall | Completed | [#15](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/15) |
| 7 | General spending phases | Corrected income and cash policies | Completed | [#16](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/16) |
| 8 | Retirement funding requirement and terminal balance | Spending phases and retirement projection | Completed | [#24](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/24) |
| 9 | RRIF minimum withdrawals and Canadian retirement taxes | Surplus policy, debt model, spending phases, and requirement contract | Completed | [#25 annual tax](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/25), [#26 RRIF](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/26), [#27 non-registered tax](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/27) |
| 10 | Deterministic return paths and sequence-risk scenarios | Reconciled deterministic projection | Completed | [#33](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/33) |
| 11 | Tax-aware retirement withdrawal strategies | Annual Canadian tax, RRIF, non-registered tax, retirement requirement, and deterministic return paths | Completed | [#44](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/44) |
| 12 | Structured housing transitions | Net-worth, debt, spending, and event models | Planned | — |

| — | Inverse retirement spending capacity (#35) | Shared monthly engine and retirement requirement | Completed | [#41](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/41) |
| — | Required employment income (#48) | Career scenarios and conditional funding checks | Merged; deployed acceptance pending | [#51](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/51) |
| — | Conditional FIRE milestones (#47) | Career transitions and shared monthly engine | Completed | [#50](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/50) |
| — | Career transitions and editable FIRE presets (#46) | Scenario comparison and shared monthly engine | Completed | [#49](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/49) |
| — | Configurable scenario comparison (#37) | Shared monthly projection and configured phases | Completed | [#38](https://github.com/danielnguyen/lunchmoney-retirement-planner/pull/38) |

## Delivery rules

1. Keep only one roadmap implementation pull request open at a time.
2. Do not begin the next capability while another implementation pull request is open.
3. Start implementation branches from the latest synchronized `main` and use capability-specific names.
4. Keep detailed requirements in `roadmap.md` and transient delivery state in this index.
5. Update this index when roadmap work opens, a pull request opens, changes status, becomes blocked, or merges.
6. Run synthetic validation before any separately authorized private migration or smoke test.
7. Never publish private financial data in source, fixtures, screenshots, logs, commits, exports, documentation, or pull-request text.

## Status meanings

- **Next** — the one capability to start after confirming no implementation pull request is open.
- **In progress** — implementation exists in an open pull request.
- **Blocked** — delivery cannot proceed without a recorded dependency or owner decision.
- **Completed** — merged and validated.
- **Planned** — accepted work that follows the Next capability.

## Tracking transitions

When work begins, record the branch, pull-request link, current status, validated implementation commit, validation state, remaining private step, and next action. The current pull-request head is determined from GitHub rather than duplicated here.

When a capability merges:

1. mark it **Completed** and retain the merged pull-request link;
2. mark exactly one following capability **Next**;
3. clear the open pull-request and branch fields; and
4. record the latest merged `main`, last completed validation state, and next action.

Planning order is project-management shorthand only. Production names must describe the underlying financial capability rather than roadmap sequence labels.

## New-conversation handoff

Continue #72 on its existing branch/PR; verify its exact head, checks and independent
review. PR #71 is merged; the documented #65 calculation limitations remain open. Keep #48 open for owner financial acceptance. Do not merge or deploy.

## Issue #36 execution record

- Live issue body SHA-256 matched the trusted task contract; branch clean and at
  current main before edits. #35/#39 closed and no open implementation PR found.
- Read shared AGENTS.md, WORKFLOW.md, AUTHORITY.md, ENGINEERING.md and
  integrations/openhands.md at `07079695e12e52afe374cd754a7295817e957e1e`.
- Read repository AGENTS.md, roadmap, index, plan guide, architecture and retirement
  strategy, PR #32 contract, monthly projection, inverse solver and synthetic tests.
- Storage gate: 144 GB free, over 11.5 million free inodes in workspace/cache filesystems.
- No private configuration read. All fixtures and examples are synthetic.
- Initial focused checks caught test-fixture errors and demonstrated that retaining
  bridge surplus at a lower return can reduce terminal after-tax assets; the
  comparison explicitly preserves this trade-off rather than claiming optimality.

- Inverse integration found a real sub-cent exhausted-balance defect in planned
  gross draws. Monthly planned gross is now floored to cents before annual tax
  recognition; the unchanged inverse safety checks and regression pass.
- Synthetic coverage includes bridge benefit and lower-return downside, conversion-year
  elective RRIF draws, uncapped statutory payments, OAS recovery, room-limited TFSA
  overflow and taxable ACB routing, adverse return/inflation paths, partial years,
  terminal floors, default compatibility, infeasible cash, inverse integration,
  dashboard ledger and allowlisted rectangular exports.
- Full suite: 708/708 tests in 42 files passed. Final table-style adjustment also
  passed its focused dashboard test. Typecheck, lint, production build, Compose
  configuration and all eight production HTTP export checks passed.
- Local Docker command failed with permission denied at the Docker socket; no
  privilege escalation or workflow-permission changes. Existing PR-hosted Docker
  validation must pass on the final head. Independent review is requested via
  `openhands-review` only after the branch is pushed and draft opened.

## Issue #35 execution record

- Predecessor #39 completed in merged PR #40; main baseline
  `37b39bf12f38719d75252ee6e3e423d750c5419d`. No open PR at start.
- Active work: optional inverse retirement discretionary spending capacity on
  `openhands/issue-35`; scope and validation contract recorded in roadmap before code.
- Read repository AGENTS.md, roadmap, implementation index, Git-managed plan guide,
  projection/requirement/comparison code and synthetic tests.
- Read shared AGENTS.md, WORKFLOW.md, AUTHORITY.md, ENGINEERING.md and
  integrations/openhands.md at `07079695e12e52afe374cd754a7295817e957e1e`.
- Issue body SHA-256 matched the trusted dispatch contract. Only synthetic data
  permitted; no private planner files accessed. Validation and review pending.
- Final checks after effective-assumption display changes: 15 focused inverse/API/dashboard tests passed; lint, typecheck and production build passed again. The earlier complete suite passed 669/669 tests, including existing synthetic tax, benefit, liability, return-path and export-privacy regressions.
- Required Docker check attempted both normally and with local sudo: socket permission denied, then BuildKit bind-mount operation not permitted. Existing PR Docker CI is the pending validation path; this draft is not ready until it passes and independent review completes.
- Built-server regression: `node --import tsx tests/export-http.ts` passed all eight synthetic HTTP/export boundary checks after the final build.

## PR #41 CI correction

- Resumed the clean `openhands/issue-35` checkout at requested head
  `b1b64b3fd7b0b68ea48922826aa627b3229b2756`; GitHub confirmed the same draft head.
- Read current reviews, inline comments, discussion and check results. No submitted
  reviews or inline findings existed; discussion deferred review until CI completed.
- Failed validate run `45723700058`: save-conflict dashboard test exceeded its
  existing 5-second limit (668 other tests passed). Hosted Docker run `45723699994`
  passed on that head. Shared policy remains at the previously read revision
  `07079695e12e52afe374cd754a7295817e957e1e`.
- Bounded correction: scope the failing test's queries to the open configuration
  drawer, avoiding full dashboard scans. Retain all assertions, actual dashboard
  and projection engine, timeout, retry limits and CI workflow. No product changes.
- Focused test passed before and after the correction (2.69s and 2.24s locally).
  Full validation of the correction and independent review of its new head follow.
- Correction validation: all 669 tests in 39 files passed; typecheck, lint,
  production build, Compose config and eight built-server HTTP export checks passed.
  Hosted checks and independent review must confirm the new exact head.

## PR #44 hosted validation correction

- Initial head `85f6ae4b5144cd5604a1ff2af7c4d85fa7066eec`: hosted Docker
  succeeded (run `45915007034`); CI run `45915007074` failed five existing
  five-second test budgets (three new drawdown cases and two dashboard cases).
- Removed an unnecessary baseline funding-requirement search from strategy
  comparison; it needs only the shared monthly simulation and terminal-liquidation
  evaluation. Added cumulative OAS recovery to the comparison instead of computing
  another full projection solely for that assertion. Default strategy simulations
  do not allocate bridge-only lifecycle checks.
- The direct compatibility fixture uses a shorter horizon; separate lifetime/RRIF
  cases retain the full horizon. Narrowed queries in the two implicated dashboard
  tests, preserving all assertions, the real handlers and five-second budgets.
  These bounded test-file edits address observed CI failures without changing
  config-sync behavior or workflow permissions.
- Correction: 24 focused tests passed; full 708/708 tests in 42 files passed.
  Typecheck, lint, build, Compose and eight production HTTP export checks passed.
  Hosted CI/Docker and independent review must confirm the corrected exact head.

## Issue #46 execution record

- Verified live issue SHA-256 `056644e212d269aef31d5f59b5b394191f68e659676d789b64d0ffce3190bf54`.
- Worker read shared AGENTS.md, WORKFLOW.md, AUTHORITY.md, ENGINEERING.md,
  integrations/openhands.md and integrations/chatgpt.md at
  `07079695e12e52afe374cd754a7295817e957e1e`.
- Read target AGENTS.md, roadmap, implementation index, plan guide, architecture,
  retirement strategy, Git-managed config instructions, #37/PR #38 and PR #44 state,
  comparison/parser/editor, monthly engine, tax ledger and synthetic tests.
- Checkout is isolated from the automation bundle; origin has no credentials.
  Verified branch and main before editing. No existing changes or private config read.
- Storage preflight: 142 GB free and more than 11 million free inodes.
- Reused comparison materialization and the shared monthly engine, annual tax and
  retirement requirement. No alternate financial engine or new runtime dependency.
- Directly implicated new files: career scenario materialization, dated payroll
  approximation, career controls and focused synthetic tests. Existing monthly
  engine changes are limited to opt-in career indexing and surplus retention.
- Initial focused checks exposed a duplicated spending-phase ID after moving
  retirement and empty savings routes after removing all career contributions.
  Both are corrected without weakening validation; zero-saving routes remain explicit.
- Gross estimates deliberately disclose the existing tax model's payroll-credit
  limitations and partial-year annualization. Unknown employer-match taxation requires
  explicit overrides; no actual employer benefits or CPP entitlement are invented.

- Canonical task-brief SHA-256 (sorted JSON keys, compact separators):
  `5d5e14ed79c6210069122aa8217ad9b5ce9d767020257f1cd3d72d3f33238063`.
- Self-review identified retained cash as a possible hidden dependency on continued
  saving. Coast now also runs the existing engine without uncommitted surplus from
  first Coast through retirement; it cannot certify a cash-savings-dependent plan.
- Final local validation: 739 tests in 44 files passed; typecheck, lint and
  production build passed. Focused coverage includes real UI-to-API calculations,
  full-horizon cash ledgers, no-saving Coast counterfactuals, Barista intervals,
  payroll/room/withholding, CPP sensitivity, config examples and adverse paths.
- Local Docker build was attempted and denied at `/var/run/docker.sock`; no
  escalation. Compose config passed. Existing PR Docker CI must validate the final
  head before readiness. Chromium could not establish a local debugging connection;
  no browser geometry pass is claimed. The attempted browser harness was removed;
  accessible controls and UI-to-engine behavior are covered by jsdom tests.
- Export privacy regressions passed in the full suite. All eight built-server
  HTTP/export boundary checks passed after the final production build.

- Published draft PR #49 from the tested implementation commit `d39691be411f759152bf53bc8d9da2eac65dc790`.
  This documentation-only follow-up records the PR link. GitHub owns the final head
  and changing check/review status. Request `openhands-review` after this update is pushed.
- Git author metadata was absent in the checkout. Used the repository's existing
  OpenHands bot attribution through per-command environment variables; no Git
  configuration was changed.

## PR #49 review corrections

- Resumed a clean checkout at requested head `47595843d95e7e55c2233dcab12da9a63f176516`.
  Issue hash, current main and shared policy revision remain unchanged from the
  execution record above. Read current review, both inline findings, discussion
  and checks directly from GitHub; no failing checks or other open PRs were present.
- Career cash retention now funds separate operating/reserve targets before
  retaining the remainder, without investment sweeping. Target-funding attribution
  reflects actual transfers; total cash and contribution reconciliation remains
  exact to the cent. Ordinary non-career policy behavior is unchanged.
- Reserve and unallocated-withholding eligibility use each scenario's own career
  configuration. Adding an alternative changes the ledger horizon without changing
  baseline feasibility, lifetime viability, warnings, summary or first shortfall.
- Four synthetic regression cases fail against the reviewed implementation and
  pass with the fixes. Coverage includes both simple unplanned-cash policies,
  separate reserve accounts, actual and no-saving Coast flows, and independent
  baseline reserve/withholding cases. Reused the existing simple-policy fixture setup.
- Validation: all 743 tests in 44 files, typecheck, lint, production build, Compose
  config and eight production HTTP/export checks passed. The strengthened isolated
  withholding regression also passed after the full-suite run. Local Docker build
  remains denied by socket permissions; hosted exact-head Docker validation is
  required. No browser geometry validation is claimed for these domain corrections.
- Scope remains two domain files, the existing career test file and this index.
  Reply to both review findings, push this correction on the existing draft PR and
  reapply `openhands-review`; owner alone controls readiness, merge and deployment.

## Issue #47 execution record

- Live issue SHA-256 verified:
  `36090f9817f0a27d76b9986d02bacf8febc66adb9cb145f1f1eed368591c300f`.
- Read shared AGENTS.md, WORKFLOW.md, AUTHORITY.md, ENGINEERING.md,
  integrations/chatgpt.md and integrations/openhands.md at
  `f3e619116a87fa872269460aa70c74ef9157ee4f`.
- Read target AGENTS.md, roadmap/index, plan guide, architecture, retirement
  strategy, #46 and PR #49 merge/review/check evidence, career materialization,
  comparison, projection/requirement/return paths, UI/API and synthetic tests.
- Separate clean checkout at current main, repository identity verified, origin
  credential-free. Branch created before edits; automation bundle untouched.
  No private planner configuration read. Storage: 140 GB and 11 million inodes free.
- Scope includes opening-boundary retirement support because Full FIRE can already
  meet conditions at projection start. Candidate checks reuse the existing monthly
  engine without paying for an inverse asset-requirement search at every date.
- Initial tests caught incorrect synthetic field/type names and an empty annual
  report at an immediate unfunded debt boundary. Forward funding checks now report
  that stopped candidate without requiring an annual report row. No assertions or
  budgets were weakened.
- First complete validation: 752 tests in 46 files passed, typecheck, lint,
  production build and Compose config passed. Additional boundary/UI validation
  follows; final evidence is recorded below.
- Local Docker build denied access to `/var/run/docker.sock`; no escalation.
  Hosted exact-head Docker is required before readiness; independent review and
  owner-only merge/deployment remain unchanged.
- Real Chromium testing found duplicate sibling React keys between the new panel
  and comparison, causing remounts. Added a unique panel key and a dashboard
  integration regression with both features enabled. A fresh browser run passed
  synthetic baseline interception plus real projection HTTP, three cards, chart
  labels and panel geometry at mobile (390) and desktop (1440) viewport widths,
  with no runtime exceptions. This is new #47 evidence, not a retroactive #46 pass.
- `components/spending-capacity.tsx` is directly implicated only to export its
  existing read-only path-rate renderer for the milestone assumptions view.
- Final domain/API suite: 757/757 tests in 46 files passed. Typecheck, lint and
  production build passed. The expanded mobile form check then exposed controls
  outside the inherited comparison-card width rules; scoped milestone styles fix
  that overflow. Focused milestone/career UI regressions and the production browser
  were rerun after that style change.
- Final production Chromium run passed at 390×844 and 1440×1000: opt-in calculation,
  configured Coast/Barista terms, three result cards, conditional chart markers,
  expanded mobile controls/cards fitting the viewport, no panel horizontal overflow
  and no runtime exceptions. Baseline responses were synthetic; projections used
  the real built HTTP route. No live financial data or private config was used.
- All eight built-server HTTP export privacy/boundary checks and Compose validation
  passed after the final build. Hosted exact-head Docker/CI and independent review
  remain pending publication. Git author metadata was absent; commits use the
  repository's existing OpenHands attribution via per-command environment variables,
  without changing Git configuration.

- Published draft PR #50 from implementation commit
  `f2ff15c` (use GitHub for the full current head). This documentation follow-up
  records the PR link; apply `openhands-review` after pushing it so the independent
  reviewer receives the final head. Hosted checks and review state live on the PR.

## PR #50 review correction

- Resumed the clean existing branch at requested head
  `93168c28b8187848c3519ab70f53af9212ea7962`; main remains
  `4ff755971aac8345a854bdbca40fbe427b4fcb3b`. PR #50 is the only open PR.
  Re-read issue/comments, PR discussion/review/inline finding and checks, target
  rules/roadmap/index and shared rules at unchanged `f3e619116a87fa872269460aa70c74ef9157ee4f`.
  The issue body still matches the recorded dispatch hash.
- Addressed review comment 4725561249: global CPP scaling can change accumulation
  before a candidate. Use the review's explicit unavailable alternative when a
  changed multiplier would affect CPP payable before the transition, including
  the engine's month-end claim boundary. Do not skip an unsupported candidate and
  falsely claim a later date is earliest. Opening transitions, unchanged CPP and
  transitions before CPP starts remain supported. No dated benefit model added.
- Bounded files: milestone materializer, its synthetic tests, existing strategy
  documentation and this execution index. No UI, engine, dependencies, private
  configuration or export behavior changed.
- Three new strategy regressions compare all 12 monthly pre-transition flows and
  balances with baseline for supported unchanged CPP, reject reduced CPP for a
  future candidate, and verify unavailable search results retain earlier failures.
  They cover opening transitions and claim-age boundaries. The initial regression
  helper passed the baseline directly to the engine's normalizing validator;
  cloning that independent probe input corrected the test's mutation assertion.
- Validation: 17 focused tests and all 760 tests in 46 files passed; typecheck,
  lint, production build, eight production HTTP export checks, Compose config and
  diff whitespace passed. Local Docker again denied socket access; hosted checks
  must validate the revised head. No new browser geometry claim is made for this
  domain-only correction. Non-monotonic coverage remains an evaluator-grid test,
  not evidence of a financially non-monotonic example.
- Next: push this correction to the existing draft, reply to the inline finding,
  and remove/reapply `openhands-review` for independent review of the new head.
  Owner-only ready/merge/deploy restrictions remain in force.


## Issue #48 execution record

- Verified live issue SHA-256 `3dcf26529648fab6dd71a5885692a42749be9a86cba5753af4ba06df4e0fd100`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands
  integration rules at `f3e619116a87fa872269460aa70c74ef9157ee4f`.
- Read target AGENTS, roadmap/index, plan guide, architecture/strategy, #46/#47,
  PR #50 merge/review/checks, career/payroll, milestone/inverse/funding engine,
  route/dashboard and synthetic fixtures. No nested instructions found.
- Separate clean checkout from main `429a5f4a26e0e7e584658f3a4dcc4fdf25339091`,
  credential-free origin and expected branch verified. Automation bundle untouched.
  Storage: 136 GB and more than 11 million inodes free. No private config read.
- Reuse the career materializer and extract shared forward constraints from FIRE
  evaluation; existing milestone response shape is preserved. No new payroll model.
- Bound search to supported gross relations, explicit cap/resolution, 61 dates,
  2 million simulated months and 30 seconds. Report unavailable remaining points,
  sampled reversals, cap exhaustion and adjacent lower failures without global claims.
- Initial focused checks exposed floating-point assertion precision and incomplete
  synthetic stress metadata; corrected the fixtures/assertions without weakening
  cent reconciliation or product constraints. Export tests target new analysis
  fields rather than the pre-existing exported employment-income ledger field.
- Validation and independent review pending; owner-only readiness/merge/deploy.
- Final validation: 783 tests in 48 files, typecheck, lint, production build,
  Compose config and all eight production HTTP export checks passed.
- Production Chromium passed at 390px and 1440px with synthetic baseline
  interception and real projection HTTP: opt-in calculation, expanded job controls,
  chart/accessible table, no panel/control overflow, opt-out and no runtime exceptions.
  The reproducible test uses a temporary browser profile/config/cache, cleaned on exit.
- Analytical and full-engine fixtures cover zero/capped/unavailable boundaries,
  fresh adjacent failure checks, tax/CPP/EI thresholds, RRSP earned room/withholding,
  unchanged prefixes, CPP guard, debt/reserves/terminal floor, adverse return paths,
  month-end real-dollar indexing, temporary overrides and export privacy.
  Nonmonotonic counterexamples are evaluator-grid tests, not a financial proof of
  monotonicity. The UI explicitly disclaims a global minimum across unsampled islands.
- Local Docker build failed with permission denied at the Docker socket. No
  escalation; hosted exact-head Docker/CI and independent review remain required.
- Generated next-env build changes were restored; no unignored build/scratch output
  retained. Git author metadata is supplied per command using existing OpenHands
  attribution because the checkout has no configured identity; Git config unchanged.

- Published draft PR #51 from implementation commit `7d74844`. This documentation
  update records the PR; request `openhands-review` after pushing its final head.
  Current hosted checks and independent review state remain on GitHub.

## PR #51 review correction

- Resumed the clean existing branch at requested head
  `6241287e16054c3af0857f148db3abc551518433`; main remains `429a5f4`.
  PR #51 is the only open implementation PR; no new PR or deployment.
- Read current issue, discussion, both reviews, both inline findings and checks
  directly from GitHub. Original-head CI and Docker pass. Re-read shared AGENTS,
  WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands integration rules at
  `f3e619116a87fa872269460aa70c74ef9157ee4f`, plus target AGENTS and roadmap/index.
  Current issue body SHA-256 (gh body output including trailing newline):
  `6b1e59d4fe3146a0b40ef2ccb799426d4aa1fe43162f1f795446c43b9d2fc07e`.
- Corrected shared FIRE/income eligibility for optional cash/room-capped personal
  savings. Kept unchanged ordinary flows, mandatory withholding, required career
  savings, outflow, withdrawal and terminal-floor constraints.
- Applied the recorded reserve decision: allow recovered historical buildup,
  require recovery before later transition, and retain subsequent/retirement checks.
  Synthetic cash-cap and recovered-reserve retirement boundaries match ordinary
  forward terminal assets (270,000 and 220,000 respectively); month flows match.
  A later retirement reserve breach still fails with its actual month and amount.
- Both inline findings addressed: each failed income trial now retains dated,
  categorized, quantified evidence and a next action, including early-stopping
  debt failures. Living-cost evidence describes its own funding constraint.
  Income and FIRE evidence show amounts; search qualifications remain intact.
- Scope remains projection domain/types, existing components, tests and plan docs.
  Scenario comparison summary/link changes are directly implicated by the
  acceptance hold's request to discover ordinary pay and retirement controls.
  Search limits/technical assumptions remain collapsed; no broader UI overhaul.
- Initial new tests exposed an incorrectly assumed early-retirement pass (a later
  reserve breach is real) and ordinary projection normalization in a fixture.
  Corrected test setup/expectations without relaxing safeguards. The first full
  suite also identified old UI label assertions; updated those assertions.
- Final executed validation: 792 tests across 48 files, typecheck, lint, production
  build, Compose config, synthetic production Chromium at 390px and 1440px,
  and eight production HTTP export checks pass. Browser checks include real API
  failure diagnostics, collapsed evidence, expanded controls and opt-out.
- Local Docker build denied access to /var/run/docker.sock; no escalation.
  New-head hosted Docker/CI and independent review remain required. Restore
  generated next-env declaration; retain only ignored build/dependency output.
  Issue #48 remains subject to owner deployed acceptance after merge.

## PR #51 opening-transition correction

- Continued from clean exact head `47d435a05c4954167227257f5e62712654eb24f8`
  on the existing branch. Current issue, all reviews/inline comments/discussion and
  checks read directly from GitHub. The latest independent review confirms the
  prior two fixes and identifies one remaining opening-reserve defect.
- Shared policy revision remains `f3e619116a87fa872269460aa70c74ef9157ee4f`;
  the previously read shared instructions still apply. Re-read target AGENTS,
  relevant roadmap/index and affected engine/evaluator/tests. Main and the issue
  body hash recorded above are unchanged. PR #51 remains the only open PR.
- Bounded scope: shared reserve calculation, career eligibility, existing synthetic
  tests/browser/API checks and roadmap/index. No dependencies, workflows, private
  configuration, new PR, readiness, merge or deployment changes.
- Reuse the engine's reserve-account, indexed-target and operating-cash calculation
  for opening eligibility. Immediate transitions now fail before salary, returns
  or events can refill the reserve. Later-transition and subsequent-month checks
  remain intact; ordinary forward monthly calculations use the same extracted rule.
- Regressions cover immediate income and Full/Coast/Barista candidates, first-month
  salary replenishment, funded-opening and recovered-later controls, and shared
  versus separate operating-cash reserve accounts. API and production-browser
  checks retain the opening month and quantified 1,000 reserve shortfall.
- Executed: 797 tests in 48 files, typecheck, lint, production build, Compose,
  production Chromium at 390px/1440px and eight HTTP export/privacy checks pass.
  Local Docker build denied socket access; no escalation. Hosted new-head
  CI/Docker and independent exact-head review remain required.
- Prior independent findings need no further changes: the latest review confirms
  their fixes, and the full regression suite still passes. Owner deployed
  acceptance remains pending after merge; #48 stays open.


## Issue #52 execution record

- Live issue SHA-256 matched `8a4d9b3fc483b04610fdc46dca9f8f11dedced79995176f2532d72504be155fe`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and OpenHands/ChatGPT guidance
  at `f3e619116a87fa872269460aa70c74ef9157ee4f`; read target AGENTS, roadmap/index,
  architecture/strategy, #48 discussion, PR #51 review history and affected code/tests.
- Separate clean target checkout and credential-free origin verified before edits.
  Main was `4fb152ee5c3cad763bb36be685e4ccba6479a338`; automation bundle untouched.
- Baseline CPU profile identified unnecessary report aggregation/cloning and repeated
  tax work. Funding-only checks now skip report construction. Debt liquidation
  previews run only when debt exceeds current cash; withdrawal previews reuse the
  unchanged embedded tax calculation. No formula, solver precision, sample count,
  annual grid coverage or request budget was relaxed.
- Existing phase schema preserves working spending and personal saving, including
  clipping/indexing and explicit account overrides. No employer terms are inferred.
  Reserve protection ends at full retirement, with required outflows/floor retained.
- Repeatable benchmark: `node --import tsx tests/career-analysis-performance.ts`.
  Synthetic ages 40–95, retirement 65, 26 annual grid points, four accounts,
  annual Canadian tax, statutory RRIF, taxable distributions/ACB, mortgage and three
  spending phases. Baseline was instrumented only to count simulations in an
  isolated main worktree. Measurements are local wall times, not service guarantees.

| Case | Main income elapsed / completed / simulations / payload | Revised income elapsed / completed / simulations / payload |
|---|---|---|
| Fundable | 30.045s / 15 of 26 / 543 / 138,901 bytes | 12.318s / 26 of 26 / 675 / 50,789 bytes |
| Unfundable terminal floor | 30.035s / 19 of 26 / 513 / 171,688 bytes | 12.058s / 26 of 26 / 675 / 47,862 bytes |

- Main FIRE: 6.418s/78 candidates (all not found); revised: 1.649s/65 candidates,
  all three conditional milestones found. Negative floor: main 6.225s, revised
  1.966s, all 78 candidates tested and no passing milestone. Changed results reflect
  the deliberate funding/preset corrections, not just performance changes.
- Browser requests require explicit calculation, retain stale-result invalidation,
  and prevent resubmission during a calculation. Compact income evidence retains
  range endpoints and boundary/failure witnesses plus sample counts. Work counts
  charge each invoked simulation's full horizon even when it stops early.
- Production HTTP benchmark: income 11.041s (fundable) / 10.381s (negative), all
  26 points complete in each; FIRE 1.542s / 1.774s. Same counts and payloads as above.
- The complete ordinary long-horizon projection deep-equals main's result, including
  report and financial fields. No ordinary projection/export behavior change found.
- Chromium production acceptance passed at 390px and 1440px: 26-point chart/table,
  expanded assumptions, negative reserve evidence, opt-out and no runtime exceptions.
  Repeated edits during calculation made only one income request; a 20ms browser
  heartbeat continued. A harness selector initially matched another disabled button;
  correcting it allowed the intended busy-state check to run. Firefox is not installed;
  no Firefox acceptance or cause of the reported crash is claimed.
- Local Docker build was attempted and denied at the Docker socket. No escalation
  or waiver; exact-head hosted Docker must pass. Compose config and all eight
  production HTTP export/privacy checks passed. Final repository checks and
  independent review status are recorded below.

- Final local checks: 805 tests across 48 files, typecheck, lint and production build
  passed. Focused regressions include funded retirement spend-down, real outflow and
  floor failures, opening/recovered/working reserves, multi-phase monthly parity,
  mortgage/saving and explicit overrides, independent payroll/adjacent salary
  checks, request budgets, repeated edits, tax-preview parity and export privacy.
- Git identity was absent; commits use the existing OpenHands bot attribution via
  per-command environment variables without changing Git configuration.
- Draft PR #53 is open and `openhands-review` was applied through the repository
  labels API. This documentation-only handoff records publication; request review
  of the resulting current head. Hosted Docker/CI and independent exact-head review
  must confirm it; #48 remains
  open for owner deployed acceptance. No merge, deployment or Git Sync performed.

### PR #53 review evidence correction

The review of `c64f381a0cf73d6762b42e030be747be59275ba6` found no material
calculation/security defect and requested retained production UI evidence. This
revision changes only the existing browser acceptance harness and evidence/docs;
financial and application code remain unchanged.

Run after `npm run build`:
`CAREER_EVIDENCE_DIR=docs/screenshots/issue-52 node --import tsx tests/employment-income-browser.ts`.
The harness runs the production standalone server and Chromium, intercepting only
baseline/config reads with named synthetic fixtures. Projection POSTs use the real
production route. Captures are panel crops, retaining the entire panel beyond the
viewport; viewport widths are 390 and 1440 pixels. No private config is loaded.

| State | Mobile income | Desktop income | Mobile FIRE | Desktop FIRE |
|---|---|---|---|---|
| Busy during edits | [Capture](../docs/screenshots/issue-52/income-390-busy-edited.png) | [Capture](../docs/screenshots/issue-52/income-1440-busy-edited.png) | [Capture](../docs/screenshots/issue-52/fire-390-busy-edited.png) | [Capture](../docs/screenshots/issue-52/fire-1440-busy-edited.png) |
| Completed | [Capture](../docs/screenshots/issue-52/income-390-completed.png) | [Capture](../docs/screenshots/issue-52/income-1440-completed.png) | [Capture](../docs/screenshots/issue-52/fire-390-completed.png) | [Capture](../docs/screenshots/issue-52/fire-1440-completed.png) |
| Stale after edit | [Capture](../docs/screenshots/issue-52/income-390-stale.png) | [Capture](../docs/screenshots/issue-52/income-1440-stale.png) | [Capture](../docs/screenshots/issue-52/fire-390-stale.png) | [Capture](../docs/screenshots/issue-52/fire-1440-stale.png) |
| Expanded failure evidence | [Capture](../docs/screenshots/issue-52/income-390-failure.png) | [Capture](../docs/screenshots/issue-52/income-1440-failure.png) | [Capture](../docs/screenshots/issue-52/fire-390-failure.png) | [Capture](../docs/screenshots/issue-52/fire-1440-failure.png) |

[Capture transcript and HTTP response statuses](../docs/screenshots/issue-52/evidence.json)
record rendered synthetic text and projection request counts. The executable
assertions check one submission per analysis despite edits, stale-result removal,
26 income rows, responsive browser heartbeat, failure disclosure and no runtime
exceptions. FIRE failure captures expand candidate evidence; missing Coast/Barista
templates are explicitly unavailable in that negative fixture.

Validation: 805 tests/48 files passed on rerun; typecheck, lint, production build,
Compose configuration and eight production HTTP export/privacy checks passed.
The first full-suite run alongside build/browser workloads failed a dashboard
view-switch assertion; the subsequent full run passed without code changes.
Local Docker build remains denied at the Docker socket; hosted checks must verify
the new head. Firefox is unavailable. Independent exact-head review and owner
acceptance under #48 remain pending; no merge or deployment is authorized here.

## Issue #54 execution record

- Live issue body hash matched the trusted contract. Read shared AGENTS, WORKFLOW,
  AUTHORITY, ENGINEERING and OpenHands/ChatGPT guidance at
  `f3e619116a87fa872269460aa70c74ef9157ee4f`; read target AGENTS, roadmap/index,
  plan guide, #48/#52 history and affected dashboard, analysis and test code.
- Verified a separate clean checkout at main `198ad5d`, credential-free origin and
  `openhands/issue-54`. The running automation bundle was not modified.
- Existing local analysis state is retained beside shared dashboard inputs; only
  the selected view renders. Hash links encode page names only and preserve
  back/forward without baseline reads or solver requests. No new store or shell.
- Income summaries show exact returned gross/net and living-cost points, with
  capped/unavailable work distinguished. FIRE summaries retain conditional dates,
  editable salaries and dashboard markers. Capacity uses existing monthly phase
  outputs and now waits for explicit calculation after edits.
- Initial checks caught outdated navigation assertions and a synthetic browser
  fixture missing its working spending phase. Corrected the implicated tests and
  fixture, retaining assertions and financial validation. No engine changes.
- Validation results and publication are recorded in the draft PR. All browser
  fixtures and captures are synthetic; no private configuration was read.
- Final local checks: 807 tests in 49 files passed; the strengthened dashboard
  marker regression also passed separately. Typecheck, lint, production build,
  Compose config and eight production HTTP export/privacy checks passed.
- Production Chromium passed at 390px and 1440px: exact summary/response parity,
  tested-age selection without requests, direct links, back/forward, in-flight
  state, temporary override retention, keyboard Tab/Enter/Escape, no overflow or
  browser storage, unavailable cases, busy/stale states and ordinary print view.
  Screenshots are refreshed from the production build using real synthetic POST
  results; only baseline/config reads are intercepted. No Firefox claim is made.
- Docker build was attempted and denied access to `/var/run/docker.sock`; hosted
  exact-head Docker and independent review remain required. No escalation or waiver.

### Synthetic production captures

Run after `npm run build`:
`CAREER_EVIDENCE_DIR=docs/screenshots/issue-54 node --import tsx tests/employment-income-browser.ts`.

| Page/state | Mobile (390px) | Desktop (1440px) |
|---|---|---|
| Career summary | [Capture](../docs/screenshots/issue-54/income-390-completed.png) | [Capture](../docs/screenshots/issue-54/income-1440-completed.png) |
| Career busy | [Capture](../docs/screenshots/issue-54/income-390-busy-edited.png) | [Capture](../docs/screenshots/issue-54/income-1440-busy-edited.png) |
| Career stale | [Capture](../docs/screenshots/issue-54/income-390-stale.png) | [Capture](../docs/screenshots/issue-54/income-1440-stale.png) |
| Career unavailable | [Capture](../docs/screenshots/issue-54/income-390-unavailable.png) | [Capture](../docs/screenshots/issue-54/income-1440-unavailable.png) |
| Career chart/evidence | [Capture](../docs/screenshots/issue-54/income-390-details.png) | [Capture](../docs/screenshots/issue-54/income-1440-details.png) |
| Career failure evidence | [Capture](../docs/screenshots/issue-54/income-390-failure.png) | [Capture](../docs/screenshots/issue-54/income-1440-failure.png) |
| FIRE summary | [Capture](../docs/screenshots/issue-54/fire-390-completed.png) | [Capture](../docs/screenshots/issue-54/fire-1440-completed.png) |
| FIRE busy | [Capture](../docs/screenshots/issue-54/fire-390-busy-edited.png) | [Capture](../docs/screenshots/issue-54/fire-1440-busy-edited.png) |
| FIRE stale | [Capture](../docs/screenshots/issue-54/fire-390-stale.png) | [Capture](../docs/screenshots/issue-54/fire-1440-stale.png) |
| FIRE failure evidence | [Capture](../docs/screenshots/issue-54/fire-390-failure.png) | [Capture](../docs/screenshots/issue-54/fire-1440-failure.png) |
| Spending capacity | [Capture](../docs/screenshots/issue-54/capacity-390-completed.png) | [Capture](../docs/screenshots/issue-54/capacity-1440-completed.png) |
| Capacity unavailable | [Capture](../docs/screenshots/issue-54/capacity-390-unavailable.png) | [Capture](../docs/screenshots/issue-54/capacity-1440-unavailable.png) |

[Capture text and HTTP status evidence](../docs/screenshots/issue-54/evidence.json).

## Issue #56 execution record

- Live issue body matched SHA-256
  `4e75699631e6aa93cd39acb1b146a299bf848550f5f60bd5b0407df83b80b655`.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and ChatGPT/OpenHands
  guidance at `f3e619116a87fa872269460aa70c74ef9157ee4f`, target AGENTS,
  roadmap/index, architecture, #54/PR #55 review and merge evidence, #48,
  existing views/hooks, preset construction, request contracts and affected tests.
- Separate clean checkout, expected identity/branch, credential-free origin and
  main baseline verified before editing. No private configuration accessed.
- Career income constructs the existing Ontario gross illustration automatically,
  uses the active retirement target and a 500,000 gross ceiling, and defaults its
  summary to an available tested age when possible. Exact tested-age selection
  never recalculates. Explicit template/editor overrides remain authoritative.
- FIRE uses visible hypothetical 100,000/60,000 gross starting salaries across all
  applicable illustrative phases, retaining the existing dated spending and
  investment assumptions. Explicit advanced templates are preserved. Full FIRE
  uses no hypothetical salary; incomplete baseline inputs still return API errors.
- Capacity defaults to every eligible explicit retirement period. Advanced
  deselection is optional; summaries use returned monthly totals and differences.
- Enable controls removed. Each page has one primary Calculate action, optional
  Advanced settings and Calculation details. Edits/navigation do not submit work;
  stale/late responses are suppressed and shared temporary state remains intact.
- Initial checks caught a JSX typo, obsolete test queries, and an incorrect test
  assumption that an invalid missing-employment baseline could calculate. Corrected
  these without changing financial behavior or weakening validation.
- Final local validation: 815 tests in 49 files passed; typecheck, lint,
  production build, Compose configuration and all eight production HTTP/export
  privacy checks passed. A focused navigation/capacity check also passed.
- Production Chromium acceptance passed at 390px and 1440px with fresh synthetic
  baselines and the real projection HTTP route. Verified one-click defaults,
  response parity, salary/age edits, busy/stale/error states, multiple retirement
  periods, navigation/back/forward/direct links, keyboard navigation, overview
  print visibility, no overflow, no unexpected requests and empty browser storage.
- Inspected desktop/mobile initial, completed, busy and failure captures. Retained
  only synthetic evidence in `docs/screenshots/issue-56/`; no private values.
  Screenshot review prompted primary button styling and consolidated caveats.
- Restored the generated next-env change; other build/dependency artifacts are
  ignored. Git identity uses the existing OpenHands attribution per command,
  without changing Git configuration.
- Local Docker build was attempted and denied at the Docker socket. No escalation;
  existing hosted Docker must pass on the final head. #48 financial acceptance,
  independent first-use review and owner-controlled merge/deployment remain separate.

- Published draft PR #57 from tested implementation `57bc28f`. This documentation
  follow-up records the link; apply `openhands-review` after pushing the final head.

## Issue #58 execution record

- Verified the live issue SHA-256 against the trusted dispatch and read shared
  AGENTS/WORKFLOW/AUTHORITY/ENGINEERING/ChatGPT/OpenHands at `f3e6191`, target rules,
  roadmap/index, architecture, relevant source and #48/PR #57 history.
- Clean main `8dc9e7f` in a separate checkout; expected identity, credential-free
  origin and `openhands/issue-58` verified before edits. Automation bundle untouched.
- Reused Overview's drawer and InfoTooltip, report surfaces and chart colors.
  Charts are visible; detailed evidence is one flat disclosure per page. Settings
  preserve temporary state and require explicit Calculate after edits.
- Annual job-change choices exclude sub-year endpoints; the full exact grid and
  failures remain in the short-period audit, with visible omitted-result counts.
  Annualized gross and monthly rate equivalents are distinguished from actual
  partial-year take-home. No financial engine, API/schema or policy changed.
- Synthetic annual-tax investigation reconciles passing/adjacent failing income
  with ordinary projections within one cent. Cap changes show a search bound,
  not assumed income. Funded/near-funded FIRE and joint-capacity cases agree;
  see `docs/retirement-strategy.md` for numerical evidence and limitations.
- Initial validation caught old disclosure assertions, a below-minimum font size,
  JSX syntax and an assertion comparing raw evidence with a rounded report.
  Corrected these without weakening financial safeguards or existing test budgets.
- Local Docker build was attempted and denied at `/var/run/docker.sock`; no
  escalation or waiver. Compose config passed. Hosted Docker must verify the
  eventual exact PR head; independent review and #48 owner acceptance remain pending.
- Final local checks: 821 tests in 49 files passed, plus final focused presentation
  checks. Typecheck, lint and production build passed. All eight production HTTP
  export/privacy checks passed. Chromium passed at 390px and 1440px against the
  production server/real projection API, including editable drawers, stale-result
  removal/restoration without submissions, Escape/focus return, navigation,
  print visibility, no overflow/storage and exact near-miss response amounts.
- Inspected synthetic desktop Overview, all three pages and their drawers, plus
  near-funded FIRE/capacity captures. Retained evidence in `docs/screenshots/issue-58`.
  Removed scratch source and restored generated next-env changes; dependency/build
  outputs are ignored. No private configuration was accessed.

### PR #59 keyboard review correction

- Recovered clean exact head `c79caab` and current review/discussion/checks directly
  from GitHub; shared policy remains `f3e6191`. CI and hosted Docker passed on that
  reviewed head. The single material finding was focus escaping Career settings
  because closed payroll details contributed hidden links and omitted the summary.
- Updated the shared focus helper to include native summary controls and exclude
  disabled, negative-tabindex, hidden/inert and closed-disclosure descendants.
  No financial, API, layout or dependency changes.
- Added production Chromium forward and reverse Tab wrapping assertions with payroll
  details both closed and open, at 390px and 1440px, alongside existing drawer edits,
  Escape/focus return, navigation, stale state, projection parity and print checks.
- Revision validation: 821 tests passed; typecheck, lint, production build, Compose
  and all eight HTTP export/privacy checks passed. Local Docker remains denied at
  its socket; hosted Docker and independent review must verify the revised head.

## Issue #60 execution record

- Verified live issue body SHA-256 against the trusted dispatch and read comments,
  PR #59 and #48. Shared rules read at `f3e619116a87fa872269460aa70c74ef9157ee4f`:
  AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides.
- Read target AGENTS, roadmap/index, retirement strategy and affected UI, engine,
  baseline audit and synthetic tests. No private configuration accessed.
- Scope is the existing analysis components, dashboard audit prop, CSS, directly
  implicated tests/browser captures and existing roadmap/index/strategy documents.
- Long-horizon Canadian-tax fixtures show rising baseline salary boundaries and
  lower requirements after funded early accumulation. No financial rule change.
  Fixed optional contributions and cash-constrained career contributions differ;
  matching the existing policies restores forward/inverse cent parity.
- Production build and Compose configuration passed. Local Docker build was denied
  access to `/var/run/docker.sock`; hosted exact-head Docker remains mandatory.
- Full suite passed: 825 tests in 49 files. Typecheck, lint, production build,
  Compose and all eight production HTTP export checks passed. The final RRSP-room
  fixture refinement passed both focused front-loading cases plus typecheck/lint.
- Production Chromium passed at 390px and 1440px with actual API parity, shared
  near-miss, mixed unavailable/failure, success, drawers, stale state and navigation.
  Captures are in `docs/screenshots/issue-60`; desktop images were visually inspected.
  The first browser attempt used an invalid no-employment fixture; replacing it with
  a valid age-65 payroll-unavailable fixture resolved the harness timeout.
- Hosted CI/Docker and independent review remain PR gates. Independent reviewer
  must repeat fresh first use and inspect the exact head; no merge or deployment.

## Issue #62 execution record

- Verified the live issue body against the trusted SHA-256 and read comments,
  #48, PR #61 and its review, target rules, roadmap/index, architecture, financial
  materializers/evaluators and relevant tests. Shared AGENTS/WORKFLOW/AUTHORITY/
  ENGINEERING and ChatGPT/OpenHands guidance read at `f3e6191`.
- Separate clean checkout at current main; expected repository and branch verified.
  Credential-free origin; automation bundle and private configuration untouched.
- Fixed-salary evaluation and temporary early saving use the existing monthly
  engine. Deposits follow existing routes, room, withholding, cash and reserve
  checks. No invented income or automatic investment of all surplus.
- Synthetic example: CAD 40,000 salary at age 45, chosen retirement goal 55 (original plan 50),
  and CAD 500 additional saving monthly before the change. Earliest funded annual
  retirement moves from 57 to 53. Independent forward checks fail at 56/52 and
  pass at 57/53 respectively. The chosen age 55 fails with current saving and passes
  with funded extra saving. This is a synthetic illustration, not personal advice.
- Negative cases cover insufficient cash/room, already-invested surplus, missing
  terms, opening reserves, insufficient workplace withholding, no passing age,
  and a later job change worsening the retirement goal. Simple and advanced
  allocation and realistic Canadian annual-tax ledgers are exercised.
- Production desktop captures are in `docs/screenshots/issue-62/`. Actual API
  responses back salary, saving, FIRE and spending amounts. Browser checks cover
  fresh use, extra-saving edits, busy/stale results, drawer keyboard wrapping,
  navigation, print and no browser persistence. No mobile redesign or Firefox claim.
- Initial checks caught outdated UI assertions and invalid synthetic waterfall/
  employer-source fixtures; corrected within scope without relaxing safeguards.
  Screenshot review led to a compact desktop input row and side-by-side comparisons.
- Local Docker build was denied at its socket; Compose configuration passed.
  Hosted Docker on the final head remains required, with independent review and
  owner acceptance separate from implementation delivery.
- Final local validation: 831 tests in 49 files passed. The final analysis wording
  checks passed all 26 UI tests, and the strengthened age-55 early-saving comparison
  passed its focused regression. Typecheck, lint, production build, Compose,
  production desktop Chromium and eight HTTP export/privacy checks passed.
- Application and financial diffs were self-reviewed separately; this is not
  independent review. The draft PR requests fresh desktop use and exact-head
  review through `openhands-review`. No readiness, merge or deployment action.

- PR #63 review correction: include the supported retirement endpoint in the
  annual search when the job-change age is fractional. The synthetic age-40.5
  job at CAD 14,000 fails at 41.5, 42, 42.5 and 43.5 but passes at 44; the result
  reconciles with an independent forward evaluation and the page displays 44.
  Focused domain/API/UI regressions passed (47 tests). No financial policy or
  saved-plan changes. Exact-head independent review will be requested again.

- Review correction validation: 833 tests in 49 files passed; both new fractional
  age regressions passed again after the test's nullable-value assertion was
  clarified. Typecheck, lint, production build, production desktop browser checks,
  eight HTTP/export privacy checks and Compose validation passed. Local Docker
  remains denied at its socket; hosted checks on the revised head are required.

## Issue #64 execution record

- Live issue body matched trusted SHA-256
  `c517c11a51c2a631d7d3adebb8ff37b96c13780288a4c5f0fa3930c17e0416b3`.
  Shared rules remain at `f3e619116a87fa872269460aa70c74ef9157ee4f`; AGENTS,
  WORKFLOW, AUTHORITY, ENGINEERING and both integration guides were read in the
  original attempt. Recovered current target rules, roadmap/index, #48 and PR #63.
- The earlier attempt made no changes after encountering another repository at
  the generic checkout path. This continuation uses the dedicated target path;
  the other checkout and automation bundle remain untouched. Verified clean main,
  expected origin and issue branch before editing. No private configuration read.
- Immediate job changes can show an explicit external-cash opening reserve
  hypothetical, including allocation across shared/separate operating and reserve
  targets. Original assets and later funding checks are preserved. Later job-change
  options use the existing actual-plan search, without hypothetical cash.
- FIRE reuses the existing Full FIRE materializer, retirement requirement and
  joint discretionary capacity. Asset amounts are additional assets at retirement
  in today's dollars with the projected account mix, not contributions available
  today. Whole-dollar reference budgets are rechecked through the full evaluator.
  Earlier working-life failures block claims that retirement-only changes suffice.
- Both paths share the existing 30-second/two-million-month bounds. No optimizer,
  financial tolerance, required-payment waiver, new dependency or saved-plan change.
- Focused checks verify penny/modest/material gaps, separate actual/conditional
  ledgers, later reserve protection, independent asset and adjacent-cent runs,
  joint budgets, salary invariance, alternate goals, explicit stress and unavailable
  calculations. Initial fixture errors and outdated wording assertions were
  corrected without changing funding rules or test limits.
- Local Docker build was attempted and denied access to its socket. Compose config
  passed. Hosted exact-head Docker remains required; no privilege escalation.
- Final local validation: 848 tests in 49 files passed. Typecheck, lint,
  production build, Compose config and eight production HTTP export/privacy
  checks passed. Production Chromium at 1440px passed reserve gaps of one cent,
  1,000 and 100,000, immediate/later changes, actual/conditional API parity,
  near-funded FIRE adjustments, large Coast salary edits, positive/mixed outcomes,
  drawers, stale responses, navigation, print and browser-storage checks.
- Synthetic annual-tax example: a 5,000 ending-floor gap requires 1,902.90 extra
  retirement assets or a verified 7/month spending reduction at the selected age.
  A Coast salary change to 900,000 leaves the remedy unchanged. Desktop captures
  were visually inspected; no private data or configuration was accessed.
- Reviewed domain and application diffs separately. This is self-review, not the
  independent exact-head review requested after draft publication. Hosted CI and
  Docker must pass on that head. No readiness, merge or deployment claim.
- Restored generated next-env output. Build/dependency artifacts are ignored.
  Commit attribution uses existing OpenHands identity through command environment,
  without changing Git configuration.

- Published draft PR #66 from tested implementation `7b2bde9`. This documentation
  update records the link. Apply `openhands-review` to the final pushed head;
  hosted checks and independent review remain gates, with #48 acceptance separate.


## Issue #65 execution record

- Live issue body SHA-256 matched the trusted dispatch contract. #64 merged in
  PR #66; current main and an empty open-PR list were checked before work.
- Read shared AGENTS, WORKFLOW, AUTHORITY, ENGINEERING and both integration guides
  at `f3e619116a87fa872269460aa70c74ef9157ee4f`; read target AGENTS, roadmap/index,
  architecture, retirement strategy and relevant engine/UI/tests.
- Reviewed WalletBurst, Fidelity Canada, FCAC and Canadian Retirement Income
  Calculator references. The linked Barista reference returned HTTP 502; its
  requested employment/portfolio split was checked against the existing ledger.
- Baseline production browser workflow passed before implementation, using only
  synthetic inputs. Inspected actual analysis screens. No private config accessed.
- Reused #64 remedies and existing integer boundary search. The new saving search
  first bounds affordability so an unaffordable high contribution cannot hide a
  smaller feasible amount. Actual additional deposits exclude already-invested
  surplus; cash, reserve and room checks remain intact.
- Cross-page job selection requires exact monthly flow equality between the career
  evaluator and ordinary projection; unsupported differences are explained instead
  of silently changing the plan. No config is saved by this action.
- Coast asset targets are restricted to existing taxable investment accounts;
  direct registered additions are rejected by the engine and not bypassed.
  Already-funded Coast balances are verified passing balances, not claimed minima.
- Local validation: full suite 860/860 tests in 49 files; final Career control
  refinement also passed all 9 focused UI tests. Typecheck, lint, production build,
  Compose config, expanded production desktop workflow and eight HTTP export/privacy
  checks passed. Local Docker build was denied at the socket; hosted exact-head
  Docker must pass before readiness. Synthetic screenshots are in
  `docs/screenshots/issue-65/`.
- Independent unfamiliar desktop acceptance belongs to the separate reviewer.
  This implementation run does not claim independent review or owner acceptance.

- Remaining capability limits for #65: this PR does not jointly re-solve salary
  and asset additions when extra taxable assets introduce working-life taxes that
  invalidate the initial living-cost salary. Those Coast targets are unavailable,
  with the tested funding blocker. It also does not minimize already-funded Coast
  balances. These cases remain explicit follow-through, not whole-plan acceptance.
  No hypothetical extra pre-change income/spending reduction is certified; the
  current-income saving bound and supported later-job salary alternatives are used.

- Published draft PR #67. Hosted checks must reconcile its final head; automation
  owns independent review requests and labels. No merge or deployment performed.

### PR #67 hosted validation correction

- Hosted Docker passed at `0aab1f6`; CI run `46361907814` failed four existing
  test time budgets: two config-sync dashboard cases (5 seconds) and two
  long-horizon front-loading cases (30 seconds). 856 other tests passed.
- Scoped the config launcher query to its header buttons and retained the
  accessible-name assertion. Kept actual sync handlers, file activation, baseline
  refresh, click blocking and all existing time limits.
- The long-horizon cases now use the existing forward-only evaluator for their
  terminal-value assertions instead of repeatedly solving unrelated inverse asset
  requirements. All funding, adjacent-salary, ledger, unchanged-prefix and
  front-loading assertions remain, with the same 30-second budget.
- These directly implicated test-file corrections are within #65 validation scope;
  no workflow, dependency, permission or financial-policy change was made.

### PR #67 fixed-target readiness correction

- Preserve known active-plan funding and the ordinary projection's asset requirement
  when a fixed retirement spendable-cash target disables phase-budget adjustment.
  The target restriction remains; Overview only offers a budget alternative when
  one was verified.
- Real API/Overview regressions cover two funded fixed targets and an unfunded
  ending-balance goal, reconcile asset requirements, retain the target limitation,
  and check source-input preservation.
- Independent unfamiliar first-use desktop acceptance remains outstanding, together
  with the previously documented capability limits. This correction is not whole-
  planner acceptance.
- Validation: 868 tests across 49 files, typecheck, lint, production build, Compose,
  production Chromium journey and eight HTTP export/privacy checks passed. Local
  Docker socket access was denied; hosted exact-head Docker remains required.

### PR #67 future Coast transition balances

- Independent review 6114109158 completed the previously missing unfamiliar
  production desktop journey before code inspection, including live API/monthly
  reconciliation. It found missing per-account callback balances at future Coast
  transitions (4740641815); independent acceptance remains subject to this fix.
- Monthly callbacks now capture actual account balances. Future Coast investment
  progress and proportional taxable additions use those balances in today's
  dollars. Missing or incomplete captures report unavailable, never zero.
- Funded/unfunded future-date regressions reconcile the monthly ledger and
  aggregate balance sheet, unequal taxable balances and inflation, unchanged
  accumulation, no Coast contributions/withdrawals, and passing/adjacent-failing
  additions. The review's age-58 reproduction now reports $570,213.86 invested.
- Existing capability limits and #48 owner financial acceptance remain open.
- Validation: 871 tests across 49 files, typecheck, lint, production build, Compose,
  production Chromium journey and eight HTTP export/privacy checks passed. Local
  Docker was denied at the socket; hosted exact-head Docker remains required.

## Issue #68 validation and comprehension evidence

- Full suite: 875 tests in 49 files passed (55.33 seconds). Subsequent narrow
  presentation corrections passed all 33 affected UI tests, then all 10 Career
  tests after removing duplicate reserve-status text. The prior final typecheck
  and build success claim was incorrect: hosted CI at `c1f3419` found TS2339 in
  the Career summary. Browser/export evidence below used the preceding build;
  the correction validation recorded below supersedes that build claim.
- Initial 1440px production Chromium journey passed with actual projection responses:
  funded/underfunded budgets, configured downside, shared temporary Barista plan
  across all four pages, low salary, additional saving, later retirement, reserve
  top-ups and subsequent failures, unavailable results, stale/busy state, drawers,
  navigation, print and browser storage. Eight production HTTP export/privacy
  checks passed. All fixtures and screenshots are synthetic.
- Read and visually compared the four baseline pages before edits and final output.
  Screenshot artifacts extend the existing browser evidence directory only; they
  are acceptance evidence for the scoped presentation change, not a new report.

| Page | Before | After | Decision visible without opening calculation details |
|---|---|---|---|
| Overview | [Before](../docs/screenshots/issue-68/overview-before.png) | [After](../docs/screenshots/issue-68/overview-after.png) | Retiring at 42 needs $1,902.90 extra at retirement or the verified $3,993/month budget, $7 below planned. |
| FIRE | [Before](../docs/screenshots/issue-68/fire-before.png) | [After](../docs/screenshots/issue-68/fire-after.png) | At age 40, independent options include Coast with $100,000 invested and $12,800/year gross, a $60,000/year job, or full retirement with a $72,000 asset surplus. Barista uses no investment withdrawals in this example. |
| Career | [Before](../docs/screenshots/issue-68/career-before.png) | [After](../docs/screenshots/issue-68/career-after.png) | The $60,000 salary fails the chosen ages; $82,600/year is a verified alternative with current saving. Starting take-home and average deposits are explicitly different quantities. |
| Spending | [Before](../docs/screenshots/issue-68/spending-before.png) | [After](../docs/screenshots/issue-68/spending-after.png) | The selected short retirement horizon funds the planned lifestyle; the amounts by age relate affordable totals, planned allowances and room for more spending. The original chart and historical categories remain. |

- [Conditional reserve failure](../docs/screenshots/issue-68/career-reserve-failure.png):
  a one-time external $1,000 does not resolve the subsequent $1,000 reserve
  shortfall in the first month; no recurring spending cut is certified.
- [Underfunded spending](../docs/screenshots/issue-68/spending-underfunded.png):
  $3,993.90/month capacity versus $4,000 planned; needs stay $3,200 and wants
  fall by $6.10. Overview retains its separately verified whole-dollar reference.
- [Configured downside](../docs/screenshots/issue-68/overview-downside.png):
  active path and constant-return comparison remain separate deterministic results.
- New API-backed UI checks reconcile Coast and Barista amounts, zero/positive
  withdrawals, external reserve failures and unchanged inputs. An existing real
  engine case places Full FIRE before Coast; presentation orders those independent
  dates correctly. Unknown reserve amounts remain unknown.
- Diff inspection confirms no financial engine, request, schema, chart rendering,
  series, dependency or workflow change. Generated next-env output was restored.
- These observations are implementer evidence, not independent acceptance. The
  existing reviewer must use unfamiliar examples before code inspection, assess
  comprehension and numeric parity on the exact head, and reconcile hosted CI and
  Docker. Local Docker build was attempted and denied at the socket; no bypass.
  Owner merge/deployment and #48 financial acceptance remain separate; #65 limits
  remain documented and unchanged.

### PR #69 current-head CI correction

- Read the reviews, inline comments, discussion and failed logs at requested head
  `c1f3419208054bb20a99fcde2ce70d166c0bde1a`. There were no reviews or inline
  findings; the discussion requested correction of failing CI. Both CI validation
  (run 46775299889) and Docker (run 46775299852) failed with the same TS2339.
- Removed unreachable reserve-field access inside the Career summary's
  `!plan.target.failure` branch. Actual failures still use `FundingExplanation`;
  no financial logic or visible result changes. Existing reserve-only and
  reserve-plus-later-failure UI regressions cover the retained explanation.
- Reproduced the typecheck failure before editing. After correction, fresh
  `npx tsc --noEmit --incremental false`, normal typecheck, lint and production
  build passed. All 875 tests across 49 files passed (52.94 seconds).
- Against that successful new build, the 1440px synthetic production browser
  journey and all eight HTTP export/privacy checks passed. Existing screenshot
  observations remain applicable because the removed branch was unreachable.
- Compose configuration passed. Local Docker build was again denied at the
  socket; hosted checks and independent exact-head acceptance remain required.
