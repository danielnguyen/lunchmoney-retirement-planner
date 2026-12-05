import assert from "node:assert/strict";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { surplusExplainRows } from "../src/domain/projection/surplus-evidence";
import type { savedReserveEvidence } from "../src/mcp/reserve-evidence";

export async function readReserve(client: Client, args: Record<string, unknown>) {
  const response = await client.callTool({ name: "saved_reserve_evidence", arguments: args });
  assert.ok(!response.isError, JSON.stringify(response));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
  for (const marker of ["synthetic-private", "manual:", "plaid:", "accountId", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
  return response.structuredContent as ReturnType<typeof savedReserveEvidence>;
}

export async function verifyReserve(client: Client, api: ProjectionResult) {
  for (const mode of ["real", "nominal"] as const) {
    const chart = buildAnnualChartData(api.inputs, api, mode), expected = surplusExplainRows(chart);
    for (const view of ["annual", "explain", "accounts"] as const) {
      const first = await readReserve(client, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) {
        const page = await readReserve(client, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        rows.push(...page.rows); next = page.nextOffset;
      }
      if (view === "explain") assert.deepEqual(rows.map(r => r.explain), expected);
      if (view === "annual") {
        assert.equal(rows.length, api.annual.length);
        rows.forEach((r, i) => {
          const snapshots = r.snapshots as Record<string, number>;
          for (const key of ["operatingCashTarget", "operatingCashBalance", "combinedReserveTarget", "combinedReserveBalance", "operatingTargetUnfunded", "reserveTargetUnfunded"] as const) assert.equal(snapshots[key], chart[i][key]);
          assert.equal(snapshots.reserveTarget, chart[i].surplusReserveTarget);
          assert.equal(r.periodStatus, api.annual[i].rrif.periodStatus);
          assert.equal(r.endDate, api.annual[i].period.endDate);
        });
        assert.deepEqual((await readReserve(client, { view, mode, fromYear: api.annual[0].calendarYear, throughYear: api.annual[0].calendarYear })).rows, rows.slice(0, 1));
      }
      if (view === "accounts") rows.forEach(r => {
        const account = api.inputs.accounts[Number(r.account) - 1];
        const p = api.annual.find(p => p.calendarYear === r.year)!;
        assert.equal(r.closingBalance, p[mode].accountBalances[account.id]);
        assert.equal(r.surplusAllocation, p[mode].accountSurplusAllocations[account.id] ?? 0);
        assert.equal(r.sweepAllocation, p[mode].accountSweepAllocations[account.id] ?? 0);
      });
      const changed = await client.callTool({ name: "saved_reserve_evidence", arguments: { view, mode: mode === "real" ? "nominal" : "real", evidenceFingerprint: first.evidenceFingerprint } });
      assert.equal(changed.isError, true);
    }
  }
  assert.equal((await readReserve(client, { view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
  return readReserve(client, { view: "annual" });
}

export async function verifyReservePolicies(origin: string, active: string, fixturePath: string, client: Client) {
  const { readFile, writeFile } = await import("node:fs/promises");
  const { parse, stringify } = await import("yaml");
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  try {
    config.retirementAge = config.currentAge + 1;
    config.projectionEndAge = config.currentAge + 1.25;
    config.employmentIncomePhases = [{ id: "synthetic-income", label: "Synthetic income", startAge: config.currentAge, endAge: config.retirementAge,
      annualNetCashToday: 60000, annualTaxableEmploymentIncomeToday: 60000, annualGrowth: 0,
      rrspRoom: { eligibleEarnedIncomeToday: 60000, pensionAdjustmentToday: 0, otherReductionToday: 0, annualGrowth: 0 } }];
    config.spendingPhases = [{ id: "synthetic-spending", label: "Synthetic spending", startAge: config.currentAge, endAge: config.projectionEndAge, essentialMultiplier: 0, discretionaryMultiplier: 0 }];
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" };
    config.savingsPolicy.personalInvesting.phases = [];
    config.savingsPolicy.workplaceRrsp.phases = [];
    config.savingsPolicy.reserveBuilding.phases = [];
    config.savingsPolicy.operatingCash.targetToday = 2000;
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 0; });
    await writeFile(fixturePath, JSON.stringify(fixture));
    for (const overlap of [true, false]) for (const retain of [true, false]) {
      config.accountMappings["manual:synthetic-operating-cash"].roles = overlap ? ["operating_cash", "reserve_member"] : ["operating_cash"];
      config.savingsPolicy.reserveBuilding.targetToday = retain ? 100000 : 5000;
      config.savingsPolicy.unplannedCash = retain ? "retain_in_operating_cash" : "sweep_above_targets";
      await writeFile(active, stringify(config));
      const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
      assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
      const baseline = await baselineResponse.json();
      const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs }) });
      assert.equal(response.status, 200, await response.clone().text());
      const api = await response.json() as ProjectionResult;
      const first = await verifyReserve(client, api);
      assert.equal(first.operatingCashIsReserveMember, overlap);
      assert.ok(api.annual.some(p => retain ? p.nominal.savingsPolicy.reserveTargetUnfunded > 0 : p.nominal.savingsPolicy.unplannedCashSwept > 0));
      if (retain) assert.ok(api.annual.some(p => p.nominal.savingsPolicy.unplannedCashRetained > 0));
      config.transactionTrailingMonths = 6;
      await writeFile(active, stringify(config));
      const changedWindow = await client.callTool({ name: "saved_reserve_evidence", arguments: { view: "annual", evidenceFingerprint: first.evidenceFingerprint } });
      assert.equal(changedWindow.isError, true, "Changed source window rejects continuation");
      config.transactionTrailingMonths = 12;
      await writeFile(active, stringify(config));
      fixture.accounts[0].to_base += 1;
      await writeFile(fixturePath, JSON.stringify(fixture));
      const stale = await client.callTool({ name: "saved_reserve_evidence", arguments: { view: "annual", evidenceFingerprint: first.evidenceFingerprint } });
      assert.equal(stale.isError, true, "Changed fresh source rejects continuation");
    }
    delete config.savingsPolicy;
    delete config.registeredRoom;
    delete config.primaryResidence;
    for (const mapping of Object.values(config.accountMappings) as Array<Record<string, unknown>>) {
      delete mapping.roles; delete mapping.liability;
    }
    config.accountMappings["manual:synthetic-primary-residence"] = { include: false, type: "exclude" };
    delete config.employmentIncomePhases[0].rrspRoom;
    config.surplusAllocation = { reserveAccountIds: ["manual:synthetic-operating-cash"],
      reserveRefillAccountId: "manual:synthetic-operating-cash", targetCashReserveToday: 10000,
      reserveIndexingRate: .02, excess: { mode: "retain_as_cash" } };
    await writeFile(active, stringify(config));
    const advancedBaseline = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(advancedBaseline.status, 200, await advancedBaseline.clone().text());
    const advanced = await readReserve(client, { view: "annual" });
    assert.equal(advanced.policyMode, "advanced");
    assert.equal(advanced.simpleEvidenceAvailable, false);
    assert.equal((advanced.rows[0].snapshots as Record<string, unknown>).combinedReserveBalance, null);
    assert.equal((advanced.rows[0].flows as Record<string, unknown>).simple, null);
    console.log("PASS: reserve HTTP independent/overlapping roles, underfunded targets, retained/swept cash, changed fresh source and annual API/Explain parity in both bases.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
