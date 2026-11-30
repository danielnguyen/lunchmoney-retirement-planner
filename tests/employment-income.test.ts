import { describe, expect, it, vi } from "vitest";
import { calculateEmploymentIncome, materializeIncomeCandidate, parseEmploymentIncomeRequest, solveIncomeBoundary, type EmploymentIncomeRequest } from "@/src/domain/projection/employment-income";
import { evaluateCareerFunding } from "@/src/domain/projection/fire-milestones";
import { calculateProjection, evaluateMilestoneFunding, type ComparisonProjectionOptions } from "@/src/domain/projection/calculate";
import { careerPhasesForInterval, careerPreset } from "@/src/domain/scenario/career";
import { estimateOntarioEmployment } from "@/src/domain/scenario/payroll";
import { fireInputs } from "./fixtures/fire-milestones";

function request(p = fireInputs()): EmploymentIncomeRequest {
  const career = careerPreset(p, "reduced_income").careerTransition!;
  career.phases[0].employment = { mode: "gross_estimate", annualGrossToday: 0 };
  return { retirementAge: 42, stepMonths: 12, maxAnnualGrossToday: 100000, resolutionAnnualGrossToday: 100, career };
}

describe("bounded income boundary", () => {
  it("verifies analytical rounded thresholds and adjacent failure, including zero", () => {
    const calls: number[] = [];
    const r = solveIncomeBoundary(100000, 100, n => { calls.push(n); return n >= 12345.67; });
    expect(r.annualGrossToday).toBe(12400);
    expect(r.adjacentLowerFails).toBe(true);
    expect(calls.slice(-2)).toEqual([12400, 12300]);
    expect(calls.length).toBeLessThan(40);
    expect(solveIncomeBoundary(100, 1, () => true).annualGrossToday).toBe(0);
  });
  it("rejects observed reversals and distinguishes sampled failure from impossibility", () => {
    expect(solveIncomeBoundary(16000, 1, n => n >= 4000 && n < 8000).reason).toMatch(/nonmonotonic/);
    const no = solveIncomeBoundary(16000, 1, () => false);
    expect(no.status).toBe("not_found");
    expect(no.reason).toMatch(/does not prove impossibility/);
    expect(solveIncomeBoundary(16000, 1, () => { throw new Error("unbounded fixture"); }).status).toBe("unavailable");
  });
  it("does not certify a global minimum across an unsampled feasible island", () => {
    const r = solveIncomeBoundary(16000, 1, n => (n >= 201 && n <= 299) || n >= 10000);
    expect(r.annualGrossToday).toBe(10000);
    expect(r.reason).toMatch(/not a certified global minimum/);
  });
});

describe("same-engine career income", () => {
  it("matches an analytical living-cost threshold and full engine, with no baseline mutation", () => {
    const p = fireInputs(), r = request(p), before = structuredClone(p);
    const result = calculateEmploymentIncome(p, r);
    const point = result.points[0];
    let expected = 0;
    while (estimateOntarioEmployment(expected).annualNetCashToday < 12000) expected += 100;
    expect(point.required.annualGrossToday).toBe(expected);
    expect(point.livingCosts.annualGrossToday).toBe(expected);
    const candidate = materializeIncomeCandidate(p, r, 40, expected);
    const forward = calculateProjection(candidate);
    expect(point.terminalFinancialAssetsToday).toBeCloseTo(forward.summary.endingFinancialAssetsToday!, 2);
    expect(point.required.annualNetCashToday).toBe(estimateOntarioEmployment(expected).annualNetCashToday);
    expect(evaluateCareerFunding(materializeIncomeCandidate(p, r, 40, expected - 100), 40, 42, "accumulation", r.career!.phases[0]).passes).toBe(false);
    expect(p).toEqual(before);
  });
  it("allows zero only when withdrawals are explicitly authorized; saving can exceed living costs", () => {
    const p = fireInputs(), r = request(p);
    r.career!.phases[0].kind = "barista";
    const barista = calculateEmploymentIncome(p, r).points[0];
    expect(barista.required.annualGrossToday).toBe(0);
    expect(barista.livingCosts.annualGrossToday).toBeGreaterThan(0);
    r.career!.phases[0].kind = "accumulation";
    p.accounts[0].openingBalance = 0;
    p.accounts[1].openingBalance = 0;
    r.career!.phases[0].surplusInvesting = "retain_as_cash";
    const saving = calculateEmploymentIncome(p, r).points[0];
    expect(saving.required.status, saving.required.reason).toBe("available");
    expect(saving.required.annualGrossToday).toBeGreaterThan(saving.livingCosts.annualGrossToday!);
    expect(saving.terminalFinancialAssetsToday).toBeGreaterThanOrEqual(0);
  });
  it("preserves every pre-transition monthly flow and changes the chosen retirement boundary", () => {
    const p = fireInputs(), r = request(p);
    type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
    const prefix = (input: typeof p) => { const months: Month[] = []; evaluateMilestoneFunding(structuredClone(input), { onMonth: m => { if (m.age < 41 - 1e-8) months.push(m); } }); return months; };
    const candidate = materializeIncomeCandidate(p, r, 41, 30000);
    expect(prefix(candidate)).toEqual(prefix(p));
    r.retirementAge = 43;
    expect(materializeIncomeCandidate(p, r, 41, 30000).person.retirementAge).toBe(43);
    expect(calculateEmploymentIncome(p, r).points.at(-1)!.age).toBe(42);
    r.retirementAge = 41;
    expect(calculateEmploymentIncome(p, r).points.at(-1)!.age).toBeCloseTo(41 - 1 / 12);
  });
  it.each([0, 3500, 68900, 74600, 85000, 85001])("keeps net, taxable and eligible salary consistent at %s", gross => {
    const p = fireInputs(), r = request(p);
    const phase = materializeIncomeCandidate(p, r, 40, gross).person.employmentIncomePhases[0];
    expect(phase.annualNetCashToday).toBe(estimateOntarioEmployment(gross).annualNetCashToday);
    expect(phase.annualTaxableEmploymentIncomeToday).toBe(gross);
    expect(phase.rrspRoomGeneration!.annualEligibleEarnedIncomeToday).toBe(gross);
    const netThreshold = estimateOntarioEmployment(gross).annualNetCashToday;
    const boundary = solveIncomeBoundary(100000, 1, n => estimateOntarioEmployment(n).annualNetCashToday >= netThreshold);
    expect(boundary.annualGrossToday).toBe(gross);
  });
  it("preserves dated real-dollar semantics and explicit stress paths", () => {
    const p = fireInputs(), r = request(p);
    p.annualInflation = .02;
    p.accounts[0].openingBalance = 0;
    p.returnScenario = { label: "Synthetic adverse path", source: "explicit_configuration" };
    r.career!.phases[0].annualGrowth = .02;
    p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2026, annualReturn: -.9 }] };
    const result = calculateEmploymentIncome(p, r);
    expect(result.stressConfigured).toBe(true);
    expect(result.points.some(x => x.path === "stress")).toBe(true);
    expect(result.points.filter(x => x.path === "baseline").every(x => x.required.status === "available")).toBe(true);
    expect(result.points.find(x => x.path === "stress")!.required.annualGrossToday).toBeGreaterThan(result.points[0].required.annualGrossToday!);
    const active = materializeIncomeCandidate(p, r, 41, 30000);
    const months: number[] = [];
    evaluateMilestoneFunding(active, { onMonth: m => { if (m.age >= 41 && m.age < 42) months.push(m.flow.income.employment); } });
    expect(months[0]).toBeCloseTo(estimateOntarioEmployment(30000).annualNetCashToday / 12 * Math.pow(1.02, 13 / 12), 2);
  });
  it("rejects unsupported terms, missing inputs and capped infeasibility transparently", () => {
    const p = fireInputs(), r = request(p);
    expect(calculateEmploymentIncome(p, { ...r, career: null }).points[0].required.reason).toMatch(/explicit future/);
    r.career!.phases[0].employment = { mode: "net_override", annualNetCashToday: 10000, annualTaxableEmploymentIncomeToday: 20000, annualEligibleEarnedIncomeToday: 20000 };
    expect(calculateEmploymentIncome(p, r).points[0].required.reason).toMatch(/reliable salary relation/);
    r.career!.phases[0].employment = { mode: "gross_estimate", annualGrossToday: 0 };
    r.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 100, employerMonthlyAmountToday: 100, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic match" }];
    expect(calculateEmploymentIncome(p, r).points[0].required.reason).toMatch(/employer match/);
    r.career!.phases[0].contributions = [];
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
    expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
    expect(() => parseEmploymentIncomeRequest({ ...r, resolutionAnnualGrossToday: .001 })).toThrow(/Resolution/);
    expect(() => calculateEmploymentIncome(p, { ...r, retirementAge: 40 })).toThrow(/after the starting age/);
  });
  it("deducts withholding once and refuses required contributions without room", () => {
    const p = fireInputs(), r = request(p);
    r.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 100, employerMonthlyAmountToday: 0, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic employee term" }];
    const candidate = materializeIncomeCandidate(p, r, 40, 30000);
    expect(candidate.person.employmentIncomePhases[0].annualNetCashToday).toBe(estimateOntarioEmployment(30000).annualNetCashToday - 1200);
    const point = calculateEmploymentIncome(p, r).points[0];
    expect(point.required.status, point.required.reason).toBe("available");
    expect(point.required.annualNetCashToday).toBe(estimateOntarioEmployment(point.required.annualGrossToday!).annualNetCashToday - 1200);
    p.registeredAccountRoom!.tfsa.startingAvailableRoom = { source: "configured_amount", amount: 0, sourceDescription: "Synthetic exhausted room", effectiveDate: "2026-01-01" };
    expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
  });
  it("returns unavailable for remaining points when runtime budget is exhausted", () => {
    const now = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(30001);
    try { expect(calculateEmploymentIncome(fireInputs(), request()).points.every(p => p.required.reason.includes("budget"))).toBe(true); }
    finally { now.mockRestore(); }
  });
});

