import { describe, expect, it, vi } from "vitest";
import { savedAssumptions, savedSeries, careerIndependence, spendingCapacity, fireMilestones, riskResilience as readRisk, assumptionsInput, seriesInput, incomeInput, fireInput, riskInput, spendingInput } from "@/src/mcp/analysis";
import { calculateProjection, calculateSpendingCapacity } from "@/src/domain/projection/calculate";
import { calculateEmploymentIncome } from "@/src/domain/projection/employment-income";
import { calculateFireMilestones, materializeFireCandidate } from "@/src/domain/projection/fire-milestones";
import { calculateCareerFire } from "@/src/domain/projection/career-fire";
import { calculateRiskResilience } from "@/src/domain/projection/risk-resilience";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { careerPreset } from "@/src/domain/scenario/career";
import { currentBaselineFixture } from "./fixtures/projection";
import { annualTaxCareerInputs, careerFireInputs, careerFireRequest, fireInputs, fireRequest } from "./fixtures/fire-milestones";
import type { CurrentBaseline } from "@/src/domain/baseline/types";

const riskResilience = (b: CurrentBaseline, raw: unknown) => {
  const result = readRisk(b, raw);
  if (!("combined" in result)) throw new Error("Expected risk summary");
  return result;
};
const baseline = (p = fireInputs()): CurrentBaseline => ({ ...structuredClone(currentBaselineFixture), projectionInputs: p });
const gross = (annualGrossToday: number) => ({ mode: "gross_estimate" as const, annualGrossToday });
const risk = { startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12, postEmployment: { mode: "configured_path" as const }, spendingReduction: 0, durations: [0, 6], shocks: [0, .2] };
const privateFree = (value: unknown, b: CurrentBaseline) => {
  const text = JSON.stringify(value);
  for (const marker of ["private-marker", "projectionInputs", "sourceDescription", "accountId", ...b.projectionInputs.accounts.map(a => a.id)]) expect(text).not.toContain(marker);
};

