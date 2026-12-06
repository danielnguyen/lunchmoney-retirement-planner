import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import type { ProjectionResult } from "../src/domain/projection/types";
import type { calculateRetirementReadiness } from "../src/domain/projection/fire-milestones";
import { readinessSpendingRows, readinessStatusLabel } from "../src/domain/projection/readiness-presentation";
import { savedRetirementEvidence } from "../src/mcp/retirement-evidence";
import { careerPreset } from "../src/domain/scenario/career";
import { retirementBrowser } from "./retirement-browser";

type Readiness = ReturnType<typeof calculateRetirementReadiness>;
async function read(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_retirement_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "phaseId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker), marker);
  return response.structuredContent as ReturnType<typeof savedRetirementEvidence>;
}
export async function verifyRetirement(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const observations: Array<Record<string, unknown>> = [];
  const save = async () => { await writeFile(active, stringify(config)); await writeFile(fixturePath, JSON.stringify(fixture)); };
  const api = async () => {
    const response = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(response.status, 200, await response.clone().text());
    const b: CurrentBaseline = await response.json();
    const post = async (extra = {}) => {
      const r = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: b.projectionInputs, ...extra }) });
      assert.equal(r.status, 200, await r.clone().text()); return r.json();
    };
    return { b, p: await post() as ProjectionResult, readiness: await post({ retirementReadiness: true }) as Readiness };
  };
  const verify = async (scenario: string, temporary = false) => {
    const { b, p, readiness } = await api();
    const outlooks = [];
    for (const mode of ["real", "nominal"] as const) {
      const o = await read(client, { view: "outlook", mode });
      assert.ok("supportingSnapshot" in o);
      assert.deepEqual(o, savedRetirementEvidence(b, { view: "outlook", mode }));
      assert.equal(o.expectedRetirementSavingsToday, p.summary.financialAssetsAtRetirementToday);
      assert.equal(o.personalTargetToday, p.summary.retirementGoalToday);
      assert.equal(o.personalTargetDifferenceToday, p.retirementRequirement.ownerGoalDifferenceToday);
      assert.equal(o.supportingSnapshot.homeEquity, p.retirementSnapshot[mode].balances.homeEquity);
      assert.equal(o.supportingSnapshot.liabilities, p.retirementSnapshot[mode].balances.totalLiabilities);
      assert.equal(o.supportingSnapshot.totalNetWorth, p.retirementSnapshot[mode].balances.totalNetWorth);
      assert.equal(o.minimum.requiredAssetsToday, p.retirementRequirement.status === "available" ? p.retirementRequirement.requiredFinancialAssetsToday : null);
      assert.equal(o.minimum.fundingMarginToday, p.retirementRequirement.fundingMarginToday);
      assert.equal(o.minimum.terminalAge, p.retirementRequirement.terminalAge);
      assert.equal(o.minimum.endingBalanceToday, p.retirementRequirement.minimumEndingFinancialAssetsToday);
      outlooks.push(o);
    }
    const pages = [];
    for (const path of ["active", "constant_returns"] as const) {
      const first = await read(client, { view: "readiness", path }); assert.ok("rows" in first);
      const expected = path === "active" ? readiness.active : readiness.constantReturns;
      assert.equal(first.status, expected?.status ?? "unavailable");
      if (expected) assert.equal(first.statusLabel, readinessStatusLabel(expected));
      assert.equal(first.extraAssetsAtRetirementToday, expected?.extraAssetsAtRetirementToday ?? null);
      if (expected?.requirement) assert.deepEqual(first.requirement, { status: expected.requirement.status, projectedAssetsToday: expected.requirement.projectedFinancialAssetsToday, requiredAssetsToday: expected.requirement.requiredFinancialAssetsToday,
        differenceToday: expected.requirement.status === "available" && expected.requirement.requiredFinancialAssetsToday !== null ? expected.requirement.projectedFinancialAssetsToday - expected.requirement.requiredFinancialAssetsToday : null });
      const rows = [...first.rows]; let next = first.nextOffset;
      while (next !== null) { const page = await read(client, { view: "readiness", path, offset: next, evidenceFingerprint: first.evidenceFingerprint }); assert.ok("rows" in page); rows.push(...page.rows); next = page.nextOffset; }
      assert.deepEqual(rows, expected ? readinessSpendingRows(expected) : []);
      pages.push({ firstPage: first, collectedRows: rows });
      assert.equal((await client.callTool({ name: "saved_retirement_evidence", arguments: { view: "readiness", path: path === "active" ? "constant_returns" : "active", evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    }
    const before = await readFile(active, "utf8");
    const browser = await retirementBrowser(origin, p, readiness, outlooks, scenario, temporary);
    for (const o of outlooks) assert.deepEqual(await read(client, { view: "outlook", mode: o.mode }), o);
    const savedReady = await read(client, { view: "readiness" }); assert.ok("rows" in savedReady);
    assert.deepEqual(savedReady, pages[0].firstPage);
    assert.equal(await readFile(active, "utf8"), before);
    observations.push({ scenario, outlooks, readiness: pages, browser, apiMatched: true, savedFileUnchanged: true });
    return { b, p, readiness, fingerprint: outlooks[0].evidenceFingerprint };
  };
  try {
    config.currentAge = 40; config.retirementAge = 42; config.projectionEndAge = 47; config.retirementGoal = 500000;
    config.employmentIncomePhases = [{ id: "synthetic-private-income", label: "synthetic-private-income", startAge: 40, endAge: 42, annualNetCashToday: 100000, annualTaxableEmploymentIncomeToday: 130000, annualGrowth: 0, rrspRoom: { eligibleEarnedIncomeToday: 130000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.spendingPhases = Array.from({ length: 6 }, (_, i) => ({ id: `synthetic-private-period-${i}`, label: "synthetic-private-period", startAge: i === 0 ? 40 : 41 + i, endAge: 42 + i, essentialMultiplier: 1, discretionaryMultiplier: 1 }));
    config.savingsPolicy.personalInvesting.phases = []; config.savingsPolicy.workplaceRrsp.phases = []; config.savingsPolicy.reserveBuilding.phases = [];
    config.savingsPolicy.reserveBuilding.targetToday = 0; config.savingsPolicy.operatingCash.targetToday = 0;
    config.futureEvents = [];
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 20000 : 100000; });
    fixture.transactions.find((t: { id: number }) => t.id === 101).to_base = 12000;
    await save();
    const initial = await api();
    config.scenarioComparison = [careerPreset(initial.b.projectionInputs, "reduced_income")];
    config.scenarioComparison[0].label = "Synthetic temporary career";
    config.scenarioComparison[0].careerTransition.phases.forEach((p: { employment: unknown }) => { p.employment = { mode: "net_override", annualNetCashToday: 30000, annualTaxableEmploymentIncomeToday: 40000, annualEligibleEarnedIncomeToday: 40000 }; });
    await save();
    const funded = await verify("funded", true);
    assert.equal(funded.readiness.active.status, "funded");
    assert.equal(funded.readiness.active.spending?.phases.length, 5);
    const year = Number(funded.b.projectionInputs.startDate.slice(0, 4));
    config.returnScenario = { label: "synthetic-private-path", inflationPath: { mode: "annual", entries: [{ calendarYear: year + 1, annualInflation: .03 }] } };
    await save();
    assert.equal((await client.callTool({ name: "saved_retirement_evidence", arguments: { view: "outlook", evidenceFingerprint: funded.fingerprint } })).isError, true);
    const paths = await verify("configured-path"); assert.ok(paths.readiness.constantReturns);
    delete config.returnScenario;
    config.retirementRequirement.minimumEndingFinancialAssetsToday = funded.p.summary.endingFinancialAssetsToday! + 10000;
    await save();
    const adjustment = await verify("adjustment"); assert.equal(adjustment.readiness.active.status, "adjustment");
    config.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
    config.retirementAge = 40 + 1 / 12; config.employmentIncomePhases[0].endAge = config.retirementAge;
    config.employmentIncomePhases[0].annualNetCashToday = 0;
    config.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 0;
    fixture.accounts.forEach((a: { id: string; to_base: number }) => { a.to_base = a.id === "synthetic-primary-mortgage" ? 200000 : a.id === "synthetic-operating-cash" ? 10000 : 0; });
    config.scenarioComparison = [];
    await save();
    const stopped = await verify("stopped"); assert.equal(stopped.p.projectionCompletion.status, "stopped_unfunded_liability");
    config.retirementAge = 42; config.employmentIncomePhases[0].endAge = 42;
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 0; });
    config.accountMappings["manual:synthetic-primary-mortgage"].liability.lumpSumPayments = [];
    await save();
    const depleted = await verify("depleted-blocked"); assert.notEqual(depleted.p.summary.financialAssetsDepletionAge, null); assert.equal(depleted.readiness.active.status, "blocked");
    config.returnScenario = { label: "synthetic-private-path", inflationPath: { mode: "annual", entries: [{ calendarYear: year + 1, annualInflation: .03 }] } };
    await save();
    const blockedPaths = await verify("blocked-configured-path"); assert.equal(blockedPaths.readiness.constantReturns?.status, "blocked");
    delete config.returnScenario;
    config.employmentIncomePhases[0].annualNetCashToday = 100000;
    config.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 130000;
    config.retirementDrawdown = { strategy: "static_priority", annualSpendableCashTargetToday: 1e15 };
    await save();
    const unavailable = await verify("unavailable"); assert.equal(unavailable.readiness.active.status, "unavailable");
    config.returnScenario = { label: "synthetic-private-path", inflationPath: { mode: "annual", entries: [{ calendarYear: year + 1, annualInflation: .03 }] } };
    await save();
    const unavailablePaths = await verify("unavailable-configured-path"); assert.equal(unavailablePaths.readiness.constantReturns?.status, "unavailable");
    const directory = process.env.RETIREMENT_EVIDENCE_DIR;
    if (directory) {
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, "comparison.json"), JSON.stringify({ sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(), observations }, null, 2) + "\n");
    }
    console.log("PASS: retirement outlook/readiness Chromium/API/MCP, both bases and paths, spending pages, status cases and temporary scenario/control isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