it("retains annual tax context in partial years and protects CPP accumulation", async () => {
  const { ZERO_CANADIAN_TAX_INCOME } = await import("@/src/domain/projection/canadian-tax");
  const p = fireInputs(), r = request(p);
  p.startDate = "2026-07-01";
  p.person.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 100000;
  p.tax = { ...p.tax, limitations: ["full_tax_return_deductions_and_refundable_credits_not_modelled"], mode: "canadian_annual", source: "explicit_configuration", province: "ON", referenceYear: 2026, futureIndexingRate: 0,
    openingTaxYearBeforeProjectionMonth: { source: "explicit_configuration", calendarYear: 2026, throughMonth: 6, income: { ...ZERO_CANADIAN_TAX_INCOME, employment: 50000 } } };
  const point = calculateEmploymentIncome(p, r).points[0];
  expect(point.required.status, point.required.reason).toBe("available");
  const candidate = materializeIncomeCandidate(p, r, 40, point.required.annualGrossToday!);
  expect(candidate.tax).toEqual(p.tax);
  expect(calculateProjection(candidate).summary.endingFinancialAssetsToday).toBeCloseTo(point.terminalFinancialAssetsToday!, 2);
  // Benefits may begin only at valid CPP ages; move the entire synthetic horizon.
  p.person.currentAge += 20; p.person.retirementAge += 20; p.endAge += 20;
  p.person.employmentIncomePhases.forEach(x => { x.startAge += 20; x.endAge += 20; });
  p.spendingPhases.forEach(x => { x.startAge += 20; x.endAge += 20; });
  p.accounts.forEach(a => a.contributionPhases.forEach(x => { x.startAge += 20; x.endAge += 20; }));
  p.person.cpp.startAge = 60;
  const later = request(p); later.retirementAge = 62; later.career!.cppBenefitMultiplier = .5;
  expect(() => materializeIncomeCandidate(p, later, 61, 30000)).toThrow(/CPP adjustment unavailable/);
  later.career!.cppBenefitMultiplier = 1;
  expect(() => materializeIncomeCandidate(p, later, 61, 30000)).not.toThrow();
});

it("fails unfunded opening debt, protected reserves and terminal floors without consuming home equity", () => {
  const p = fireInputs(), r = request(p);
  p.accounts.forEach(a => { a.openingBalance = 0; });
  p.liabilities = [{ id: "synthetic-debt", label: "Synthetic debt", origin: "lunchmoney", openingBalance: 1000000, balanceAsOf: "2026-01-01", role: null, historicalPaymentHandling: "not_applicable", historicalMonthlyAverage: 0, treatment: { mode: "payoff_at_projection_start" } }];
  expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
  expect(calculateEmploymentIncome(p, r).points[0].livingCosts.status).toBe("not_found");
  p.liabilities = [];
  p.surplusAllocation.targetCashReserveToday = 1000000;
  expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
  p.surplusAllocation.targetCashReserveToday = 0;
  p.nonFinancialAssets = [{ id: "synthetic-home", label: "Synthetic home", origin: "projection_configuration", type: "primary_residence", openingValue: 10000000, annualAppreciation: 0, valueAsOf: "2026-01-01", availableForWithdrawals: false }];
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 1000000;
  expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
});

it("generates RRSP room from solved eligible earnings and retains pension adjustments", () => {
  const p = fireInputs(), r = request(p);
  p.accounts[1].type = "rrsp_rrif";
  r.career!.phases[0].annualPensionAdjustmentToday = 1000;
  r.career!.phases[0].annualOtherRoomReductionToday = 500;
  r.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 100, employerMonthlyAmountToday: 0, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic RRSP withholding" }];
  const candidate = materializeIncomeCandidate(p, r, 40, 30000);
  const annual = calculateProjection(candidate).annual.find(y => y.calendarYear === 2027)!;
  expect(annual.nominal.registeredAccountRoom!.rrsp.previousYearEligibleEarnedIncome).toBeCloseTo(30000, 2);
  expect(annual.nominal.registeredAccountRoom!.rrsp.pensionAdjustment).toBeCloseTo(1000, 2);
  expect(annual.nominal.registeredAccountRoom!.rrsp.otherRoomReduction).toBeCloseTo(500, 2);
  expect(annual.nominal.registeredAccountRoom!.rrsp.annualNewRoom).toBeCloseTo(3900, 2);
});

