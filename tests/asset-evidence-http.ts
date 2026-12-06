import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { buildExplanation } from "../src/domain/explanations/build";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData, buildAnnualLedgerData } from "../src/domain/projection/presentation";
import { visibleLedgerColumns } from "../src/domain/projection/asset-evidence";
import type { savedAssetEvidence } from "../src/mcp/asset-evidence";
import { assetBrowser } from "./asset-browser";

async function read(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_asset_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
  return response.structuredContent as ReturnType<typeof savedAssetEvidence>;
}

async function verify(client: Client, api: ProjectionResult, baseline: CurrentBaseline, observations?: Array<Record<string, unknown>>) {
  for (const mode of ["real", "nominal"] as const) {
    const chart = buildAnnualChartData(api.inputs, api, mode), ledger = buildAnnualLedgerData(api.inputs, api, mode);
    for (const args of [{ view: "accounts" }, { view: "ledger" }, { view: "ledger_explain" },
      ...[api.annual[0].calendarYear, api.annual.at(-1)!.calendarYear].map(selectedYear => ({ view: "allocation", selectedYear }))]) {
      const first = await read(client, { ...args, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) { const p = await read(client, { ...args, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...p.rows); next = p.nextOffset; }
      const target = args.view === "accounts" ? "account-burndown" : args.view === "allocation" ? "asset-allocation" : "annual-ledger";
      const doc = buildExplanation(target, { baseline, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: "selectedYear" in args ? args.selectedYear : api.annual[0].calendarYear });
      const section = doc.dataSections.find(s => s.title === (args.view === "accounts" ? "Data behind this chart" : args.view === "allocation" ? "Selected-year allocation" : "Displayed ledger data"))!;
      const expected = args.view === "ledger" ? ledger.map(r => Object.fromEntries(visibleLedgerColumns(api.inputs).map(c => [c.key, r[c.key]]))) : section.rows.map(r => Object.fromEntries(section.columns.map(c => [c.key, r[c.key] ?? null])));
      assert.deepEqual(rows.map(r => r.cells), expected);
      if (args.view !== "allocation") rows.forEach((row, i) => {
        assert.equal(row.startDate, api.annual[i].period.startDate);
        assert.equal(row.endDate, api.annual[i].period.endDate);
        assert.equal(row.periodStatus, api.annual[i].rrif.periodStatus);
        assert.deepEqual("milestones" in row ? row.milestones : undefined, api.annual[i].milestones);
        if (args.view === "accounts") assert.equal(row.cells.goal, chart[i].goal);
      });
      assert.equal(first.fireMarkers.status, "unavailable");
      observations?.push({ ...args, mode, columns: first.columns, mcpRows: rows, apiMatched: true });
      for (const change of [{ mode: mode === "real" ? "nominal" : "real" }, ...(args.view === "allocation" ? [{ selectedYear: 2300 }] : [{ fromYear: 2027 }, { throughYear: 2029 }])])
        assert.equal((await client.callTool({ name: "saved_asset_evidence", arguments: { ...args, mode, ...change, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    }
  }
  assert.equal((await read(client, { view: "accounts", fromYear: 2300 })).status, "no_matching_evidence");
  for (const args of [{ view: "accounts", offset: 4 }, { view: "ledger", inputs: {} }, { view: "allocation" }])
    await assert.rejects(client.callTool({ name: "saved_asset_evidence", arguments: args }), /invalid_tool_arguments/);
  return read(client, { view: "accounts" });
}

export async function verifyAssets(origin: string, active: string, fixturePath: string, client: Client) {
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
    config.retirementGoal = 250000;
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
    const browser = await assetBrowser(origin, projection);
    assert.deepEqual(await read(client, { view: "accounts" }), first, "Temporary browser edits leave saved MCP unchanged");
    assert.equal(await readFile(active, "utf8"), stringify(config));
    config.savingsPolicy.personalInvesting.phases[0].contributionRule = "tfsa_only";
    await save();
    const conditionalApi = await api();
    await verify(client, conditionalApi, currentBaseline!);
    const conditionalBrowser = await assetBrowser(origin, conditionalApi, "conditional");
    delete config.savingsPolicy.personalInvesting.phases[0].contributionRule;
    config.transactionTrailingMonths = 6; await save();
    assert.equal((await client.callTool({ name: "saved_asset_evidence", arguments: { view: "accounts", evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.transactionTrailingMonths = 12;
    fixture.accounts[0].to_base += 1; await save();
    assert.equal((await client.callTool({ name: "saved_asset_evidence", arguments: { view: "accounts", offset: 4, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.retirementAge = 64 + 1 / 12;
    config.employmentIncomePhases = [{ ...phase, endAge: config.retirementAge, annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0 }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : a.id === "synthetic-operating-cash" ? 10000 : 0; });
    await save();
    const stoppedApi = await api();
    const stopped = await verify(client, stoppedApi, currentBaseline!);
    const stoppedBrowser = await assetBrowser(origin, stoppedApi, "stopped");
    assert.equal(stopped.completion, "stopped_unfunded_liability");
    assert.equal(stopped.rows.at(-1)?.periodStatus, "stopped_incomplete");
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = 0; });
    config.accountMappings["manual:synthetic-primary-mortgage"].liability.lumpSumPayments = [];
    await save();
    const zeroApi = await api();
    await verify(client, zeroApi, currentBaseline!);
    assert.equal((await read(client, { view: "allocation", selectedYear: zeroApi.annual[0].calendarYear })).status, "zero_financial_assets");
    const zeroBrowser = await assetBrowser(origin, zeroApi, "zero");
    if (process.env.ASSET_EVIDENCE_DIR) {
      await writeFile(join(process.env.ASSET_EVIDENCE_DIR, "comparison.json"), JSON.stringify({
        dataset: "Synthetic fixture from tests/asset-evidence-http.ts; no personal inputs",
        sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
        buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
        capturedAt: new Date().toISOString(),
        browserMatchesOrdinaryApi: true, temporaryBrowserChangesLeaveSavedMcpAndFileUnchanged: true,
        flatAndAnnualTaxPassed: true, stoppedPeriodPassed: true,
        browser, conditionalBrowser, stoppedBrowser, zeroBrowser, mcp: observations,
      }, null, 2) + "\n");
    }
    console.log("PASS: saved assets production Chromium/API/MCP parity, all ledger cells, allocation years, account tooltips and milestones, partial/stopped periods, pagination, privacy and temporary FIRE isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
