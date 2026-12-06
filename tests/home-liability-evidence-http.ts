import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { liabilityExplainRow } from "../src/domain/projection/home-liability-evidence";
import type { savedHomeLiabilityEvidence } from "../src/mcp/home-liability-evidence";
import { renewalTreatment } from "./fixtures/mortgage-renewals";
import { homeLiabilityBrowser } from "./home-liability-browser";

async function read(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_home_liability_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
  return response.structuredContent as ReturnType<typeof savedHomeLiabilityEvidence>;
}

async function verify(client: Client, api: ProjectionResult) {
  for (const mode of ["real", "nominal"] as const) {
    const chart = buildAnnualChartData(api.inputs, api, mode);
    for (const view of ["annual", "loans", "retirement"] as const) {
      const first = await read(client, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) { const p = await read(client, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...p.rows); next = p.nextOffset; }
      if (view === "annual") {
        assert.equal(rows.length, api.annual.length);
        rows.forEach((r, i) => {
          for (const key of ["residenceValue", "mortgageBalance", "homeEquity", "otherLiabilities", "totalLiabilities", "liabilityCashPayment", "liabilityPrincipal", "liabilityInterest", "liabilityLumpSumPrincipal"] as const) assert.equal(r[key], chart[i][key]);
          assert.equal(r.periodStatus, api.annual[i].rrif.periodStatus);
          assert.equal(r.endDate, api.annual[i].period.endDate);
        });
        assert.deepEqual((await read(client, { view, mode, fromYear: api.annual[0].calendarYear, throughYear: api.annual[0].calendarYear })).rows, rows.slice(0, 1));
      } else if (view === "loans") {
        assert.equal(rows.length, api.annual.length * api.inputs.liabilities.length);
        rows.forEach(r => {
          const l = api.inputs.liabilities[Number(r.loan) - 1], p = api.annual.find(p => p.calendarYear === r.year)!;
          assert.deepEqual(r.explain, l.openingBalance > 0 ? liabilityExplainRow(api.inputs, p, mode, l.id, `Loan ${r.loan}`) : null);
          assert.equal(r.payoffDate, api.liabilityPayoffDates[l.id] ?? null);
        });
      } else {
        for (const key of ["homeEquity", "totalLiabilities", "residenceValue", "mortgageBalance", "otherLiabilities", "retirementFundingAssets"] as const) assert.equal(rows[0][key], api.retirementSnapshot[mode].balances[key]);
      }
      const changed = await client.callTool({ name: "saved_home_liability_evidence", arguments: { view, mode: mode === "real" ? "nominal" : "real", evidenceFingerprint: first.evidenceFingerprint } });
      assert.equal(changed.isError, true);
    }
  }
  assert.equal((await read(client, { view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
  assert.equal((await read(client, { view: "loans", loan: 999 })).status, "no_matching_evidence");
  return read(client, { view: "annual" });
}

export async function verifyHomeLiability(origin: string, active: string, fixturePath: string, client: Client) {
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
    config.retirementAge = config.currentAge + 3;
    config.projectionEndAge = config.currentAge + 5.25;
    config.employmentIncomePhases = [{ id: "synthetic-income", label: "Synthetic income", startAge: config.currentAge, endAge: config.retirementAge,
      annualNetCashToday: 60000, annualTaxableEmploymentIncomeToday: 60000, annualGrowth: 0,
      rrspRoom: { eligibleEarnedIncomeToday: 60000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.spendingPhases = [{ id: "synthetic-spending", label: "Synthetic spending", startAge: config.currentAge, endAge: config.projectionEndAge, essentialMultiplier: 0, discretionaryMultiplier: 0 }];
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.savingsPolicy.reserveBuilding.phases = [];
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 100000; });
    fixture.accounts.find((a: { id: string }) => a.id === "synthetic-primary-residence").to_base = 400000;
    fixture.accounts.find((a: { id: string }) => a.id === "synthetic-primary-mortgage").to_base = 40000;
    config.accountMappings["manual:synthetic-primary-mortgage"].liability = { ...config.accountMappings["manual:synthetic-primary-mortgage"].liability, ...renewalTreatment() };
    config.accountMappings["manual:synthetic-private-debt"] = { include: true, type: "debt", liability: { mode: "payoff_at_projection_start", historicalPayment: { mode: "already_excluded_or_transfer" } } };
    fixture.accounts.push({ ...fixture.accounts[0], source: "manual", id: "synthetic-private-debt", to_base: 1000 });
    await save();
    const projection = await api(), first = await verify(client, projection);
    const terms = await read(client, { view: "terms", loan: 1 });
    assert.equal(terms.mode, "nominal");
    assert.deepEqual(terms.rows.map(r => r.kind), ["contractual", "contractual", "assumed"]);
    assert.ok(first.mortgagePayoffDate);
    await homeLiabilityBrowser(origin, projection);
    assert.deepEqual(await read(client, { view: "annual" }), first, "Temporary browser mortgage edit leaves saved MCP unchanged");
    assert.equal(await readFile(active, "utf8"), stringify(config));
    config.transactionTrailingMonths = 6; await save();
    assert.equal((await client.callTool({ name: "saved_home_liability_evidence", arguments: { view: "annual", evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.transactionTrailingMonths = 12; await save();
    fixture.accounts[0].to_base += 1; await save();
    assert.equal((await client.callTool({ name: "saved_home_liability_evidence", arguments: { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint } })).isError, true);
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" }; await save();
    assert.equal((await verify(client, await api())).linkedMortgage, null);
    config.accountMappings["manual:synthetic-primary-residence"] = { include: false, type: "exclude" }; await save();
    assert.equal((await verify(client, await api())).residenceStatus, "no_residence");
    config.retirementAge = config.currentAge + 1 / 12;
    config.employmentIncomePhases = [{ id: "synthetic-zero", label: "Synthetic zero", startAge: config.currentAge, endAge: config.retirementAge,
      annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualGrowth: 0,
      rrspRoom: { eligibleEarnedIncomeToday: 0, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: true, type: "debt",
      liability: { ...renewalTreatment(), historicalPayment: { mode: "already_excluded_or_transfer" } } };
    fixture.accounts.forEach((a: { id: string; to_base: number }) => {
      a.to_base = a.id === "synthetic-operating-cash" ? 2500 : a.id === "synthetic-primary-mortgage" ? 40000 : a.id === "synthetic-private-debt" ? 1000 : 0;
    });
    await save();
    const stopped = await verify(client, await api());
    assert.equal(stopped.completion, "stopped_unfunded_liability");
    assert.equal(stopped.rows.at(-1)?.periodStatus, "stopped_incomplete");
    console.log("PASS: saved home/liability production Chromium chart, tooltip, retirement and Explain parity; nominal terms, payoff, other debt, no linked mortgage/residence, both bases, pagination, stale sources and temporary browser isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