it("rejects excessive transition grids and unavailable payroll ages without inferring net income", () => {
  const p = fireInputs(), r = request(p);
  r.retirementAge = 66; p.endAge = 67;
  expect(calculateEmploymentIncome(p, r).points.every(p => p.required.reason.includes("18–64"))).toBe(true);
  p.person.retirementAge = 46;
  p.person.employmentIncomePhases[0].endAge = 46;
  p.spendingPhases[0].endAge = 67;
  expect(() => calculateEmploymentIncome(p, { ...r, stepMonths: 1 })).toThrow(/61 transition/);
});

it.each(["room", "cash", "reserve"] as const)("accepts later income transitions after optional %s constraints", async mode => {
  const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
  const p = constrainedSavingInputs(mode), r = request(p), before = structuredClone(p);
  const points = calculateEmploymentIncome(p, r).points;
  expect(points.slice(1).every(point => point.required.status === "available")).toBe(true);
  for (const point of points.slice(1)) {
    const active = materializeIncomeCandidate(p, r, point.age, point.required.annualGrossToday!);
    expect(calculateProjection(active).summary.endingFinancialAssetsToday).toBeCloseTo(point.terminalFinancialAssetsToday!, 2);
    expect(point.required.tested.some(t => !t.passes && t.failure?.date)).toBe(true);
  }
  expect(p).toEqual(before);
});

it("preserves quantified first failures for cap exhaustion, adjacent failure, withholding and debt", () => {
  const p = fireInputs(), r = request(p);
  p.accounts[0].openingBalance = 0;
  p.surplusAllocation.targetCashReserveToday = 1000000;
  p.surplusAllocation.reserveIndexingRate = 0;
  const later = calculateEmploymentIncome(p, r).points[1];
  expect(later.required.status).toBe("not_found");
  expect(later.required.tested.at(-1)!.failure).toMatchObject({ date: "2027-01", category: "reserve", shortfallToday: 928000 });
  expect(later.required.reason).toMatch(/does not prove impossibility/);
  expect(later.livingCosts.tested.filter(t => !t.passes).every(t => t.failure?.category === "living_costs")).toBe(true);
  p.surplusAllocation.targetCashReserveToday = 0;
  p.liabilities = [{ id: "synthetic-debt", label: "Synthetic debt", origin: "lunchmoney", openingBalance: 1000000, balanceAsOf: "2026-01-01", role: null, historicalPaymentHandling: "not_applicable", historicalMonthlyAverage: 0, treatment: { mode: "payoff_at_projection_start" } }];
  const debt = calculateEmploymentIncome(p, r).points[1].required.tested.at(-1)!.failure;
  expect(debt).toMatchObject({ date: "2026-01", category: "required_outflow" });
  expect(debt!.shortfallToday).toBeGreaterThan(0);
  p.liabilities = [];
  r.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 100, employerMonthlyAmountToday: 0, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic withholding" }];
  expect(calculateEmploymentIncome(p, r).points[0].required.tested[0].failure).toMatchObject({ date: "2026-01", category: "required_savings", shortfallToday: 100 });
});

it("rejects an immediate income transition before its salary replenishes the opening reserve", () => {
  const p = fireInputs(), r = request(p);
  p.accounts[0].openingBalance = 0;
  p.surplusAllocation.targetCashReserveToday = 1000;
  p.surplusAllocation.reserveIndexingRate = 0;
  const result = calculateEmploymentIncome(p, r);
  const first = result.points[0];
  expect(first.required.status).toBe("not_found");
  expect(first.required.tested.every(t => !t.passes && t.failure?.date === "2026-01" &&
    t.failure.category === "reserve" && t.failure.shortfallToday === 1000)).toBe(true);
  expect(first.livingCosts.status).toBe("available");
  expect(result.points[1].required.status).toBe("available");
  p.accounts[0].openingBalance = 1000;
  expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("available");
});

it("finds income with retirement reserve spend-down and still fails required outflows and terminal floors", () => {
  const p = fireInputs(), r = request(p);
  p.surplusAllocation.targetCashReserveToday = 20000;
  p.surplusAllocation.reserveIndexingRate = 0;
  p.accounts[1].openingBalance = 4000;
  const point = calculateEmploymentIncome(p, r).points[0];
  expect(point.required.status, point.required.reason).toBe("available");
  expect(point.required.annualGrossToday).toBe(point.livingCosts.annualGrossToday);
  const active = materializeIncomeCandidate(p, r, 40, point.required.annualGrossToday!);
  expect(evaluateCareerFunding(active, 40, 42, "accumulation", r.career!.phases).passes).toBe(true);
  expect(calculateProjection(active).summary.endingFinancialAssetsToday).toBeCloseTo(point.terminalFinancialAssetsToday!, 2);
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 1000000;
  expect(calculateEmploymentIncome(p, r).points[0].required.status).toBe("not_found");
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
  p.events.push({ id: "required-retirement-cost", label: "Synthetic required cost", calendarYear: 2028, month: 1, amountToday: 1000000, direction: "outflow" });
  expect(calculateEmploymentIncome(p, r).points[0].required.tested.at(-1)!.failure?.category).toBe("required_outflow");
});

