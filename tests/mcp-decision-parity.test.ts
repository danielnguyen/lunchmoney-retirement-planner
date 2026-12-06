import { beforeAll, describe, expect, it } from "vitest";
import { careerIndependence, spendingCapacity, fireMilestones, riskResilience, riskInput, fireInput } from "@/src/mcp/analysis";
import { decisionContext, resolveCareer } from "@/src/mcp/decision-context";
import { calculateEmploymentIncome, calculateJobEvaluation } from "@/src/domain/projection/employment-income";
import { readinessSpendingRows } from "@/src/domain/projection/readiness-presentation";
import { calculateFireMilestones } from "@/src/domain/projection/fire-milestones";
import { calculateRiskResilience } from "@/src/domain/projection/risk-resilience";
import { calculateSpendingCapacity } from "@/src/domain/projection/calculate";
import { careerPreset } from "@/src/domain/scenario/career";
import { materializeComparisonInputs } from "@/src/domain/scenario/comparison";
import { currentBaselineFixture } from "./fixtures/projection";
import { fireInputs } from "./fixtures/fire-milestones";
const baseline = () => ({ ...structuredClone(currentBaselineFixture), projectionInputs: fireInputs() });
const risk = { startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12, postEmployment: { mode: "gross_estimate" as const, annualGrossToday: 60000 }, spendingReduction: .1, durations: [0, 6, 12], shocks: [0, .2, .4] };
function safe(x: unknown) {
  const text = JSON.stringify(x);
  expect(Buffer.byteLength(text)).toBeLessThan(16384);
  for (const marker of ["private-marker", "accountId", "phaseId", "sharedInputs", "projectionInputs", "sourceDescription"]) expect(text).not.toContain(marker);
}
describe("decision evidence parity", () => {
  it("accepts the browser reemployment upper bound and rejects values beyond it", () => {
    expect(riskInput.safeParse({ ...risk, postEmployment: { mode: "gross_estimate", annualGrossToday: 2000000 } }).success).toBe(true);
    expect(riskInput.safeParse({ ...risk, postEmployment: { mode: "gross_estimate", annualGrossToday: 2000001 } }).success).toBe(false);
  });
  describe("monthly income curve continuation", () => {
    const args = { view: "curve", jobChangeAge: 40, retirementAge: 42, stepMonths: 1 };
    let b: ReturnType<typeof baseline>;
    let expected: ReturnType<typeof calculateEmploymentIncome>;
    let first: ReturnType<typeof careerIndependence>;
    beforeAll(() => {
      b = baseline();
      const career = careerPreset(b.projectionInputs, "reduced_income").careerTransition!;
      career.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
      expected = calculateEmploymentIncome(b.projectionInputs, { retirementAge: 42, stepMonths: 1, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career });
      first = careerIndependence(b, args);
    });
    it.each([0, 4, 8, 12, 16, 20])("matches every monthly boundary on page starting at %i", offset => {
      const page = offset === 0 ? first : careerIndependence(b, { ...args, offset, evidenceFingerprint: first.evidenceFingerprint });
      safe(page);
      expect(expected.points).toHaveLength(24);
      expect(page.points).toHaveLength(4);
      expect(page.nextOffset).toBe(offset === 20 ? null : offset + 4);
      page.points.forEach((x, i) => {
        const y = expected.points[offset + i];
        expect([x.age, x.date, x.path, x.wholePlan.status, x.wholePlan.annualGrossToday, x.livingCosts.annualNetCashToday]).toEqual([y.age, y.date, y.path, y.required.status, y.required.annualGrossToday, y.livingCosts.annualNetCashToday]);
      });
    });
    it("rejects missing fingerprints and changed controls or inputs", () => {
      expect(() => careerIndependence(b, { ...args, offset: 4 })).toThrow(/Restart/);
      expect(() => careerIndependence(b, { ...args, stepMonths: 3, evidenceFingerprint: first.evidenceFingerprint })).toThrow(/changed/);
      const changed = structuredClone(b);
      changed.projectionInputs.accounts[0].openingBalance++;
      expect(() => careerIndependence(changed, { ...args, evidenceFingerprint: first.evidenceFingerprint })).toThrow(/changed/);
    });
  });
  it("reconstructs the browser temporary job selection and keeps the saved baseline intact", () => {
    const b = baseline(), original = structuredClone(b);
    const scenario = { kind: "temporary_job" as const, annualSalary: 60000, jobAge: 40, retirementAge: 42, extraMonthlySaving: 100 };
    const career = careerPreset(b.projectionInputs, "reduced_income").careerTransition!;
    career.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
    const domain = calculateJobEvaluation(b.projectionInputs, { annualSalary: scenario.annualSalary, jobAge: scenario.jobAge, retirementAge: scenario.retirementAge, extraMonthlySaving: scenario.extraMonthlySaving, stepMonths: 12, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career, solveEarlySaving: false });
    expect(domain.job?.sharedInputs).toBeDefined();
    const resolved = decisionContext(b, { scenario });
    expect(resolved.inputs).toEqual(domain.job!.sharedInputs);
    const r = careerIndependence(b, { view: "job", jobChangeAge: 40, retirementAge: 42, annualSalary: 60000, extraMonthlySaving: 100, solveEarlySaving: false });
    expect(r.job?.currentPlan.target.terminalFinancialAssetsToday).toBe(domain.job!.currentPlan.target.terminalFinancialAssetsToday);
    expect(r.job?.earlySaving?.monthlyAdded).toBe(domain.job!.earlySaving?.monthlyAdded);
    safe(r); expect(b).toEqual(original);
  });
  it("preserves configured comparison identity and custom career controls with neutral account selectors", () => {
    const b = baseline();
    const configured = careerPreset(b.projectionInputs, "barista");
    b.scenarioComparison = [configured];
    const resolved = decisionContext(b, { scenario: { kind: "configured_comparison", item: 1 } });
    expect(resolved.inputs).toEqual(materializeComparisonInputs(b.projectionInputs, configured));
    const c = configured.careerTransition!;
    const alias = { transitionAge: c.transitionAge, retirementAge: c.retirementAge, cppBenefitMultiplier: c.cppBenefitMultiplier,
      phases: c.phases.map(p => ({ kind: p.kind, startAge: p.startAge, endAge: p.endAge, annualGrowth: p.annualGrowth, employment: p.employment, annualPensionAdjustmentToday: p.annualPensionAdjustmentToday, annualOtherRoomReductionToday: p.annualOtherRoomReductionToday, essentialMultiplier: p.essentialMultiplier, discretionaryMultiplier: p.discretionaryMultiplier, surplusInvesting: p.surplusInvesting, contributions: [] })) };
    const temporary = decisionContext(b, { scenario: { kind: "temporary_comparison", baseItem: 1, career: alias } });
    expect(temporary.inputs.person.employmentIncomePhases).toEqual(materializeComparisonInputs(b.projectionInputs, { ...configured, careerTransition: resolveCareer(b, b.projectionInputs, alias) }).person.employmentIncomePhases);
    expect(temporary.metadata.identity).toBe("explicit_temporary_selection_from_saved_plan");
    safe(temporary.metadata);
    const mapped = resolveCareer(b, b.projectionInputs, alias);
    expect(mapped.phases[0].employment).toEqual(c.phases[0].employment);
    expect(() => decisionContext(b, { scenario: { kind: "configured_comparison", item: 2 } })).toThrow(/Unknown/);
    safe(resolved.metadata);
  });
  it("exposes FIRE asset progress, adjacent monthly trials and every funding row", () => {
    const b = baseline(), args = { mode: "goal", stepMonths: 1, coast: { mode: "gross_estimate", annualGrossToday: 18000 }, barista: { mode: "gross_estimate", annualGrossToday: 10000 }, solveCoastIncome: true };
    const coast = careerPreset(b.projectionInputs, "coast").careerTransition!, barista = careerPreset(b.projectionInputs, "barista").careerTransition!;
    coast.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 18000 }; });
    barista.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 10000 }; });
    const expected = calculateFireMilestones(b.projectionInputs, { retirementAge: 42, stepMonths: 1, coast, barista, solveCoastIncome: true, fullCppBenefitMultiplier: 1 });
    const result = fireMilestones(b, { ...args, view: "progress" });
    expect("rows" in result).toBe(true); safe(result);
    if (!("rows" in result)) throw Error("progress");
    expect(result.rows.length).toBeLessThanOrEqual(4);
    for (const kind of ["full", "coast", "barista"]) {
      const page = fireMilestones(b, { ...args, view: "tested", kind }); safe(page);
      if (!("totalRows" in page)) throw Error("tested");
      expect(page.totalRows).toBe(expected.results.find(x => x.kind === kind)!.tested.length);
    }
    safe(fireMilestones(b, { ...args, view: "funding" }));
  });
  it("bounds FIRE spending offsets and limits them to nested spending views", () => {
    for (const spendingOffset of [-1, 1.5, 100001]) expect(fireInput.safeParse({ mode: "goal", view: "progress", spendingOffset }).success).toBe(false);
    for (const view of ["summary", "tested"]) expect(fireInput.safeParse({ mode: "goal", view, spendingOffset: 0 }).success).toBe(false);
    expect(fireInput.safeParse({ mode: "career", view: "progress", jobChangeAge: 40, annualGrossSalaries: [60000], spendingOffset: 0 }).success).toBe(false);
  });
  it.each([{ view: "progress", offset: 0 }, { view: "progress", offset: 4 }, { view: "funding", offset: 0 }])("retrieves every nested spending page for $view retirement rows at $offset", ({ view, offset }) => {
    const b = baseline(), p = b.projectionInputs;
    p.endAge = 48; p.monthlyDiscretionarySpendingToday = 10000;
    p.returnScenario = { label: "Synthetic constant path", source: "explicit_configuration" };
    p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2026, annualReturn: 0 }] };
    p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 42, discretionaryMultiplier: 0 }, ...Array.from({ length: 6 }, (_, i) => ({ ...p.spendingPhases[0], id: `private-marker-${i}`, startAge: 42 + i, endAge: 43 + i, source: "explicit_configuration" as const }))];
    const original = structuredClone(b);
    const expected = calculateFireMilestones(p, { retirementAge: 42, stepMonths: 12, fullCppBenefitMultiplier: 1, coast: null, barista: null, solveCoastIncome: false });
    const adjustments = (view === "progress" ? expected.progress : expected.fundingAdjustments)!;
    expect(adjustments).toHaveLength(view === "progress" ? 6 : 2);
    const args = { mode: "goal", view }, first = fireMilestones(b, args);
    if (!("rows" in first) || !("nextOffset" in first)) throw Error("adjustment page");
    safe(first);
    expect(first.nextOffset).toBe(view === "progress" ? 4 : null);
    const observed: unknown[] = [];
    const outer: ReturnType<typeof fireMilestones> = offset === 0 ? first : fireMilestones(b, { ...args, offset, evidenceFingerprint: first.evidenceFingerprint });
    if (!("rows" in outer) || !("nextOffset" in outer)) throw Error("outer page");
    safe(outer);
    expect(outer.nextOffset).toBe(view === "progress" && offset === 0 ? 4 : null);
    const nestedPages = new Map<number, ReturnType<typeof fireMilestones>>();
    for (const [i, row] of outer.rows.entries()) {
      if (!row || !("spending" in row)) throw Error("spending evidence");
      const spending = [...row.spending.rows];
      let next = row.spending.nextOffset;
      expect(next).toBe(4);
      while (next !== null) {
        const page = nestedPages.get(next) ?? fireMilestones(b, { ...args, offset, spendingOffset: next, evidenceFingerprint: first.evidenceFingerprint });
        nestedPages.set(next, page);
        if (!("rows" in page)) throw Error("nested page");
        const continued = page.rows[i];
        if (!continued || !("spending" in continued)) throw Error("same retirement row");
        safe(page);
        expect(page.evidenceFingerprint).toBe(first.evidenceFingerprint);
        expect([continued.path, continued.retirementAge, continued.date]).toEqual([row.path, row.retirementAge, row.date]);
        expect(continued.spending.offset).toBe(next);
        spending.push(...continued.spending.rows);
        next = continued.spending.nextOffset;
      }
      expect(spending).toHaveLength(6);
      expect(spending).toEqual(readinessSpendingRows(adjustments[offset + i]));
      observed.push([row.path, row.retirementAge, row.date]);
    }
    expect(observed).toEqual(adjustments.slice(offset, offset + 4).map(x => [x.path, x.retirementAge, x.date]));
    expect(() => fireMilestones(b, { ...args, spendingOffset: 4 })).toThrow(/Restart/);
    expect(() => fireMilestones(b, { ...args, spendingOffset: 4, stepMonths: 3, evidenceFingerprint: first.evidenceFingerprint })).toThrow(/changed/);
    const changed = structuredClone(b); changed.projectionInputs.accounts[0].openingBalance++;
    expect(() => fireMilestones(changed, { ...args, spendingOffset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow(/changed/);
    expect(b).toEqual(original);
  });
  it("returns all selected spending periods and constraints across pages", () => {
    const b = baseline(), p = b.projectionInputs;
    p.endAge = 48; p.monthlyDiscretionarySpendingToday = 100;
    p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 42 }, ...Array.from({ length: 6 }, (_, i) => ({ ...p.spendingPhases[0], id: `private-marker-${i}`, startAge: 42 + i, endAge: 43 + i, source: "explicit_configuration" as const }))];
    const periods = [2, 3, 4, 5, 6, 7];
    const expected = calculateSpendingCapacity(p, { phaseIds: periods.map(n => p.spendingPhases[n - 1].id) });
    const first = spendingCapacity(b, { periods }), second = spendingCapacity(b, { periods, offset: 4, evidenceFingerprint: first.evidenceFingerprint });
    safe(first); safe(second);
    expect([...first.periods, ...second.periods].map(x => [x.startAge, x.endAge, x.monthlyEssentialToday, x.monthlyDiscretionaryCapacityToday, x.monthlyLifestyleCapacityToday, x.monthlyDifferenceToday])).toEqual(expected.phases.map(x => [x.startAge, x.endAge, x.monthlyEssentialToday, x.monthlyDiscretionaryCapacityToday, x.monthlyLifestyleCapacityToday, x.monthlyDifferenceToday]));
    expect(first.projectedRetirementAssetsToday).toBe(expected.effectiveInputs.projectedRetirementAssetsToday);
    expect(first.minimumEndingFinancialAssetsToday).toBe(expected.effectiveInputs.minimumEndingFinancialAssetsToday);
  });
  it("matches selectable risk cells, mitigations, comparisons, boundaries and complete monthly continuation", () => {
    const b = baseline(), original = structuredClone(b), expected = calculateRiskResilience(b.projectionInputs, risk);
    for (const view of ["matrix", "mitigations", "boundaries"] as const) {
      const first = riskResilience(b, { ...risk, view }); safe(first);
      if (!("totalRows" in first)) throw Error("page");
      expect(first.totalRows).toBe(expected[view].length);
    }
    for (const selection of [{ kind: "scenario", name: "baseline" }, { kind: "scenario", name: "combined" }, { kind: "matrix", item: 2 }, { kind: "mitigation", item: 4 }]) {
      const chosen = selection.kind === "matrix" ? expected.matrix[1].outcome : selection.kind === "mitigation" ? expected.mitigations[3].outcome : selection.name === "baseline" ? expected.baseline : expected.combined;
      const args = { ...risk, view: "detail", selection };
      const first = riskResilience(b, args); if (!("rows" in first)) throw Error("detail");
      const rows = [...first.rows]; let next = first.nextOffset; safe(first);
      while (next !== null) { const page = riskResilience(b, { ...args, offset: next, evidenceFingerprint: first.evidenceFingerprint }); if (!("rows" in page)) throw Error("page"); rows.push(...page.rows); next = page.nextOffset; safe(page); }
      expect(rows).toEqual(chosen.rows);
      expect(first.selected.terminalMarginToday).toBe(chosen.terminalMarginToday);
      expect(() => riskResilience(b, { ...args, recoveryMonths: 0, evidenceFingerprint: first.evidenceFingerprint })).toThrow(/changed/);
    }
    expect(b).toEqual(original);
  });
});
