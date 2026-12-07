# Architecture

The MVP is one Next.js application container with no database or background process.

## Runtime path

```text
LUNCHMONEY_API_TOKEN
        |
        v
read-only Lunch Money service ---- config/planner.local.yaml
        |                                      |
        +------------------+-------------------+
                           v
                 live baseline derivation
                           |
                 +---------+---------+
                 |                   |
                 v                   v
         cash-flow audit       provenance map
                 |                   |
                 +---------+---------+
                           |
                           v
               single-person projection API
                           |
             +-------------+-------------+
             |                           |
             v                           v
       report dashboard             JSON / CSV export
```

Every baseline request fetches current manual accounts, Plaid accounts, categories, recurring items, and all pages of the configured trailing transaction window. There is no cache or persisted copy.

## Trust boundaries

The Lunch Money token is read only while constructing the server-side SDK client. The application-facing `LunchMoneyReadService` exposes five retrieval methods and no mutation method. API errors are translated to sanitized runtime errors before they reach a route response.

Private assumptions and mappings are loaded from `PLANNER_CONFIG_PATH`, which defaults to `config/planner.local.yaml`. YAML is the canonical human-maintained format and allows opaque Lunch Money identifiers to carry nearby account/category comments. The loader selects YAML or JSON from the configured file extension; `.yaml` and `.yml` are supported, while `.json` remains available for an explicitly configured compatibility path. All private local artifacts are ignored by Git and the Docker build context.

The dedicated current-config API exposes only the configured YAML file; callers cannot select a path. Reading and validation are available independently of writing. Writes require the exact `PLANNER_CONFIG_WRITE_ENABLED=true` opt-in and validate through the same parser and planner validator as normal startup loading. The service prepares same-directory temporary files for both the submitted text and prior-text backup, then performs a final SHA-256 version check before either rename. A detected conflict changes neither active config nor backup and cleans both temporary files. After the check, backup replacement precedes active replacement so backup failure leaves the active file untouched and active-replacement failure leaves the previous config recoverable from the backup. The two renames are intentionally not described as one filesystem transaction. Submitted YAML text is retained verbatim so comments and formatting survive. Responses expose only a safe filename and never expose environment values, tokens, or arbitrary filesystem details. The route is dynamic, uncached, and fixed to the Node.js runtime.

The scenario-draft route shares the pure scenario-control inventory with the browser without importing React into server code. Every constructed control must resolve one explicit classification: a deterministic config binding, a `live_baseline` conversion requiring a user decision, or scenario-only with a user-facing reason. Resolution uses the supplied YAML draft's validated mode, optional blocks, configured source modes, and stable sequence identities rather than assuming the active baseline still matches a manually edited draft. Preview source-resolves ordinary scalar destinations as well, so predictable mode, structure, and identity mismatches become actionable scenario-only results while unsupported YAML aliases remain explicit apply-time failures. Bindings contain only application-owned scalar locators and safe display metadata; the request contains only the current YAML draft, active content version, validated resolved baseline, numeric overrides, and the preview/apply decision. Unknown keys, non-finite or out-of-range values, arbitrary fields, stale versions, ambiguous identities, aliases, and unsafe YAML constructs fail before patching. No caller-provided path or YAML locator is accepted.

Preview classifies without mutating text and records the active resolved baseline separately from every destination's actual current YAML scalar or `live_baseline` sentinel. Application-owned display names make multi-destination return assumptions reviewable without exposing browser-supplied paths or source-system identifiers. Apply finds existing scalar source ranges, canonicalizes numeric replacements to deterministic non-scientific decimal text, builds non-overlapping edits, applies them from the end of the document, and then reparses through the authoritative planner-config validator. This removes insignificant binary floating-point noise while preserving meaningful planner precision, comments, order, quoted keys, unrelated whitespace, and pre-existing manual edits without generic YAML reserialization. Apply returns an in-memory draft and never writes; only the separately opted-in current-config `PUT` can persist it.

Both normal export routes always create one deterministic anonymization context per request; no raw, private, or opt-out export path exists. A typed, allowlisted transformation constructs the export model field by field and never recursively copies the baseline or projection request. Imported and projection-only accounts, non-financial assets, liabilities, employment phases, contribution and savings phases, events, recurring expenses, categories, warnings, and unmapped records receive generic export-local aliases based only on type and encounter order. Those aliases are applied consistently to baseline inputs, active inputs, projection inputs, role-compiled policy references, liability schedules and debt-payment evidence, account and liability maps, balance sheets, bridges, provenance, overrides, and targets.

No source-system record ID crosses the export boundary, including recurring-item IDs. User-controlled text such as names, account or institution descriptions, employers, phase labels, future-event labels, recurring payees or merchants, street addresses, notes, warning text, and connection messages is dropped or replaced with deterministic generic labels. The boundary retains allowlisted analytical amounts, dates, types, classifications, directions, source types, effective dates, public Canadian reference kinds and URLs, safe field references, projection output, and fixed application-generated milestone text.

The detailed category/account audit structure is available to the local dashboard but is not copied into exports. JSON includes only the explicitly transformed debt-payment summary needed to prove schedule replacement, with liability aliases and no category, account, institution, or transaction identifiers. Export construction remains a typed allowlist and ignores additive baseline fields unless they receive an explicit share-safe transformation.

## Saved baseline income and funding evidence (#92)

`POST /mcp` exposes the read-only `saved_baseline_reconciliation` tool through
existing MCP authentication, origin, admission, deadline and result-size limits.
It reads the saved configuration and fresh Lunch Money data; it does not read a
browser draft or save changes. The same safe tables appear under **Monthly
employment income → Explain** and **Annual explicit savings and retained cash →
Explain** (advanced mode: **Annual surplus allocation → Explain**).

Start with `{"topic":"income_history"}`, then `{"topic":"income_path"}`.
For the first partial/full projection years, request
`{"topic":"funding","mode":"nominal","fromYear":2026,"throughYear":2027}`
and repeat with `"topic":"accounts"`. Replace the example years with those of
the saved plan. Use `"mode":"real"` for today's dollars. Each response contains
at most 12 rows; repeat the identical query with `offset: nextOffset` until
`nextOffset` is null. A changed `evidenceFingerprint` means the fresh source or
resolved inputs changed: restart the comparison. The fingerprint is an opaque
digest, not a source identifier. It includes displayed employment source and
effective-date evidence, so a source-only change invalidates continuation. Year
ranges filter projected inflow events as well as dated history and annual rows;
undated phases and the full-window annualization summary remain visible. Account and group numbers are response-local;
never join them to another plan's identifiers.

- History reports the actual source window, configured month denominator,
  monthly signed base-currency cash and counts, including partial boundary
  months. Converted group totals retain precision until presentation. Explicit
  group/month rounding adjustments reconcile displayed components to the
  unchanged full-window baseline total. Group totals follow the baseline's existing posted-record selection,
  mapping and `to_base` conversion. Reversals reduce income. Transfers,
  excluded accounts/categories and other mapped inflows remain outside income;
  ordinary mapped spending is omitted. Skipped records are counted separately.
  Missing history is unavailable, while an empty included month is zero observed
  income, not proof that the upstream feed is complete. Unmapped categories
  still block baseline resolution under the existing validation rules.
- History remains observed nominal CAD regardless of projection mode. The
  rounded monthly average times 12 is the live-baseline annualization. Resolved
  employment phases have source/effective-date evidence and today-dollar net
  cash; separately listed inflow events are projected assumptions. Neither
  category placement nor payee text establishes recurrence, payroll versus a
  one-off, or taxability: those historical classifications remain unknown.
- Funding reads the resolved annual output. Actual contributions includes
  Surplus funded; adding them double counts. Simple-policy rows separate
  personal/workplace plans and deposits, reserve retention/redirection, automatic
  sweeps and retained unplanned cash. Advanced-policy splits that do not exist
  are unavailable rather than zero. Cash-funded deposits are internal transfers.
- Account bridges record existing resolved deposits, withdrawals and returns
  without changing their calculation. Opening and closing balances reconcile
  with those movements, explicit real-dollar revaluation and cent-rounding
  adjustments. Contribution and funding columns are subsets of deposits; other
  deposits include cash receipts and targeted events. Withdrawal totals include
  internal cash funding. A rounding adjustment contains only component rounding,
  never an unexplained residual. Completion and actual period dates are retained;
  no missing projection months are filled.

The dashboard's monthly spending comparison uses bounded `cashFlowAudit.spendingHistory`
rows populated in the existing essential/discretionary classification pass. It
retains signed refunds, history-only purchases and source precision, with zero
rows for intersecting months without included activity. Those zeros do not prove
complete source coverage. Window bounds and the configured trailing-month divisor
remain separate from the number of calendar rows.

`buildSpendingComparison` joins those observed nominal totals and the unchanged
baseline averages to active annual consumption divided by each period's inclusive
simulated month count. Projected rows retain the selected dollar basis and actual
period dates; they are monthly averages, not a reconstructed monthly trajectory.
The table adds an explicit window rounding adjustment when displayed monthly cents
would not sum to the existing signed baseline total, separately for essential and
discretionary spending. The adjustment follows the currency formatter's rounding,
including refunds, and is not plotted as a spending month. Source precision,
baseline averages and projection calculations remain unchanged. The table uses
the existing bounded scroll wrapper and shared local CSV download; projection
exports stay allowlisted.
After building, `node --import tsx tests/mcp-http.ts --spending-only` checks the
normal dashboard, both bases, partial/full periods, a temporary spending edit and
real keyboard CSV downloads at desktop and mobile widths using synthetic data.
The browser check also verifies fractional-cent reconciliation, unchanged page
width when expanding the table, and access to its rightmost columns by local scroll.

`saved_projection_series` also accepts `surplusFundedContributions`, the existing
**Surplus funded** dashboard/CSV measure, alongside `actualContributions` in
both dollar bases. Existing measures and export definitions are unchanged.
New baseline history and account instrumentation do not bypass the typed export
allowlist. MCP output omits raw transactions, payees, source IDs, configuration,
labels and arbitrary provenance text.

Synthetic checks cover partial-window payroll and an indistinguishable credit,
a reversal, excluded transfer/account, skipped pending record and projected
event; first-full-year deposits, returns/withdrawals, inflation, no transfer
double counting, missing versus zero, shared Explain/MCP rows and CSV series.
Run `npx vitest run tests/baseline-reconciliation.test.ts tests/baseline.test.ts
 tests/mcp-analysis.test.ts tests/mcp.test.ts` (on one line). After a production
build, `RECONCILIATION_EVIDENCE=1 node --import tsx tests/mcp-http.ts` exercises
fresh synthetic source records, real HTTP MCP and projection API parity;
`SURPLUS_EVIDENCE_DIR=/tmp/planner-evidence node --import tsx
 tests/employment-income-browser.ts` checks rendered Explain tables and the
ledger. The ordinary export HTTP harness checks authorization/privacy.

This implements HTTP MCP access. After owner-controlled deployment, reconnect
or refresh the client's tool discovery to find the new tool and expanded series
schema; availability in an already connected client has not been established.
Private payroll/one-off classification, intended contributions and before/after
saved-plan corroboration remain with the owner/coordinator under #82. No private
acceptance, deployment, tax-policy change or closure of #48 is claimed.

## Registered room and routing evidence (#94)

Use `saved_baseline_reconciliation` with `topic: "registered_room"`, optional
`fromYear`/`throughYear`, and `mode: "nominal"` or `"real"`. The annual table is
shared with **Registered-account room → Explain**, using the same resolved
projection. The opening rows retain supplied TFSA/RRSP as-of dates and the
projection start. These rows remain visible outside the selected annual range;
missing room is `Unavailable`, distinct from an explicit zero.

Room opening/closing, allowance, TFSA restoration, room-consuming deposits
(`tfsaAllowed`/`rrspAllowed`), RRSP prior eligible income, cap and reductions
remain nominal CAD in both modes. The earned-income rate is a fraction. Other
contribution flows use the selected basis. Period start/end and status identify
partial years. Room differences are the existing Explain reconciliation, not a
new financial calculation. The RRIF caveat now acknowledges the active model.

Join `registered_room` to `funding` by year and to `accounts` by year/account
selector, using the same mode and identical `evidenceFingerprint`. Account
selectors follow the resolved saved-plan account order. The existing account
balance bridge includes planned source amounts, unallocated amounts, source and
destination routing differences, cash-funded/withheld deposits, redirection and
surplus-funded deposits. Reserve redirection and automatic sweep remain separate;
advanced-mode simple-only splits remain unavailable (omitted in the annual room
table, explicitly unavailable in funding/accounts). Contributions are subsets of
account deposits, not additional inflows. These joins explain changes in a
registered balance without treating regulatory room as a market balance.

The existing twelve-row pagination, saved-plan identity, fresh-source fingerprint,
authentication and result limits apply. Repeat identical topic, year bounds and
basis with `nextOffset`; restart all joined queries if the fingerprint changes.
Raw IDs, names, source descriptions, configuration and transactions are excluded.
No new endpoint, dependency, financial formula or export field is introduced.
This is additive to the nine existing tools on MCP SDK 1.32.2, Next 16.2.10 and
Node >=22. After owner-controlled rollout, connected clients must refresh tool
discovery or reconnect to discover the added topic. Deployment and private
financial acceptance remain separate; synthetic parity does not certify CRA room.

The focused reconciliation tests cover nominal/real shared rows, partial periods,
RRSP cap/reductions, TFSA restoration, missing/zero room, privacy and account
reconciliation. Existing production MCP and surplus browser harnesses also check
the shared room rows; the HTTP harness covers page continuation, changed source,
invalid/ranged requests and authorization. Run the #92 commands above with the
normal validation and export-privacy suite. Independent exact-head review and
hosted CI remain publication gates owned by the automation.

## Canadian calculation benchmark and dashboard/MCP parity (#89)

This synthetic audit checks the supported arithmetic, not a personal retirement
plan or a full tax return. No production calculation change was needed. The
independent expectations below are literal test oracles; none import the
planner's reference or calculation helpers. The production browser and live MCP
checks separately test transport/presentation parity, which cannot independently
prove a shared formula correct.