it("preserves a multi-phase spending, mortgage and optional-saving ledger when career terms match", async () => {
  const { annualTaxCareerInputs } = await import("./fixtures/fire-milestones");
  const p = annualTaxCareerInputs();
  p.person.retirementAge = 43; p.endAge = 45;
  const payroll = estimateOntarioEmployment(100000);
  Object.assign(p.person.employmentIncomePhases[0], { endAge: 43, annualNetCashToday: payroll.annualNetCashToday,
    annualTaxableEmploymentIncomeToday: 100000, annualGrowth: .02,
    rrspRoomGeneration: { annualEligibleEarnedIncomeToday: 100000, annualPensionAdjustmentToday: 0, annualOtherRoomReductionToday: 0, annualGrowth: .02 } });
  p.accounts[1].contributionPhases[0].endAge = 43;
  p.accounts[1].contributionPhases[0].indexingRate = .03;
  p.accounts[1].contributionPhases[0].monthlyAmountToday = 100;
  p.spendingPhases = [
    { ...p.spendingPhases[0], id: "work-a", startAge: 40, endAge: 41, essentialMultiplier: 1.1 },
    { ...p.spendingPhases[1], id: "work-b", startAge: 41, endAge: 43, essentialMultiplier: .8, discretionaryMultiplier: 1.4 },
    { ...p.spendingPhases[2], id: "retired-a", startAge: 43, endAge: 44 },
    { ...p.spendingPhases[2], id: "retired-b", startAge: 44, endAge: 45, discretionaryMultiplier: .5 },
  ];
  const r = { ...request(p), retirementAge: 43 };
  r.career!.phases.forEach(x => { x.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
  const ledger = (input: typeof p) => {
    const months: Month[] = [];
    evaluateMilestoneFunding(input, { onMonth: m => months.push(m) });
    return months;
  };
  const ordinary = ledger(p);
  const candidate = materializeIncomeCandidate(p, r, 40.5, 100000);
  const matched = ledger(candidate);
  expect(matched).toHaveLength(60);
  // Labels identify materialized assumptions; compare actual monetary ledgers.
  for (let i = 0; i < matched.length; i++) {
    expect(matched[i].flow.income.employment).toBeCloseTo(ordinary[i].flow.income.employment, 6);
    for (const key of Object.keys(matched[i].flow.outflows) as Array<keyof typeof matched[number]["flow"]["outflows"]>) {
      expect(matched[i].flow.outflows[key]).toBeCloseTo(ordinary[i].flow.outflows[key], 6);
    }
    expect(matched[i].flow.balances.financialAssets).toBeCloseTo(ordinary[i].flow.balances.financialAssets, 6);
    expect(matched[i].flow.contributions.cashFunded).toBeCloseTo(ordinary[i].flow.contributions.cashFunded, 6);
  }
  expect(r.career!.phases.map(x => [x.essentialMultiplier, x.discretionaryMultiplier])).toEqual([[1.1, 1], [.8, 1.4]]);
  expect(r.career!.phases.every(x => x.surplusInvesting === "configured" && x.contributions.length === 0)).toBe(true);
  const result = calculateEmploymentIncome(p, r).points[0];
  expect(result.required.status, result.required.reason).toBe("available");
  const gross = result.required.annualGrossToday!;
  const passing = materializeIncomeCandidate(p, r, 40, gross);
  expect(evaluateCareerFunding(passing, 40, 43, "accumulation", r.career!.phases).passes).toBe(true);
  expect(evaluateCareerFunding(materializeIncomeCandidate(p, r, 40, gross - 100), 40, 43, "accumulation", r.career!.phases).passes).toBe(false);
  const first = ledger(passing)[0];
  expect(first.flow.income.employment / first.inflationFactor * 12).toBeCloseTo(result.required.annualNetCashToday!, 6);
  expect(result.required.annualNetCashToday).toBe(estimateOntarioEmployment(gross).annualNetCashToday);
  // Explicit spending and saving overrides affect only their selected interval/account.
  r.career!.phases[1].discretionaryMultiplier = 2;
  r.career!.phases[1].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 0, employerMonthlyAmountToday: 0,
    funding: "cash", requirement: "optional", sourceDescription: "Explicitly stop personal saving in this interval" }];
  const overridden = materializeIncomeCandidate(p, r, 40.5, 100000);
  expect(ledger(overridden).slice(0, 12)).toEqual(matched.slice(0, 12));
  expect(overridden.spendingPhases.find(x => x.startAge === 41)!.discretionaryMultiplier).toBe(2);
  expect(overridden.accounts[1].contributionPhases.find(x => x.startAge === 41)!.monthlyAmountToday).toBe(0);
  expect(overridden.spendingPhases.filter(x => x.startAge >= 43)).toEqual(candidate.spendingPhases.filter(x => x.startAge >= 43));
});

