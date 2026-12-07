import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { buildExplanation } from "../src/domain/explanations/build";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { outflowExplainRow } from "../src/domain/projection/outflow-evidence";
import type { savedOutflowEvidence } from "../src/mcp/outflow-evidence";
import { outflowBrowser } from "./outflow-browser";

async function read(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_outflow_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
  return response.structuredContent as ReturnType<typeof savedOutflowEvidence>;
}

const sectionNames = { explain: "Data behind this chart", expense_rules: "Fixed expense rules", expense_payments: "Scheduled expense payments",
  contributions: "Contribution phase amounts by period", cash_contributions: "Cash-funded contributions by period",
  active_funding: "Active contribution funding", contribution_phases: "Resolved contribution path" } as const;

async function verify(client: Client, api: ProjectionResult, baseline: CurrentBaseline, observations?: Array<Record<string, unknown>>) {
  const safe = structuredClone(api);
  safe.inputs.accounts.forEach((account, i) => {
    account.label = `Account ${i + 1}`;
    account.contributionPhases.forEach((phase, j) => {
      const alias = `Account ${i + 1} contribution phase ${j + 1}`;
      safe.annual.forEach(p => { p.contributionPhaseLabels[account.id] = (p.contributionPhaseLabels[account.id] ?? []).map(label => label === phase.label ? alias : label); });
      phase.label = alias;
    });
  });
  safe.inputs.events.forEach((event, i) => { event.label = `Event ${i + 1}`; });
  for (const mode of ["real", "nominal"] as const) {
    const chart = buildAnnualChartData(safe.inputs, safe, mode);
    const doc = buildExplanation("annual-outflows", { baseline, inputs: safe.inputs, projection: safe, displayMode: mode, overrides: {}, selectedAllocationYear: safe.annual[0].calendarYear });
    for (const view of ["annual", ...Object.keys(sectionNames)] as const) {
      const first = await read(client, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) { const p = await read(client, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...p.rows); next = p.nextOffset; }
      if (view === "annual") {
        assert.equal(rows.length, api.annual.length);
        rows.forEach((r, i) => {
          assert.deepEqual(r.outflow, outflowExplainRow(chart[i]));
          assert.equal(r.periodStatus, api.annual[i].rrif.periodStatus);
          assert.equal(r.startDate, api.annual[i].period.startDate);
          assert.equal(r.endDate, api.annual[i].period.endDate);
          assert.equal(r.incomeWithheldContributions, api.annual[i][mode].contributions.incomeWithheld);
          assert.ok(Math.abs(chart[i].totalCashOutflow - Number(r.requiredOutflow) + Number(r.unmetRequiredOutflow) + Number(r.unmetSpending)) < .031);
        });
      } else {
        const section = doc.dataSections.find(s => s.title === sectionNames[view as keyof typeof sectionNames]);
        assert.deepEqual(rows.map(r => r.explain), section?.rows.map(r => Object.fromEntries(section.columns.map(c => [c.key, r[c.key]]))) ?? []);
      }
      observations?.push({ view, mode, columns: first.columns, mcpRows: rows, apiMatched: true });
      if (!["expense_rules", "active_funding", "contribution_phases"].includes(view)) {
        const year = api.annual[0].calendarYear;
        assert.deepEqual((await read(client, { view, mode, fromYear: year, throughYear: year })).rows, rows.filter(r => r.year === year).slice(0, 4));
      }
      for (const change of [{ mode: mode === "real" ? "nominal" : "real" }, { view: view === "annual" ? "explain" : "annual" }, ...(!["expense_rules", "active_funding", "contribution_phases"].includes(view) ? [{ fromYear: 2027 }, { throughYear: 2029 }] : [])])
        assert.equal((await client.callTool({ name: "saved_outflow_evidence", arguments: { view, mode, ...change, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    }
  }
  assert.equal((await read(client, { view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
  for (const args of [{ view: "annual", offset: 4 }, { view: "annual", inputs: {} }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "active_funding", fromYear: 2027 }])
    await assert.rejects(client.callTool({ name: "saved_outflow_evidence", arguments: args }), /invalid_tool_arguments/);
  return read(client, { view: "annual" });
}

export async function verifyOutflow(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  let currentBaseline: CurrentBaseline;
  const api = async () => {
    const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
    const baseline = await baselineResponse.json();
    currentBaseline = baseline;
    const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs }) });
    assert.equal(response.status, 200, await response.clone().text());
    return await response.json() as ProjectionResult;
  };
  const save = async () => { await writeFile(active, stringify(config)); await writeFile(fixturePath, JSON.stringify(fixture)); };
  try {
    config.currentAge = 64;
    config.retirementAge = 65.5;
    config.projectionEndAge = 70.25;
    const phase = { id: "synthetic-private-income", label: "synthetic-private-income", startAge: 64, endAge: 64.5,
      annualNetCashToday: 160000, annualTaxableEmploymentIncomeToday: 200000, annualGrowth: .02,
      rrspRoom: { eligibleEarnedIncomeToday: 80000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: .02 } };
    config.employmentIncomePhases = [phase, { ...phase, id: "synthetic-private-later", label: "synthetic-private-later", startAge: 64.5, endAge: 65.5, annualNetCashToday: 140000, annualTaxableEmploymentIncomeToday: 180000 }];
    config.spendingPhases = [{ id: "synthetic-spending", label: "Synthetic spending", startAge: 64, endAge: 70.25, essentialMultiplier: 1, discretionaryMultiplier: 1 }];
    config.savingsPolicy.personalInvesting.phases = [{ id: "synthetic-private-saving", label: "synthetic-private-saving", startAge: 64, endAge: 65.5, monthlyAmountToday: 100, indexingRate: .02 }];
    config.savingsPolicy.workplaceRrsp.phases = [{ id: "synthetic-private-withheld", label: "synthetic-private-withheld", startAge: 64, endAge: 65.5, monthlyAmountToday: 200, indexingRate: .02 }];
    config.savingsPolicy.reserveBuilding.phases = [];
    config.assumptions.pensionAnnualIncome = 12000;
    config.futureEvents = [{ id: "synthetic-private-receipt", label: "synthetic-private-receipt", calendarYear: 2028, month: 9, amountToday: 1234, direction: "outflow" }, { id: "synthetic-private-bill", label: "synthetic-private-bill", direction: "outflow", amountNominal: 100, schedule: { cadence: "monthly", firstDate: "2026-12-31", endDate: "2030-02-28" } }];
    config.accountMappings["manual:synthetic-primary-mortgage"].liability.lumpSumPayments = [{ date: "2028-02-01", amount: 1000 }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : 100000; });
    config.accountMappings["manual:synthetic-other-loan"] = {
      ...structuredClone(config.accountMappings["manual:synthetic-primary-mortgage"]), roles: [],
      liability: { mode: "payoff_at_projection_start", historicalPayment: { mode: "already_excluded_or_transfer" } },
    };
    fixture.accounts.push({ ...fixture.accounts.find((a: { id: string }) => a.id === "synthetic-primary-mortgage"), id: "synthetic-other-loan", to_base: 2000 });
    fixture.transactions.find((t: { id: number }) => t.id === 101).to_base = 72000;
    await save();
    const flat = await api();
    await verify(client, flat, currentBaseline!);
    const start = new Date(flat.inputs.startDate);
    config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026, futureIndexingRate: .02, pensionIncomeCreditEligible: true,
      openingTaxYearBeforeProjectionMonth: { calendarYear: start.getUTCFullYear(), throughMonth: start.getUTCMonth(),
        income: { employment: 80000 * start.getUTCMonth() / 12, cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0 } } };
    await save();
    const observations: Array<Record<string, unknown>> = [];
    const projection = await api(), first = await verify(client, projection, currentBaseline!, observations);
    assert.ok(projection.annual.some(p => p.tax.mode === "canadian_annual" && p.tax.fullAnnualTax.totals.totalTax > p.nominal.outflows.tax));
    assert.ok(projection.annual.some(p => p.nominal.outflows.oneTime > 0));
    assert.ok(projection.annual.some(p => p.nominal.outflows.liabilityLumpSumPrincipal > 0));
    assert.ok(projection.annual.some(p => p.nominal.outflows.liabilityInterest > 0 && p.nominal.outflows.liabilityPrincipal > 0));
    assert.ok(projection.annual.some(p => p.nominal.contributions.cashFunded > 0 && p.nominal.contributions.incomeWithheld > 0));
    for (const key of ["cpp", "oas", "pension"] as const) assert.ok(projection.annual.some(p => p.nominal.income[key] > 0));
    assert.ok(projection.annual.some(p => p.nominal.withdrawals.total > 0 && p.nominal.outflows.tax > 0));
    assert.ok(projection.annual.some(p => p.employmentPhaseLabels.length === 2));
    assert.ok(first.nextOffset);
    const browser = await outflowBrowser(origin, projection);
    assert.deepEqual(await read(client, { view: "annual" }), first, "Temporary browser edits leave saved MCP unchanged");
    assert.equal(await readFile(active, "utf8"), stringify(config));
    config.transactionTrailingMonths = 6; await save();
    assert.equal((await client.callTool({ name: "saved_outflow_evidence", arguments: { view: "annual", evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.transactionTrailingMonths = 12;
    fixture.accounts[0].to_base += 1; await save();
    assert.equal((await client.callTool({ name: "saved_outflow_evidence", arguments: { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    delete config.accountMappings["manual:synthetic-other-loan"];
    fixture.accounts = fixture.accounts.filter((a: { id: string }) => a.id !== "synthetic-other-loan");
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.retirementAge = 64 + 1 / 12;
    config.employmentIncomePhases = [{ ...phase, endAge: config.retirementAge, annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0 }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : a.id === "synthetic-operating-cash" ? 10000 : 0; });
    await save();
    const stopped = await verify(client, await api(), currentBaseline!);
    assert.equal(stopped.completion, "stopped_unfunded_liability");
    assert.equal(stopped.rows.at(-1)?.periodStatus, "stopped_incomplete");
    // One mortgage, zero fallback, and effective path inflation: no other debt
    // may be fabricated from incompatible real conversion bases.
    config.retirementAge = 65.5;
    config.employmentIncomePhases = [phase, { ...phase, id: "synthetic-later", startAge: 64.5, endAge: 65.5 }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : 100000; });
    config.assumptions.inflation = 0;
    config.accountMappings["manual:synthetic-primary-mortgage"].liability.lumpSumPayments = [];
    const pathBrowser: Array<Record<string, unknown>> = [];
    const evidenceRoot = process.env.OUTFLOW_EVIDENCE_DIR;
    const csvRoot = process.env.TABLE_CSV_EVIDENCE_DIR;
    for (const mode of ["annual", "monthly"] as const) {
      config.returnScenario = { label: "Synthetic inflation path", inflationPath: mode === "annual"
        ? { mode, entries: [{ calendarYear: 2027, annualInflation: .05 }] }
        : { mode, entries: [{ calendarMonth: "2027-06", monthlyInflation: .05 }] } };
      await save();
      const pathProjection = await api();
      assert.equal(pathProjection.inputs.annualInflation, 0);
      assert.equal(pathProjection.inputs.liabilities.length, 1);
      if (evidenceRoot) process.env.OUTFLOW_EVIDENCE_DIR = join(evidenceRoot, mode);
      if (csvRoot) process.env.TABLE_CSV_EVIDENCE_DIR = join(csvRoot, mode);
      pathBrowser.push({ pathMode: mode, ...await outflowBrowser(origin, pathProjection, 2027) });
    }
    if (evidenceRoot) process.env.OUTFLOW_EVIDENCE_DIR = evidenceRoot;
    if (csvRoot) process.env.TABLE_CSV_EVIDENCE_DIR = csvRoot;
    if (process.env.OUTFLOW_EVIDENCE_DIR) {
      await writeFile(join(process.env.OUTFLOW_EVIDENCE_DIR, "comparison.json"), JSON.stringify({
        dataset: "Synthetic fixture from tests/outflow-evidence-http.ts; no personal inputs",
        sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
        buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
        capturedAt: new Date().toISOString(),
        browserMatchesOrdinaryApi: true, temporaryBrowserChangesLeaveSavedMcpAndFileUnchanged: true,
        flatAndAnnualTaxPassed: true, stoppedPeriodPassed: true,
        browser, pathBrowser, mcp: observations,
      }, null, 2) + "\n");
    }
    console.log("PASS: outflow production Chromium tooltip/Explain and API/MCP parity in both bases; scheduled bills, dated outflow, principal/interest/lump sums, both contribution funding types and tax modes, partial/stopped periods, pagination, changed source/selectors, privacy and browser isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
