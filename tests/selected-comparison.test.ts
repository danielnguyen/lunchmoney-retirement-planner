import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { calculateComparison, materializeComparisonInputs } from "@/src/domain/scenario/comparison";
import { careerPreset } from "@/src/domain/scenario/career";
import { evaluateCareerFunding } from "@/src/domain/projection/fire-milestones";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { validateProjectionInputs, type ProjectionResult } from "@/src/domain/projection/types";
import { createProjectionSnapshot } from "@/src/domain/projection/export";
import { projectionFixture, currentBaselineFixture } from "./fixtures/projection";

describe("selected career comparison", () => {
  it.each(["reduced_income", "coast", "barista"] as const)("preserves %s comparison flows through the ordinary API and export", async kind => {
    const base = structuredClone(projectionFixture);
    const saved = structuredClone(base);
    const definition = careerPreset(base, kind);
    definition.careerTransition!.cppBenefitMultiplier = .73;
    definition.careerTransition!.phases[0].discretionaryMultiplier = .61;
    const comparison = calculateComparison(base, [definition])[0];
    expect(comparison.status).not.toBe("unavailable");
    const inputs = materializeComparisonInputs(base, definition);
    const ordinaryFlows: unknown[] = [], analysisFlows: unknown[] = [];
    calculateProjection(inputs, { onMonth: month => ordinaryFlows.push(month.flow) });
    evaluateCareerFunding(inputs, inputs.person.currentAge, inputs.person.retirementAge, "active_plan", undefined,
      month => analysisFlows.push(month.flow));
    expect(analysisFlows).toEqual(ordinaryFlows);
    const response = await POST(new Request("http://localhost/api/v1/projections", {
      method: "POST", body: JSON.stringify({ inputs }),
    }));
    expect(response.status).toBe(200);
    const ordinary = await response.json() as ProjectionResult;
    expect(ordinary.summary).toEqual(comparison.summary);
    expect(ordinary.annual.map(row => ({ age: row.age, financialAssetsToday: row.real.balances.financialAssets }))).toEqual(comparison.trajectory);
    for (const row of comparison.annual) {
      const view = ordinary.annual.find(point => point.calendarYear === row.year)!.real;
      expect(view.income.total).toBeCloseTo(row.takeHome, 2);
      expect(view.withdrawals.total).toBeCloseTo(row.withdrawals, 2);
      expect(view.surplusAllocation.retainedAsCash).toBeCloseTo(row.retained, 2);
    }
    expect(comparison.annual.some(row => row.months < 12)).toBe(true);
    const snapshot = JSON.stringify(createProjectionSnapshot(ordinary, currentBaselineFixture, {}, "2026-07-14T00:00:00.000Z"));
    expect(snapshot).toContain('"comparisonPolicy"');
    expect(snapshot).not.toContain(definition.label);
    expect(base).toEqual(saved);
    const alternative = careerPreset(base, "reduced_income");
    alternative.careerTransition!.cppBenefitMultiplier = .91;
    const second = materializeComparisonInputs(base, alternative);
    expect(second.person.cpp.monthlyAmountAt65Today).toBe(base.person.cpp.monthlyAmountAt65Today * .91);
    expect(calculateProjection(second).summary).toEqual(calculateComparison(base, [alternative])[0].summary);
  });
  it("rejects malformed resolved policy before calculation", () => {
    for (const comparisonPolicy of [null, {}, { cashConstrainedPersonalContributions: true, retainSurplusIntervals: [{ startAge: 45, endAge: 44 }] }]) {
      expect(() => validateProjectionInputs({ ...projectionFixture, comparisonPolicy })).toThrow();
    }
  });
});