describe("final working month interpretation (#58)", () => {
  it("reconciles a one-month annualized spike and adjacent failure with ordinary annual-tax projection", async () => {
    const { nearFundedAnnualTaxInputs } = await import("./fixtures/fire-milestones");
    const p = nearFundedAnnualTaxInputs();
    const ordinary = calculateProjection(p);
    p.retirementRequirement.minimumEndingFinancialAssetsToday = ordinary.summary.endingFinancialAssetsToday! + 5000;
    const r = request(p); r.career = careerPreset(p, "reduced_income").careerTransition!;
    r.career.phases.forEach(x => { x.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
    r.maxAnnualGrossToday = 500000;
    const result = calculateEmploymentIncome(p, r);
    const final = result.points.at(-1)!, yearly = result.points.at(-2)!;
    expect(final.date).toBe("2027-12");
    expect(final.age).toBeCloseTo(42 - 1 / 12);
    expect(final.required.status).toBe("available");
    expect(final.required.annualGrossToday!).toBeGreaterThan(yearly.required.annualGrossToday!);
    const candidate = materializeIncomeCandidate(p, r, final.age, final.required.annualGrossToday!);
    const forward = calculateProjection(candidate);
    expect(Math.abs(forward.summary.endingFinancialAssetsToday! - final.terminalFinancialAssetsToday!)).toBeLessThanOrEqual(.01);
    type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
    const months: Month[] = [];
    evaluateMilestoneFunding(candidate, { onMonth: m => { if (m.age >= final.age - 1e-8 && m.working) months.push(m); } });
    expect(months).toHaveLength(1);
    expect(months[0].date).toBe(final.date);
    expect(months[0].flow.income.employment / months[0].inflationFactor).toBeCloseTo(final.required.annualNetCashToday! / 12, 2);
    expect(months[0].flow.outflows.unmetSpending).toBe(0);
    const lower = materializeIncomeCandidate(p, r, final.age, final.required.annualGrossToday! - 100);
    expect(calculateProjection(lower).summary.endingFinancialAssetsToday!).toBeLessThan(p.retirementRequirement.minimumEndingFinancialAssetsToday);
    // The ceiling is not income: restricting it below the verified boundary fails.
    const capped = calculateEmploymentIncome(p, { ...r, maxAnnualGrossToday: final.required.annualGrossToday! - 100 });
    expect(capped.points.at(-1)!.required.status).toBe("not_found");
    expect(capped.points.at(-1)!.required.annualGrossToday).toBeNull();
    expect(capped.points.at(-1)!.required.tested.at(-1)!.failure?.category).toBe("terminal_floor");
    const wider = calculateEmploymentIncome(p, { ...r, maxAnnualGrossToday: 600000 });
    expect(wider.points.at(-1)!.required.annualGrossToday).toBe(final.required.annualGrossToday);
  }, 30000);
});

it.each([5000, 150000])("explains front-loaded accumulation against a $%s terminal gap without changing funding rules", async gap => {
  const { annualTaxCareerInputs } = await import("./fixtures/fire-milestones");
  const p = annualTaxCareerInputs();
  p.person.retirementAge = 50; p.endAge = 85; p.liabilities = [];
  p.person.employmentIncomePhases[0].endAge = 50;
  p.accounts.forEach(a => a.contributionPhases.forEach(c => { c.endAge = 50; }));
  p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 50 },
    { ...p.spendingPhases[2], startAge: 50, endAge: 85 }];
  const baselineEnd = calculateProjection(p).summary.endingFinancialAssetsToday!;
  p.retirementRequirement.minimumEndingFinancialAssetsToday = baselineEnd + gap;
  const front = structuredClone(p);
  const employment = front.person.employmentIncomePhases[0];
  front.person.employmentIncomePhases = [
    { ...employment, id: "synthetic-extra-early-pay", endAge: 45, annualNetCashToday: employment.annualNetCashToday + 12000,
      annualTaxableEmploymentIncomeToday: employment.annualTaxableEmploymentIncomeToday! + 18000,
      rrspRoomGeneration: { ...employment.rrspRoomGeneration!, annualEligibleEarnedIncomeToday: employment.rrspRoomGeneration!.annualEligibleEarnedIncomeToday + 18000 } },
    { ...employment, startAge: 45 },
  ];
  front.accounts.find(a => a.id === "synthetic-tfsa")!.contributionPhases = [{
    ...front.accounts[1].contributionPhases[0], startAge: 40, endAge: 45, monthlyAmountToday: 1000, indexingRate: .02,
  }];
  type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
  const ledger = (input: typeof p, transitionAge = Infinity) => {
    const months: Month[] = [];
    evaluateMilestoneFunding(input, { cashConstrainedPersonalContributionsAtAge: age => age >= transitionAge, onMonth: m => months.push(m) });
    return months;
  };
  const original = ledger(p), accumulated = ledger(front);
  expect(accumulated[59].flow.balances.financialAssets).toBeGreaterThan(original[59].flow.balances.financialAssets);
  expect(evaluateMilestoneFunding(front, {}).terminalFinancialAssetsToday).toBeGreaterThan(baselineEnd);
  const salaries: number[][] = [];
  for (const plan of [p, front]) {
    const r = { ...request(plan), retirementAge: 50, maxAnnualGrossToday: 500000 };
    const selected = [45, 49].map(age => {
      const required = solveIncomeBoundary(r.maxAnnualGrossToday, 100, gross => evaluateCareerFunding(materializeIncomeCandidate(plan, r, age, gross), age, 50, "accumulation", r.career!.phases).passes);
      required.annualNetCashToday = estimateOntarioEmployment(required.annualGrossToday!).annualNetCashToday;
      const candidate = materializeIncomeCandidate(plan, r, age, required.annualGrossToday!);
      return { age, required, terminalFinancialAssetsToday: evaluateCareerFunding(candidate, age, 50, "accumulation", r.career!.phases).terminalFinancialAssetsToday };
    });
    salaries.push(selected.map(point => point.required.annualGrossToday!));
    for (const point of selected) {
      expect(point.required.status, point.required.reason).toBe("available");
      const candidate = materializeIncomeCandidate(plan, r, point.age, point.required.annualGrossToday!);
      const months = ledger(candidate, point.age), ordinary = ledger(plan);
      const transition = Math.round((point.age - 40) * 12);
      expect(months.slice(0, transition)).toEqual(ordinary.slice(0, transition));
      expect(months[transition].flow.income.employment / months[transition].inflationFactor * 12).toBeCloseTo(point.required.annualNetCashToday!, 2);
      // This assertion checks forward funding, not an inverse asset requirement.
      const fixedForward = evaluateMilestoneFunding(candidate, {});
      const forward = evaluateMilestoneFunding(candidate, { cashConstrainedPersonalContributionsAtAge: age => age >= point.age });
      if (plan === front && point.age === 49) {
        // The ordinary fixed plan funds optional saving even when career income is lower.
        // Compare both policies explicitly, rather than misdiagnosing a solver error.
        expect(fixedForward.terminalFinancialAssetsToday).toBeLessThan(forward.terminalFinancialAssetsToday);
        const fixedMonths = ledger(candidate);
        expect(fixedMonths.slice(transition).some((m, i) => m.flow.contributions.cashFunded > months[transition + i].flow.contributions.cashFunded)).toBe(true);
      }
      expect(Math.abs(forward.terminalFinancialAssetsToday - point.terminalFinancialAssetsToday!)).toBeLessThanOrEqual(.01);
      expect(forward.terminalFinancialAssetsToday).toBeGreaterThanOrEqual(plan.retirementRequirement.minimumEndingFinancialAssetsToday - .01);
      const lower = materializeIncomeCandidate(plan, r, point.age, point.required.annualGrossToday! - 100);
      expect(evaluateCareerFunding(lower, point.age, 50, "accumulation", r.career!.phases).passes).toBe(false);
      expect(months.every(m => m.flow.outflows.unmetSpending === 0)).toBe(true);
    }
  }
  expect(salaries[0][1]).toBeGreaterThan(salaries[0][0]);
  expect(salaries[1][0]).toBeLessThan(salaries[0][0]);
  expect(salaries[1][1]).toBeLessThan(salaries[0][1]);
}, 30000);