describe("targeted MCP analyses", () => {
  it("reads resolved assumptions, safe provenance, missing and multiple items without raw source data", () => {
    const b = baseline(annualTaxCareerInputs()), p = b.projectionInputs;
    for (const rate of [.031, .062]) for (const convention of ["canadian_mortgage", "effective_annual"] as const) {
      const l = p.liabilities[0];
      if (l.treatment.mode !== "amortizing") throw new Error("fixture");
      l.treatment.annualInterestRate = rate; l.treatment.interestRateConvention = convention;
      p.accounts[1].annualReturn = rate; p.person.cpp.monthlyAmountAt65Today = 123;
      p.monthlyEssentialSpendingToday = 456;
      const key = `liabilities.${l.id}.treatment.annualInterestRate`;
      b.provenance[key] = { value: -999, sourceType: "local_configuration", effectiveDate: "2026-01-01", sourceDescription: "private-marker" };
      b.provenance[`accounts.${p.accounts[1].id}.annualReturn`] = b.provenance[key];
      const r = savedAssumptions(b, { topics: ["mortgages", "returns", "benefits", "spending"] });
      expect(r.topics).toMatchObject({ mortgages: [{ rate: { value: rate, source: "local_configuration", effectiveDate: "2026-01-01" }, convention: { value: convention }, payment: { value: 1000 } }], returns: expect.arrayContaining([expect.objectContaining({ annualReturn: expect.objectContaining({ value: rate }) })]), benefits: { cpp: { amountAt65: { value: 123 } } }, spending: { essential: { value: 456 } } });
      privateFree(r, b);
    }
    p.liabilities.push({ ...structuredClone(p.liabilities[0]), id: "private-marker-second" });
    expect((savedAssumptions(b, { topics: ["mortgages"] }).topics.mortgages as unknown[])).toHaveLength(2);
    p.liabilities = [];
    expect(savedAssumptions(b, { topics: ["mortgages"] }).topics).toEqual({ mortgages: [] });
    expect(savedAssumptions(b, { topics: ["inflation"] }).topics).not.toHaveProperty("benefits");
  });

  it("resolves selected dated return/inflation assumptions and excludes unrelated debts", () => {
    const p = annualTaxCareerInputs(), b = baseline(p);
    p.accounts[1].returnPath = { mode: "monthly", source: "explicit_configuration", entries: [{ calendarMonth: "2027-02", monthlyReturn: -.2 }] };
    p.returnScenario = { label: "private-marker", source: "explicit_configuration", inflationPath: { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2027, annualInflation: .04 }] } };
    p.liabilities.push({ ...structuredClone(p.liabilities[0]), id: "private-marker-unrelated", role: null });
    const r = savedAssumptions(b, { topics: ["returns", "inflation", "mortgages"], asOfMonth: "2027-02" });
    expect(r.topics.returns).toEqual(expect.arrayContaining([expect.objectContaining({ item: 2, selectedRate: -.2, rateUnit: "monthly_fraction", rateSource: "monthly_path" })]));
    expect(r.topics.inflation).toMatchObject({ selectedRate: .04, rateUnit: "annual_fraction", rateSource: "annual_path" });
    expect(r.topics.mortgages).toHaveLength(1); privateFree(r, b);
  });

  it.each(["real", "nominal"] as const)("matches every requested dashboard aggregate in %s, including partial years and ranges", mode => {
    const b = baseline(); b.projectionInputs.startDate = "2026-07-01"; b.projectionInputs.annualInflation = .025;
    const p = b.projectionInputs, original = structuredClone(b);
    const measures = ["financialAssets", "totalNetWorth", "grossCashInflow", "netCashAvailable", "essential", "discretionary", "tax", "liabilityCashPayment", "actualContributions", "surplusFundedContributions", "totalOutflows"] as const;
    const domain = calculateProjection(structuredClone(p));
    const chart = buildAnnualChartData(p, domain, mode);
    const r = savedSeries(b, { measures, mode });
    expect(r.points).toHaveLength(chart.length); expect(r.points[0].status).toBe("partial_period");
    for (const [i, point] of r.points.entries()) for (const measure of measures) expect(point.values[measure]).toBe(measure === "totalOutflows" ? domain.annual[i][mode].outflows.total : chart[i][measure]);
    const range = savedSeries(b, { measures, mode, fromYear: 2027, throughYear: 2028 });
    expect(range.points.map(x => x.year)).toEqual([2027, 2028]);
    expect(b).toEqual(original); privateFree(r, b);
  });
  it("paginates a long plan without dropping or filling periods", () => {
    const p = fireInputs(); p.endAge = 95; p.spendingPhases[0].endAge = 95;
    const b = baseline(p);
    const first = savedSeries(b, { measures: ["financialAssets"] });
    expect(first.points).toHaveLength(20); expect(first.nextYear).not.toBeNull();
    const points = [...first.points]; let next = first.nextYear;
    while (next !== null) { const page = savedSeries(b, { measures: ["financialAssets"], fromYear: next }); points.push(...page.points); next = page.nextYear; expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(16384); }
    expect(points.map(x => x.year)).toEqual(calculateProjection(structuredClone(b.projectionInputs)).annual.map(x => x.calendarYear));
  });
  it("retains an incomplete projection with no invented terminal periods", () => {
    const b = baseline(materializeFireCandidate(fireInputs(), fireRequest(), "full", 40)); b.projectionInputs.liabilities = [{ id: "private-marker", label: "private-marker", origin: "lunchmoney", openingBalance: 1e8, balanceAsOf: "2026-01-01", role: null, treatment: { mode: "payoff_at_projection_start" }, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 0 }];
    const expected = calculateProjection(structuredClone(b.projectionInputs));
    const r = savedSeries(b, { measures: ["totalNetWorth"] });
    expect(r.completion).toBe("stopped_unfunded_liability"); expect(r.points).toHaveLength(expected.annual.length); privateFree(r, b);
  });

  it.each([40, 40 + 1 / 12, 41, 42 - 1 / 12])("solves the exact supported transition age %s with both boundaries", jobChangeAge => {
    const b = baseline(), p = b.projectionInputs, career = careerPreset(p, "reduced_income").careerTransition!;
    career.phases.forEach(x => { x.employment = gross(0); });
    const request = { retirementAge: 42, stepMonths: 1, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career };
    const curve = calculateEmploymentIncome(structuredClone(p), request);
    const selected = curve.points.find(x => Math.abs(x.age - jobChangeAge) < 1e-7)!;
    const original = structuredClone(b);
    const r = careerIndependence(b, { jobChangeAge, retirementAge: 42 });
    expect(r.points).toHaveLength(1); expect(r.points[0].wholePlan.annualGrossToday).toBe(selected.required.annualGrossToday);
    expect(r.points[0].livingCosts.annualNetCashToday).toBe(selected.livingCosts.annualNetCashToday);
    expect(r.points[0].wholePlan.status).toBe(selected.required.status); expect(r.points[0].wholePlan.adjacentLowerFails).toBe(selected.required.adjacentLowerFails);
    expect(b).toEqual(original); privateFree(r, b);
  });
  it("distinguishes living-cost income from whole-plan saving and retains configured stress", () => {
    const p = fireInputs(), b = baseline(p);
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 200000;
    p.returnScenario = { label: "Synthetic selected path", source: "explicit_configuration" };
    p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2027, annualReturn: -.1 }] };
    const r = careerIndependence(b, { jobChangeAge: 40, retirementAge: 42 });
    expect(r.points.map(x => x.path)).toEqual(["baseline", "stress"]);
    for (const point of r.points) {
      expect(point.wholePlan.status).toBe("available");
      expect(point.wholePlan.annualGrossToday!).toBeGreaterThan(point.livingCosts.annualGrossToday!);
      expect(point.wholePlan.adjacentLowerFails).toBe(true);
    }
  });
  it("retains no tested boundary and rejects invalid ages/search controls", () => {
    const b = baseline(); b.projectionInputs.monthlyEssentialSpendingToday = 100000;
    const r = careerIndependence(b, { jobChangeAge: 40, retirementAge: 42, maxAnnualGrossToday: 100 });
    expect(r.points[0].wholePlan.status).toBe("not_found"); expect(r.points[0].wholePlan.annualGrossToday).toBeNull();
    for (const jobChangeAge of [39, 40.01, 42]) expect(() => careerIndependence(b, { jobChangeAge, retirementAge: 42 })).toThrow();
    expect(() => careerIndependence(b, { jobChangeAge: 40, retirementAge: 42, maxAnnualGrossToday: 123, resolutionAnnualGrossToday: 100 })).toThrow();
  });
  it.each([{ periods: [2] }, { periods: [2, 3] }])("matches spending capacity for selected neutral periods %j", ({ periods }) => {
    const b = baseline(), p = b.projectionInputs;
    p.monthlyDiscretionarySpendingToday = 400;
    p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 42 }, { ...p.spendingPhases[0], id: "private-marker-2", startAge: 42, endAge: 43 }, { ...p.spendingPhases[0], id: "private-marker-3", startAge: 43, endAge: 44, discretionaryMultiplier: .8 }].map(x => ({ ...x, source: "explicit_configuration" }));
    const original = structuredClone(b);
    const expected = calculateSpendingCapacity(structuredClone(p), { phaseIds: periods.map(n => p.spendingPhases[n - 1].id) });
    const r = spendingCapacity(b, { periods });
    expect(r.status).toBe(expected.status); expect(r.nextCentFails).toBe(expected.nextCentFails);
    for (const [i, x] of r.periods.entries()) expect(x).toMatchObject({ monthlyEssentialToday: expected.phases[i].monthlyEssentialToday, monthlyDiscretionaryCapacityToday: expected.phases[i].monthlyDiscretionaryCapacityToday, monthlyLifestyleCapacityToday: expected.phases[i].monthlyLifestyleCapacityToday, monthlyDifferenceToday: expected.phases[i].monthlyDifferenceToday });
    expect(b).toEqual(original); privateFree(r, b);
    expect(() => spendingCapacity(b, { periods: [99] })).toThrow("Unknown spending period");
    p.accounts.forEach(x => { x.openingBalance = 0; }); p.retirementRequirement.minimumEndingFinancialAssetsToday = 1e8;
    expect(spendingCapacity(b, { periods }).status).toBe(calculateSpendingCapacity(structuredClone(p), { phaseIds: periods.map(n => p.spendingPhases[n - 1].id) }).status);
  });
  it("matches goal FIRE and preserves unavailable partial alternatives", () => {
    const b = baseline(), p = b.projectionInputs;
    const coast = careerPreset(p, "coast").careerTransition!, barista = careerPreset(p, "barista").careerTransition!;
    coast.phases.forEach(x => { x.employment = gross(18000); }); barista.phases.forEach(x => { x.employment = gross(10000); });
    const expected = calculateFireMilestones(structuredClone(p), { retirementAge: 42, stepMonths: 12, fullCppBenefitMultiplier: 1, coast, barista, solveCoastIncome: false });
    const r = fireMilestones(b, { mode: "goal", coast: gross(18000), barista: gross(10000) });
    if (r.mode !== "goal" || !("results" in r)) throw new Error("mode");
    expect(r.results?.map(x => [x.kind, x.status, x.candidate?.date])).toEqual(expected.results.map(x => [x.kind, x.status, x.candidate?.date]));
    const missing = fireMilestones(b, { mode: "goal" });
    if (missing.mode !== "goal" || !("results" in missing)) throw new Error("mode");
    expect(missing.results.filter(x => x.kind !== "full").every(x => x.status === "unavailable")).toBe(true); privateFree(r, b);
  });
  it.each([{ risks: [] }, { risks: ["market", "employment", "combined"] }])("matches career FIRE preferred/later/separate/resilient alternatives %j", ({ risks }) => {
    const b = baseline(careerFireInputs()), p = b.projectionInputs;
    const request = { ...careerFireRequest(p), risks };
    const expected = calculateCareerFire(structuredClone(p), request);
    const original = structuredClone(b);
    const r = fireMilestones(b, { mode: "career", retirementAge: 44, jobChangeAge: 40, annualGrossSalaries: request.salaries, coast: gross(18000), barista: gross(10000), risks, risk: request.risk });
    if (r.mode !== "career" || r.view !== "summary") throw new Error("mode");
    expect(r.rows).toHaveLength(3);
    for (const [i, x] of r.rows!.entries()) {
      const y = expected.rows[i];
      expect(x.preferred.status).toBe(y.preferred.status); expect(x.full.status).toBe(y.expected.status); expect(x.full.candidate?.date).toBe(y.expected.candidate?.date);
      expect(x.resilient.candidate?.date).toBe(y.resilient.candidate?.date);
      for (const kind of ["coast", "barista"] as const) for (const endpoint of ["preferred", "later"] as const) expect(x[kind][endpoint]?.candidate?.retirementAge).toBe(y[kind][endpoint]?.candidate?.retirementAge);
    }
    expect(b).toEqual(original); privateFree(r, b); expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThan(16384);
  });
  it.each([{ mode: "configured_path" as const }, gross(60000)])("matches risk engine including reserves/events and paged detail for %j", postEmployment => {
    const b = baseline(), original = structuredClone(b), request = { ...risk, postEmployment };
    const expected = calculateRiskResilience(structuredClone(b.projectionInputs), request);
    const r = riskResilience(b, { ...request, includeMatrix: true, includeMitigations: true, detail: { scenario: "combined", months: 12 } });
    for (const kind of ["baseline", "market", "employment", "combined"] as const) {
      const x = r[kind], y = expected[kind];
      expect(x.status).toBe(y.status); expect(x.goalMet).toBe(y.goalMet); expect(x.openingReserve).toEqual(y.openingReserve); expect(x.monthsBeforeLiquidityEvent).toBe(y.monthsBeforeLiquidityEvent); expect(x.firstInvestmentDraw?.date).toBe(y.forcedDraw?.date); expect(x.fundingFailure?.date).toBe(y.fundingFailure?.date); expect(x.terminalBalanceToday).toBe(y.terminalBalanceToday); expect(x.retirementFundingMarginToday).toBe(y.retirementFundingMarginToday);
    }
    expect(r.matrix?.map(x => x.terminalMarginToday)).toEqual(expected.matrix.map(x => x.outcome.terminalMarginToday));
    expect(r.detail?.rows).toEqual(expected.combined.rows.slice(0, 12)); expect(r.detail?.nextMonth).toBe(expected.combined.rows[12]?.date ?? null);
    expect(r.mitigations?.map(x => x.terminalMarginToday)).toEqual(expected.mitigations.map(x => x.outcome.terminalMarginToday));
    privateFree(r, b); expect(b).toEqual(original); expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThan(16384);
  });
  it("keeps unavailable risk windows and absent events explicit", () => {
    const b = baseline();
    expect(riskResilience(b, { ...risk, startMonth: "2040-01" }).combined.status).toBe("unavailable");
    const r = riskResilience(b, { ...risk, shock: 0, unemploymentMonths: 0 });
    expect(r.combined.fundingFailure).toBeNull(); expect(r.combined.liquidityEvent).toBeNull();
  });
  it("retains unavailable states when calculation work is exhausted", () => {
    const b = baseline();
    const spy = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(31000);
    try {
      expect(() => careerIndependence(b, { jobChangeAge: 40, retirementAge: 42 })).toThrow("Decision calculation limit reached");
    } finally { spy.mockRestore(); }
  });
  it("bounds the largest risk detail/matrix and five-salary resilient response", () => {
    const b = baseline(careerFireInputs());
    const r = riskResilience(b, { ...risk, durations: [0, 3, 6, 9, 12], shocks: [0, .1, .2, .3, .4], postEmployment: gross(60000), includeMatrix: true, includeMitigations: true, detail: { scenario: "combined", months: 24 } });
    expect(r.matrix).toHaveLength(25); expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThan(16384);
    const f = fireMilestones(b, { mode: "career", jobChangeAge: 40, annualGrossSalaries: [17000, 53700, 113900, 200000, 300000], coast: gross(18000), barista: gross(10000), risks: ["market", "employment", "combined"], risk });
    expect(Buffer.byteLength(JSON.stringify(f))).toBeLessThan(16384);
  });
  it("strictly rejects unknown, unbounded and mistyped arguments", () => {
    for (const [schema, valid] of [[assumptionsInput, { topics: ["spending"] }], [seriesInput, { measures: ["financialAssets"] }], [incomeInput, { jobChangeAge: 40, retirementAge: 42 }], [fireInput, { mode: "goal" }], [riskInput, risk], [spendingInput, { periods: [1] }]] as const) expect(schema.safeParse({ ...valid, rawConfig: true }).success).toBe(false);
    expect(riskInput.safeParse({ ...risk, detail: { scenario: "combined", months: 25 } }).success).toBe(false);
    expect(fireInput.safeParse({ mode: "career", jobChangeAge: 40, annualGrossSalaries: [1], risks: ["market"] }).success).toBe(false);
    expect(seriesInput.safeParse({ measures: ["account:secret"] }).success).toBe(false);
    expect(spendingInput.safeParse({ periods: [1, 1] }).success).toBe(false);
  });
});