### Dated references and scope

Primary sources retrieved on 2026-12-04:

| Reference/version | Rule used |
|---|---|
| [CRA 2026 brackets](https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html) | Federal 14% through 58,523, then 20.5%; Ontario 5.05% through 53,891, then 9.15%. |
| [Federal TD1 2026](https://www.canada.ca/content/dam/cra-arc/formspubs/pbg/td1/td1-26e.pdf) and [Ontario TD1ON 2026](https://www.canada.ca/content/dam/cra-arc/formspubs/pbg/td1on/td1on-26e.pdf) | Basic amounts 16,452/12,989; maximum age amounts 9,208/6,342; eligible pension amounts 2,000/1,796. Cases below use resident, single-person, otherwise unclaimed credits. |
| [CRA Ontario payroll tables, January 2026](https://www.canada.ca/content/dam/cra-arc/migration/cra-arc/tx/bsnss/tpcs/pyrll/t4032/2026/t4032-on-1-26e.pdf) | Employment amount 1,501; Ontario reduction, premium and surtax boundaries. These references do not turn this planner into a complete payroll calculator. |
| [CPP claiming](https://www.canada.ca/en/services/benefits/publicpensions/cpp/when-start.html), page dated 2026-10-02 | 0.6% monthly early reduction and 0.7% monthly delay increase. |
| [OAS amounts](https://www.canada.ca/en/services/benefits/publicpensions/old-age-security/benefit-amount.html) | 10% increase in the month following the 75th birthday; partial eligibility depends on residence. The fixture uses an explicit synthetic 700 basis, not the current published payment. |
| [OAS recovery](https://www.canada.ca/en/services/benefits/publicpensions/old-age-security/recovery-tax.html), 2026 income row | 95,323 threshold and 15% recovery. The corresponding recovery period is July 2027–June 2028; the planner recognizes annual liability, not that withholding calendar. |
| [RRIF factors](https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/completing-slips-summaries/t4rsp-t4rif-information-returns/payments/chart-prescribed-factors.html) and [minimum payment rule](https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/completing-slips-summaries/t4rsp-t4rif-information-returns/payments/minimum-amount-a-rrif.html) | All-other-RRIF class, opening-year value and age: 71 → .0528; 72 → .0540. First mandatory year follows establishment. |
| [TFSA withdrawals](https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account/withdraw.html) | Recredit on January 1 of the following year. |
| [Registered limits](https://www.canada.ca/en/revenue-agency/services/tax/registered-plans-administrators/pspa/mp-rrsp-dpsp-tfsa-limits-ympe.html) and [RRSP room](https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/rrsps-related-plans/contributing-a-rrsp-prpp/contributions-affect-your-rrsp-prpp-deduction-limit.html), page dated 2026-11-17 | Prior-year eligible earnings × 18%, subject to cap, less pension adjustment/reductions. Published RRSP caps 33,810 in 2026 and 35,390 in 2027. |

Retrieved PDF SHA-256 versions, in the same order as the three tax PDFs above:

- TD1: `261619f28cd17f4fdce2a284c368115949fe26673d6d2143a51af44c091846cc`
- TD1ON: `98ccd2248e946bc4122885134a781c6c7d60d68f854b2f4c5878082424ac33f1`
- T4032 Ontario: `c29b582f1a576b9f98129f8879720930a98dabb04d0784fe7e90ec8bf8d49d0a`

The HTML rules are recorded with their retrieval date and used values above;
they are mutable pages, not archived copies. The payroll HTML URL returned an
error to the research tool; its dated official PDF was retrieved instead.
The application retains its existing dated references and provenance. Future tax
amounts in the two core fixtures deliberately freeze the 2026 schedule at zero
indexing; they are model forecasts, not verified 2027 tax law. Reference freshness
and personal CPP entitlement remain separate work.

### Independent arithmetic and actual results

`tests/fixtures/canadian-benchmark.ts` supplies two small cases. All table amounts
are CAD nominal, equal to start-date dollars with zero inflation/returns, except
where explicitly marked. Tolerance is one cent; every listed expected/actual pair
has zero delta after rounding to cents.

| Case / quantity | Independent expected | Actual |
|---|---:|---:|
| Accumulation: 2026 federal bracket tax on 60,003 | 8,496.62 | 8,496.62 |
| Same: Ontario bracket tax | 3,280.74 | 3,280.74 |
| Same: federal after basic + employment credits | 5,983.20 | 5,983.20 |
| Same: Ontario after basic credit / health premium | 2,624.80 / 600.00 | 2,624.80 / 600.00 |
| Same: full annual / embedded annual / incremental tax | 9,208.00 / 9,208.00 / 0.00 | 9,208.00 / 9,208.00 / 0.00 |
| July–December deposited employment / actual withheld contributions | 24,000.00 / 200.00 | 24,000.00 / 200.00 |
| December 2026 cash / TFSA / RRSP / taxable | 3,400.00 / 500.00 / 2,000.00 / 12,300.00 | 3,400.00 / 500.00 / 2,000.00 / 12,300.00 |
| January 2027 generated RRSP room | 9,300.54 | 9,300.54 |
| December 2027 assets / remaining RRSP room | 30,800.00 / 700.54 | 30,800.00 / 700.54 |
| Withdrawal: 2026 taxable income / incremental tax | 32,400.00 / 1,502.17 | 32,400.00 / 1,502.17 |
| Same: establishment-year mandatory minimum | 0.00 | 0.00 |
| December 2026 cash / RRSP-RRIF balance | 16,897.83 / 100,000.00 | 16,897.83 / 100,000.00 |
| 2027 age-71 minimum / total taxable income / tax | 5,280.00 / 37,680.00 / 2,639.53 | 5,280.00 / 37,680.00 / 2,639.53 |
| December 2027 cash / RRIF / financial assets | 27,938.30 / 94,720.00 / 122,658.30 | 27,938.30 / 94,720.00 / 122,658.30 |
| Targeted age-72 factor × 100,000 | 5,400.00 | 5,400.00 |
| CPP 1,000 age-65 basis claimed at 60 / 70 | 640.00 / 1,420.00 monthly | 640.00 / 1,420.00 |
| OAS 700 full / 20-of-40-year basis, June model age-75 boundary | 700.00 / 350.00 | 700.00 / 350.00 |
| Same: first payable increased month, July | 770.00 / 385.00 | 770.00 / 385.00 |
| OAS recovery on 100,000 income including 10,000 OAS | 701.55 | 701.55 |
| OAS recovery cap on 201,000 income including 1,000 OAS | 1,000.00 | 1,000.00 |
| Withdrawal stress: spending 3,000 instead of 2,000 monthly, final assets | 98,658.30 | 98,658.30 |

Accumulation starts July 2026 at age 40, retires July 2027, ends December 2027.
Starting financial balances are zero. July is a full model month. Opening taxable
employment of 30,001.50 plus six months at 60,003/12 gives the 60,003 annual tax
basis. Net cash is separately specified at 48,000/year. The 12,003 gross-to-net
difference is not assumed to be tax: actual payroll withholding, CPP/EI and other
deductions are not supplied. The embedded 9,208 is modeled liability on the
embedded income, not observed withholding. No extra tax is charged to the already
net paycheck. Contributions do not implement a full RRSP deduction/refund return.

This reuses #83's simple savings fixture: 1,000 monthly personal, 1,500 reserve,
400 reserve target, TFSA/RRSP opening room 500/2,000. Workplace saving is explicitly
changed to 100/month. It gets first claim each month; personal and redirected
reserve saving exhaust the remaining room. Only 200 workplace deposits fit in
2026; 400 is unallocated, not invented as cash. Cash-funded deposits are 14,600;
24,000 income − 6,000 spending − 14,600 deposits = 3,400 cash. Assets are
24,000 + 200 − 6,000 = 18,200. January RRSP room is
60,003 × .18 − 1,200 − 300 = 9,300.54. In 2027, another 24,000 net pay and 600
withheld deposits, less 12,000 spending, give 30,800 assets. Six retirement months
withdraw 6,000 cash, leaving the 400 reserve. Monthly external-flow bridges are
asserted independently; internal contributions/withdrawals do not add wealth.

Withdrawal starts January 2026 at age 70 with 10,000 cash and 100,000 RRSP, converts
at 70.5, and ends at 72. Annual CPP 12,000 + OAS 8,400 + eligible pension 12,000 =
32,400. Spending is 24,000/year. No tax is embedded in these benefits. The first
mandatory RRIF year is 2027; all 5,280 is settled in December, with no ordinary
RRIF withdrawals earlier. The age-72 check is a separate factor probe, not this
age-71 annual row. Monthly financial assets follow opening + 2,700 income − 2,000
spending − incremental tax. The minimum transfers assets into cash without
creating wealth. A separate 2% inflation probe checks each closing real balance
against nominal / 1.02^elapsedYears; annual real flows sum monthly deflated flows.

Executed independent Python Decimal calculation (no planner imports):

```python
from decimal import Decimal as D, ROUND_HALF_UP
q = lambda x: x.quantize(D('.01'), rounding=ROUND_HALF_UP)
f = D(58523)*D('.14') + D(1480)*D('.205')
o = D(53891)*D('.0505') + D(6112)*D('.0915')
print(q(f), q(o))  # 8496.62, 3280.74
print(q(f-D(17953)*D('.14')) + q(o-D(12989)*D('.0505')) + 600)  # 9208
cash = D(10000)
for income, minimum in [(32400, 0), (37680, 5280)]:
    federal = q(D(income)*D('.14') - D(27660)*D('.14'))
    base = D(income)*D('.0505') - D(21127)*D('.0505')
    ontario = q(base - max(D(0), D(600)-base))
    premium = D(300) + max(D(0), D(income-36000))*D('.06')
    tax = federal + ontario + premium
    cash += D(32400+minimum-24000) - tax
    print(q(tax), q(cash), q(cash+100000-minimum))
# 1502.17 16897.83 116897.83
# 2639.53 27938.30 122658.30
```

The OAS probe reaches age 75 at the model's June month close and pays the
increased amount in July. This confirms the existing following-month convention.
The age-only input has no date of birth, so it cannot independently establish the
birthday calendar month or a Service Canada payment date for a real person.

The Ontario reduction uses unrounded intermediates before final component
rounding. Rounding its intermediate credit early changes the low-income result
by a cent; that is a rounding convention, not a demonstrated tax-policy defect.
The stress changes only essential spending by 1,000/month: taxes and total RRIF
withdrawals remain unchanged in this case, so final assets fall by exactly
24,000. Cash reserve use begins in the first year (5,102.17); it is not an unmet
spending result. The 10,000/month spending probe instead exhausts assets and
reports 16,725.61 unmet spending in 2026 (observed output, not an independently
solved withdrawal-tax oracle). None of these deterministic comparisons is a probability.

### Reused debt, room and export evidence

The full suite reruns the existing #83 monthly account and surplus bridges,
`registered-room.test.ts` next-January 600 TFSA withdrawal restoration (zero in
the withdrawal year), nominal regulatory room, and RRSP withdrawal non-restoration.
No duplicate room engine or debt fixture was added. Existing #85 renewal tests
retain 172,510.05 first-term close, 725.50 renewal interest, 164,840.22 second-term
close and 164,139.17 first assumed-month close. #87's carried 3,000 debt has 30
first-month interest, 270 principal, 2,730 closing debt, 176.95 annual interest
and 5,623.05 final cash/net worth. Baseline tests retain the paid-off primary
mortgage's zero payments and full home equity.

PR #88 merged on 2026-12-04 at `d7c895a8c6d62e28630195ace17c11c0503caad3`.
Its final head `ef81bac903a1be84164e15792d216754e7eed4ea` had independent approval
and successful hosted validate/Docker checks. This audit starts after that merge;
it does not repeat or close private debt/income or #48 deployment acceptance.

### Production browser and live MCP evidence

Run after building:

```sh
npm test -- tests/canadian-benchmark.test.ts tests/registered-room.test.ts tests/mortgage-renewals.test.ts tests/baseline.test.ts
BENCHMARK_EVIDENCE_DIR=docs/screenshots/issue-89 node --import tsx tests/mcp-http.ts
node --import tsx tests/export-http.ts
```

The existing MCP HTTP fixture starts the production server with synthetic upstream
responses. Benchmark mode uses the example plan, annual Ontario tax, explicit
48,000 initial annual take-home, the example's 100,000 taxable/eligible basis and
its later employment terms. Benchmark mode pins calendar construction to
2026-12-04 and supplies November opening tax context; `Date.now()` and calculation
deadlines remain real. Ordinary MCP acceptance keeps its live clock. The empty transaction fixture deliberately resolves lifestyle
spending to zero; mortgages, savings and configured events remain. Each mapped
source balance is 11,000 after the existing fresh-read probe. This is a transport
and policy-boundary case, not an independently realistic household budget.

The harness fetches one resolved baseline, posts its exact inputs to the production
projection endpoint, compares all ten exposed series measures in both dollar
bases across every paginated year, compares summary and goal-FIRE fields, then
passes that same baseline to the existing production Chromium harness. The browser
request equals the baseline, and its annual results and summary equal the domain
result. Screenshots additionally check displayed first-year assets and empty
browser storage. Both core arithmetic cases run through this browser harness too.

Retained [HTTP/MCP evidence](screenshots/issue-89/mcp-parity.json) and
[browser evidence](screenshots/issue-89/saved-mcp-plan.json) record requests and
public-safe outputs. Request inputs use the existing export allowlist; aliases
make these evidence documents non-replayable as raw projection requests. The
harness recreates and submits the original synthetic inputs. Browser evidence
retains first, preferred-retirement and last annual rows for the long case;
MCP evidence contains every comparable annual point. [Accumulation](screenshots/issue-89/accumulation.json)
and [withdrawal](screenshots/issue-89/withdrawal.json) retain every annual row.

Observed on 2026-12-04:

| Comparable outcome | Production API/dashboard | Live MCP |
|---|---|---|
| Scenario / tax basis | Saved synthetic plan / annual Ontario | Same |
| First partial-year nominal assets / real assets | 57,372.10 / 57,277.51 | Same |
| First partial-year nominal net cash available / debt payment | 4,000.00 / 2,600.00 | Same |
| Preferred age / ordinary retirement asset snapshot | 62 / 2,530,805.20 today dollars | Same |
| Ordinary terminal assets | 7,125,358.34 today dollars | Same |
| Fixed-target funding disposition | Blocked: required saving shortfall 800 today dollars in September 2028 | Same goal-FIRE adjustment |
| Earlier annual-grid Full FIRE candidate | Age 38, December 2026 fails: opening reserve shortfall 18,000 | Same search result; detailed failed trial is API-only |
| First passing annual-grid Full FIRE candidate | Age 39, December 2027; terminal assets 1,307,014.40 today dollars | Same |
| Coast / Barista without employment terms | Unavailable | Unavailable, not zero |

The ordinary preferred-age asset snapshot is November 30, 2050 (last working
month close); the retirement search boundary is December 2050 (first retirement
month). This date distinction is intentional. The fixed-target blocked status
also is not inconsistent with the earlier passing retirement: continuing work
retains mandatory workplace saving that exceeds available RRSP room in 2028;
earlier Full FIRE stops those employment contributions. A large ordinary terminal
balance alone does not certify policy feasibility. The first passing date is on
the explicitly requested 12-month grid, not a globally earliest month.

Evidence gaps remain explicit: MCP series does not expose individual tax-credit,
room-routing, withholding or RRIF-settlement ledgers; those reconcile through the
core tests and browser/API/export evidence. Goal-FIRE MCP does not expose every
failed candidate or the ordinary per-account cash positions; null monthly funding
for Full FIRE is not zero. Actual payroll withholding is unavailable, and configured
CPP cannot be independently validated without a personal estimate. Existing
annual recovery timing, future-indexing forecasts, incomplete tax-return support,
RRIF opening-context rejection and monthly age semantics are documented limits,
not failed calculations. No probability or private financial acceptance is claimed.

## Income and first-year surplus audit (#83)

Synthetic source audit at main `b9c1aad5435ab0fbc4138b1d0f11555e9dd0d774`
found no income annualization or surplus-routing arithmetic violation of the
existing contract. It did reproduce an explanation defect: the registered-room
steps and annual ledger/routing columns called combined surplus-funded deposits
“Reserve-plan investing.” Those labels and the displayed dashboard ledger header now say “Surplus funded”; the ledger
meaning includes both reserve-plan redirection and unplanned sweeps. Values,
financial policy, inputs, and export fields are unchanged.

Source map (audited base revision): `baseline/derive.ts:350` deduplicates;
`:630` gates source/category and `:677` signs income; `:815` annualizes;
`:1108` resolves contribution funding; `:1761` resolves live income;
`:3038` selects the projection date. `baseline/load.ts:17` defines the window;
`integrations/lunchmoney/read-service.ts:39` requests paginated transactions.
`projection/calculate.ts:152` selects phases, `:2203` projects income, `:2339`
applies events, `:2384`–`:2517` routes contributions, and `:3231`–`:3429`
funds targets and sweeps cash. Existing `baseline.test.ts`, `projection.test.ts`,
`registered-room.test.ts` and `explanations.test.ts` cover these seams.
`explanations/build.ts:1564` exposes the income audit;
`mcp/analysis.ts:36` limits assumption topics and annual series measures.
Paths are under `src/domain` unless prefixed `integrations` or `mcp` (under `src`).

### Reproducible synthetic evidence

The audit cases in `tests/baseline.test.ts` use six posted monthly payroll credits
of CAD 4,000, a six-month window ending 2026-07-15, and explicit income mapping.
The historical total is 24,000, monthly average 4,000, and resolved annual cash
48,000. Adding a 6,000 income-mapped bonus produces 30,000 / 5,000 / 60,000.
Adding a 1,200 income-mapped reimbursement instead produces 25,200 / 4,200 /
50,400. A 1,000 debit reversal produces 23,000 / 3,833.33 / 45,999.96 because
monthly cash is rounded before multiplying by twelve. A 1,000 group-child credit
produces 25,000 / 4,166.67 / 50,000.04. Mirrored transfer-category records,
excluded accounts/categories, pending/deletion-pending/group-parent records and
a duplicate transaction ID leave payroll unchanged. The same sparse payroll
history divided by twelve months yields only 24,000 annual cash: the engine does
not infer missing history or a new employment start date.

These are correctly applied mappings and window assumptions, not proof that a
bonus or reimbursement is recurring employment pay. `uniqueTransactions` keeps
the last record for each ID and removes pending, deletion-pending and group-parent
records; split parents are excluded by the upstream API default. Distinct IDs
representing duplicate real deposits are not deduplicated by amount or payee.
`deriveCurrentBaseline` gates transactions by source-scoped account inclusion and
category, reverses signed income amounts, divides by configured trailing months,
and resolves `live_baseline`. Reviewed recurring items do not determine income
recurrence. `trailingWindow` requests calendar-month-offset dates, clamping the
start day at month end; derivation trusts the reader's date-filtered response.
The latest surviving transaction date becomes projection start, independently of
individual account balance timestamps. These dates need private reconciliation.

`tests/projection.test.ts` starts a zero-return/zero-inflation synthetic plan on
2026-07-15. July is a whole modeled month, not a daily-prorated remainder. Monthly
net cash is 5,000, personal saving 1,000, reserve plan 1,500, and workplace
withholding 1,800. Opening balances are zero; starting TFSA/RRSP room is 500/2,000.
In month one, workplace receives 1,800 first; personal deposits use 500 TFSA,
200 personal RRSP and 300 taxable. The reserve plan retains 400 (100 operating
inside the combined target, 300 reserve) and redirects 1,100; unplanned sweep is
2,500. Closing balances are 100 operating + 300 reserve + 500 TFSA + 200 personal
RRSP + 1,800 workplace RRSP + 3,900 taxable = 6,800. Net cash plus separate
withholding equals closing assets; personal investing is a use of cash, not new
income. The explanation regression proves the mislabeled combined value was
3,600, not the 1,100 reserve-plan redirection.

Every monthly account reconciles within one cent. Investment contributions
already include surplus allocations: adding both fields would double-count.
July–December income is 30,000 and allowed withholding 1,800, giving 31,800 closing
assets. Exhausted RRSP room leaves subsequent workplace plans unallocated; they
are not credited to cash. The next full year's 60,000 income yields 91,800 closing
assets, including January TFSA-room renewal. Raising monthly income to 10,000
raises the first sweep from 2,500 to 7,500 and closing assets by 5,000; planned
saving stays unchanged. A separate nonzero-return case reconciles 10,000 opening
cash, 12% effective annual return, 5,000 income and 6,000 spending: first-month
return 94.887929, withdrawal 1,000, closing 9,094.887929.

A phase-boundary case produces 30,000 July–December employment and 24,000
January–June under a second 48,000 annual phase. Starts are inclusive and ends
exclusive. An August 6,000 event adds another 6,000 independently: no identity
connects it to a historical bonus already annualized. Whether that represents
another expected payment or counts the same assumption twice is an unresolved
input choice, not an independently verified calculation defect.

### Private reconciliation handoff

The coordinator needs the exact refreshed window, retrieval/data-through dates,
source-account inclusion and category mappings, signed included deposits and
excluded/skipped records, duplicate/group/split status, and evidence separating
recurring payroll from bonuses, reimbursements and transfers. Match net deposits
to payroll deductions/employer contributions; verify separate taxable and
RRSP-eligible earnings, phase dates/growth, and future events. Confirm opening
balance dates, planned personal/workplace/reserve schedules, operating/reserve
overlap, starting room and prior-year generation assumptions, return paths and
nominal versus today-dollar basis. Reconcile each account's opening balance plus
deposits/transfers/returns minus withdrawals to closing, and annual income to
uses, before accepting any personal surplus.

Existing Explain/Evidence provides category/account aggregates, phase provenance,
contribution sources, room and surplus totals. It cannot establish deposit
recurrence or transaction identity. The current MCP assumptions topics omit
employment/savings; its projection series is annual aggregates, not a monthly
per-account bridge or transaction evidence. Detailed audit groups are also
excluded from public exports. Use existing authorized private evidence; do not
send raw private records to workers or infer missing mappings. Unsupported
surplus remains unvalidated for decisions until the coordinator resolves the
income input; disabling sweep alone would retain it as cash. This audit does not
validate the owner's surplus, retirement date or separate #48 financial acceptance.

## Revolving balance and payment audit (#87)

The audit started at `4494bd4dff0e3ab064dcc658791e5dd193b2a37e`, after
#86 merged the dated mortgage renewal work. All cases below are synthetic CAD.
The [Lunch Money v2 sign contract](https://developers.lunchmoney.app/amounts-and-balances#account-balances)
and installed v2 SDK 2.9.0 were read on 2026-12-04. Account `to_base` supplies
signed primary-currency value; `balance` and `currency` retain original units.
Positive liability balances are amounts owed, while a negative credit balance
is owed to the holder. The app's debit-display preference does not change API signs.

`read-service.ts` reads manual and synced accounts separately. `rawAccounts` in
`baseline/derive.ts` carries source-scoped identity, type, signed balance, state
and dates into explicit mappings. Manual dates use `balance_as_of`; synced dates
use `balance_last_update`, then `last_fetch`, then the requested end date. The
last fallback is an existing timestamp assumption, not proof of a fresh balance.
Liability provenance now retains the signed source fields in `importedBalance`.
The typed export allowlist omits that raw evidence and emits a generic warning.

| Imported record mapped as debt | Resolved result |
| --- | --- |
| Manual/synced credit or loan, +3,000 | 3,000 opening liability; explicit repayment treatment required |
| Zero balance, limit 25,000 | Zero debt and payments; limit never enters assets or net worth |
| Credit/loan/other liability, -120 | Zero debt; `liability_credit_balance` warning; provider credit omitted from assets |
| Manual cash or synced depository, -120 | 120 overdraft liability under explicit debt mapping |
| Unsupported/missing source type, negative | Configuration-required error; no guessed sign convention |
| Explicitly excluded account | No balance contribution; historical expenses count only with `includeHistoricalSpending: true`; inventory mapping remains visible |

Before the correction, both manual and synced overpayment regressions returned
120 debt instead of zero. `Math.abs` existed since the MVP (`f67b4a7`), but the
mortgage history/tests (`d8f7dc4`, current baseline tests and #85) establish positive
imported mortgage principal, not a negative mortgage convention. Positive legacy
mortgages retain identical treatment. Negative deposit overdrafts retain their
supported sign conversion. A zero-balance revolving facility or paid-off primary
mortgage resolves to `zero_balance` even if a regular-payment configuration
remains. The paid-off mortgage stays linked to its residence and projects no
payments. Explicit lump sums against zero are rejected.

Inventory identity stays explicit. Matching labels do not join a mortgage and a
credit facility. A synthetic stale synced account in `relink` state retains its
balance date and state; inclusion follows the mapping, not an invented freshness
threshold. Missing mappings block, absent configured accounts produce
`unused_account_mapping`, and ambiguous source/matcher references remain blocked.
The reader requests the trailing window; derivation removes repeated transaction
IDs, pending/deletion-pending records and group parents. It does not infer that
different transaction IDs or different account IDs represent the same product.

### Payment reconciliation

`baseline.test.ts` traces a 100 card purchase to lifestyle spending on `manual:3`,
a 300 payment from `manual:1` to liability `manual:3`, its mirrored -300 credit,
two transfer sides, a separately posted 30 interest charge, a repeated payment
record, pending purchase and excluded source. The repayment category targets only
the liability; the separate interest category is explicitly excluded because the
same carried-debt interest is already in its schedule. Both reviewed recurring
items stay out of recurring lifestyle expense. A separate case routes mortgage
and revolving payments independently despite matching account names.

This is an explicit mapping contract, not automatic recognition of interest or
payments. Mapping the separate scheduled-interest charge as essential would add
it to lifestyle spending as well. Only exclude interest demonstrably represented
by that schedule; mixed categories require private reconciliation. Purchases are
projected as ongoing cash spending, not as new revolving draws. Opening debt is
a balance snapshot; historical purchases/payments are not replayed against it.
Future borrowing, minimum-payment formulas and provider-credit assets remain
outside this audit.

At exactly 1% monthly interest (`effective_annual = 1.01^12 - 1`), the independent
recurrence is `interest = opening * .01`, `payment = min(300, opening + interest)`,
`closing = opening + interest - payment`. With 10,000 starting cash, no income,
returns or inflation, and 100 monthly lifestyle spending:

| Result | Month 1 | Calendar year 1 |
| --- | ---: | ---: |
| Interest consumption | 30.00 | 176.95 |
| Debt cash payments | 300.00 | 3,176.95 |
| Principal reduction | 270.00 | 3,000.00 |
| Closing debt | 2,730.00 | 0.00 |
| Lifestyle spending | 100.00 | 1,200.00 |
| Closing cash | 9,600.00 | 5,623.05 |
| Closing net worth | 6,870.00 | 5,623.05 |

Python Decimal at precision 50 gives total interest 176.9546400364530120273,
with payoff in month 11. The normal baseline/projection test checks every month
and annual totals within one cent. No payment-engine arithmetic change was needed.
The existing #85 renewal references and exact-source replacement tests remain
part of the suite. Production HTTP/browser parity and the loan explanation are
exercised with `REVOLVING_EVIDENCE_DIR=docs/screenshots/issue-87 node --import tsx tests/employment-income-browser.ts`;
[synthetic evidence](screenshots/issue-87/evidence.json) retains the annual result.

### Private revolving reconciliation checklist

Keep this worksheet private; do not paste balances, identifiers, statements or
exports into issues, worker inputs or public evidence.

1. List each facility by source-scoped ID, source type, signed original amount,
   currency, signed `to_base`, source date and connection state. Record inclusion
   or exclusion and why. Separate limits/available credit from drawn balances.
2. Compare that inventory to current mappings and liability provenance. Resolve
   missing/unmapped/unused records, relink states, stale dates and uncertain
   duplicates with source evidence. Never join accounts by matching names. Check
   synced timestamp fallbacks and the transaction window independently.
3. For each carried balance, record the explicit repayment terms and exactly one
   historical-payment handling route. Identify both sides of each transfer and
   the account/category owning the outgoing payment. Keep the mortgage separate.
4. Reconcile purchases/refunds to lifestyle categories. Identify separately posted
   interest already covered by the schedule and explicitly exclude only that
   overlap. Verify recurring items and future events do not add another payment.
   An already-excluded assertion is a configuration claim, not automatic proof.
5. Check opening debt + interest - payments = closing debt, cash inflows minus
   payments and other spending = cash change, and assets minus debt = net worth.
   Use matching dates/currency and monthly then annual totals within one cent.
   Review omitted provider credits before treating net worth as complete.
6. Compare the refreshed saved plan privately with its predecessor. A synthetic
   pass does not settle private income reconciliation, actual contractual terms,
   deployment or #48 owner financial acceptance.

## Baseline derivation

Account mappings are explicit and source-scoped. Category mappings classify transactions and reviewed recurring items associated with included accounts. Excluded accounts can separately opt in to historical expense transactions as described below. Transfers, categories mapped as excluded, Lunch Money categories excluded from totals, pending transactions, deletion-pending transactions, split parents, and group parents are not counted.

### Historical spending from excluded accounts (#96)

Set `includeHistoricalSpending: true` on an explicit excluded account mapping to
count its essential and discretionary transactions without importing its balance:

```yaml
accountMappings:
  "manual:synthetic-card":
    include: false
    type: exclude
    includeHistoricalSpending: true
```

The optional field must be a boolean; `true` is rejected on included accounts.
Omission and `false` preserve existing excluded-account behavior. Included
accounts retain their existing behavior. Canonical manual/Plaid keys and existing
unambiguous numeric mapping keys use the same resolver. No private configuration
migration is required; activation is an explicit saved-config edit after rollout.

Only mapped essential/discretionary posted transactions enter the existing signed
expense totals. Refunds reduce spending. Transfers, card repayments mapped as
transfers or debt payments, income, investment contributions, excluded categories,
and categories excluded from Lunch Money totals do not enter those totals.
Unmapped categories still require classification; the planner does not infer
merchant or repayment semantics. The opt-in does not import recurring-item
estimates, income, contributions, assets, or liabilities.

The same trailing-window request and ID deduplication apply to all accounts.
Derivation continues to trust the reader's dated response. Explain's category and
account audit identifies these rows as **Historical spending only** and retains
signed totals/counts. Local opt-in provenance uses the source window end date;
projection start and balance dates keep their existing meanings. Export allowlists
remain unchanged, and MCP exposes no new raw source or configuration fields.

Synthetic acceptance in `tests/historical-spending.test.ts` passes saved YAML
through the baseline and projection API handlers and shared Explain. An included
240 purchase remains unchanged. Opting in adds 1,200 − 240 = 960 essential and
600 − 120 = 480 discretionary spending over twelve months, changing monthly
amounts from 20/0 to 100/40. The excluded 987,654 balance contributes nothing.
A separate Plaid account with the same numeric ID remains excluded. Duplicate,
pending, deleted, group-parent, outside-window, repayment and excluded-category
records do not inflate the totals. Synthetic export and MCP checks reject source
identifiers, labels, payees and the excluded balance.

The transaction endpoint is requested with group children included, then group parents are discarded. Split parents remain excluded by the API default, so child transactions are counted once.

Positive Lunch Money amounts are debits and negative amounts are credits. Spending uses signed debit totals so refunds reduce spending. Income reverses the sign so credits are positive. Contribution mappings explicitly select debit or credit direction and identify a target investment account. Before category classification, an optional liability-local matcher selects only debit records whose canonical source account and normalized exact payee both match. Normalization trims, collapses whitespace, and ignores case; it never uses substrings, fuzzy text, amount, date, cadence, or category. Matched records become debt-payment audit evidence, while unrelated same-category records continue through ordinary classification. Matching reviewed recurring items are suppressed so they cannot reintroduce the scheduled payment. Dedicated `debt_payment` mappings remain supported and deduplicate mirrored negative records.

Mapped income is treated as net deposited employment cash. The primary simple configuration assigns account roles once under `accountMappings`, supplies simple starting room, explicit employment RRSP-room assumptions, and named personal, reserve-building, and workplace plans. A capability-specific compiler resolves those owner concepts into the existing detailed account, registered-room, waterfall, surplus, and contribution inputs before projection validation. The resolved inputs remain authoritative, and the engine never receives unresolved source strings.

Simple and advanced modes are mutually exclusive. The existing detailed `projectionAccounts`, `registeredAccountRoom`, `contributionWaterfall`, `surplusAllocation`, account contribution phases, and starting-room source unions remain advanced compatibility. Explicit employment phases are contiguous from current age through retirement; savings phases are independently non-overlapping and may contain gaps. Optional lifestyle-spending phases work in both modes, continuously cover the projection, and retain the live essential/discretionary baselines separately from configured multipliers. Role selection, compiler output, phase fields, automatic taxable creation, and statutory defaults receive provenance. A current Lunch Money income phase longer than five years produces a non-blocking warning.

Included debts are resolved separately from financial accounts. A positive debt requires an explicit amortizing or payoff-at-start treatment; a zero balance may remain zero. Amortizing treatment retains an explicit rate convention. The shared rate helper supports the standard Canadian nominal annual mortgage rate compounded semi-annually and an explicitly quoted effective annual rate. An included `real_estate` mapping with the unique `primary_residence` role imports its Lunch Money balance and balance date into the non-financial-asset model; the manual top-level residence is a mutually exclusive fallback. The optional unique `primary_mortgage` role links either residence source to an amortizing liability. Legacy zero debt return/allocation/priority fields and the old already-excluded handling scalar are deterministic migration boundaries; non-zero investment assumptions, mixed historical-payment sources, or a silent static positive debt are rejected.

Missing account mappings, required category mappings, liability treatments or historical-payment assertions, contribution targets, cash accounts, or account assumptions create a configuration-required response. No projection input is returned from an incomplete baseline.

The baseline API schema is `1.8`. Its `cashFlowAudit` structure groups mapped transactions by category and account for income, non-debt essential spending, non-debt discretionary spending, and historical debt payments; records resolved contribution values by account, funding mode, and source; and retains normalized reviewed recurring-item context. A typed imported non-financial-asset baseline record preserves residence value/date provenance without pretending the residence is a financial account. Imported financial accounts, residences, and liabilities retain Lunch Money provenance, while the manual residence fallback and automatic taxable account retain projection-configuration provenance. Resolved inputs contain distinct financial-account, non-financial-asset and liability collections plus the policy, room, waterfall, benefit, and lifestyle-spending models. Raw liability matcher payees and source references remain baseline-only matching inputs and are not copied into resolved projection inputs or exports.

## Explanation boundary

Domain-level explanation builders consume `CurrentBaseline`, active `ProjectionInputs`, the temporary override map, `ProjectionResult`, display mode, and selected allocation year. Shared annual chart and ledger presentation builders supply both the visible dashboard and explanation tables, preventing a second UI-only calculation path.

The builders emit typed deterministic documents containing plain-language meaning, arithmetic steps, source evidence, effective dates, exact tables, assumptions, caveats, and an optional numeric reconciliation. Presentation components render the same documents in one reusable accessible drawer. No runtime-generated or AI-generated prose is used.

An active phase amount, phase growth/indexing value, or other control that differs from the refreshed baseline is labelled `Temporary override`; its refreshed value remains visible as evidence. Resetting the field removes that source label without fetching Lunch Money again. Phase boundaries stay configuration-only so browser controls cannot create a gap or overlap. Today’s/Future dollars and the selected allocation year are inputs to explanation generation, so an open drawer updates with the report.

## Projection boundary

Projection schema `9.0` models one person, financial accounts, non-financial assets, explicit liabilities, employment, contribution, and lifestyle-spending phases, global TFSA and RRSP room pools, a resolved surplus policy, concrete CPP/OAS inputs, optional future events, and simplified tax assumptions. Each projected month selects the spending phase from working age, multiplies the separate live essential and discretionary baselines, and then applies the shared inflation factor. The same monthly engine produces account balances, residence appreciation, liability schedules, cash flow, retirement-funding assets, home equity and total net worth. Dashboard, presentation, explanations and exports consume that shared typed result.

At projection start, owner-supplied room is used without adding the current year again. A January simple-mode start may omit pre-projection RRSP totals and compiles them to explicit zeros; February–December requires them. Later January boundaries add the dated or forecast TFSA limit, restore prior-year TFSA withdrawals, and generate RRSP room from explicit prior-year eligible earned income, pension adjustment, other reduction, and the applicable cap. Every simple employment phase supplies the four RRSP-generation inputs, including explicit zeros.

Simple-mode monthly processing gives the workplace RRSP plan first claim on global RRSP room; its overflow is unallocated and never enters cash. The explicit personal plan then uses available cash through personal TFSA → personal RRSP → taxable. The reserve plan compares all reserve members after returns with the indexed target, retains only the funded shortfall in the refill account, and sends any same-month crossing amount through the personal order. If cash is insufficient, the unfunded amount is reported without creating a withdrawal. The explicit unplanned-cash policy either preserves the historical retain-in-operating-cash behaviour or funds the indexed operating and combined reserve targets before sweeping true excess through the personal order. Overlapping operating/reserve roles are counted from actual balances rather than added as separate targets. No account-order lookup selects any policy account.

Savings equations are validated against the unrounded monthly ledger and its
nominal/real annual accumulators, including partial years. At retirement the
validator uses the final working month's raw nominal flow and its real-dollar
conversion, rather than the annual flow or rounded snapshot. Snapshot formatting
still rounds each reported amount independently. This prevents balanced fixed-bill
and TFSA-only plans from failing because rounded components differ by multiple
cents (#110). The existing `round(abs(difference)) > 0.01` rejection threshold,
cash movements, contribution routing and account balances are unchanged.

A personal phase may opt into `contributionRule: tfsa_only` under
`savingsPolicy.personalInvesting.phases`. Omission or `waterfall` preserves the
TFSA → personal RRSP → taxable order. The compiler carries the rule and its dated
provenance into the resolved personal TFSA contribution phase; reserve and
workplace phases cannot select this rule. No private configuration migration is
required. Activating it is a separate saved-configuration choice.

TFSA-only deposits are limited by both available cash and global TFSA room.
The cash-backed rejected share is deposited in operating cash before reserve and
unplanned allocations. It cannot be redirected or swept that month; other dollars
still follow their configured policy. Retained cash counts toward cash targets
where the operating account is a reserve member and remains available for later
spending. New annual room and restored prior-year withdrawals allow scheduled
saving to resume automatically. The rule does not create cash for an unfunded
plan or withdraw existing balances to fund saving.

The normal savings ledger, Explain and read-only funding/registered-room evidence
report `personalPlanned`, `personalAllowed`, `personalUnallocated` and
`personalRetainedAsCash`. Unallocated includes both retained cash and unfunded
saving; retained cash is a subset, not an additional contribution. Positive cash
reconciles to personal deposits + personal retained cash + funded reserve saving +
unplanned retained cash + sweeps. The share-safe JSON includes the allowlisted
rule and numeric evidence; schema 13.0 and existing CSV columns remain unchanged.
CSV's aggregate retained-cash amount includes this cash. When a TFSA-only phase is
configured, the ordinary Inspectable projection ledger also shows Personal
planned, Personal invested and Personal retained cash to cents using the resolved
annual rows. Personal invested is already included in actual contributions;
retained cash excludes any unfunded part of the plan. Without a TFSA-only phase,
the table retains its existing columns.

Required liability payment demand is calculated provisionally, funded first from current-month cash and then through the established account-withdrawal order, and committed only after it is fully funded. Ordinary spending follows the required-liability boundary, and simple cash-funded savings use only genuinely remaining positive cash. An amortizing liability applies interest, reduces the final regular payment to the exact amount due, then applies dated lump sums without allowing a negative balance. Every configured lump sum is either consumed once or rejected when it exceeds remaining principal, occurs after projected payoff, or falls outside the projection. The initial schedule effective date must be on or before projection start; the imported opening balance is authoritative and historical amortization is not replayed. Optional dated renewal terms select the rate, convention and payment for each calendar month. The full funded payment leaves financial assets; interest is consumption; principal lowers financial assets and the liability together. Payoff-at-start treatment clears the opening liability in month one. Payments cease automatically at payoff, and home equity is never offered to withdrawal logic.

### Dated mortgage terms

An amortizing treatment can add `termEndDate` (the exclusive end of the initial
contract) and ordered `renewalTerms`. Each renewal supplies `effectiveDate`,
`kind: contractual | assumed`, rate, rate convention and regular payment.
Contractual renewals require an exclusive `endDate`; the final assumed term may
be open-ended. Omitting the extension preserves the legacy single schedule.
The loader rejects duplicate, unordered, overlapping or ambiguous boundaries,
invalid conventions/rates/payments and contracts without an end. Coverage is
checked against positive outstanding debt during projection: a gap or expired
contract requires explicit terms, unless the debt has already been paid off.

Renewal and end boundaries must be the first day of a calendar month. The new
terms apply before that month's interest and regular payment, including the
whole first projection month when the imported balance date is mid-month.
There is no daily prorating or payment-calendar simulation. Canadian nominal
semiannual rates use `(1 + annualRate / 2)^(1/6) - 1`; effective annual rates use
`(1 + annualRate)^(1/12) - 1`. Existing monthly-equivalent frequency rules apply.
At renewal, the previous closing balance becomes the opening balance. Starting
after a renewal uses the imported balance and the active terms, without replay.
No proceeds, borrowing or inferred prepayment occur. Explicit prepayments still
follow regular payments and use the same required cash-funding boundary.

The loan explanation lists configured agreement and assumed terms, dates,
conventions and payments; its opening-term summary uses the shared resolver.
MCP mortgage assumptions use the same resolver for `asOfMonth`, report the term
kind and exclusive end, and return `no_coverage` rather than stale terms in a
gap. The existing rate/payment controls explicitly edit the initial term only;
renewal terms are configuration-only. Persisted edits retain that same binding.
JSON retains schema version 13 and adds only the optional typed terms; CSV
financial columns remain unchanged. Raw matcher data and arbitrary added term
fields are excluded by the export allowlist.

The [FCAC calculator](https://itools-ioutils.fcac-acfc.gc.ca/MC-CH/MC-CH-eng.aspx?lang=eng)
distinguishes term from amortization and applies prepayments to principal before
the next month's interest. It is a methodology reference, not an executed
cross-check or a quote for an individual mortgage. Our independent reference
used Python Decimal with precision 50 and the recurrence
`interest = opening * monthlyRate; closing = opening + interest - payment`,
without rounding intermediate balances. Synthetic CAD 180,000, twelve payments
of 1,150 at 3.60%, twelve of 1,350 at 5.10%, then 1,300 at assumed 4.40%, all
Canadian nominal semiannual rates, produced the following cent-rounded values.
The actual planner output matches each within one cent:

| Monthly result | Independent Decimal | Planner |
| --- | ---: | ---: |
| Month 12 closing principal | 172,510.05 | 172,510.05 |
| Month 13 interest | 725.50 | 725.50 |
| Month 24 closing principal | 164,840.22 | 164,840.22 |
| Month 25 interest | 598.95 | 598.95 |
| Month 25 closing principal | 164,139.17 | 164,139.17 |

`tests/mortgage-renewals.test.ts` retains these reference constants and checks
monthly principal, cash, interest and home-equity reconciliation. The renewed
baseline matcher test independently reconciles imported principal 999 and
payments of 200 at 5.10%; historical matched payments of 2,000 remain audit
only and unrelated mixed-category spending remains 1,375. These are synthetic
fixtures, not owner financial evidence.


The engine captures `retirementSnapshot` at the end of the final working month, immediately before the first fully retired month. It also accumulates nominal and real financial-assets and total-net-worth bridges to that boundary. The financial bridge subtracts the full liability cash payment. The net-worth bridge subtracts liability interest but cancels principal repayment through equal decreases in financial assets and liabilities. Cent-stable reconciliation covers every annual balance sheet, every liability schedule, both bridges, savings flows, room ledgers and account deposits.

Registered-room presentation is a dedicated nominal-regulatory dataset shared by its chart, table, explanation, JSON, and CSV. It is identical across general real and nominal display views, while ordinary income, outflow, contribution-flow, and balance fields retain the selected display mode.

CPP applies the statutory monthly reduction before age 65 or increase after 65. OAS multiplies the full amount by explicit eligibility and the delayed-claim factor, then applies the permanent 10% increase in the first modelled month after the age-75 boundary. Nominal indexing continues through the same monthly projection path, so charts, ledger rows, explanations, exports, and the financial-assets bridge share one result.

The simplified effective rate is applied to gross retirement income and taxable RRSP/RRIF withdrawals. It is not applied again to net deposited employment cash.

The retirement goal comparison and depletion age use retirement-funding financial assets—cash, TFSA, RRSP/RRIF, and non-registered accounts—not home equity or total net worth. Total net worth is separately defined as financial assets plus non-financial assets less liabilities.

Browser controls materialize temporary inputs from the current baseline and call the projection API. Each control declares its financial semantics: ages use range inputs, while currency, percentage, and other numeric values use precise number inputs. Number controls own a string draft so empty and transitional edits do not alter domain inputs; complete finite values commit only inside the configured range, and invalid drafts restore the active value on blur. Percentage-point values convert explicitly to decimal rates only when committed. Reset and external baseline changes synchronize drafts without replacing an in-progress draft during unrelated renders. Owner-facing labels cover savings, room, reserve, residence value/appreciation, and amortizing-liability rate/payment assumptions; structural choices remain configuration-only. Each control also presents its refreshed source distinctly from a temporary scenario value. A field reset removes one override. Reset all removes every override. Refresh requests a new baseline and clears overrides.

The dashboard owns the loaded config document, raw YAML draft, content version, draft revision, dirty/validation/save status, scenario-application summary, and one configuration-drawer state. That drawer opens guided scenario controls by default and changes its view in place to the advanced YAML editor; the stable dialog identity, opener, temporary overrides, and unsaved draft survive view changes. The blocking state opens the same drawer identity directly in YAML view because controls cannot be constructed without a baseline.

Applying a scenario previews classifications first and, after any combined live-source decision, updates only this shared draft before changing the open drawer to YAML view. The summary reports the actual YAML before-values and records the application revision; later manual edits mark it as the last scenario application rather than an authoritative description of the current draft. Another successful application refreshes it, and Revert clears it. Absolute live spending and imported residence balances remain scenario-only. Applying never clears overrides and never saves. A successful explicit save reloads the baseline, clears overrides and the applied summary, clears stale projection state, and regenerates the projection. Save/validation conflicts preserve draft, overrides, summary, and the YAML view. A failed post-save reload installs the blocking error, removes the old projection, retains repair context, and keeps the unified drawer open in YAML view for repair.

## Runtime states

- Connected: a complete live baseline and projection are displayed.
- Configuration required: Lunch Money responded, but private configuration is incomplete; mapping details are displayed and charts are hidden.
- Connection failed: the token is missing, invalid, or an API request failed; the sanitized error is displayed and charts are hidden.

## Configured scenario comparison

`PlannerConfig.scenarioComparison` is an optional list validated through the same
YAML loader as the rest of the plan. `src/config/scenario-comparison.ts` parses
explicit spending and contribution selectors and checks their identities against
the configured financial phases. The baseline carries these definitions separately
from projection inputs. Missing and empty lists add no dashboard requests or
scenario presets. The existing projections route accepts an optional comparison
list; normal projection requests and exports retain their existing contracts.

`src/domain/scenario/comparison.ts` clones the active inputs for each definition,
resolves named phase changes, preserves essential spending for annual budgets, and
calls `calculateProjection`. Resolved phase values, source descriptions, original
contribution amounts and the baseline date accompany each result. Unsupported
references, zero-base budget translations and engine failures produce explicit
unavailable results rather than guessed values. Browser changes are temporary; the
existing YAML editor and Save config remain the only persistence mechanism.

The shared projection engine exposes an optional comparison month observer and an
opt-in contribution cap. The cap runs inside the existing contribution routing,
using actual remaining cash after required outflows and the configured reserve
shortfall. Income-withheld funding retains its existing separate treatment. No
comparison option changes ordinary projections or the retirement-only solver
continuation. The observer sees completed monthly flows; comparison composition
reconciles inflows plus withdrawals and unmet outflows against requested spending,
tax, debt, investment deposits and retained/targeted cash. It keeps current-cash
investing separate from gross deposits financed by withdrawals. Annual working-life
rows sum deflated monthly values; retirement and terminal milestones and trajectory
points come directly from the shared projection result. React renders these domain
values and does not perform financial calculations.

The comparison remains outside the existing typed export allowlist. Saved results
are also available through the read-only MCP tool described below. No storage, new export route, separate solver, background job or
financial defaults are introduced. #35's spending-capacity metric remains explicitly
not calculated; #36's withdrawal-strategy scope is unchanged.

### Selected career comparison across views (#106)

Scenario Comparison offers each available calculated career row as a temporary
plan, including calculated infeasible rows whose warnings remain visible. An
unavailable row cannot be selected. The dashboard reuses its Career Independence
selection state and displays the scenario name and YAML/browser-edit source above
all views. It passes the same resolved inputs to ordinary projections, readiness,
Career Independence, FIRE, Spending Capacity, Risk & Resilience, Explain and
report exports. Analyses retain their explicit candidate constraints and budgets.

Comparisons always use the baseline plus numeric controls before selection.
Selecting B after A therefore does not multiply CPP assumptions again or layer
career, spending and saving edits. Editing controls, Reset all and baseline refresh
clear selection; returning to the saved plan and controls removes only selection.
Responses are keyed to full inputs and comparison definitions. Aborted and late
responses cannot restore stale selectable rows.

`materializeComparisonInputs` carries the existing cash-constrained saving rule
and dated surplus-retention intervals in optional resolved `comparisonPolicy`.
The monthly engine uses these as defaults, retaining explicit analysis options.
Career candidate materialization replaces retention rules after its transition
and preserves earlier rules; FIRE forward checks preserve active-plan retention
outside the candidate interval. This connects existing behavior to ordinary
requests without adding financial formulas or saved YAML fields. Share-safe
exports allowlist only the boolean and numeric intervals alongside aliased resolved
inputs; scenario names, definitions and arbitrary metadata remain excluded.
Saved MCP schemas and data remain unchanged.

Synthetic coverage in `selected-comparison.test.ts`, the comparison dashboard
regression and the production comparison HTTP harness checks normal API cash
flows and balances, partial periods, retained cash, an explicit zero-income gap,
independent A/B selection, browser edits, unavailable and stale rows, downstream
request inputs, reset/refresh, export privacy and unchanged saved YAML/MCP evidence.

## Host-side configuration sync and saved-plan retrieval

`scripts/sync-planner-config.ts` runs only on the deployment host, using the
application source revision matching the running service. It fetches an approved
upstream branch from an existing private checkout, resolves a commit, reads its
regular YAML blob and invokes the existing complete configuration validator before
an atomic active-file replacement.

The opt-in browser route `/api/v1/config/sync` shares the validated atomic
activation and permission preservation code with that helper. A directory lock
coordinates writers. The server resolves only its configured GitHub branch and
YAML path, pins a commit, checks a regular tree entry and fetches with a dedicated
server-only read token. Fixed GitHub API requests refuse redirects, bound body size
and time out. POST requires the configured browser Origin and a custom CSRF header;
caller parameters/bodies are refused. The existing private owner-only boundary is
still required. Responses contain only setup/failure guidance or the applied SHA.
A directory bind mount lets fresh baseline requests observe the new inode. Browser
sync disables local Save even if the standalone write flag is set. Planner Config
refreshes the baseline and clears temporary controls after activation; export
credentials and routes gain no sync capability.

The opt-in GET on `/api/v1/exports/projection` checks its dedicated bearer credential
before loading any baseline data. It rejects caller inputs, reloads the saved plan
and live baseline, then uses the ordinary calculation and snapshot allowlist with
empty overrides. It is uncached and sanitizes failures. Browser POST JSON and CSV
exports retain their contracts. This credential protects only that GET operation;
external connections must be restricted to that exact method and path. See the
[operator guide](git-managed-planner.md) for the deployment boundary.

## Inverse retirement spending analysis

`calculateSpendingCapacity` in the projection domain captures the ordinary
retirement continuation and evaluates discretionary spending scales through
`simulateProjection`. Candidate balances are the unrounded projected account
balances in today dollars, not reallocated or increased assets. Continuation
preserves tax-year income, RRIF state, nonregistered ACB, liabilities, contribution
room and benefit timing. The shared `candidateEvaluation` applies the same unmet
cash-flow and terminal-floor tolerances as `solveRetirementRequirement`.

`spending-capacity.ts` validates selected explicit retirement phases, preserves
all essential/unselected spending and searches an integer-cent reference amount
with one common scale. It brackets a failure up to a documented implementation
limit of $1 billion monthly reference spending, probes 16 bracket subdivisions,
bisects to adjacent cents, then reevaluates both boundary candidates. Observed
pass/fail reversals or increasing terminal assets (over a cent among completed,
funded candidates) reject the result. This assumes monotone feasibility; sampling
is not a global proof for arbitrary discontinuities. A solver exception produces
an unavailable result with no computed amount. Input/schema errors remain API 400s.

The dashboard sends an optional `spendingCapacity: { phaseIds: string[] }` request
to the existing projection POST endpoint. It keys responses to all active inputs,
so old amounts disappear during recalculation. No persistence or export contract
changes are introduced: existing JSON/CSV allowlists exclude this temporary
analysis. Synthetic tests cover the numerical boundary, engine parity, lifecycle
changes, input selection, dashboard semantics and export compatibility/privacy.

## Retirement drawdown and spendable cash

`retirementDrawdown` is parsed once into typed configuration and carries explicit
configuration provenance into baseline inputs. The monthly projection applies its
optional consumption target using the existing inflation factors. Its optional
registered bridge amount uses the same withdrawal function, annual Canadian tax
state, RRIF lifecycle and account balances as spending-driven draws. The existing
surplus waterfall handles real excess; planned withdrawals cannot recycle into an
RRSP. The funding-requirement continuation receives the same selected strategy.

The engine accumulates an optional cash ledger in nominal and real annual views.
Presentation consumes those fields; exports explicitly allowlist them. Mandatory
RRIF payments include the portion of ordinary distributions satisfying the minimum
plus the December true-up. Planned bridge withdrawals are a subset of elective
registered withdrawals. Neither category is another cash inflow to add twice.

Strategy comparison runs static priority with identical target and other inputs.
A comparison-only terminal liquidation reuses the withdrawal/ACB/tax function in
the last month; it does not alter the ordinary projection or terminal funding rule.
No separate tax arithmetic, withdrawal engine or optimization framework is added.
Stopped projections show terminal results as unavailable. The inverse solver
retains its existing search; an explicitly fixed consumption target makes phase
capacity unavailable, with a reason, instead of silently overriding candidates.


## Risk and resilience

The optional `riskResilience` selection on the existing projection POST route
validates bounded scenario controls and composes cloned active inputs. It never
loads live data, saves configuration or changes exports. The monthly engine is
still the only financial calculator: `evaluateMilestoneFunding` supplies forward
checks and monthly evidence; `calculateProjection` supplies the selected combined
scenario's inverse retirement asset margin within the same request budget.

Investment shocks compound with the fallback return in the selected month.
Cash and nonfinancial assets are untouched. An optional N-month catch-up applies
`(1 - shock)^(-1/N)` to each following month's fallback factor, targeting the
unshocked price path before cash flows. Zero N resumes ordinary returns without
catch-up. This hypothetical path promises neither market recovery nor recovery of
a balance affected by withdrawals. Configured investment rates outside the window
and all inflation/cash paths survive; overlapping investment paths are rejected.
There is no security-level exposure inference or probability model.

Unemployment removes salary, taxable/eligible earnings, room reductions and
scheduled contributions during the exact interval. The default `configured_path`
mode resumes each original dated employment and saving phase, including later
reduced-income work, withholding and room reductions. Split phases preserve their
original growth and inflation anchors (room-generation growth can differ from pay).
Spending is unchanged unless a spending reduction is explicitly selected.
Explicit net/taxable/eligible or Ontario gross alternatives still use the career
materializer, inflation indexing and no workplace match/withholding. Personal
saving resumes as configured. Zero unemployment leaves employment intact.
CPP remains configured; EI and unknown employer benefits are not invented.
Discretionary mitigation begins at the shock and preserves essential spending.

The result separates reserve breach/recovery, pre-retirement investment draws by
account class, unfunded required expenses, unmet mandatory plan conditions and the
terminal asset goal. Reserve breach alone is not insolvency. All monetary evidence
is deflated by the engine's monthly inflation factor. Charts, ledger and conclusion
consume these same observations. Incomplete and unavailable results never become
passing outcomes. The existing tax coverage limitation remains visible.

Whole-plan first reserve breaches remain distinct from shock-start runway. Runway
uses the reserve state entering the shock month and the first subsequent breach;
a recovered historical deficit cannot set it to zero. When required expenses go
unpaid, ending margins are null. Later positive balances in the chart/ledger are
explicitly conditional on leaving those bills unpaid, not evidence of affordability.

At most 25 editable matrix cells hold other assumptions fixed. Boundary searches
refine observed pass/fail transitions with up to 24 additional engine probes each:
one month for unemployment, one percentage point for shock size, and CAD 1,000 for
external cash and gross salary. Dates and amounts explain the failing side.
Unavailable inner probes preserve the wider supported bracket; observed reversals
are flagged. Matching endpoints do not rule out untested islands. All samples,
ranges and target resolutions remain inspectable; no global threshold is claimed.
Retirement delay retains the explicit one-, two- and three-year candidates.

Register and mitigation comparisons aggregate the same engine rows: deposited
employment income, investment withdrawals, unpaid expenses, shock-month balance
impact and first draw timing. Baseline conditions are separated from incremental
changes. Selected spending-plus-external-cash combinations are explicitly tested;
no untested combination or affordability after unpaid bills is inferred. Hypothetical external cash enters once in the configured reserve refill
account; no existing investment is counted again. Retirement delay explicitly
extends explicitly selected alternative reemployment terms and does not invent a
saving extension. With the configured career path, later retirement is unavailable
until future employment terms are explicitly supplied. Gross salary candidates
are unavailable for configured-path and explicit-net terms. Request work is bounded
by 30 seconds and two million projected months, with unavailable cells on budget
exhaustion. Analysis state is in memory, keyed to full active inputs and controls;
late stale results are hidden and navigation submits no new requests.


The results-first risk view uses the existing chart library. Opening reserve cash
is the sum of configured reserve accounts; its percentage gap is relative to the
reserve target (zero targets have no percentage). This gauge is distinct from the
combined reserve/operating policy breach evidence. A separate dated timeline counts
full months from shock start until the first pre-retirement investment draw or
unpaid expense, or reports only the observed horizon. It never interprets an opening
target gap as zero survival. Historical failures remain visible.

Comparison bars use engine end margins with exact numeric captions; income paths
expose explicit salary alternatives. Retirement-date funding margin, end floor and
end balance have separate age/date labels in today's CAD. Unpaid expenses suppress
both end balances and margins. Mitigation bars compare end-margin changes, or
reductions in unpaid expenses when the reference fails; full selections and effects
remain in collapsed evidence. These overlapping differences are not a causal
waterfall. The selectable matrix retains color and text, keyboard operation,
stale-response protection and temporary in-memory state.

## Career-based FIRE comparison

The `careerFire` option on the existing projection POST route compares one to five
explicit salaries. `career-fire.ts` composes existing calculators; it introduces
no financial formula. Career and FIRE share `evaluateFixedSalaryJob`, age validation
and `fixedSalaryRetirementAges`. The grid starts one year after job change, includes
the preferred date and fractional final endpoint, and ends at age 65 or the earlier
plan horizon. Trials are chronological, stop at the first passing or unavailable
check, and cache preferred/expected results for risk evaluation.

Every prospective career is materialized from the unchanged active inputs using
`materializeIncomeCandidate`. Employment and contributions before job change are
preserved. Explicit job terms extend to the tested retirement date; inherited
personal saving retains its original end dates. Job and alternative interval IDs
are distinguished to permit composition without duplicate identifiers. No salary
is inferred from an earlier baseline phase.

Coast/Barista materialize a second transition on that salary career and reuse
`evaluateFireCandidate`. The composed forward check carries dated new-job saving
requirements up to the partial transition, then applies the partial job terms.
Required contributions must be funded even before that transition; optional
room-capped contributions remain optional. It does not require the separate
full-job-through-retirement candidate to pass. Their grid begins at job change, with the selected
one/three/twelve-month spacing, and excludes the retirement endpoint. A preferred
retirement failure can trigger one search at the final supported retirement age;
that result names both dates and is not a global joint optimum. Explicit Coast
pay avoids a nested inverse-income search; the existing goal mode retains its
living-cost salary solver and asset evidence.

Selected market/employment/combined cases reuse `materializeRisk` and `evaluateRisk`
for each expected-passing retirement date. Market-only removes unemployment;
employment-only removes the market shock. All other explicit settings survive.
The risk goal, mandatory policy and reserve checks must pass; recovered historical
reserve buildup before job change is allowed. An invalid risk window or overlapping
configured investment path is unavailable, never a successful test. No case
selected yields no resilience date. A second forward funding check retains explicit required contribution terms and
checks monthly flow equality with the ordinary risk evaluator. Special job rules
that it cannot reproduce are unavailable, rather than silently changed. The risk
evaluator gains only an optional month observer; #74 behavior is unchanged.
All salary rows share the existing 30-second
and two-million-projected-month limits, with no nested mitigation/asset searches.

Analysis state lives with existing page state and is keyed by all effective inputs
and controls. Navigating retains it; edits hide stale results, including responses
that finish after an edit. No saved config, storage, live-data request or export
allowlist is changed. The original goal-based results still supply their existing
chart markers; career comparison rows describe separate paths in their own table.

## Private MCP boundary

`app/mcp/route.ts` delegates to `src/mcp/http.ts`: dedicated opt-in authentication,
exact Origin validation, bounded request reading and a stateless SDK Streamable
HTTP transport. Twenty typed read-only tools are registered. `src/mcp/planner.ts`
loads one fresh server baseline per call. The adapters in `src/mcp/analysis.ts`
clone resolved inputs before invoking existing projection and analysis engines. The output is a separate
small allowlist, never the full export, inputs, domain error text or source labels.
Comparison searches share one calculation budget and preserve the first passing
age, with unavailable earlier evidence blocking earliest-date claims. Saved config
is never written. The optional read-service AbortSignal applies only to MCP and
preserves other callers. See the private ChatGPT section in
[the operator guide](git-managed-planner.md#private-chatgpt-saved-plan-tools) for
limits, synthetic production acceptance and owner-only tunnel rollout.

The analysis catalog exposes targeted assumptions, paged annual chart aggregates,
goal/career FIRE, exact-age Career Independence, Spending Capacity and Risk &
Resilience. Outputs select scalar fields and neutral period selectors instead of
forwarding whole domain results, errors, labels or identifiers. The income request's
optional `transitionAge` selects one existing curve point on the monthly grid;
without it the dashboard curve is unchanged. No financial solver is duplicated.
Series and risk detail retain partial/incomplete periods and continuation markers,
with the same 16 KiB tool and 32 KiB protocol limits. All existing admission,
authentication, upstream deadlines and calculation budgets remain in place.


### Saved retirement outlook and readiness evidence (#128)

`saved_retirement_evidence` reads the fresh saved plan at its configured retirement
age. The `outlook` view returns the ordinary projection summary, imported starting
financial assets, retirement balance sheet, personal target comparison, savings
duration/completion and minimum-required-assets comparison. Savings, targets,
minimum requirements and ending balance always use today's CAD. Only the supporting
home equity, liabilities and net worth honor `mode: real | nominal`, as in Overview.
Snapshot dates, source dates, terminal age and minimum-rule provenance are explicit.
Unavailable requirements and missing payoff dates remain null, never inferred zeros.

The `readiness` view runs the same retirement-readiness calculation as the browser's
Check retirement budget button. It selects `path: active | constant_returns`
(default active), reports whether dated paths are configured and returns the
funded/adjustment/blocked/unavailable card status, asset requirement/difference,
extra assets and every displayed spending alternative. Readiness is always today's
CAD; nominal requests are rejected. Spending amounts are CAD per month and ages
are years; the monthly change is signed relative to planned spending. Constant-return comparison is explicitly unavailable without dated paths.
Status labels and spending cells use shared browser presentation functions; raw
solver reasons, failure messages, phase labels/IDs and account configuration never
leave the adapter. Failure evidence contains only category, month and shortfall.

Four-row readiness pages bind saved inputs, source window, view, basis and path.
A positive offset requires the matching fingerprint. Changing paths or source
inputs requires restarting the query. The normal MCP authentication and 16 KiB
result/32 KiB protocol limits apply. An optional simulation callback lets the
adapter enforce its existing whole-request budget through the readiness engine's
domain-error catches; exhaustion discards partial results. Ordinary API calls
retain their existing budget and response shape.

Temporary browser career scenarios and controls are explicitly unavailable from
this saved-only query. The existing account, home/liability, funding, outflow,
withdrawal, tax and reserve tools provide the detailed bridges. No formula, saved
configuration, export or browser-control change is part of this adapter.

Run `RETIREMENT_EVIDENCE_DIR=docs/screenshots/issue-128 node --import tsx tests/mcp-http.ts --retirement-only`
after a production build to retain synthetic Chromium observations and comparisons.
The harness checks both outlook bases, readiness cards/tables, configured paths,
status cases, continuation/privacy and saved-state isolation after browser edits.

### Saved account, allocation and annual ledger evidence (#126)

`saved_asset_evidence` reads the fresh saved projection. `accounts` returns the
account-burndown Explain cells (every account balance, financial-assets total and
goal), period dates/status and saved milestones. Account labels become ordered
`Account N` aliases before building the presentation; raw identifiers stay inside
the calculation. The first ten milestone periods have chart reference lines; all
milestone periods appear in the browser list and returned rows. Browser FIRE
markers are explicitly unavailable because they require unsaved analysis inputs.

`allocation` requires `selectedYear` and resolves the closest available annual
point exactly as the browser does. It returns all three shared Explain components,
values and percentages, including zero components. `chartVisible` and
`chartPercentage` describe the positive slices and whole-percent pie labels.
Explain percentages retain their two-decimal precision and financial-assets
denominator. A zero financial-assets result is explicit and has no visible slices.
Requested and resolved years are both returned.

`ledger` uses the same column list and formatting metadata as the visible browser
table. Personal-saving columns appear only when a TFSA-only contribution phase
exists. `ledger_explain` returns the larger existing Explain table, rather than
claiming every supporting column is visible in the main ledger. Missing cells
are null. Monetary amounts use the requested real/default or nominal CAD basis;
percentages and ages have separate units. Flows cover the reported period and
balances are end-of-period snapshots, including partial or stopped periods.

Four-row pages bind saved inputs, source window, view, basis and year selectors.
Non-allocation views accept inclusive year bounds; allocation rejects those
bounds and other views reject `selectedYear`. Continuation requires the same
fingerprint and selectors. Existing MCP authorization, deadlines and response
limits remain in force. Temporary browser edits and FIRE analysis never enter
this saved-only calculation. Existing detailed funding, outflow, room, reserve,
withdrawal, tax and liability tools remain authoritative for their bridges.

Synthetic production [comparison data](screenshots/issue-126/comparison.json)
links every tested browser cell to the ordinary API and MCP. Captures include
[conditional ledger columns](screenshots/issue-126/conditional-real-ledger-end.png),
[account balances and goal](screenshots/issue-126/saved-nominal-accounts.png),
and [zero-asset allocation](screenshots/issue-126/zero-real-allocation-2026.png).
The harness also runs temporary FIRE and mortgage edits, then verifies the saved
MCP response and configuration are unchanged. All captures use synthetic inputs.

### Saved annual cash outflow evidence (#124)

`saved_outflow_evidence` exposes the six existing annual chart components and
shared Explain cells, with `totalCashOutflow` summing those displayed components.
It preserves non-debt consumption, full liability cash payment, dated events,
recognized chart tax and cash-funded deposits. Annual rows also expose regular
principal, interest, lump-sum principal and income-withheld deposits separately;
none is added again to the total. Required outflow and unmet amounts come from
the projection. Component rounding can differ from the independently rounded
required total; the existing full-projection reconciliation is returned unchanged.
No financial calculation, chart design or schema is changed.

Views `annual`, `explain`, `expense_payments`, `contributions` and
`cash_contributions` accept inclusive year bounds and real/default or nominal CAD.
`contributions` retains the existing Explain table of all account deposits;
`cash_contributions` shares a new Explain table of resolved cash-funded account
amounts. Income-withheld deposits remain excluded from outflow. `expense_rules`,
`active_funding` and `contribution_phases` describe configuration and reject year
filters. Rules use nominal amounts, payments retain both engine-resolved dollar
bases, and phase amounts are monthly today's dollars with formatted annual
indexing. Active funding describes the baseline age, and resolved phase boundaries
are start-inclusive/end-exclusive. These units do not change with the display mode.
Scheduled occurrences describe modeled obligations, not observed payments.

The adapter selects only visible columns from the normal explanation builder.
Cloned labels become ordered account/event and per-account phase aliases before
projection, including duplicate labels. Raw IDs stay internal. Four-row pages
bind saved inputs, source window, view, basis and year selectors with the existing
fingerprint convention. Period dates and partial/stopped statuses are preserved;
missing evidence returns no rows. The HTTP boundary retains authorization,
deadline and response-size checks. Temporary browser overrides are excluded.
Use existing registered-room, reserve, liability and annual-tax tools for their
respective detailed bridges; this tool does not reconstruct them.

Synthetic tests compare ordinary API/chart/Explain with MCP in both bases and
production Chromium tooltip and every Explain cell. HTTP cases exercise both tax
modes, dated recurring and one-time costs, debt principal/interest/lump sums,
contribution funding types, partial/stopped periods, unavailable ranges,
continuation/source/selector changes, privacy, deadlines and browser isolation.

### Saved annual cash funding evidence (#122)

`saved_funding_evidence` exposes `annual` chart flows or `explain` cells from
`buildAnnualChartData` and the shared `fundingExplainRow`. Explain now includes
other external inflows and the chart's gross/net totals. Employment is net cash
already deposited; CPP, OAS, pension and dated receipts are external income.
Cash, TFSA, RRSP/RRIF and non-registered withdrawals are asset funding. The tax
line is the existing modeled projection-funded amount, not full annual tax or
necessarily funded cash tax; `saved_annual_tax_evidence` retains that separate
calculation. No financial formulas or chart rendering change.

Four-row pages accept inclusive year bounds and real (default) or nominal CAD.
Dates, partial/stopped status and full-projection balance/flow reconciliation
come from the resolved projection. Fingerprints bind saved inputs, source window,
view, dollar basis and year bounds. Neutral employment labels are assigned on a
clone before projection, preserving distinct phases even when private labels
are identical; aliases follow saved phase order. No raw label or identifier is
returned. The existing read-only authentication, deadlines and size limits apply.
Temporary browser overrides remain separate from fresh saved reads.

Synthetic unit and production Chromium/API/MCP tests compare funding tooltips
and Explain cells in both bases, receipts, benefit starts, employment transitions,
withdrawals, tax, partial/stopped periods, unavailable years, bounded pagination,
changed selectors/sources, browser isolation and sanitized deadline failure.

### Saved home equity and liability evidence (#120)

`saved_home_liability_evidence` presents the saved annual home/debt chart
(`annual`), the dashboard retirement snapshot (`retirement`), per-loan annual
Explain rows and payoff (`loans`), and dated nominal agreement terms (`terms`).
It reuses `buildAnnualChartData`, `liabilityExplainRow`, `liabilityTerms` and
`buildBalanceSheetReconciliation`. The Explain drawer shares the extracted loan
and term mappings. No financial calculation, chart, schema or source is changed.

Annual, retirement and loan views accept real (default) or nominal CAD and inclusive
year bounds. Terms always use nominal payments and fractional annual rates, and
reject year bounds: effective dates and exclusive ends describe the agreement,
not annual projected cash. Four-row pages bind the saved inputs, source window,
view, basis, loan selector and year bounds to `evidenceFingerprint`. Loan aliases
follow saved liability order; labels and raw identifiers are omitted. The existing
MCP authentication, source deadlines, calculation and response limits apply.

Annual balances use the reported period end and retain partial/stopped status.
Loan rows distinguish an unavailable schedule from zero; payoff is null when no
payoff is recorded. No-residence and no-linked-mortgage states are explicit. The
retirement view preserves the planner snapshot date and flow-period meaning,
including a snapshot before retirement when the path stops. Reconciliation covers
the full projection in the requested basis, independently of page selection.
Residence value less linked mortgage is home equity; mortgage plus other debt is
total liabilities. Regular payment splits into interest and principal, and lump
sums reduce principal separately. Principal is not a second consumption expense;
home equity remains excluded from retirement funding.

Synthetic tests compare the normal API, production Chromium chart/tooltip,
retirement figures and every loan Explain cell with MCP in both bases. They cover
dated renewals, other debt, payoff, no linked mortgage/residence, incomplete
periods, pagination, stale sources/selectors, privacy, deadlines and temporary
browser changes leaving saved evidence unchanged. Run `tests/mcp-http.ts` after
the production build; export privacy remains in `tests/export-http.ts`. Owner
rollout and client discovery refresh remain separate from this saved read tool.

### Saved reserve targets and surplus allocation (#118)

`saved_reserve_evidence` exposes the saved surplus-policy chart and its annual
Explain table. `annual` separates period-end target/balance/recorded-shortfall
snapshots from allocation and funding flows. `explain` uses `surplusExplainRows`,
the same mapping consumed by the browser's annual table. Both consume
`buildAnnualChartData`; neither recalculates financial values or dollar conversions.
`accounts` provides paged numeric aliases, operating/reserve/refill roles, closing
balances, surplus allocations and sweep allocations from the annual result.
Aliases follow saved account order; labels, raw identifiers and configuration
are never returned.

All views accept `real` (default) or `nominal` and inclusive `fromYear` and
`throughYear`. Four-row pages carry period labels, start/end dates, partial/stopped
status and overall completion. Continue with the same selectors, `nextOffset`
and `evidenceFingerprint`; offsets above zero require the fingerprint. The hash
binds resolved saved inputs, source date/window, view, basis and year bounds.
Changed inputs or selectors reject continuation. No matching years return an
empty page with `no_matching_evidence`. Existing authorization, source deadlines,
calculation budget and response limits apply. Browser edits are excluded.

`operatingCashIsReserveMember` identifies overlap explicitly: operating cash can
count toward both targets, so targets and shortfalls must not be added as separate
obligations. Reserve refill, retained cash, target funding and sweep evidence
contain overlapping flows; account sweep allocations are included in surplus
allocations. These are views of the existing ledger, not additional obligations.
Advanced mode retains its active reserve target and surplus flows while marking
unrecorded simple-policy snapshots and flow splits null. `simpleEvidenceAvailable`
and `operatingTargetConfigured` distinguish unavailable evidence from recorded
zero and compatibility behavior. The adapter does not infer funding dates.

Production synthetic acceptance uses `tests/mcp-http.ts`, including reserve
policy cases, chart tooltip/Explain comparisons, ordinary API parity, continuation,
source changes, temporary browser isolation and deadline/privacy checks. Refresh
the connected MCP catalog after owner-controlled rollout to discover the new tool;
local acceptance does not establish deployed availability or close #48.

### Saved RRIF conversion and minimum evidence (#116)

`saved_rrif_evidence` reads the latest RRSP/RRIF Plan details (`summary`),
annual totals (`annual`), per-account lifecycle and minimum evidence (`accounts`),
or the nominal lifecycle table (`explain`). The dashboard and Explain share
`rrifAmounts`, `rrifClosingValue` and `rrifExplainRows` with this adapter; no
conversion, prescribed-factor, minimum or withdrawal calculation is duplicated.

Summary and annual views accept `real` (default) or `nominal`. Accounts and Explain
are always nominal and reject a real basis. Account rows retain January 1 value,
owner age, factor/class, raw and payable minimum, settlement difference, ordinary
withdrawals, December true-up, actual withdrawals, outstanding amount and closing
value. Lifecycle state and status describe the selected period; conversion date
and source describe the account's lifecycle across the saved projection. Dates,
partial/stopped status and completion remain explicit. Closing values use the
reported period end, which need not be December. A null factor or January 1 value
means no applicable minimum basis, including an establishment year with a zero
minimum. Reference URLs and effective/retrieval dates come from the existing model.

Compatibility keeps conversion age and the values displayed in summary, annual
and Explain views, with `statutoryMinimumAvailable: false` and
`status: unavailable_compatibility`; it has no account statutory rows. In statutory mode, missing
selections return `no_matching_evidence` and no rows. These are not inferred
minimums or fabricated December settlements.

Pages contain at most four rows. Inclusive `fromYear`/`throughYear` selectors apply
to annual, account and Explain views; a numeric `account` selector applies only
to account rows. Aliases follow saved RRSP/RRIF input order across pages and year
selections, with no raw identifiers or labels. Repeat selectors with `nextOffset`
and `evidenceFingerprint`; the fingerprint binds resolved saved inputs, source
window, view, basis, account and years. Source or selection changes reject the
continuation. The existing authorization, calculation budget and response limits
apply. Temporary browser results remain separate from freshly resolved saved reads.

Synthetic tests compare ordinary API results, production Chromium Plan details
in both display bases and nominal Explain cells with MCP. They cover conversion,
true-up, ordinary partial satisfaction, partial/stopped periods, compatibility,
pagination, changed inputs/selection, privacy and temporary browser isolation.

### Saved annual tax evidence (#114)

`saved_annual_tax_evidence` reads the latest tax Plan details (`summary`), annual
calculation and funding rows (`annual`), or the annual tax table (`explain`).
`annualTaxExplainRows` is shared with Explain; `taxPayment` selects the existing
full, embedded and projection-funded amounts for both Plan details and MCP.
The adapter allowlists the other visible calculation values from the same annual
result, including recognized cash tax and reconciliation. It performs no tax
calculation beyond the normal projection and never deflates statutory evidence.

All amounts are nominal tax-year CAD and rates are fractions, regardless of the
browser display mode. Rows retain completed dates, partial/stopped status and
reference provenance. Coverage, provisional status and the configured opening
context year/month/source remain explicit. Ontario tax includes the separately
reported surtax. Flat compatibility retains the displayed estimate and rate;
progressive and recognized evidence are null. Missing years produce no rows.

Four-row pages accept an inclusive year range; summary always selects the latest
period. The fingerprint binds resolved saved inputs, source window and selectors.
Repeat it with the same selection and `nextOffset` to detect changes between
pages. Reads use the existing fresh baseline and calculation budget. Existing
request, response, authorization and export boundaries are unchanged; no arbitrary
labels, raw inputs or upstream records are returned. Temporary browser changes
remain separate from saved MCP and YAML.

Synthetic regressions in `tests/mcp-annual-tax.test.ts` cover API/Explain parity,
opening and embedded employment income, OAS, distributions, pagination,
flat/missing/stopped periods and selection identity. The existing production
`tests/taxable-evidence-http.ts` journey also checks annual tax Plan details and
Explain cells in both browser bases against API/MCP, changed selection and saved
inputs, and temporary browser tax changes without saved-state changes.

### Saved taxable investment evidence (#112)

`saved_taxable_evidence` reads the latest Plan details summary, annual totals,
account rows, annual tax Explain rows and taxable assumptions from the saved plan.
The dashboard and adapter share `taxableAmounts`; Explain shares
`taxableExplainRows`. These select existing projection numbers without new tax
calculations or annual deflation. Opening/closing values are snapshots; the other
amounts cover reported months. Dates and complete/partial/stopped period status
travel with each annual row. Explain stays nominal in either browser dollar mode;
assumptions retain nominal opening ACB and fractional annual distribution yields.

Eight-row pages accept an inclusive year range and, for account evidence, a
numeric account selector. Aliases follow saved taxable-account order and contain
no account labels or source IDs. A fingerprint includes resolved inputs, source
window and normalized selection (view, basis, years and account); passing it on
continuation rejects changed saved evidence. Compatibility is explicitly
unavailable; absent selections produce no rows, never fabricated zeros. Browser
edits do not affect saved reads. Existing request, execution, response and export
allowlist boundaries remain unchanged.

`tests/mcp-taxable.test.ts` covers ordinary API and Explain parity, both bases,
partial years, gains/losses, aliases, pagination, selection identity, assumptions
and unavailable evidence. `tests/taxable-evidence-http.ts`, invoked by the existing
production MCP harness, compares rendered summary/account/Explain/assumption
values and verifies saved isolation after a temporary browser override. Only
synthetic source records and disposable configuration are used.

### Saved withdrawal evidence (#108)

`saved_withdrawal_evidence` exposes the existing withdrawal comparison and annual
spendable-cash table. Both the dashboard and MCP consume the scalar presentation
rows in `src/domain/projection/withdrawal-evidence.ts`; neither reconstructs
financial calculations. The normal projection API remains the calculation source.
Comparison values stay in today's CAD, including in a nominal dashboard view.
Annual values use the selected real/nominal view with reported dates and month
counts. Planned bridge is included in elective registered withdrawals, OAS recovery
is included in modeled tax, and funded tax is the paid portion. Null terminal
amounts retain the engine's not-reached state. Disabled tables and absent annual
rows produce empty evidence, never invented zero rows.

The tool accepts only a view, optional dollar mode, inclusive annual year bounds,
offset and optional SHA-256 evidence fingerprint. Comparison rejects nominal mode
and annual filters. Each page contains at most twelve rows. The digest covers saved
resolved inputs and source date/window; supplying it rejects a changed plan before
calculation. Continue with identical selectors. The source identity explicitly
excludes temporary browser selections. No account IDs, arbitrary domain text,
configuration, export payload or source records cross the allowlist.

The existing shared calculation budget now also guards both terminal-liquidation
simulations. The adapter checks budget completion before returning any page;
exhaustion propagates to the existing sanitized whole-request error. Authentication,
upstream deadline, request/response sizes and all previous tool contracts remain.
Synthetic unit and production Chromium/API/MCP tests cover both strategies,
partial years, both bases, tax/OAS/RRIF, missing and stopped results, pagination,
changed-plan rejection, budget errors and browser/saved-file isolation.

### Saved configured scenario comparison (#104)

`saved_scenario_comparison` in `src/mcp/scenario-comparison.ts` reads only the
saved YAML definitions carried by the freshly loaded baseline. It calls the same
`calculateComparison` as the projection API and browser with the complete saved
set, so a configured career scenario gives every allocation ledger its existing
full-horizon semantics. Without a career definition, ledgers contain working
months only. Browser overrides remain temporary and are never accepted by this tool.

Start with `{ "view": "scorecard" }`. The result explicitly identifies the saved
source and today's CAD basis. It returns four scenarios per page with numbered
aliases, calculated/infeasible/unavailable status, feasibility and viability,
Coast verification, retirement requirement and assets, terminal assets and event
ages. Missing values stay null; feasibility/viability are null when the browser
has no summary. Null Coast verification means not selected. Event ages are not
inferred, and maximum sustainable spending stays not calculated.

Use `{ "view": "cash_flow", "scenario": 1 }` or
`{ "view": "trajectory", "scenario": 1 }` for twelve actual rows per page.
Cash flow keeps every existing ledger field, year and month count. Trajectory
keeps the engine's reported annual ages and financial assets, including its actual
endpoints. Neither view fills missing periods or manufactures terminal balances.
Numbers retain domain precision; browser ledgers display cents and scorecard and
trajectory amounts display whole dollars. Trajectory tooltips display cents.

Repeat the same view and selector with `nextOffset` until it is null. Supplying
`evidenceFingerprint` rejects a continuation if resolved inputs, saved definitions
(including order), source date or source window changed. The digest is returned
on every page; aliases are meaningful only within that fingerprint. Empty saved
lists produce an explicit empty scorecard; out-of-range scenarios produce a fixed
error. Offsets beyond the available rows return an empty terminal page.

The adapter explicitly selects scalars and never forwards raw labels, IDs,
definitions, employment details, active inputs or arbitrary warning/error text.
Existing allowlisted baseline warning codes remain available. At most twenty saved
definitions are evaluated per call, with the shared 30-second/two-million-month
simulation budget threaded through comparison projections and Coast verification.
Budget callback failures escape both scenario catches and become a sanitized MCP
request error with no successful page, rather than financial infeasibility or an
empty end-of-stream result. Genuine domain failures retain their existing states.
Larger saved sets return a sanitized limit error rather than silently truncating.
Existing request, result, authorization and origin limits remain unchanged.

`tests/mcp-scenario-comparison.test.ts` checks API parity, full/working horizons,
continuation identity, bounds and missing rows. `tests/mcp-http.ts` invokes
`tests/scenario-comparison-http.ts` against production HTTP and Chromium, using
only disposable synthetic saved YAML. It compares rendered scorecards and ledger/
trajectory cells with API and MCP values, and verifies temporary browser edits
change browser results without changing the saved file or subsequent MCP result.


## Fixed nominal expense schedules (#98)

A `futureEvents` entry can describe one fixed bill instead of separate monthly
outflows. For example, this synthetic rule schedules 100 every 14 days:

```yaml
futureEvents:
  - id: synthetic-lease
    label: Synthetic lease
    direction: outflow
    amountNominal: 100
    schedule:
      cadence: biweekly
      firstDate: 2026-01-02
      endDate: 2026-03-13
```

`monthly` is also supported. Both boundaries are inclusive. Monthly payments
keep the first date's day, clamping to the last day of shorter months and
returning to the original day in later months. Biweekly means exactly 14 days,
not two payments per month. Dates must be valid ISO calendar dates. These rules
cannot contain legacy `calendarYear`, `month`, `amountToday`, or account targets,
and only support outflows. Existing today-dollar events retain their semantics.

Only due dates on or after `startDate`, within simulated calendar months and
on or before `endDate`, enter the dated outflow path. There is no payment proration.
The forecast retains its existing monthly horizon convention; its last simulated
month includes dates through that month's end. Each bill remains nominally fixed
when inflation or forecast start changes. The engine derives today's dollars by
dividing by that simulation month's cumulative inflation factor.

These expenses are separate from liabilities, principal, interest and contribution
rules. They do not change imported spending or automatically deduplicate bills
already present in historical lifestyle spending. Configure historical category
exclusions separately when replacing a bill already included in that baseline.

The existing `oneTime` flow and bridge keys now include scheduled expenses; the
outflow chart labels that series **Dated events**. Additive optional
`scheduledExpensePayments` output records each processed obligation's event ID,
due date, nominal amount and today-dollar amount. It describes scheduled obligations,
not proof of actual payment. A month stopped before processing contributes no rows.
The existing outflow and retirement-assets Explain views show the rule and these
engine-generated amounts without reconstructing schedules or inflation in the UI.
Baseline event provenance preserves the configured amount and date boundaries.
Schema 13.0 and existing CSV columns remain unchanged. Safe JSON exports allowlist
schedule fields and payment evidence, alias event IDs and labels, and drop unknown
fields and user text. Older output without payment evidence remains readable.

Synthetic coverage includes three-payment months, first/final partial periods,
leap-year month ends, forecast clipping, changed starts and inflation paths,
legacy events, separate mortgage schedules, unchanged baseline derivation,
normal projection API/Explain totals, invalid rules, and export privacy.


## Saved spending audit evidence (#102)

`saved_baseline_reconciliation` topic `spending_history` returns essential and
discretionary audit summaries and category/account groups from the same
`spendingHistorySections` builder used by both baseline spending Explain drawers.
The existing derived audit owns signed totals, counts and monthly averages,
including refunds and opted-in historical-only accounts. No financial formulas
or source classification change at this boundary.

Amounts are observed nominal CAD in both requested modes. The dated saved audit
window and configured month denominator remain intact; annual projection filters
do not trim this aggregate historical window. These are not projected costs or
current-day purchasing power. Group totals plus the explicit rounding adjustment
reconcile to each summary; derived monthly averages retain their final-row cent
adjustment. Historical-only sources contribute no starting balances.

The existing 12-row offset pagination and saved-plan identity apply. Category and
account numbers are response-local aliases shared across the two spending classes;
source treatment is allowlisted. No raw IDs, labels, payees or transaction rows
cross the boundary. The evidence fingerprint includes the safe spending rows and
source window; restart pagination when it changes. Existing tools, authorization,
export allowlists and temporary-scenario boundaries remain unchanged.

### Decision-view evidence (#130)

The existing `fire_milestones`, `career_independence`, `spending_capacity` and
`risk_resilience` tools accept an explicit scenario identity. Omission selects the
fresh saved plan. `configured_comparison` selects the numbered saved comparison
using the normal comparison materializer. `temporary_job` reconstructs the
browser's verified shared job plan through `calculateJobEvaluation`, including
its selected salary, dates, extra saving, saving search and career terms. An
unavailable shared plan fails explicitly; saved values are never substituted.
`temporary_comparison` reconstructs edited career comparisons, including neutral
spending-period and contribution-phase overrides, through the existing comparison
materializer. The `decisions` assumptions topic discovers contribution selectors.
These reads do not save configuration or access browser storage.

Career terms can select a configured comparison number or carry explicit dated
intervals. Contributions use numbered accounts from `saved_plan_assumptions`
returns, never raw account identifiers. The adapter assigns internal neutral
labels and resolves account aliases only inside the server. Private labels,
configuration, source descriptions, raw failure text and materialized inputs
are excluded from results. A caller must supply the browser's actual controls;
the server cannot infer an unsent browser edit.

- FIRE's `summary`, `tested`, `progress` and `funding` views expose independent
  alternatives, monthly tested dates, investment progress, projected/required
  assets and verified spending alternatives. Career mode exposes preferred and
  earliest funded dates and paged evidence for each selected salary/search.
- Career Independence offers exact-age `boundary`, supported-grid `curve` and
  fixed-salary `job` views. Both gross/net boundaries, current and extra-saving
  plans, reserve alternatives, waiting dates and temporary-plan availability
  come from the existing solvers.
- Spending Capacity preserves the selected eligible periods and returns every
  row through continuation, configured lifestyle comparison, effective dates,
  retirement assets, ending floor, tax mode and withdrawal constraint.
- Risk's `summary`, `matrix`, `mitigations`, `boundaries` and `detail` views expose
  all four outcomes, comparisons, selected matrix/mitigation consequences and
  monthly rows. Matrix and mitigation numbers are response-local selectors.
  Unpaid expenses retain their failure events and withheld margins. The selected
  mitigation carries its own controls and retirement date.

Decision money is today's CAD, as in these browser panels; annual pay, monthly
flows, balances, age years and calendar months are distinguished. There is no
nominal-basis control in these panels. Positive offsets require the original
fingerprint, which binds source dates/window, resolved inputs, saved definitions,
scenario and all controls. Changing any selection requires a fresh first page.
Four rows are returned per page; monthly risk detail uses twelve, and larger
career-risk trials and risk boundaries use one. Nested job plans and FIRE funding
spending rows carry their own continuation markers. FIRE `progress` and `funding`
use independent dimensions: `offset` selects retirement rows; `spendingOffset`
selects spending rows within those same retirement rows. Follow an outer
`nextOffset` with `offset`, and a nested `spending.nextOffset` with
`spendingOffset`, keeping the outer offset unchanged. Both offsets are excluded
from the fingerprint, and a positive value in either requires it. Reset
`spendingOffset` to zero when beginning another retirement page. Other FIRE views
reject `spendingOffset`. The unit and production HTTP regressions traverse both
dimensions and compare every spending row with shared browser presentation.

Optional simulation callbacks compose temporary-job reconstruction and the
requested decision under the existing 30-second/two-million-month request budget.
The adapters discard partial evidence if a domain catch intercepted budget
exhaustion. Calls without a callback retain their existing calculation behavior.
Tool discovery uses standard MCP `nextCursor` pagination and local JSON Schema
references. Each catalog page stays below the unchanged 32 KiB protocol limit;
individual results retain the 16 KiB limit and requests retain the 8 KiB limit.
Clients must follow discovery cursors to enumerate all twenty tools.

`tests/decision-api-compatibility.ts` captures ordinary projection and all six
analysis routes on matched funded, shortfall and dated-path fixtures.
`tests/mcp-decision-parity.test.ts` checks monthly boundaries, selectors, custom
terms, continuation, privacy and isolation. The production HTTP harness includes
`tests/decision-evidence-http.ts` and Chromium journeys in
`tests/decision-browser.ts`. Synthetic captures and comparisons are retained in
[issue-130 evidence](screenshots/issue-130/comparison.json). Hosted Docker/CI and
independent review of the published head remain separate acceptance gates.

## Current-table CSV downloads (#132)

`DownloadableTable` wraps every planner table renderer, including Explain data
sections. Its native button identifies its table with `aria-controls` and reads
the current rendered cells at activation. Display order, formatted outcomes,
active dollar basis and temporary scenario results therefore stay aligned with
the table. It excludes hidden rows/cells, attributes and empty-state placeholder
rows; empty tables retain their available column headers. CSV quotes every cell
and escapes quotes, commas and line breaks. Table-specific filenames reuse the
existing date convention. No server storage or configuration writes occur.

The separate share-safe JSON and annual projection CSV exports retain their
schemas, endpoints and filenames. Table downloads export only text already
visible in their source table; they are not additional domain-data exports.

`tests/table-csv.test.tsx` covers escaping, empty tables, current values, filenames
and all renderer sites. `tests/table-csv-browser.ts` extends the synthetic
production decision browser harness with real keyboard-triggered downloads at
desktop and mobile widths and parsed CSV/cell comparisons. Run with
`TABLE_CSV_EVIDENCE_DIR=docs/screenshots/issue-132 node --import tsx tests/mcp-http.ts --decision-only`.
`tests/export-compatibility.ts` captures fixed-date synthetic existing export
responses for byte comparison between base and head.

## Aligned annual cash sources and uses (#137)

The existing funding and outflow reports share a selected annual period and use
`buildAnnualChartData` from the active resolved projection in the current dollar
basis. Their summary tables retain exact dates, partial/stopped status and CSV
controls. Sources include deposited employment pay and withdrawals; uses include
only additional cash tax, not the tax already embedded in deposited pay.
Income-withheld contributions are disclosed separately and are not deducted again.

`cashNeedsColumns` shares the use labels between the summary and Explain table.
The essential subtotal adds consumption to the primary mortgage's resolved regular
payment. Interest, principal, voluntary mortgage lump sums and other liabilities
remain distinct. Included detail and subtotals do not increase total cash outflow.
No forecast calculation or export allowlist changes.

The resolved annual per-loan real schedules use period-end inflation conversion;
real cash-flow totals use monthly conversion. Presentation reuses the engine’s
resolved inflation factors, including configured annual/monthly paths and fallback
rates. When those factors vary within the actual displayed period and mortgage
payments remain, the real mortgage cash breakdown and essential subtotal therefore say
unavailable and direct the reader to nominal dollars. No conversion difference is
assigned to other debt. Zero payments and absent mortgages retain a zero mortgage
amount. Effective zero inflation remains supported even if a path overrides a
nonzero fallback. Dashboard guidance follows the shared row availability used by
tables and Explain. Aggregate liability cash and total outflow remain available in both bases.

### Selected historical spending exceptions

Private YAML may contain `historicalSpendingExceptions`, each selecting one positive
integer `transactionId` and optionally a nonempty `spendingPhaseIds` list. Omitted
phase IDs apply to every phase, including the compatibility phase. Explicit IDs
must name configured spending phases. Duplicate transaction selectors and duplicate
phase IDs are rejected; a selector cannot subtract a purchase twice.

Resolution reuses posted, deduplicated transactions, the selected date window and
ordinary essential/discretionary classification. Excluded accounts/categories,
transfers, refunds and liability replacements cannot produce a deduction. Missing
or rolled-out purchases resolve to zero. No new source request is made. Observed
monthly totals, trailing averages, balances, income and events stay unchanged.

Only aggregate `monthlyEssentialExceptionToday` and
`monthlyDiscretionaryExceptionToday` amounts enter resolved spending phases. They
use the existing trailing-month divisor and cent rounding. The common spending
resolver subtracts each amount from its observed baseline, floors the result at
zero, then applies the phase multiplier and existing inflation. Fixed retirement
spendable-cash targets retain their existing override semantics. Removing the YAML
rules restores the original projection on the same data.

Career phases may specify `spendingExceptionPhaseId: <saved spending phase id>`
to use that saved phase's aggregate deductions from the career phase's inclusive
start through its exclusive end. This selects only historical-exception treatment;
the career phase still supplies its own multipliers. Unknown IDs are rejected.
For example, selecting `after` for a career phase starting at age 38.5 applies
that deduction immediately, even if the saved `after` phase starts at 39. The
ordinary saved projection still changes at 39. Omitting the selection retains
the saved spending dates, including boundaries within a career phase. Temporary
phase multipliers apply after the deduction. Export allows aggregate amounts and anonymized phase
provenance only; transaction selectors and raw observations remain private.