// Fixed-salary decisions use forward ledgers, independently of inverse bounds.
import { calculateJobEvaluation, materializeEarlySaving, type JobEvaluationRequest } from "@/src/domain/projection/employment-income";
function jobRequest(p = fireInputs()): JobEvaluationRequest {
  const r = request(p);
  r.career!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  return { ...r, annualSalary: 30000, jobAge: p.person.currentAge, extraMonthlySaving: 0 };
}
describe("job salary and funded earlier saving", () => {
  it("tests the supported endpoint after a fractional job-change age", () => {
    const p = fireInputs();
    p.accounts.forEach(a => { a.openingBalance = 0; });
    p.person.employmentIncomePhases.forEach(phase => { phase.annualNetCashToday = 12000; });
    p.surplusAllocation.excess = { mode: "retain_as_cash" };
    const r = { ...jobRequest(p), annualSalary: 14000, jobAge: 40.5, retirementAge: 42 };
    const result = calculateJobEvaluation(p, r).job!.currentPlan;
    expect(result.tested.map(t => t.retirementAge)).toEqual([41.5, 42, 42.5, 43.5, 44]);
    expect(result.tested.slice(0, -1).every(t => t.status === "shortfall")).toBe(true);
    const candidate = materializeIncomeCandidate(p, { ...r, retirementAge: 44 }, r.jobAge, r.annualSalary);
    const forward = evaluateCareerFunding(candidate, r.jobAge, 44, "accumulation", careerPhasesForInterval(r.career!, r.jobAge, 44));
    expect(forward.passes).toBe(true);
    expect(forward.terminalFinancialAssetsToday).not.toBeNull();
    expect(result.tested.at(-1)!.terminalFinancialAssetsToday).toBeCloseTo(forward.terminalFinancialAssetsToday!, 2);
    expect(result.earliestRetirementAge).toBe(44);
    expect(result.lastRetirementAge).toBe(44);
  });

  it("evaluates the actual salary, reconciles forward pay/deposits and verifies earlier annual failures", () => {
    const p = fireInputs(), r = jobRequest(p);
    p.accounts[0].openingBalance = 0; p.accounts[1].openingBalance = 0;
    const result = calculateJobEvaluation(p, r).job!.currentPlan;
    expect(result.target.annualTakeHome).toBe(estimateOntarioEmployment(r.annualSalary).annualNetCashToday);
    const candidate = materializeIncomeCandidate(p, r, r.jobAge, r.annualSalary);
    let deposited = 0;
    const forward = evaluateMilestoneFunding(candidate, { cashConstrainedPersonalContributionsAtAge: age => age >= r.jobAge, onMonth: m => {
      if (m.age < r.retirementAge) deposited += m.flow.income.employment / m.inflationFactor;
    } });
    expect(deposited).toBeCloseTo(result.target.annualTakeHome! * 2, 2);
    expect(result.target.terminalFinancialAssetsToday).toBeCloseTo(forward.terminalFinancialAssetsToday, 2);
    expect(result.earliestRetirementAge).not.toBeNull();
    expect(result.tested.at(-1)!.status).toBe("funded");
    expect(result.tested.slice(0, -1).every(t => t.status === "shortfall")).toBe(true);
    expect(calculateJobEvaluation(p, { ...r, maxAnnualGrossToday: 1000 }).job).toEqual(calculateJobEvaluation(p, r).job && { ...calculateJobEvaluation(p, r).job!, request: { ...r, maxAnnualGrossToday: 1000 } });
  });
  it("finds later retirement beyond the original goal and does not invent a date for low income", () => {
    const p = fireInputs(), r = jobRequest(p);
    p.accounts.forEach(a => { a.openingBalance = 0; });
    r.annualSalary = 18000;
    const result = calculateJobEvaluation(p, r).job!.currentPlan;
    expect(result.target.status).toBe("shortfall");
    expect(result.earliestRetirementAge).toBeGreaterThan(42);
    const no = calculateJobEvaluation(p, { ...r, annualSalary: 0 }).job!.currentPlan;
    expect(no.earliestRetirementAge).toBeNull();
    expect(no.tested.every(t => t.status === "shortfall")).toBe(true);
  });
  it("retains opening reserve and rejects unsupported terms without salary extrapolation", () => {
    const p = fireInputs(), r = jobRequest(p);
    p.accounts[0].openingBalance = 0; p.surplusAllocation.targetCashReserveToday = 1000;
    expect(calculateJobEvaluation(p, r).job!.currentPlan.target.failure?.category).toBe("reserve");
    expect(calculateJobEvaluation(p, { ...r, career: null }).job!.currentPlan.target.status).toBe("unavailable");
    r.career!.phases[0].employment = { mode: "net_override", annualNetCashToday: 20000, annualTaxableEmploymentIncomeToday: 30000, annualEligibleEarnedIncomeToday: 30000 };
    expect(calculateJobEvaluation(p, r).job!.currentPlan.earliestRetirementAge).toBeNull();
    expect(() => calculateJobEvaluation(p, { ...r, retirementAge: 66 })).toThrow(/65/);
  });
  it("adds only cash-funded extra deposits, preserves original indexed deposits, and never double counts surplus", () => {
    const p = fireInputs(), r = { ...jobRequest(p), jobAge: 41, extraMonthlySaving: 100 };
    p.accounts[1].contributionPhases[0].monthlyAmountToday = 50;
    p.accounts[1].contributionPhases[0].indexingRate = .03;
    p.annualInflation = .02;
    p.surplusAllocation.excess = { mode: "retain_as_cash" };
    const original = structuredClone(p);
    const modified = materializeEarlySaving(p, 41, 100);
    const deposits = (input: typeof p) => {
      const amounts: number[] = [];
      evaluateMilestoneFunding(structuredClone(input), { onMonth: m => amounts.push((m.flow.accountContributions[p.accounts[1].id] ?? 0) / m.inflationFactor) });
      return amounts;
    };
    const before = deposits(p), after = deposits(modified);
    before.forEach((n, i) => expect(after[i] - n).toBeCloseTo(i < 12 ? 100 : 0, 2));
    const result = calculateJobEvaluation(p, r).job!.earlySaving!;
    expect(result.status, result.reason).toBe("funded");
    expect(result.monthlyAdded).toBeCloseTo(100, 2);
    expect(result.comparison).not.toBeNull();
    expect(p).toEqual(original);
    p.surplusAllocation.excess = { mode: "allocate_through_contribution_waterfall" };
    p.contributionWaterfall.mode = "canonical";
    p.contributionWaterfall.surplusDestinationAccountIds = [p.accounts[1].id];
    const swept = calculateJobEvaluation(p, r).job!.earlySaving!;
    expect(swept.status, swept.reason).toBe("not_funded");
    expect(swept.monthlyMissing).toBeCloseTo(100, 2);
    expect(swept.comparison).toBeNull();
  });
  it("does not fund extra saving with investments, exhausted room or fictitious income", () => {
    const p = fireInputs(), r = { ...jobRequest(p), jobAge: 41, extraMonthlySaving: 1000 };
    p.person.employmentIncomePhases[0].annualNetCashToday = 12000;
    p.surplusAllocation.excess = { mode: "retain_as_cash" };
    const noCash = calculateJobEvaluation(p, r).job!.earlySaving!;
    expect(noCash.status, noCash.reason).toBe("not_funded");
    expect(noCash.comparison).toBeNull();
    p.person.employmentIncomePhases[0].annualNetCashToday = 100000;
    p.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 0;
    const noRoom = calculateJobEvaluation(p, { ...r, extraMonthlySaving: 10000 }).job!.earlySaving!;
    expect(noRoom.status, noRoom.reason).toBe("not_funded");
    expect(noRoom.comparison).toBeNull();
  });
});

it("funded early investment advances retirement while delaying a well-paid job can worsen the goal", () => {
  const p = fireInputs();
  p.person.retirementAge = 50; p.endAge = 65;
  p.person.employmentIncomePhases[0].endAge = 50;
  p.person.employmentIncomePhases[0].annualNetCashToday = 48000;
  p.spendingPhases[0].endAge = 65;
  p.accounts.forEach(a => { a.openingBalance = 0; a.contributionPhases.forEach(c => { c.endAge = 50; }); });
  p.accounts[1].annualReturn = .08;
  p.monthlyEssentialSpendingToday = 2000;
  p.surplusAllocation.excess = { mode: "retain_as_cash" };
  const r = { ...jobRequest(p), retirementAge: 55, annualSalary: 40000, jobAge: 45, extraMonthlySaving: 500 };
  const result = calculateJobEvaluation(p, r).job!;
  expect(result.currentPlan.earliestRetirementAge).toBe(57);
  expect(result.earlySaving!.status).toBe("funded");
  expect(result.earlySaving!.comparison!.earliestRetirementAge).toBe(53);
  expect(result.currentPlan.target.status).toBe("shortfall");
  expect(result.earlySaving!.comparison!.target.status).toBe("funded");
  const modified = materializeEarlySaving(p, 45, 500);
  for (const [plan, retirementAge, passes] of [[p, 56, false], [p, 57, true], [modified, 52, false], [modified, 53, true]] as const) {
    const terms = { ...r, retirementAge };
    const candidate = materializeIncomeCandidate(plan, terms, 45, 40000);
    const forward = evaluateCareerFunding(candidate, 45, retirementAge, "accumulation", careerPhasesForInterval(r.career!, 45, retirementAge));
    expect(forward.passes).toBe(passes);
  }
  const lowerCurrentIncome = fireInputs();
  lowerCurrentIncome.accounts.forEach(a => { a.openingBalance = 0; });
  lowerCurrentIncome.person.employmentIncomePhases[0].annualNetCashToday = 12000;
  const now = calculateJobEvaluation(lowerCurrentIncome, jobRequest(lowerCurrentIncome)).job!.currentPlan;
  const later = calculateJobEvaluation(lowerCurrentIncome, { ...jobRequest(lowerCurrentIncome), jobAge: 41 }).job!.currentPlan;
  expect(now.target.status).toBe("funded");
  expect(later.target.status).toBe("shortfall");
  expect(later.waitYears).toBeNull();
});

