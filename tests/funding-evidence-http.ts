import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { fundingExplainRow } from "../src/domain/projection/funding-evidence";
import type { savedFundingEvidence } from "../src/mcp/funding-evidence";
import { fundingBrowser } from "./funding-browser";

async function read(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_funding_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
  return response.structuredContent as ReturnType<typeof savedFundingEvidence>;
}

async function verify(client: Client, api: ProjectionResult) {
  for (const mode of ["real", "nominal"] as const) {
    const chart = buildAnnualChartData(api.inputs, api, mode);
    for (const view of ["annual", "explain"] as const) {
      const first = await read(client, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) { const p = await read(client, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...p.rows); next = p.nextOffset; }
      assert.equal(rows.length, api.annual.length);
      rows.forEach((r, i) => {
        const evidence = view === "annual" ? r.funding! : r.explain!;
        const { employmentPhase: _phase, ...expected } = fundingExplainRow(chart[i]); void _phase;
        const { employmentPhase, ...actual } = evidence;
        assert.deepEqual(actual, expected);
        assert.equal(employmentPhase, api.annual[i].employmentPhaseLabels.map(label => `Employment phase ${api.inputs.person.employmentIncomePhases.findIndex(p => p.label === label) + 1}`).join(" → ") || "Retired");
        assert.equal(r.periodStatus, api.annual[i].rrif.periodStatus);
        assert.equal(r.startDate, api.annual[i].period.startDate);
        assert.equal(r.endDate, api.annual[i].period.endDate);
        if (view === "annual") {
          assert.equal(r.externalIncome, api.annual[i][mode].income.total);
          assert.equal(r.assetWithdrawals, api.annual[i][mode].withdrawals.total);
          assert.ok(Math.abs(evidence.grossCashInflow - r.externalIncome! - r.assetWithdrawals!) < .011);
          assert.ok(Math.abs(evidence.netCashAvailable - evidence.grossCashInflow + evidence.tax) < .011);
        }
      });
      assert.deepEqual((await read(client, { view, mode, fromYear: api.annual[0].calendarYear, throughYear: api.annual[0].calendarYear })).rows, rows.slice(0, 1));
      for (const change of [{ mode: mode === "real" ? "nominal" : "real" }, { view: view === "annual" ? "explain" : "annual" }, { fromYear: 2027 }, { throughYear: 2029 }]) {
        assert.equal((await client.callTool({ name: "saved_funding_evidence", arguments: { view, mode, ...change, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
      }
    }
  }
  assert.equal((await read(client, { view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
  for (const args of [{ view: "annual", offset: 4 }, { view: "annual", inputs: {} }, { view: "annual", fromYear: 2028, throughYear: 2027 }])
    await assert.rejects(client.callTool({ name: "saved_funding_evidence", arguments: args }), /invalid_tool_arguments/);
  return read(client, { view: "annual" });
}

export async function verifyFunding(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const api = async () => {
    const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
    const baseline = await baselineResponse.json();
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
      annualNetCashToday: 60000, annualTaxableEmploymentIncomeToday: 80000, annualGrowth: .02,
      rrspRoom: { eligibleEarnedIncomeToday: 80000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: .02 } };
    config.employmentIncomePhases = [phase, { ...phase, id: "synthetic-private-later", label: "synthetic-private-later", startAge: 64.5, endAge: 65.5, annualNetCashToday: 40000, annualTaxableEmploymentIncomeToday: 50000 }];
    config.spendingPhases = [{ id: "synthetic-spending", label: "Synthetic spending", startAge: 64, endAge: 70.25, essentialMultiplier: 1, discretionaryMultiplier: 1 }];
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.savingsPolicy.reserveBuilding.phases = [];
    config.assumptions.pensionAnnualIncome = 12000;
    config.futureEvents = [{ id: "synthetic-private-receipt", label: "synthetic-private-receipt", calendarYear: 2028, month: 9, amountToday: 1234, direction: "inflow" }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : 100000; });
    fixture.transactions.find((t: { id: number }) => t.id === 101).to_base = 72000;
    await save();
    const flat = await api();
    await verify(client, flat);
    const start = new Date(flat.inputs.startDate);
    config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026, futureIndexingRate: .02, pensionIncomeCreditEligible: true,
      openingTaxYearBeforeProjectionMonth: { calendarYear: start.getUTCFullYear(), throughMonth: start.getUTCMonth(),
        income: { employment: 80000 * start.getUTCMonth() / 12, cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0 } } };
    await save();
    const projection = await api(), first = await verify(client, projection);
    assert.ok(projection.annual.some(p => p.tax.mode === "canadian_annual" && p.tax.fullAnnualTax.totals.totalTax > p.nominal.outflows.tax));
    assert.ok(projection.annual.some(p => p.nominal.income.other > 0));
    for (const key of ["cpp", "oas", "pension"] as const) assert.ok(projection.annual.some(p => p.nominal.income[key] > 0));
    assert.ok(projection.annual.some(p => p.nominal.withdrawals.total > 0 && p.nominal.outflows.tax > 0));
    assert.ok(projection.annual.some(p => p.employmentPhaseLabels.length === 2));
    assert.ok(first.nextOffset);
    await fundingBrowser(origin, projection);
    assert.deepEqual(await read(client, { view: "annual" }), first, "Temporary browser edits leave saved MCP unchanged");
    assert.equal(await readFile(active, "utf8"), stringify(config));
    config.transactionTrailingMonths = 6; await save();
    assert.equal((await client.callTool({ name: "saved_funding_evidence", arguments: { view: "annual", evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.transactionTrailingMonths = 12;
    fixture.accounts[0].to_base += 1; await save();
    assert.equal((await client.callTool({ name: "saved_funding_evidence", arguments: { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.retirementAge = 64 + 1 / 12;
    config.employmentIncomePhases = [{ ...phase, endAge: config.retirementAge, annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0 }];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : a.id === "synthetic-operating-cash" ? 10000 : 0; });
    await save();
    const stopped = await verify(client, await api());
    assert.equal(stopped.completion, "stopped_unfunded_liability");
    assert.equal(stopped.rows.at(-1)?.periodStatus, "stopped_incomplete");
    console.log("PASS: funding production Chromium tooltip/Explain and API/MCP parity in both bases; receipt, benefits, mid-year employment/retirement, withdrawals/tax, partial/stopped periods, pagination, changed source/selectors, privacy and browser isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
