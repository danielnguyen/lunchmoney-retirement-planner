import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CareerTransitionConfig } from "../src/config/types";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import type { EmploymentIncomeResult, JobEvaluationRequest } from "../src/domain/projection/employment-income";
import type { FireMilestoneRequest, FireMilestoneResult } from "../src/domain/projection/fire-milestones";
import type { CareerFireRequest, CareerFireResult } from "../src/domain/projection/career-fire";
import type { RiskRequest, RiskResult, RiskOutcome } from "../src/domain/projection/risk-resilience";
import type { SpendingCapacityResult } from "../src/domain/projection/spending-capacity";
import { readinessSpendingRows } from "../src/domain/projection/readiness-presentation";
import { careerPreset } from "../src/domain/scenario/career";
import { decisionBrowser, type BrowserDecision } from "./decision-browser";

export async function verifyDecisions(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const observations: unknown[] = [];
  const cents = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
  const dollars = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
  const read = async (name: string, args: Record<string, unknown>) => {
    const response = await client.callTool({ name, arguments: args });
    assert.ok(!response.isError, JSON.stringify(response));
    const value = response.structuredContent as Record<string, unknown>;
    assert.ok(Buffer.byteLength(JSON.stringify(value)) < 16384);
    for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "phaseId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(value).includes(marker), marker);
    return value;
  };
  const pages = async (name: string, args: Record<string, unknown>, key = "rows") => {
    const first = await read(name, args), rows = [...first[key] as Array<Record<string, unknown>>]; let next = first.nextOffset;
    while (next !== null && next !== undefined) { const page = await read(name, { ...args, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...page[key] as Array<Record<string, unknown>>); next = page.nextOffset; }
    assert.equal((await client.callTool({ name, arguments: { ...args, evidenceFingerprint: "0".repeat(64) } })).isError, true);
    return { first, rows };
  };
  let job: JobEvaluationRequest;
  const verify = async ({ request, result, selection, variant, comparison }: BrowserDecision, rendered: { text: string; tables: string[][][] }, temporary: boolean) => {
    const p = request.inputs;
    const alias = (c: CareerTransitionConfig | null) => c ? { transitionAge: c.transitionAge, retirementAge: c.retirementAge, cppBenefitMultiplier: c.cppBenefitMultiplier,
      phases: c.phases.map(x => ({ kind: x.kind, startAge: x.startAge, endAge: x.endAge, annualGrowth: x.annualGrowth, employment: x.employment,
        annualPensionAdjustmentToday: x.annualPensionAdjustmentToday, annualOtherRoomReductionToday: x.annualOtherRoomReductionToday,
        essentialMultiplier: x.essentialMultiplier, discretionaryMultiplier: x.discretionaryMultiplier, surplusInvesting: x.surplusInvesting,
        contributions: x.contributions.map(v => ({ account: p.accounts.findIndex(a => a.id === v.accountId) + 1, monthlyAmountToday: v.monthlyAmountToday, funding: v.funding, employerMonthlyAmountToday: v.employerMonthlyAmountToday, requirement: v.requirement })) })) } : null;
    const scenario = comparison ? { kind: "temporary_comparison", baseItem: 1, career: alias(comparison.careerTransition!), contributionPolicy: comparison.contributionPolicy } : temporary ? { kind: "temporary_job", annualSalary: job.annualSalary, jobAge: job.jobAge, retirementAge: job.retirementAge, extraMonthlySaving: job.extraMonthlySaving, solveEarlySaving: job.solveEarlySaving, maxAnnualGrossToday: job.maxAnnualGrossToday, resolutionAnnualGrossToday: job.resolutionAnnualGrossToday, career: alias(job.career) } : { kind: "saved" };
    if (request.jobEvaluation) {
      job = request.jobEvaluation as JobEvaluationRequest;
      const expected = result as unknown as EmploymentIncomeResult;
      const actual = await read("career_independence", { view: "job", scenario, jobChangeAge: job.jobAge, retirementAge: job.retirementAge, annualSalary: job.annualSalary, extraMonthlySaving: job.extraMonthlySaving, solveEarlySaving: job.solveEarlySaving, career: alias(job.career) });
      const evidence = actual.job as { currentPlan: { target: Record<string, unknown> }; temporarySelectionAvailable: boolean };
      const target = expected.job!.currentPlan.target;
      assert.equal(evidence.currentPlan.target.terminalFinancialAssetsToday, target.terminalFinancialAssetsToday);
      assert.equal(evidence.currentPlan.target.status, target.status);
      assert.equal(evidence.currentPlan.target.annualTakeHomeToday, target.annualTakeHome);
      assert.equal(evidence.temporarySelectionAvailable, !!expected.job!.sharedInputs);
      assert.ok(rendered.text.includes(cents.format(job.annualSalary)));
      observations.push({ fixture: variant, view: "job", temporary, evidence: actual, browser: rendered });
    }
    if (request.spendingCapacity) {
      const selected = request.spendingCapacity as { phaseIds: string[] }, expected = result as unknown as SpendingCapacityResult;
      const args = { scenario, periods: selected.phaseIds.map(id => p.spendingPhases.findIndex(x => x.id === id) + 1) };
      const actual = await pages("spending_capacity", args, "periods");
      assert.equal(actual.first.status, expected.status);
      for (const [i, row] of actual.rows.entries()) for (const key of ["startAge", "endAge", "monthlyEssentialToday", "configuredMonthlyDiscretionaryToday", "monthlyDiscretionaryCapacityToday", "monthlyLifestyleCapacityToday", "monthlyDifferenceToday"] as const) assert.equal(row[key], expected.phases[i][key]);
      if (expected.status === "available") assert.deepEqual(rendered.tables[0], expected.phases.map(x => [`${x.startAge}–${x.endAge}`, cents.format(x.monthlyEssentialToday), cents.format(x.monthlyDiscretionaryCapacityToday!), cents.format(x.monthlyLifestyleCapacityToday!), cents.format(x.monthlyDifferenceToday!)]));
      observations.push({ fixture: variant, view: "spending", temporary, evidence: actual, browser: rendered });
    }
    if (request.fireMilestones) {
      const selected = request.fireMilestones as FireMilestoneRequest, expected = result as unknown as FireMilestoneResult;
      const args = { mode: "goal", scenario, retirementAge: selected.retirementAge, stepMonths: selected.stepMonths, fullCppBenefitMultiplier: selected.fullCppBenefitMultiplier, solveCoastIncome: selected.solveCoastIncome, ...(selected.coast ? { coastTerms: alias(selected.coast) } : {}), ...(selected.barista ? { baristaTerms: alias(selected.barista) } : {}) };
      const summary = await read("fire_milestones", args);
      const results = summary.results as Array<{ kind: string; path: string; status: string; candidate: Record<string, unknown> | null }>;
      results.forEach((x, i) => { assert.equal(x.status, expected.results[i].status); assert.equal(x.candidate?.date, expected.results[i].candidate?.date); });
      for (const x of expected.results) {
        const tested = await pages("fire_milestones", { ...args, view: "tested", kind: x.kind, path: x.path });
        assert.deepEqual(tested.rows.map(y => [y.age, y.date, y.passes, y.terminalFinancialAssetsToday]), x.tested.map(y => [y.age, y.date, y.passes, y.terminalFinancialAssetsToday]));
      }
      const adjustments = async (view: "progress" | "funding", expectedRows: NonNullable<FireMilestoneResult["progress"]>) => {
        const actual = await pages("fire_milestones", { ...args, view });
        assert.equal(actual.rows.length, expectedRows.length);
        const nestedSpending = [];
        for (const [i, x] of actual.rows.entries()) {
          const requirement = x.requirement as Record<string, unknown> | null, y = expectedRows[i];
          assert.equal(requirement?.requiredFinancialAssetsToday, y.requirement?.requiredFinancialAssetsToday);
          if (view === "progress" && y.requirement) assert.ok(rendered.text.includes(cents.format(y.requirement.projectedFinancialAssetsToday)));
          type SpendingPage = { rows: Record<string, unknown>[]; offset: number; nextOffset: number | null; totalRows: number };
          const first = x.spending as SpendingPage, spendingPages = [first], rows = [...first.rows];
          let next = first.nextOffset;
          while (next !== null) {
            const page = await read("fire_milestones", { ...args, view, offset: Math.floor(i / 4) * 4, spendingOffset: next, evidenceFingerprint: actual.first.evidenceFingerprint });
            const continued = (page.rows as Record<string, unknown>[])[i % 4];
            assert.deepEqual([continued.path, continued.retirementAge, continued.date], [x.path, x.retirementAge, x.date]);
            assert.equal(page.evidenceFingerprint, actual.first.evidenceFingerprint);
            const spending = continued.spending as SpendingPage;
            assert.equal(spending.offset, next);
            assert.ok(spending.nextOffset === null || spending.nextOffset > next);
            rows.push(...spending.rows); spendingPages.push(spending); next = spending.nextOffset;
          }
          assert.equal(rows.length, first.totalRows);
          assert.deepEqual(rows, readinessSpendingRows(y));
          nestedSpending.push({ path: x.path, retirementAge: x.retirementAge, date: x.date, pages: spendingPages });
        }
        assert.equal((await client.callTool({ name: "fire_milestones", arguments: { ...args, view, spendingOffset: 4 } })).isError, true);
        assert.equal((await client.callTool({ name: "fire_milestones", arguments: { ...args, view, spendingOffset: 4, stepMonths: selected.stepMonths === 1 ? 3 : 1, evidenceFingerprint: actual.first.evidenceFingerprint } })).isError, true);
        return { ...actual, nestedSpending };
      };
      const progress = await adjustments("progress", expected.progress ?? []);
      const funding = await adjustments("funding", expected.fundingAdjustments ?? []);
      observations.push({ fixture: variant, view: "fire", temporary, summary, progress, funding, browser: rendered });
    }
    if (request.careerFire) {
      const selected = request.careerFire as CareerFireRequest, expected = result as unknown as CareerFireResult;
      const actual = await read("fire_milestones", { mode: "career", scenario, jobChangeAge: selected.job.jobAge, retirementAge: selected.job.retirementAge, annualGrossSalaries: selected.salaries, career: alias(selected.job.career), stepMonths: selected.alternatives.stepMonths,
        ...(selected.alternatives.coast ? { coastTerms: alias(selected.alternatives.coast) } : {}), ...(selected.alternatives.barista ? { baristaTerms: alias(selected.alternatives.barista) } : {}), fullCppBenefitMultiplier: selected.alternatives.fullCppBenefitMultiplier, risks: selected.risks, risk: selected.risk });
      const rows = actual.rows as Array<{ annualGrossSalaryToday: number; full: { status: string; candidate: { date: string } | null }; preferred: { status: string } }>;
      rows.forEach((x, i) => { assert.equal(x.full.candidate?.date, expected.rows[i].expected.candidate?.date); assert.equal(x.preferred.status, expected.rows[i].preferred.status); assert.ok(rendered.tables[0][i][0].includes(dollars.format(x.annualGrossSalaryToday))); });
      observations.push({ fixture: variant, view: "career-fire", temporary, evidence: actual, browser: rendered });
    }
    if (request.riskResilience) {
      const selected = request.riskResilience as RiskRequest, expected = result as unknown as RiskResult;
      const actual = await read("risk_resilience", { ...selected, scenario, view: "summary", selection });
      const compare = (x: Record<string, unknown>, y: RiskOutcome) => {
        for (const key of ["status", "goalMet", "terminalBalanceToday", "terminalMarginToday", "retirementFundingMarginToday", "monthsBeforeLiquidityEvent", "openingReserve", "reserveRecovered", "shockObserved", "observedShockMonths", "reserveRunwayMonths", "provisionalTax"] as const) assert.deepEqual(x[key], y[key]);
      };
      for (const name of ["baseline", "market", "employment", "combined"] as const) compare(actual[name] as Record<string, unknown>, expected[name]);
      const matrix = await pages("risk_resilience", { ...selected, scenario, view: "matrix" });
      matrix.rows.forEach((x, i) => compare(x.outcome as Record<string, unknown>, expected.matrix[i].outcome));
      const mitigations = await pages("risk_resilience", { ...selected, scenario, view: "mitigations" });
      mitigations.rows.forEach((x, i) => { assert.equal(x.value, expected.mitigations[i].value); compare(x.outcome as Record<string, unknown>, expected.mitigations[i].outcome); });
      const chosen = selection?.kind === "matrix" ? expected.matrix[selection.item - 1].outcome : selection?.kind === "mitigation" ? expected.mitigations[selection.item - 1].outcome : expected.combined;
      const detail = await pages("risk_resilience", { ...selected, scenario, view: "detail", selection });
      assert.deepEqual(detail.rows, chosen.rows);
      assert.deepEqual(rendered.tables.at(-1), chosen.rows.map(x => [x.date, ...[x.cashToday, x.investmentsToday, x.employmentToday, x.withdrawalsToday, x.reserveGapToday, x.unfundedToday].map(n => dollars.format(n))]));
      observations.push({ fixture: variant, view: "risk", temporary, selection, evidence: actual, matrix, mitigations, detail, browser: rendered });
    }
  };
  try {
    config.currentAge = 40; config.retirementAge = 42; config.projectionEndAge = 47;
    config.employmentIncomePhases = [{ id: "synthetic-private-income", label: "Synthetic income", startAge: 40, endAge: 42, annualNetCashToday: 100000, annualTaxableEmploymentIncomeToday: 130000, annualGrowth: 0, rrspRoom: { eligibleEarnedIncomeToday: 130000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.spendingPhases = Array.from({ length: 6 }, (_, i) => ({ id: `synthetic-private-period-${i}`, label: `Synthetic period ${i + 1}`, startAge: i === 0 ? 40 : 41 + i, endAge: 42 + i, essentialMultiplier: 1, discretionaryMultiplier: 1 }));
    config.savingsPolicy.personalInvesting.phases = []; config.savingsPolicy.workplaceRrsp.phases = []; config.savingsPolicy.reserveBuilding.phases = [];
    config.savingsPolicy.reserveBuilding.targetToday = 0; config.savingsPolicy.operatingCash.targetToday = 0;
    config.futureEvents = []; config.scenarioComparison = [];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 20000 : 100000; });
    fixture.transactions.find((t: { id: number }) => t.id === 101).to_base = 12000;
    await writeFile(active, stringify(config)); await writeFile(fixturePath, JSON.stringify(fixture));
    const initialResponse = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(initialResponse.status, 200, await initialResponse.clone().text());
    const initial: CurrentBaseline = await initialResponse.json();
    const definition = careerPreset(initial.projectionInputs, "reduced_income");
    definition.label = "Synthetic selected career";
    definition.careerTransition!.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 60000 }; });
    config.scenarioComparison = [definition];
    await writeFile(active, stringify(config));
    const before = await readFile(active, "utf8");
    const saved = await read("spending_capacity", { periods: [2, 3, 4, 5, 6] });
    await decisionBrowser(origin, verify);
    await decisionBrowser(origin, verify, "comparison-edited", false);
    assert.deepEqual(await read("spending_capacity", { periods: [2, 3, 4, 5, 6] }), saved);
    assert.equal(await readFile(active, "utf8"), before);
    if (process.env.TABLE_CSV_EVIDENCE_DIR) {
      const sourceBaseline: CurrentBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
      const now = new Date(sourceBaseline.projectionInputs.startDate);
      config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026, futureIndexingRate: .02, pensionIncomeCreditEligible: false,
        openingTaxYearBeforeProjectionMonth: { calendarYear: now.getUTCFullYear(), throughMonth: now.getUTCMonth(), income: { employment: 0, cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0, interest: 0, eligibleCanadianDividends: 0, foreignIncome: 0, capitalGains: 0, capitalLosses: 0 } } };
      config.nonRegisteredTaxation = { mode: "simplified_canadian", accounts: [{ accountId: "projection:future-taxable", annualDistributionYields: { interest: .005, eligibleCanadianDividends: .01, foreignIncome: 0, capitalGains: 0 } }] };
      config.retirementDrawdown = { strategy: "planned_registered_bridge", annualSpendableCashTargetToday: 36000, annualRegisteredWithdrawalToday: 41500 };
    }
    if (process.env.TABLE_CSV_EVIDENCE_DIR) {
      await writeFile(active, stringify(config));
      await decisionBrowser(origin, verify, "taxable", false);
      delete config.tax; delete config.nonRegisteredTaxation; delete config.retirementDrawdown;
    }
    config.scenarioComparison = [];
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 0; });
    fixture.transactions.find((t: { id: number }) => t.id === 101).to_base = 1200000;
    config.employmentIncomePhases[0].annualNetCashToday = 0;
    config.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 0;
    config.accountMappings["manual:synthetic-primary-mortgage"].liability.lumpSumPayments = [];
    await writeFile(active, stringify(config)); await writeFile(fixturePath, JSON.stringify(fixture));
    await decisionBrowser(origin, verify, "shortfall", false);
    const b: CurrentBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
    const unavailable = await read("risk_resilience", { ...riskControls(b), startMonth: "2300-01", view: "summary" });
    assert.equal((unavailable.combined as { status: string }).status, "unavailable");
    fixture.accounts[0].to_base++;
    await writeFile(fixturePath, JSON.stringify(fixture));
    assert.equal((await client.callTool({ name: "spending_capacity", arguments: { periods: [2, 3, 4, 5, 6], offset: 4, evidenceFingerprint: saved.evidenceFingerprint } })).isError, true);
    if (process.env.DECISION_EVIDENCE_DIR) {
      await mkdir(process.env.DECISION_EVIDENCE_DIR, { recursive: true });
      await writeFile(join(process.env.DECISION_EVIDENCE_DIR, "comparison.json"), JSON.stringify({ synthetic: true, sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), observations, savedPlanUnchanged: true }, null, 2) + "\n");
    }
    console.log("PASS: production Chromium/API/MCP decision views, temporary job isolation, continuation and privacy.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
function riskControls(b: CurrentBaseline) { return { startMonth: b.projectionInputs.startDate.slice(0, 7), shock: .2, unemploymentMonths: 6, recoveryMonths: 12 }; }