it("reconciles realistic annual-tax job deposits and cash saving with an independent forward ledger", async () => {
  const { annualTaxCareerInputs } = await import("./fixtures/fire-milestones");
  const p = annualTaxCareerInputs();
  const r = { ...jobRequest(p), jobAge: 50, retirementAge: 65, annualSalary: 90000 };
  const job = calculateJobEvaluation(p, r).job!.currentPlan;
  const candidate = materializeIncomeCandidate(p, r, 50, 90000);
  let employment = 0, investments = 0, cash = 0, months = 0;
  const forward = evaluateMilestoneFunding(candidate, { cashConstrainedPersonalContributionsAtAge: age => age >= 50, onMonth: m => {
    if (m.age >= 50 && m.age < 65) {
      employment += m.flow.income.employment / m.inflationFactor;
      investments += (Object.values(m.flow.accountContributions).reduce((a, b) => a + b, 0) + (m.flow.accountSurplusAllocations["synthetic-taxable"] ?? 0)) / m.inflationFactor;
      cash += m.flow.surplusAllocation.retainedAsCash / m.inflationFactor;
      months++;
    }
  } });
  expect(months).toBe(180);
  expect(job.target.annualTakeHome).toBe(estimateOntarioEmployment(90000).annualNetCashToday);
  expect(employment).toBeCloseTo(job.target.annualTakeHome! * 15, 2);
  expect(job.target.monthlyInvested).toBeGreaterThan(0);
  expect(job.target.monthlyInvested).toBeCloseTo(investments / months, 2);
  expect(job.target.monthlyCashSaved).toBeCloseTo(cash / months, 2);
  expect(job.target.terminalFinancialAssetsToday).toBeCloseTo(forward.terminalFinancialAssetsToday, 2);
});

