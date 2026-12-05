import { verifyReserve } from "./reserve-evidence-http";
import assert from "node:assert/strict";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { rrifAmounts, rrifClosingValue, rrifExplainRows } from "../src/domain/projection/rrif-evidence";
import type { savedRrifEvidence } from "../src/mcp/rrif-evidence";

export async function readRrif(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_rrif_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  const text = JSON.stringify(response);
  assert.ok(Buffer.byteLength(text) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!text.includes(marker));
  return response.structuredContent as ReturnType<typeof savedRrifEvidence>;
}

export async function verifyRrif(client: Client, api: ProjectionResult) {
  assert.ok(api.rrif.annual.some(p => p.forcedDecemberWithdrawal > 0));
  assert.ok(api.rrif.annual.some(p => p.accounts.some(a => a.status === "establishment_year_no_minimum")));
  assert.ok(api.rrif.annual.some(p => p.periodStatus === "partial_period"));
  for (const mode of ["real", "nominal"] as const) {
    const first = await readRrif(client, { view: "annual", mode }), rows = [...first.rows];
    let next = first.nextOffset;
    assert.equal(next, 4);
    while (next !== null) {
      const page = await readRrif(client, { view: "annual", mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
      rows.push(...page.rows); next = page.nextOffset;
    }
    assert.equal(rows.length, api.rrif.annual.length);
    rows.forEach((r, i) => {
      for (const [key, value] of Object.entries(rrifAmounts(api.rrif.annual[i], mode))) assert.equal(r[key], value);
      assert.equal(r.closingValue, rrifClosingValue(api, api.rrif.annual[i].calendarYear, mode));
    });
    assert.deepEqual((await readRrif(client, { view: "summary", mode })).rows, rows.slice(-1));
  }
  const aliases = new Map(api.inputs.accounts.filter(a => a.type === "rrsp_rrif").map((a, i) => [a.id, i + 1]));
  const first = await readRrif(client, { view: "accounts" }), rows = [...first.rows];
  let next = first.nextOffset;
  while (next !== null) {
    const page = await readRrif(client, { view: "accounts", offset: next, evidenceFingerprint: first.evidenceFingerprint });
    rows.push(...page.rows); next = page.nextOffset;
  }
  const raw = api.rrif.annual.flatMap(p => p.accounts);
  assert.equal(rows.length, raw.length);
  rows.forEach((r, i) => {
    assert.equal(r.account, aliases.get(raw[i].accountId));
    for (const key of ["lifecycleState", "establishmentYear", "periodStatus", "openingFairMarketValue", "ownerAgeAtBeginningOfYear", "prescribedFactor", "prescribedFactorClass", "rawMinimum", "payableMinimum", "settlementDifference", "ordinaryWithdrawals", "forcedDecemberWithdrawal", "actualWithdrawals", "remainingMinimum", "status"] as const) assert.deepEqual(r[key], raw[i][key]);
  });
  const active = rows.find(r => r.prescribedFactor !== null)!;
  assert.ok(active);
  assert.deepEqual((await readRrif(client, { view: "accounts", account: active.account, fromYear: active.year, throughYear: active.year })).rows, [active]);
  const explain = await readRrif(client, { view: "explain" }), explainRows = [...explain.rows];
  next = explain.nextOffset;
  while (next !== null) {
    const page = await readRrif(client, { view: "explain", offset: next, evidenceFingerprint: explain.evidenceFingerprint });
    explainRows.push(...page.rows); next = page.nextOffset;
  }
  assert.deepEqual(explainRows.map(r => r.explain), rrifExplainRows(api));
  assert.equal((await readRrif(client, { view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
  const changed = await client.callTool({ name: "saved_rrif_evidence", arguments: { view: "accounts", account: 1, evidenceFingerprint: first.evidenceFingerprint } });
  assert.equal(changed.isError, true);
  return first;
}

// A short saved-plan case isolates ordinary partial satisfaction and a stopped
// year from the longer browser fixture. All source records are synthetic.
export async function verifyRrifBoundaryCases(origin: string, active: string, fixturePath: string, client: Client) {
  const { readFile, writeFile } = await import("node:fs/promises");
  const { parse, stringify } = await import("yaml");
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const project = async () => {
    await writeFile(active, stringify(config));
    await writeFile(fixturePath, JSON.stringify(fixture));
    const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
    const baseline = await baselineResponse.json();
    const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs }) });
    assert.equal(response.status, 200, await response.clone().text());
    return await response.json() as ProjectionResult;
  };
  try {
    config.currentAge = 70; config.retirementAge = 70 + 1 / 12; config.projectionEndAge = 74.25;
    config.employmentIncomePhases = [{ id: "synthetic-zero-income", label: "Synthetic zero income", startAge: 70, endAge: config.retirementAge,
      annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualGrowth: 0,
      rrspRoom: { eligibleEarnedIncomeToday: 0, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.spendingPhases = [{ id: "synthetic-spending", label: "Synthetic spending", startAge: 70, endAge: 74.25, essentialMultiplier: 1, discretionaryMultiplier: 0 }];
    config.governmentBenefits.cpp.amountAt65 = { source: "explicit_zero" };
    config.governmentBenefits.oas.eligibility = { mode: "none" };
    config.assumptions = { ...config.assumptions, rrifConversionAge: 70.5, pensionAnnualIncome: 0,
      inflation: .023, effectiveTaxRate: 0, cashReturn: 0, rrspReturn: 0, tfsaReturn: 0, nonRegisteredReturn: 0 };
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.reserveBuilding.phases = [];
    config.savingsPolicy.reserveBuilding.targetToday = 0;
    config.savingsPolicy.operatingCash.targetToday = 0;
    config.savingsPolicy.unplannedCash = "retain_in_operating_cash";
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" };
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-personal-rrsp" ? 100000 : a.id === "synthetic-operating-cash" ? 50 : 0; });
    const api = await project();
    await verifyReserve(client, api);
    const partial = api.rrif.annual.find(r => r.ordinaryWithdrawals > 0 && r.ordinaryWithdrawals < r.minimumRequired && r.forcedDecemberWithdrawal > 0);
    assert.ok(partial, "Ordinary withdrawals partially satisfy the minimum before December true-up");
    const page = await readRrif(client, { view: "annual", mode: "nominal", fromYear: partial.calendarYear, throughYear: partial.calendarYear });
    for (const [key, value] of Object.entries(rrifAmounts(partial, "nominal"))) assert.equal(page.rows[0][key], value);
    assert.equal(partial.remainingMinimum, 0);
    assert.ok(api.rrif.annual.some(r => r.accounts.some(a => a.status === "establishment_year_no_minimum")));
    assert.equal(api.rrif.annual.at(-1)?.periodStatus, "partial_period");
    fixture.accounts.forEach((a: { id: string; to_base: number }) => {
      a.to_base = a.id === "synthetic-operating-cash" ? 650 : a.id === "synthetic-primary-mortgage" ? 1800 : 0;
    });
    const originalConfig = parse(original);
    const debt = structuredClone(originalConfig.accountMappings["manual:synthetic-primary-mortgage"]);
    debt.liability.annualInterestRate = 0;
    debt.liability.regularPayment = { amount: 100, frequency: "monthly" };
    config.accountMappings["manual:synthetic-primary-mortgage"] = debt;
    config.spendingPhases[0].essentialMultiplier = 0;
    const stopped = await project();
    await verifyReserve(client, stopped);
    assert.notEqual(stopped.projectionCompletion.status, "complete");
    const stoppedPage = await readRrif(client, { view: "summary" });
    assert.equal(stoppedPage.rows[0].periodStatus, "stopped_incomplete");
    assert.equal(stoppedPage.rows[0].endDate, stopped.projectionCompletion.completedThroughDate);
    assert.equal(stoppedPage.rows[0].forcedDecemberWithdrawal, 0);
    console.log("PASS: production RRIF ordinary partial satisfaction, December settlement, establishment and partial/stopped periods match ordinary API evidence.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
