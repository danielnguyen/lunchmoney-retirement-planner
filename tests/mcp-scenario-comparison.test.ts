import { describe, expect, it } from "vitest";
import { savedComparisonInput, savedScenarioComparison, comparisonScorecard } from "@/src/mcp/scenario-comparison";
import { calculateComparison } from "@/src/domain/scenario/comparison";
import { careerPreset } from "@/src/domain/scenario/career";
import { POST } from "@/app/api/v1/projections/route";
import { currentBaselineFixture } from "./fixtures/projection";

function baseline() {
  const b = structuredClone(currentBaselineFixture);
  b.projectionInputs.startDate = "2026-07-01";
  b.scenarioComparison = Array.from({ length: 6 }, (_, i) => ({ id: `private-marker-${i}`, label: `private-marker-${i}`,
    spending: [], personalContributions: [], contributionPolicy: "cash_constrained" as const }));
  return b;
}

describe("saved scenario MCP comparison", () => {
  it.each([false, true])("matches API scorecards and every actual row, full horizon=%s", async career => {
    const b = baseline();
    if (career) b.scenarioComparison![1] = careerPreset(b.projectionInputs, "reduced_income");
    b.scenarioComparison![2].personalContributions = [{ target: { mode: "account", accountId: "private-marker-missing" }, phaseId: "private-marker-missing", monthlyAmountToday: 1 }];
    const before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs, scenarioComparison: b.scenarioComparison }) }));
    expect(response.status).toBe(200);
    const api: ReturnType<typeof calculateComparison> = await response.json();
    const first = savedScenarioComparison(b, { view: "scorecard" });
    const second = savedScenarioComparison(b, { view: "scorecard", offset: first.nextOffset, evidenceFingerprint: first.evidenceFingerprint });
    expect([...first.rows, ...second.rows]).toEqual(api.map((r, i) => ({ scenario: i + 1, allocationHorizon: r.allocationHorizon, ...comparisonScorecard(r) })));
    expect(api[2].status).toBe("unavailable");
    expect(first.rows[2]).toMatchObject({ workingLifeFeasible: null, lifetimeViable: null });
    expect(second.nextOffset).toBeNull();
    for (const view of ["cash_flow", "trajectory"] as const) {
      let offset = 0; const rows: unknown[] = [];
      for (;;) {
        const page = savedScenarioComparison(b, { view, scenario: 1, offset, evidenceFingerprint: first.evidenceFingerprint });
        expect(page.rows.length).toBeLessThanOrEqual(12);
        expect(page.allocationHorizon).toBe(career ? "full_horizon" : "working_life");
        rows.push(...page.rows);
        if (page.nextOffset === null) break;
        offset = page.nextOffset;
      }
      expect(rows).toEqual(view === "cash_flow" ? api[0].annual : api[0].trajectory);
      expect(savedScenarioComparison(b, { view, scenario: 1, offset: 100000 }).rows).toEqual([]);
      expect(savedScenarioComparison(b, { view, scenario: 3 }).rows).toEqual([]);
    }
    expect(api[0].annual[0].months).toBe(6);
    expect(savedScenarioComparison(b, { view: "scorecard" })).toEqual(first);
    expect(b).toEqual(before);
    const text = JSON.stringify(first);
    for (const marker of ["private-marker", "activeInputs", "definition", "employment", "sourceDescription"]) expect(text).not.toContain(marker);
  }, 30000);

  it("detects definition, ordering, baseline and source window changes before continuation", () => {
    const b = baseline(), fingerprint = savedScenarioComparison(b, { view: "scorecard" }).evidenceFingerprint;
    for (const mutate of [
      () => { b.scenarioComparison![0].label += " changed"; },
      () => { b.scenarioComparison!.reverse(); },
      () => { b.projectionInputs.accounts[0].openingBalance += 1; },
      () => { b.transactionWindow.startDate = "2020-01-01"; },
    ]) {
      mutate();
      expect(() => savedScenarioComparison(b, { view: "trajectory", scenario: 1, evidenceFingerprint: fingerprint })).toThrow("Saved comparison changed");
    }
  });

  it("has explicit empty, invalid selector and count limit behavior", () => {
    const b = baseline(); b.scenarioComparison = [];
    expect(savedScenarioComparison(b, { view: "scorecard" })).toMatchObject({ rows: [], nextOffset: null, totalScenarios: 0, status: "empty" });
    expect(() => savedScenarioComparison(b, { view: "cash_flow", scenario: 1 })).toThrow("Scenario unavailable");
    for (const input of [{}, { view: "scorecard", scenario: 1 }, { view: "trajectory" }, { view: "cash_flow", scenario: 0 }, { view: "scorecard", offset: -1 }, { view: "scorecard", inputs: {} }, { view: "scorecard", mode: "nominal" }]) expect(savedComparisonInput.safeParse(input).success).toBe(false);
    b.scenarioComparison = Array.from({ length: 21 }, () => baseline().scenarioComparison![0]);
    expect(() => savedScenarioComparison(b, { view: "scorecard" })).toThrow("20-scenario");
  });

  it("threads the simulation budget through the existing comparison path without leaking failures", () => {
    const b = baseline();
    const result = calculateComparison(b.projectionInputs, b.scenarioComparison!, () => { throw new Error("private-marker-budget"); });
    expect(result.every(r => r.status === "unavailable")).toBe(true);
    expect(JSON.stringify(result.map(comparisonScorecard))).not.toContain("private-marker");
  });
});