it("uses simple personal saving routes and treats insufficient withholding as a shortfall", async () => {
  const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
  const p = constrainedSavingInputs("cash");
  p.accounts[1].contributionPhases[0].monthlyAmountToday = 50;
  const result = calculateJobEvaluation(p, { ...jobRequest(p), jobAge: 41, extraMonthlySaving: 100 }).job!;
  expect(result.earlySaving!.status, result.earlySaving!.reason).toBe("funded");
  expect(result.earlySaving!.monthlyAdded).toBeCloseTo(100, 2);
  const other = fireInputs(), r = jobRequest(other);
  r.career!.phases[0].contributions = [{ accountId: other.accounts[1].id, monthlyAmountToday: 5000, employerMonthlyAmountToday: 0, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic withholding" }];
  const low = calculateJobEvaluation(other, r).job!.currentPlan;
  expect(low.target.status).toBe("shortfall");
  expect(low.target.failure?.category).toBe("required_savings");
  expect(low.earliestRetirementAge).toBeNull();
});

import { fundOpeningReserve, openingReserveShortfall } from "@/src/domain/projection/calculate";
describe("job cash readiness versus retirement", () => {
  it.each([.01, 1000, 100000])("funds a one-time $%s opening reserve without hiding the actual result", gap => {
    const p = fireInputs(), r = jobRequest(p);
    p.surplusAllocation.reserveIndexingRate = 0;
    p.surplusAllocation.targetCashReserveToday = p.accounts[0].openingBalance + gap;
    const original = structuredClone(p);
    const result = calculateJobEvaluation(p, r).job!;
    expect(result.currentPlan.target.failure?.category).toBe("reserve");
    expect(result.currentPlan.target.failure?.shortfallToday).toBeCloseTo(gap, 8);
    const conditional = result.reserveFunding!;
    expect(conditional.amountToday).toBeCloseTo(gap, 2);
    expect(conditional.comparison.target.status).toBe("funded");
    expect(conditional.comparison.earliestRetirementAge).not.toBeNull();
    const topped = fundOpeningReserve(p);
    expect(topped.deposits.reduce((sum, d) => sum + d.amount, 0)).toBeCloseTo(gap, 2);
    expect(openingReserveShortfall(topped.inputs)).toBe(0);
    const candidate = materializeIncomeCandidate(topped.inputs, r, r.jobAge, r.annualSalary);
    const months: Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0][] = [];
    const forward = evaluateCareerFunding(candidate, r.jobAge, r.retirementAge, "accumulation", r.career!.phases, m => months.push(m));
    expect(forward.passes).toBe(true);
    expect(forward.terminalFinancialAssetsToday).toBe(conditional.comparison.target.terminalFinancialAssetsToday);
    expect(months.filter(m => m.working).every(m => m.reserveShortfall === 0)).toBe(true);
    expect(p).toEqual(original);
    if (gap <= 1000) expect(result.currentPlan.waiting.find(x => x.trial.status === "funded")?.jobAge).toBe(41);
    const later = calculateJobEvaluation(p, { ...r, jobAge: 41 }).job!;
    expect(later.reserveFunding).toBeUndefined();
  });
  it("retains later spending and reserve failures after the explicit top-up", () => {
    const p = fireInputs(), r = jobRequest(p);
    p.surplusAllocation.targetCashReserveToday = 21000;
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 1000000;
    expect(calculateJobEvaluation(p, r).job!.reserveFunding!.comparison.target.failure?.category).toBe("terminal_floor");
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
    r.annualSalary = 0;
    const failed = calculateJobEvaluation(p, r).job!.reserveFunding!.comparison.target;
    expect(failed.status).toBe("shortfall");
    expect(["reserve", "withdrawals"]).toContain(failed.failure?.category);
    p.surplusAllocation.targetCashReserveToday = 0;
    expect(calculateJobEvaluation(p, r).job!.reserveFunding).toBeUndefined();
  });
  it.each([true, false])("does not count shared operating/reserve cash twice (shared %s)", async shared => {
    const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
    const p = constrainedSavingInputs("cash");
    if (p.savingsPolicy.mode !== "simple") throw new Error("simple fixture required");
    p.accounts[0].openingBalance = 0;
    p.savingsPolicy.operatingCashTarget = { targetToday: 2000, indexingRate: 0 };
    p.surplusAllocation.targetCashReserveToday = 1000;
    if (!shared) {
      const reserve = { ...structuredClone(p.accounts[0]), id: "synthetic-reserve" };
      p.accounts.push(reserve);
      p.savingsPolicy.reserveAccountIds = p.surplusAllocation.reserveAccountIds = [reserve.id];
      p.savingsPolicy.reserveRefillAccountId = p.surplusAllocation.reserveRefillAccountId = reserve.id;
    }
    const topped = fundOpeningReserve(p);
    expect(topped.amount).toBe(shared ? 2000 : 3000);
    expect(openingReserveShortfall(topped.inputs)).toBe(0);
    expect(topped.inputs.accounts.reduce((n, a) => n + a.openingBalance, 0) - p.accounts.reduce((n, a) => n + a.openingBalance, 0)).toBe(topped.amount);
  });
});

it("keeps fractional opening and retirement ages in the reserve hypothetical", () => {
  const p = fireInputs();
  p.person.currentAge = 40.5;
  p.startDate = "2026-07-01";
  p.person.employmentIncomePhases[0].startAge = 40.5;
  p.spendingPhases[0].startAge = 40.5;
  p.accounts[1].contributionPhases[0].startAge = 40.5;
  p.surplusAllocation.targetCashReserveToday = 21000;
  const r = { ...jobRequest(p), retirementAge: 42.5 };
  const job = calculateJobEvaluation(p, r).job!;
  expect(job.currentPlan.target.failure?.date).toBe("2026-07");
  expect(job.reserveFunding!.comparison.target).toMatchObject({ retirementAge: 42.5, status: "funded" });
  expect(job.reserveFunding!.comparison.earliestRetirementAge).toBe(41.5);
});

it("solves an affordable saving increase and rechecks the adjacent lower amount", () => {
  const p = fireInputs();
  p.person.retirementAge = 45; p.endAge = 50;
  p.person.employmentIncomePhases[0].endAge = 45;
  p.person.employmentIncomePhases[0].annualNetCashToday = 48000;
  p.spendingPhases[0].endAge = 50;
  p.accounts.forEach(a => { a.openingBalance = 0; a.contributionPhases.forEach(c => { c.endAge = 45; }); });
  p.accounts[1].type = "non_registered";
  p.accounts[1].annualReturn = .08;
  p.monthlyEssentialSpendingToday = 2000;
  p.surplusAllocation.excess = { mode: "retain_as_cash" };
  const r = { ...jobRequest(p), retirementAge: 46, annualSalary: 30000, jobAge: 43, extraMonthlySaving: 0, solveEarlySaving: true };
  const original = structuredClone(p);
  const job = calculateJobEvaluation(p, r).job!;
  expect(job.currentPlan.target.status).toBe("shortfall");
  expect(job.savingNeeded?.status, job.savingNeeded?.reason).toBe("available");
  const monthly = job.savingNeeded!.monthlyToday!;
  expect(monthly).toBeGreaterThan(0);
  expect(job.earlySaving?.status, job.earlySaving?.reason).toBe("funded");
  expect(job.earlySaving?.comparison?.target.status).toBe("funded");
  for (const [amount, passes] of [[monthly, true], [monthly - 1, false]] as const) {
    const plan = materializeIncomeCandidate(materializeEarlySaving(p, r.jobAge, amount), r, r.jobAge, r.annualSalary);
    expect(evaluateCareerFunding(plan, r.jobAge, r.retirementAge, "accumulation", careerPhasesForInterval(r.career!, r.jobAge, r.retirementAge)).passes).toBe(passes);
  }
  expect(p).toEqual(original);
});

it("shares only a job whose ordinary monthly ledger matches and keeps the original plan intact", () => {
  const p = fireInputs(), original = structuredClone(p), r = jobRequest(p);
  const job = calculateJobEvaluation(p, r).job!;
  expect(job.sharedInputs, job.sharedInputsReason).toBeDefined();
  expect(calculateProjection(job.sharedInputs!).summary.endingFinancialAssetsToday).toBeCloseTo(job.currentPlan.target.terminalFinancialAssetsToday!, 2);
  expect(p).toEqual(original);
});

it.each([0, 100])("reconciles shared Barista readiness and a verified retirement budget (%s discretionary)", async discretionary => {
  const { POST } = await import("@/app/api/v1/projections/route");
  const { calculateRetirementReadiness } = await import("@/src/domain/projection/fire-milestones");
  const { scaleRetirementSpending } = await import("@/src/domain/projection/spending-capacity");
  const p = fireInputs();
  p.accounts[0].openingBalance = 0;
  p.monthlyDiscretionarySpendingToday = discretionary;
  if (discretionary) p.spendingPhases = [
    { ...p.spendingPhases[0], endAge: 42 },
    { ...p.spendingPhases[0], id: "synthetic-retirement", startAge: 42, source: "explicit_configuration" },
  ];
  const original = structuredClone(p);
  const r = { ...jobRequest(p), career: careerPreset(p, "barista").careerTransition!, annualSalary: 6000, solveEarlySaving: true };
  r.career.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 6000 }; });
  const post = async (payload: unknown) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify(payload) }));
    expect(response.status).toBe(200);
    return response.json();
  };
  const { job } = await post({ inputs: p, jobEvaluation: r });
  expect(job.currentPlan.target.status).toBe("funded");
  expect(job.sharedInputs, job.sharedInputsReason).toBeDefined();
  const shared = job.sharedInputs;
  const saved = structuredClone(shared);
  let workingWithdrawals = 0;
  const ordinary = evaluateMilestoneFunding(shared, { onMonth: m => { if (m.working) workingWithdrawals += m.flow.withdrawals.total; } });
  expect(workingWithdrawals).toBeGreaterThan(0);
  expect(ordinary.complete && ordinary.terminalFloorMet).toBe(true);
  expect(ordinary.terminalFinancialAssetsToday).toBeCloseTo(job.currentPlan.target.terminalFinancialAssetsToday, 2);
  const projection = await post({ inputs: shared });
  expect(projection.summary.endingFinancialAssetsToday).toBeCloseTo(ordinary.terminalFinancialAssetsToday, 2);
  const readiness = (await post({ inputs: shared, retirementReadiness: true })).active;
  expect(readiness.status).toBe("funded");
  expect(readiness.failure).toBeNull();
  expect(readiness.requirement).toEqual(projection.retirementRequirement);
  if (discretionary) {
    expect(readiness.spending).not.toBeNull();
    const adjusted = scaleRetirementSpending(shared, readiness.spending.phases.map((phase: { phaseId: string }) => phase.phaseId), readiness.spending.scale);
    const verified = evaluateMilestoneFunding(adjusted, {});
    expect(verified.complete && verified.terminalFloorMet).toBe(true);
    expect(verified.terminalFinancialAssetsToday).toBeCloseTo(readiness.spending.terminalFinancialAssetsToday, 2);
  }
  // The same withdrawals still invalidate Full FIRE's unchanged accumulation.
  expect(evaluateCareerFunding(shared, 42, 42, "full").failure?.category).toBe("withdrawals");
  const reserveGap = structuredClone(shared);
  reserveGap.surplusAllocation.targetCashReserveToday = 1;
  expect(calculateRetirementReadiness(reserveGap).active).toMatchObject({ status: "blocked", failure: { category: "reserve" } });
  const unfunded = structuredClone(shared);
  unfunded.accounts.forEach((a: { openingBalance: number }) => { a.openingBalance = 0; });
  expect(calculateRetirementReadiness(unfunded).active).toMatchObject({ status: "blocked", failure: { category: "required_outflow" } });
  const terminalGap = structuredClone(shared);
  terminalGap.retirementRequirement.minimumEndingFinancialAssetsToday = ordinary.terminalFinancialAssetsToday + 1000;
  const terminalReadiness = calculateRetirementReadiness(terminalGap).active;
  expect(terminalReadiness.status).not.toBe("funded");
  expect(terminalReadiness.failure?.category).toBe("terminal_floor");
  expect(shared).toEqual(saved);
  expect(p).toEqual(original);
});
