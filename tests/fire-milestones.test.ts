import { describe, expect, it, vi } from "vitest";
import { calculateFireMilestones, evaluateFireCandidate, materializeFireCandidate, parseFireMilestoneRequest, searchFireCandidates } from "@/src/domain/projection/fire-milestones";
import { calculateProjection, evaluateMilestoneFunding, type ComparisonProjectionOptions } from "@/src/domain/projection/calculate";
import { fireInputs, fireRequest, zeroWorkBoundaryInputs } from "./fixtures/fire-milestones";
import { projectionFixture } from "./fixtures/projection";


describe("conditional FIRE candidate simulation", () => {
  it("recognizes modeled-start Full FIRE without employment or an extra accumulation month", () => {
    const p = fireInputs();
    const before = structuredClone(p);
    const r = fireRequest(p);
    const result = calculateFireMilestones(p, r);
    expect(result.results.map(r => r.status)).toEqual(["met_at_start", "met_at_start", "met_at_start"]);
    const candidate = materializeFireCandidate(p, r, "full", 40);
    const projection = calculateProjection(candidate);
    expect(projection.annual.every(y => y.real.income.employment === 0)).toBe(true);
    expect(projection.retirementSnapshot.flowPeriod.kind).toBe("projection_start");
    expect(projection.retirementSnapshot.real.balances.financialAssets).toBe(120000);
    expect(evaluateFireCandidate(p, r, "full", 40).terminalFinancialAssetsToday).toBe(projection.summary.endingFinancialAssetsToday);
    expect(p).toEqual(before);
  });
  it.each(["full", "coast", "barista"] as const)("rejects retroactive CPP changes for %s and preserves supported accumulation", kind => {
    const p = fireInputs();
    p.person.currentAge = 60;
    p.person.retirementAge = 62;
    p.endAge = 64;
    p.person.cpp.startAge = 60;
    p.person.cpp.monthlyAmountAt65Today = 1000;
    p.person.employmentIncomePhases.forEach(phase => { phase.startAge += 20; phase.endAge += 20; });
    p.spendingPhases.forEach(phase => { phase.startAge += 20; phase.endAge += 20; });
    p.accounts.forEach(account => account.contributionPhases.forEach(phase => { phase.startAge += 20; phase.endAge += 20; }));
    const r = { ...fireRequest(p), retirementAge: 62 };
    const before = structuredClone(p);
    type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
    const prefix = (inputs: typeof p) => {
      const months: Month[] = [];
      evaluateMilestoneFunding(structuredClone(inputs), { onMonth: month => { if (month.age < 61 - 1e-8) months.push(month); } });
      return months;
    };
    const expected = prefix(p);
    expect(expected).toHaveLength(12);
    expect(expected.reduce((total, month) => total + month.flow.income.cpp, 0)).toBeGreaterThan(0);
    expect(prefix(materializeFireCandidate(p, r, kind, 61))).toEqual(expected);
    if (kind === "full") r.fullCppBenefitMultiplier = .5;
    else r[kind]!.cppBenefitMultiplier = .5;
    expect(() => materializeFireCandidate(p, r, kind, 61)).toThrow(/CPP adjustment unavailable/);
    // The opening candidate has no accumulation prefix to alter.
    expect(() => materializeFireCandidate(p, r, kind, 60)).not.toThrow();
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
    const result = calculateFireMilestones(p, r).results.find(result => result.kind === kind)!;
    expect(result.status).toBe("unavailable");
    expect(result.candidate).toBeNull();
    expect(result.reason).toMatch(/CPP is payable before this transition/);
    expect(result.tested.map(candidate => candidate.age)).toEqual([60]);
    expect(result.tested[0].passes).toBe(false);
    p.retirementRequirement = before.retirementRequirement;
    expect(p).toEqual(before);
    // Month-end benefit timing also reaches the claim age at the boundary.
    p.person.cpp.startAge = 61;
    expect(() => materializeFireCandidate(p, r, kind, 61)).toThrow(/CPP adjustment unavailable/);
    p.person.cpp.startAge = 62;
    expect(() => materializeFireCandidate(p, r, kind, 61)).not.toThrow();
  });
  it("finds the first passing month and independently verifies every earlier monthly candidate", () => {
    const p = fireInputs();
    p.accounts[1].openingBalance = 0;
    p.accounts[0].openingBalance = 12000;
    const r = { ...fireRequest(p), stepMonths: 1 };
    const result = calculateFireMilestones(p, r).results.find(x => x.kind === "full")!;
    expect(result.status, result.reason).toBe("future");
    expect(result.candidate!.date).not.toBe("2026-01");
    for (let month = 0; month < Math.round((result.candidate!.age - 40) * 12); month++) {
      const projection = calculateProjection(materializeFireCandidate(p, r, "full", 40 + month / 12));
      expect(projection.annual.some(y => y.real.outflows.unmetSpending > .005) || (projection.summary.endingFinancialAssetsToday ?? 0) < p.retirementRequirement.minimumEndingFinancialAssetsToday).toBe(true);
    }
    const pass = calculateProjection(materializeFireCandidate(p, r, "full", result.candidate!.age));
    expect(pass.annual.every(y => y.real.outflows.unmetSpending <= .005)).toBe(true);
    expect(result.tested.slice(0, -1).every(c => !c.passes)).toBe(true);
  });
  it("handles infeasible and unavailable employment without treating retirement as Coast", () => {
    const p = fireInputs();
    const r = fireRequest(p);
    r.coast!.phases[0].employment = { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 };
    const result = calculateFireMilestones(p, r);
    expect(result.results[0]).toMatchObject({ status: "not_found", candidate: null });
    expect(result.results[2].candidate!.age).toBe(40);
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
    expect(calculateFireMilestones(p, r).results.every(x => x.status === "not_found")).toBe(true);
    r.barista = null;
    expect(calculateFireMilestones(p, r).results[1].status).toBe("unavailable");
  });
  it("does not skip a feasible island when feasibility is non-monotonic", () => {
    const states = [false, true, false, true];
    const result = searchFireCandidates([0, 1, 2, 3], age => ({ age, date: String(age), passes: states[age], reason: null, terminalFinancialAssetsToday: 0, provisionalTax: false }));
    expect(result.candidate!.age).toBe(1);
    expect(result.tested.map(x => x.age)).toEqual([0, 1]);
  });
  it("preserves accumulation and separates explicit return stress from constant baseline", () => {
    const p = fireInputs();
    p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2026, annualReturn: -.9 }] };
    const r = fireRequest(p);
    const result = calculateFireMilestones(p, r);
    expect(result.stressConfigured).toBe(true);
    expect(result.results).toHaveLength(6);
    expect(result.results[2].candidate!.age).toBe(40);
    expect(result.results[5].status).not.toBe("met_at_start");
    const candidate = materializeFireCandidate(p, r, "barista", 41);
    expect(candidate.person.employmentIncomePhases[0]).toEqual({ ...p.person.employmentIncomePhases[0], endAge: 41 });
    expect(candidate.accounts[1].contributionPhases[0]).toEqual({ ...p.accounts[1].contributionPhases[0], endAge: 41 });
  });
  it("checks reserve, terminal floor, CPP sensitivity, tax composition and debt through the engine", () => {
    const p = fireInputs();
    const r = fireRequest(p);
    const original = evaluateFireCandidate(p, r, "full", 40);
    p.surplusAllocation.targetCashReserveToday = 200000;
    expect(evaluateFireCandidate(p, r, "full", 40).reason).toMatch(/reserve/);
    p.surplusAllocation.targetCashReserveToday = 0;
    p.person.cpp.startAge = 60;
    p.person.currentAge = 60;
    p.person.retirementAge = 62;
    p.endAge = 64;
    p.person.employmentIncomePhases[0].startAge = 60;
    p.person.employmentIncomePhases[0].endAge = 62;
    p.spendingPhases[0].startAge = 60;
    p.spendingPhases[0].endAge = 64;
    p.accounts[1].contributionPhases[0].startAge = 60;
    p.accounts[1].contributionPhases[0].endAge = 62;
    r.retirementAge = 62;
    const withCpp = evaluateFireCandidate(p, r, "full", 60);
    r.fullCppBenefitMultiplier = 0;
    expect(evaluateFireCandidate(p, r, "full", 60).terminalFinancialAssetsToday).toBeLessThan(withCpp.terminalFinancialAssetsToday!);
    const taxed = fireInputs();
    taxed.accounts[1].type = "rrsp_rrif";
    expect(evaluateFireCandidate(taxed, fireRequest(taxed), "full", 40).terminalFinancialAssetsToday).toBeLessThan(original.terminalFinancialAssetsToday!);
    const debt = fireInputs();
    debt.liabilities = [{ id: "synthetic-debt", label: "Synthetic debt", openingBalance: 200000, origin: "lunchmoney", balanceAsOf: "2026-01-01", role: null, historicalPaymentHandling: "not_applicable", historicalMonthlyAverage: 0, treatment: { mode: "payoff_at_projection_start" } }];
    expect(evaluateFireCandidate(debt, fireRequest(debt), "full", 40).passes).toBe(false);
  });
  it("rejects invalid configuration and bounds search cost", () => {
    expect(() => parseFireMilestoneRequest({ ...fireRequest(), stepMonths: 0 })).toThrow(/spacing/);
    expect(() => parseFireMilestoneRequest({ ...fireRequest(), fullCppBenefitMultiplier: 2 })).toThrow(/multiplier/);
    expect(() => calculateFireMilestones(fireInputs(), { ...fireRequest(), retirementAge: 41.01 })).toThrow(/align/);
    const p = structuredClone(projectionFixture);
    p.person.currentAge = 18;
    p.person.retirementAge = 100;
    expect(() => calculateFireMilestones(p, { ...fireRequest(), retirementAge: 95, stepMonths: 1 })).toThrow(/601/);
  });
});

it("agrees with career comparison on Coast and Barista and checks required workplace saving", async () => {
  const { calculateComparison } = await import("@/src/domain/scenario/comparison");
  const p = fireInputs();
  const r = fireRequest(p);
  for (const kind of ["coast", "barista"] as const) {
    const career = r[kind]!;
    const comparison = calculateComparison(p, [{ id: kind, label: kind, spending: [], personalContributions: [], contributionPolicy: "cash_constrained", careerTransition: career }])[0];
    expect(evaluateFireCandidate(p, r, kind, 40).passes).toBe(kind === "coast" ? comparison.coastVerified : comparison.lifetimeViable);
  }
  r.coast!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 100, employerMonthlyAmountToday: 0, funding: "income_withheld", requirement: "required", sourceDescription: "Synthetic workplace term" }];
  expect(evaluateFireCandidate(p, r, "coast", 40).passes).toBe(false);
  r.barista!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 10000000, employerMonthlyAmountToday: 0, funding: "cash", requirement: "required", sourceDescription: "Synthetic unaffordable term" }];
  expect(evaluateFireCandidate(p, r, "barista", 40).reason).toMatch(/Required employment savings/);
});

it("handles an unfunded debt at opening in the shared ordinary projection", () => {
  const p = fireInputs();
  p.liabilities = [{ id: "synthetic-debt", label: "Synthetic debt", openingBalance: 200000, origin: "lunchmoney", balanceAsOf: "2026-01-01", role: null, historicalPaymentHandling: "not_applicable", historicalMonthlyAverage: 0, treatment: { mode: "payoff_at_projection_start" } }];
  const projected = calculateProjection(materializeFireCandidate(p, fireRequest(p), "full", 40));
  expect(projected.projectionCompletion.status).toBe("stopped_unfunded_liability");
  expect(projected.projectionCompletion.completedThroughAge).toBe(40);
  expect(projected.annual).toHaveLength(0);
  const searched = calculateFireMilestones(p, fireRequest(p));
  expect(searched.results.every(r => r.status === "not_found")).toBe(true);
  expect(searched.results.map(r => r.tested.length)).toEqual([2, 2, 3]);
});

it("honors changed retirement spending and excludes unrealized home equity", () => {
  const p = fireInputs();
  const r = fireRequest(p);
  const initial = evaluateFireCandidate(p, r, "full", 40);
  p.spendingPhases = [{ ...p.spendingPhases[0], id: "working", endAge: 42 }, { ...p.spendingPhases[0], id: "retired", startAge: 42, essentialMultiplier: 10 }];
  expect(evaluateFireCandidate(p, r, "full", 40).passes).toBe(false);
  expect(initial.passes).toBe(true);
  p.nonFinancialAssets = [{ id: "synthetic-home", label: "Synthetic home", origin: "projection_configuration", type: "primary_residence", openingValue: 10000000, annualAppreciation: 0, valueAsOf: "2026-01-01", availableForWithdrawals: false }];
  expect(evaluateFireCandidate(p, r, "full", 40).passes).toBe(false);
});

it("uses independent taxable employment in the annual-tax Barista candidate without taxing net pay twice", async () => {
  const { ZERO_CANADIAN_TAX_INCOME } = await import("@/src/domain/projection/canadian-tax");
  const p = fireInputs();
  p.startDate = "2026-07-01";
  p.person.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 100000;
  p.accounts[1].type = "rrsp_rrif";
  p.accounts[0].openingBalance = 0;
  p.tax = { ...p.tax, limitations: ["full_tax_return_deductions_and_refundable_credits_not_modelled"], mode: "canadian_annual", source: "explicit_configuration", province: "ON", referenceYear: 2026, futureIndexingRate: 0,
    openingTaxYearBeforeProjectionMonth: { source: "explicit_configuration", calendarYear: 2026, throughMonth: 6, income: { ...ZERO_CANADIAN_TAX_INCOME } } };
  const r = fireRequest(p);
  r.barista!.phases[0].employment = { mode: "net_override", annualNetCashToday: 6000, annualTaxableEmploymentIncomeToday: 10000, annualEligibleEarnedIncomeToday: 10000 };
  const low = evaluateFireCandidate(p, r, "barista", 40);
  r.barista!.phases[0].employment.annualTaxableEmploymentIncomeToday = 200000;
  const high = evaluateFireCandidate(p, r, "barista", 40);
  expect(high.terminalFinancialAssetsToday).toBeLessThan(low.terminalFinancialAssetsToday!);
  const active = materializeFireCandidate(p, r, "barista", 40);
  expect(active.person.employmentIncomePhases[0].annualNetCashToday).toBe(6000);
  expect(active.person.employmentIncomePhases[0].rrspRoomGeneration!.annualEligibleEarnedIncomeToday).toBe(10000);
});

describe("shared funding acceptance corrections", () => {
  it.each(["room", "cash", "reserve"] as const)("preserves ordinary %s-constrained flows and retirement boundary parity", async mode => {
    const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
    const p = constrainedSavingInputs(mode), before = structuredClone(p), r = fireRequest(p);
    const forward = calculateProjection(structuredClone(p));
    const boundary = evaluateFireCandidate(p, r, "full", 42);
    expect(boundary.passes, boundary.reason ?? "").toBe(true);
    expect(boundary.terminalFinancialAssetsToday).toBeCloseTo(forward.summary.endingFinancialAssetsToday!, 2);
    expect(boundary.terminalFinancialAssetsToday).toBe(mode === "cash" ? 270000 : mode === "reserve" ? 220000 : 240000);
    type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
    const months = (inputs: typeof p) => {
      const collected: Month[] = [];
      evaluateMilestoneFunding(structuredClone(inputs), { onMonth: m => collected.push(m) });
      return collected;
    };
    const ordinary = months(p);
    expect(months(materializeFireCandidate(p, r, "full", 42))).toEqual(ordinary);
    expect(ordinary.every(m => m.flow.outflows.unmetSpending <= .005 && m.flow.outflows.unmetRequiredOutflow <= .005)).toBe(true);
    if (mode === "reserve") {
      expect(ordinary[0].reserveShortfall).toBe(4000);
      expect(ordinary.slice(1).every(m => m.reserveShortfall === 0)).toBe(true);
      expect(evaluateFireCandidate(p, r, "full", 40).passes).toBe(false);
      expect(evaluateFireCandidate(p, r, "full", 40 + 1 / 12).failure).toMatchObject({ date: "2026-02", category: "reserve", shortfallToday: 4000 });
      // Recovery permits retirement cash drawdown; the terminal floor still binds.
      expect(evaluateFireCandidate(p, r, "full", 40 + 2 / 12).failure).toMatchObject({ date: "2029-12", category: "terminal_floor", shortfallToday: 24000 });
      expect(evaluateFireCandidate(p, r, "full", 41).passes).toBe(true);
    } else {
      if (mode === "room") {
        const withoutOptionalPlan = structuredClone(p);
        withoutOptionalPlan.accounts[1].contributionPhases[0].monthlyAmountToday = 0;
        expect(calculateProjection(withoutOptionalPlan).summary.endingFinancialAssetsToday).toBe(forward.summary.endingFinancialAssetsToday);
      }
      expect(ordinary[0].flow.contributions.unallocatedCashFunded).toBe(mode === "cash" ? 2000 : 1000);
      expect(ordinary[0].flow.withdrawals.total).toBe(0);
    }
    expect(calculateFireMilestones(p, r).results.every(result => result.candidate !== null)).toBe(true);
    expect(p).toEqual(before);
  });

  it("retains mandatory baseline withholding, actual outflow and transition reserve failures", async () => {
    const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
    const p = constrainedSavingInputs("room"), r = fireRequest(p);
    p.accounts[1].contributionPhases[0].funding = "income_withheld";
    expect(evaluateFireCandidate(p, r, "full", 42).failure).toMatchObject({ date: "2026-01", category: "required_savings", shortfallToday: 1000 });
    p.accounts[1].contributionPhases[0].monthlyAmountToday = 0;
    p.monthlyEssentialSpendingToday = 1000000;
    expect(evaluateFireCandidate(p, r, "full", 42).failure).toMatchObject({ date: "2026-01", category: "required_outflow" });
    const reserve = constrainedSavingInputs("reserve");
    reserve.surplusAllocation.targetCashReserveToday = 1000000;
    expect(evaluateFireCandidate(reserve, fireRequest(reserve), "full", 42).failure).toMatchObject({ category: "reserve", date: "2028-01" });
    reserve.surplusAllocation.targetCashReserveToday = 10000;
    reserve.accounts[1].openingBalance = 0;
    reserve.events = [{ id: "synthetic-late-expense", label: "Synthetic expense", calendarYear: 2028, month: 2, amountToday: 130000, direction: "outflow" }];
    expect(evaluateFireCandidate(reserve, fireRequest(reserve), "full", 42).passes).toBe(false);
  });
});

it("requires reserves before immediate FIRE, even when first-month salary fills the gap", () => {
  const p = fireInputs(), r = fireRequest(p);
  p.accounts[0].openingBalance = 0;
  p.surplusAllocation.targetCashReserveToday = 1000;
  p.surplusAllocation.reserveIndexingRate = 0;
  r.barista!.phases[0].employment = { mode: "gross_estimate", annualGrossToday: 100000 };
  const candidate = materializeFireCandidate(p, r, "barista", 40);
  let firstMonthReserve: number | undefined;
  evaluateMilestoneFunding(candidate, { onMonth: m => { firstMonthReserve ??= m.reserveShortfall; } });
  expect(firstMonthReserve).toBe(0); // The salary cures the deficit too late.
  for (const kind of ["full", "coast", "barista"] as const) {
    expect(evaluateFireCandidate(p, r, kind, 40).failure).toMatchObject({ date: "2026-01", category: "reserve", shortfallToday: 1000 });
  }
  expect(calculateFireMilestones(p, r).results.find(x => x.kind === "barista")!.status).toBe("future");
  p.accounts[0].openingBalance = 1000;
  expect(evaluateFireCandidate(p, r, "barista", 40).passes).toBe(true);
});

it.each([true, false])("uses the same opening operating-cash protection when reserve membership is %s", async shared => {
  const { constrainedSavingInputs } = await import("./fixtures/fire-milestones");
  const { openingReserveShortfall } = await import("@/src/domain/projection/calculate");
  const p = constrainedSavingInputs("cash");
  if (p.savingsPolicy.mode !== "simple") throw new Error("Expected simple fixture");
  p.accounts[0].openingBalance = 0;
  p.savingsPolicy.operatingCashTarget = { targetToday: 2000, indexingRate: .03 };
  p.surplusAllocation.targetCashReserveToday = 1000;
  if (!shared) {
    const reserve = { ...structuredClone(p.accounts[0]), id: "synthetic:reserve" };
    p.accounts.push(reserve);
    p.savingsPolicy.reserveAccountIds = p.surplusAllocation.reserveAccountIds = [reserve.id];
    p.savingsPolicy.reserveRefillAccountId = p.surplusAllocation.reserveRefillAccountId = reserve.id;
  }
  const expected = shared ? 2000 : 3000;
  expect(openingReserveShortfall(p)).toBe(expected);
  expect(evaluateFireCandidate(p, fireRequest(p), "barista", 40).failure).toMatchObject({ category: "reserve", shortfallToday: expected });
});

it("permits ordinary retirement reserve drawdown and spend-down, but retains outflow and floor failures", async () => {
  const { evaluateCareerFunding } = await import("@/src/domain/projection/fire-milestones");
  const p = fireInputs(), r = fireRequest(p);
  p.surplusAllocation.targetCashReserveToday = 20000;
  p.surplusAllocation.reserveIndexingRate = 0;
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 90000;
  r.barista!.phases[0].employment = { mode: "net_override", annualNetCashToday: 12000, annualTaxableEmploymentIncomeToday: 12000, annualEligibleEarnedIncomeToday: 12000 };
  const active = materializeFireCandidate(p, r, "barista", 40);
  expect(evaluateFireCandidate(p, r, "barista", 40)).toMatchObject({ passes: true, terminalFinancialAssetsToday: 96000 });
  expect(calculateProjection(active).summary.endingFinancialAssetsToday).toBe(96000);
  expect(evaluateCareerFunding(active, 40, 42, "barista", r.barista!.phases[0]).passes).toBe(true);
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
  p.accounts[1].openingBalance = 4000;
  expect(evaluateFireCandidate(p, r, "barista", 40)).toMatchObject({ passes: true, terminalFinancialAssetsToday: 0 });
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 100;
  expect(evaluateFireCandidate(p, r, "barista", 40).failure).toMatchObject({ category: "terminal_floor", shortfallToday: 100 });
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
  p.accounts[1].openingBalance = 3000;
  expect(evaluateFireCandidate(p, r, "barista", 40).failure).toMatchObject({ category: "required_outflow" });
  p.accounts[1].openingBalance = 100000;
  r.barista!.phases[0].employment.annualNetCashToday = 0;
  expect(evaluateFireCandidate(p, r, "barista", 40).failure).toMatchObject({ category: "reserve", date: "2026-01" });
  // Immediate Full FIRE still needs its opening reserve, then may spend it.
  p.accounts[1].openingBalance = 28000;
  expect(evaluateFireCandidate(p, r, "full", 40)).toMatchObject({ passes: true, terminalFinancialAssetsToday: 0 });
});


it.each([false, true])("reports budget-limited FIRE searches as unfinished (automatic Coast: %s)", solveCoastIncome => {
  const now = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(30001);
  try {
    const request = { ...fireRequest(), solveCoastIncome };
    request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 20000 }; });
    const result = calculateFireMilestones(fireInputs(), request);
    expect(result.results.every(r => r.status === "unavailable" && r.reason.includes("not computed") && r.tested.length === 0)).toBe(true);
  } finally { now.mockRestore(); }
});

it("reconciles near-funded and just-underfunded retirement boundaries with ordinary funding and joint capacity (#58)", async () => {
  const { nearFundedAnnualTaxInputs } = await import("./fixtures/fire-milestones");
  const { calculateSpendingCapacity } = await import("@/src/domain/projection/calculate");
  const p = nearFundedAnnualTaxInputs();
  const ordinary = calculateProjection(p);
  for (const gap of [-5000, 5000]) {
    p.retirementRequirement.minimumEndingFinancialAssetsToday = ordinary.summary.endingFinancialAssetsToday! + gap;
    const req = fireRequest(p);
    const boundary = evaluateFireCandidate(p, req, "full", 42);
    expect(boundary.passes).toBe(gap < 0);
    expect(Math.abs(boundary.terminalFinancialAssetsToday! - ordinary.summary.endingFinancialAssetsToday!)).toBeLessThanOrEqual(.01);
    const forward = calculateProjection(p);
    expect(forward.retirementRequirement.fundingMarginToday! > 0).toBe(gap < 0);
    const capacity = calculateSpendingCapacity(p, { phaseIds: ["retirement"] });
    expect(capacity.status).toBe("available");
    expect(capacity.phases[0].monthlyDifferenceToday! > 0).toBe(gap < 0);
    expect(Math.abs(capacity.phases[0].monthlyDifferenceToday!)).toBeLessThan(10);
    if (gap > 0) {
      expect(boundary.failure?.category).toBe("terminal_floor");
      expect(Math.abs(boundary.failure!.shortfallToday! - 5000)).toBeLessThanOrEqual(.01);
      const milestones = calculateFireMilestones(p, req);
      expect(milestones.results.every(r => r.status === "not_found")).toBe(true);
      expect(milestones.results.find(r => r.kind === "full")!.tested.at(-1)?.failure?.category).toBe("terminal_floor");
      for (const milestone of milestones.results.filter(r => r.kind !== "full")) {
        expect(milestone.tested.map(c => c.age)).toEqual([40, 41]);
        for (const candidate of milestone.tested) expect(candidate.failure).toEqual(evaluateFireCandidate(p, req, milestone.kind, candidate.age).failure);
      }
    }
  }
}, 30000);

import { calculateFireFundingAdjustment, evaluateCareerFunding } from "@/src/domain/projection/fire-milestones";
import { scaleRetirementSpending } from "@/src/domain/projection/spending-capacity";

function adjustmentFixture(gap: number) {
  const p = fireInputs();
  p.accounts[1].type = "non_registered";
  p.monthlyDiscretionarySpendingToday = 1000;
  p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 42, source: "explicit_configuration" },
    { ...p.spendingPhases[0], id: "retired", startAge: 42, endAge: 43, source: "explicit_configuration" },
    { ...p.spendingPhases[0], id: "later", startAge: 43, discretionaryMultiplier: .5, source: "explicit_configuration" }];
  const active = materializeFireCandidate(p, fireRequest(p), "full", 42);
  p.retirementRequirement.minimumEndingFinancialAssetsToday = evaluateCareerFunding(active, 42, 42, "full").terminalFinancialAssetsToday! + gap;
  return p;
}

describe("concrete FIRE funding adjustments", () => {
  it.each([.01, 500, 10000])("forward verifies an extra $%s at retirement and a jointly reduced budget", gap => {
    const p = adjustmentFixture(gap), original = structuredClone(p), r = fireRequest(p);
    const adjustment = calculateFireFundingAdjustment(p, r, "baseline");
    expect(adjustment.status, adjustment.reason ?? "").toBe("adjustment");
    expect(adjustment.date).toBe("2028-01");
    expect(adjustment.extraAssetsAtRetirementToday).toBeCloseTo(gap, 2);
    expect(adjustment.requirement!.solver.oneCentBelowFailed).toBe(true);
    const active = materializeFireCandidate(p, r, "full", 42);
    expect(evaluateCareerFunding(active, 42, 42, "full").failure).toMatchObject({ date: "2029-12", category: "terminal_floor" });
    // Independently add exactly the accepted account deltas at retirement,
    // preserving the entire working-life ledger and all original assets.
    const funded = structuredClone(active);
    funded.events = adjustment.requirement!.composition.map((a, i) => ({ id: `external-${i}`, label: "Synthetic retirement assets", calendarYear: 2028, month: 1,
      amountToday: a.requiredBalanceToday! - a.projectedBalanceToday, direction: "inflow" as const, targetAccountId: a.accountId }));
    expect(evaluateCareerFunding(funded, 42, 42, "full").passes).toBe(true);
    funded.events[0].amountToday! -= .01;
    expect(evaluateCareerFunding(funded, 42, 42, "full").passes).toBe(false);
    const spending = adjustment.spending!;
    expect(spending.status).toBe("available");
    expect(spending.phases).toHaveLength(2);
    expect(spending.phases[1].monthlyDiscretionaryCapacityToday).toBe(spending.phases[0].monthlyDiscretionaryCapacityToday! / 2);
    const reduced = scaleRetirementSpending(active, spending.phases.map(x => x.phaseId), spending.scale!);
    expect(evaluateCareerFunding(reduced, 42, 42, "full").passes).toBe(true);
    const higher = scaleRetirementSpending(active, spending.phases.map(x => x.phaseId), spending.scale! + 1 / 1000);
    expect(evaluateCareerFunding(higher, 42, 42, "full").passes).toBe(false);
    expect(p).toEqual(original);
  });
  it("does not offer retirement assets as a cure for earlier spending or required saving", () => {
    const p = adjustmentFixture(500);
    p.monthlyEssentialSpendingToday = 1000000;
    const blocked = calculateFireFundingAdjustment(p, fireRequest(p), "baseline");
    expect(blocked).toMatchObject({ status: "blocked", extraAssetsAtRetirementToday: null, spending: null });
    expect(blocked.failure?.date).toBe("2026-01");
  });
  it("keeps the chosen target and stress separate, and ignores salary as an accumulation lever", () => {
    const p = adjustmentFixture(500), r = fireRequest(p);
    p.returnScenario = { label: "Synthetic adverse retirement returns", source: "explicit_configuration" };
    p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2028, annualReturn: -.1 }] };
    const result = calculateFireMilestones(p, r);
    expect(result.fundingAdjustments).toHaveLength(2);
    expect(result.fundingAdjustments![1]).toMatchObject({ status: "adjustment", reason: null });
    expect(result.fundingAdjustments![1].extraAssetsAtRetirementToday!, JSON.stringify(result.fundingAdjustments![1])).toBeGreaterThan(result.fundingAdjustments![0].extraAssetsAtRetirementToday!);
    r.coast!.phases.forEach(x => { x.employment = { mode: "gross_estimate", annualGrossToday: 900000 }; });
    expect(calculateFireMilestones(p, r).fundingAdjustments).toEqual(result.fundingAdjustments);
    r.retirementAge = 41;
    const earlier = calculateFireFundingAdjustment(p, r, "stress");
    expect(earlier.date).toBe("2027-01");
    expect(earlier.extraAssetsAtRetirementToday!).toBeGreaterThan(result.fundingAdjustments![1].extraAssetsAtRetirementToday!);
    expect(calculateFireFundingAdjustment(p, r, "baseline", () => { throw new Error("Calculation limit reached"); })).toMatchObject({ status: "unavailable", extraAssetsAtRetirementToday: null, spending: null });
  });
});

it("solves a late missing payment as retirement assets, not the first missed bill", () => {
  const p = adjustmentFixture(0), r = fireRequest(p);
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
  p.person.employmentIncomePhases[0].annualNetCashToday = 24000;
  p.accounts[0].openingBalance = 0;
  p.accounts[1].openingBalance = 35000;
  const result = calculateFireFundingAdjustment(p, r, "baseline");
  expect(result.status, result.reason ?? "").toBe("adjustment");
  expect(result.failure?.category).toBe("required_outflow");
  expect(result.failure!.date >= "2029-01").toBe(true);
  expect(result.extraAssetsAtRetirementToday).toBeCloseTo(7000, 2);
  expect(result.failure!.shortfallToday!).toBeLessThan(result.extraAssetsAtRetirementToday!);
  const active = materializeFireCandidate(p, r, "full", 42);
  const spending = result.spending!;
  expect(evaluateCareerFunding(scaleRetirementSpending(active, spending.phases.map(x => x.phaseId), spending.scale!), 42, 42, "full").passes).toBe(true);
});

it("derives Coast living-cost pay, preserving no-saving and adjacent salary evidence", () => {
  const p = fireInputs(), original = structuredClone(p), request = { ...fireRequest(p), solveCoastIncome: true };
  request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  const result = calculateFireMilestones(p, request);
  const coast = result.results.find(r => r.kind === "coast")!.candidate!;
  expect(coast, JSON.stringify(result.results)).not.toBeNull();
  const gross = coast.coastIncome!.annualGrossToday!;
  expect(gross).toBeGreaterThan(0);
  for (const [salary, funded] of [[gross, true], [gross - 100, false]] as const) {
    const r = structuredClone(request);
    r.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: salary }; });
    const plan = materializeFireCandidate(p, r, "coast", coast.age);
    const months: number[] = [];
    const checked = evaluateCareerFunding(plan, coast.age, request.retirementAge, "coast", r.coast!.phases, m => {
      if (m.age < request.retirementAge) months.push(m.flow.contributions.total + m.flow.withdrawals.total);
    });
    expect(checked.livingCostsFunded).toBe(funded);
    if (funded) { expect(checked.passes).toBe(true); expect(months.every(n => n === 0)).toBe(true); }
  }
  expect(result.progress?.length).toBeGreaterThan(0);
  expect(p).toEqual(original);
});

it.each([0, .01, 10000])("reconciles Overview readiness and verifies its budget for a %s gap", async gap => {
  const { calculateRetirementReadiness } = await import("@/src/domain/projection/fire-milestones");
  const p = adjustmentFixture(gap), original = structuredClone(p);
  const answer = calculateRetirementReadiness(p).active;
  expect(answer.status, answer.reason ?? "").toBe(gap ? "adjustment" : "funded");
  expect(answer.requirement).toEqual(calculateProjection(structuredClone(p)).retirementRequirement);
  expect(answer.spending).not.toBeNull();
  const budget = scaleRetirementSpending(structuredClone(p), answer.spending!.phases.map(x => x.phaseId), answer.spending!.scale!);
  expect(evaluateCareerFunding(budget, p.person.retirementAge, p.person.retirementAge, "full").passes).toBe(true);
  expect(p).toEqual(original);
});

it.each(["tfsa", "rrsp_rrif"] as const)("verifies the Coast asset addition and adjacent cent using %s balances", type => {
  const p = fireInputs();
  p.accounts[1].type = type;
  p.accounts[1].openingBalance = 10000;
  p.accounts.push({ ...structuredClone(p.accounts[1]), id: "synthetic-taxable-remedy", type: "non_registered", openingBalance: 0, contributionPhases: [] });
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 90000;
  const request = { ...fireRequest(p), solveCoastIncome: true };
  request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  const result = calculateFireMilestones(p, request);
  const first = result.results.find(r => r.kind === "coast")!.tested[0];
  expect(first.assetProgress?.additionalInvestmentsToday, first.assetProgress?.reason).toBeGreaterThan(0);
  expect(first.assetProgress?.adjacentLowerFails).toBe(true);
  request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: first.coastIncome!.annualGrossToday! }; });
  const plan = materializeFireCandidate(p, request, "coast", first.age);
  plan.events.push(...first.assetProgress!.deposits.map((d, i) => ({ id: `test-coast-${i}`, label: "Synthetic invested balance", calendarYear: 2026, month: 1, amountToday: d.amountToday, targetAccountId: d.accountId, direction: "inflow" as const })));
  expect(evaluateCareerFunding(plan, first.age, request.retirementAge, "coast", request.coast!.phases).passes).toBe(true);
  plan.events[0].amountToday! -= .01;
  expect(evaluateCareerFunding(plan, first.age, request.retirementAge, "coast", request.coast!.phases).passes).toBe(false);
});

it("does not invent a Coast asset target for an opening reserve gap", () => {
  const p = fireInputs(); p.accounts[0].openingBalance = 0; p.surplusAllocation.targetCashReserveToday = .01;
  const request = fireRequest(p);
  const first = calculateFireMilestones(p, request).results.find(r => r.kind === "coast")!.tested[0];
  expect(first.failure?.category).toBe("reserve");
  expect(first.assetProgress?.requiredInvestmentsToday).toBeNull();
});

it("reconciles Barista monthly income and withdrawals to the independent ledger", () => {
  const p = fireInputs(), r = fireRequest(p);
  const answer = evaluateFireCandidate(p, r, "barista", 40);
  const rows: Array<Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0]> = [];
  const plan = materializeFireCandidate(p, r, "barista", 40);
  evaluateCareerFunding(plan, 40, 42, "barista", r.barista!.phases, m => { if (m.age < 42) rows.push(structuredClone(m)); });
  expect(answer.monthlyFunding!.months).toBe(rows.length);
  expect(answer.monthlyFunding!.employment).toBeCloseTo(rows.reduce((s, m) => s + m.flow.income.employment / m.inflationFactor, 0) / rows.length, 2);
  expect(answer.monthlyFunding!.withdrawals).toBeCloseTo(rows.reduce((s, m) => s + m.flow.withdrawals.total / m.inflationFactor, 0) / rows.length, 2);
  expect(evaluateFireCandidate(p, r, "barista", 42).monthlyFunding).toBeUndefined();
});

it("keeps the configured return path active in Overview and labels constant returns as comparison", async () => {
  const { calculateRetirementReadiness } = await import("@/src/domain/projection/fire-milestones");
  const p = adjustmentFixture(500);
  p.returnScenario = { label: "Synthetic downside", source: "explicit_configuration" };
  p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2028, annualReturn: -.1 }] };
  const original = structuredClone(p), answer = calculateRetirementReadiness(p);
  expect(answer.constantReturns).not.toBeNull();
  expect(answer.active.requirement).toEqual(calculateProjection(structuredClone(p)).retirementRequirement);
  expect(answer.active.extraAssetsAtRetirementToday!).toBeGreaterThan(answer.constantReturns!.extraAssetsAtRetirementToday!);
  expect(p).toEqual(original);
});


it("continues Coast dates after an early salary cap and verifies the later unchanged plan", () => {
  const p = fireInputs();
  p.person.employmentIncomePhases[0].annualNetCashToday = 396000;
  p.events.push({ id: "synthetic-expense", label: "Synthetic expense", calendarYear: 2026, month: 1, amountToday: 30000, direction: "outflow" });
  const original = structuredClone(p);
  const request = { ...fireRequest(p), solveCoastIncome: true };
  request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 20000 }; });
  const coast = calculateFireMilestones(p, request).results.find(r => r.kind === "coast")!;
  expect(coast.status).toBe("future");
  expect(coast.tested.map(c => c.age)).toEqual([40, 41]);
  expect(coast.tested[0]).toMatchObject({ date: "2026-01", passes: false, terminalFinancialAssetsToday: null, coastIncome: { status: "not_found" } });
  expect(coast.tested[0].coastIncome!.tested.every(s => !s.passes)).toBe(true);
  expect(coast.reason).toMatch(/does not establish the earliest/);
  expect(coast.candidate!.age).toBe(41);
  request.coast!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: coast.candidate!.coastIncome!.annualGrossToday! }; });
  const plan = materializeFireCandidate(p, request, "coast", 41);
  const prefix: unknown[] = [], baselinePrefix: unknown[] = [];
  evaluateMilestoneFunding(structuredClone(p), { onMonth: m => { if (m.age < 41 - 1e-8) baselinePrefix.push(m.flow); } });
  const checked = evaluateCareerFunding(plan, 41, 42, "coast", request.coast!.phases, m => {
    if (m.age < 41 - 1e-8) { prefix.push(m.flow); expect(m.flow.withdrawals.total).toBe(0); }
    else if (m.age < 42 - 1e-8) expect(m.flow.contributions.total + m.flow.withdrawals.total).toBe(0);
  });
  expect(prefix).toHaveLength(12);
  expect(prefix).toEqual(baselinePrefix);
  expect(checked.passes).toBe(true);
  expect(checked.terminalFinancialAssetsToday).toBe(coast.candidate!.terminalFinancialAssetsToday);
  expect(evaluateFireCandidate(p, request, "coast", 40).passes).toBe(false);
  expect(p).toEqual(original);
});

it.each([145000, 200000])("reconciles future Coast investments and taxable routing to the ledger (floor %s)", floor => {
  const p = fireInputs();
  p.annualInflation = .02;
  p.accounts[1].contributionPhases[0].monthlyAmountToday = 1000;
  p.accounts.push(...[30000, 10000].map((balance, i) => ({ ...structuredClone(p.accounts[1]),
    id: `synthetic-taxable-${i}`, type: "non_registered" as const, openingBalance: balance,
    annualReturn: i ? .02 : .04, contributionPhases: [] })));
  p.retirementRequirement.minimumEndingFinancialAssetsToday = floor;
  const original = structuredClone(p), request = fireRequest(p);
  const result = calculateFireMilestones(p, request);
  const coast = result.results.find(r => r.kind === "coast")!;
  const candidate = coast.tested.find(c => c.age === 41)!;
  expect(candidate).toBeDefined();
  const rows: Array<Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0]> = [];
  calculateProjection(structuredClone(p), { onMonth: m => rows.push(structuredClone(m)) });
  const row = rows.find(m => m.date === "2026-12")!;
  const accountBalances = Object.fromEntries(Object.entries(row.flow.accountBalances).map(([id, balance]) => [id, balance / row.inflationFactor]));
  expect(row).toBeDefined();
  const progress = candidate.assetProgress!;
  const invested = p.accounts.filter(a => a.type !== "cash").reduce((n, a) => n + accountBalances[a.id], 0);
  expect(progress.projectedInvestmentsToday).toBeCloseTo(invested, 8);
  expect(Object.values(row.flow.accountBalances).reduce((n, b) => n + b, 0)).toBeCloseTo(row.flow.balances.financialAssets, 8);
  expect(accountBalances["synthetic-taxable-0"]).toBeCloseTo(30000 * 1.04 / 1.02, 6);
  expect(accountBalances["synthetic-taxable-1"]).toBeCloseTo(10000, 6);
  expect(candidate.passes).toBe(floor === 145000);
  const transitionRows: typeof rows = [];
  evaluateCareerFunding(materializeFireCandidate(p, request, "coast", 41), 41, 42, "coast", request.coast!.phases,
    m => transitionRows.push(structuredClone(m)));
  expect(transitionRows.filter(m => m.age < 41).map(m => m.flow)).toEqual(rows.filter(m => m.age < 41).map(m => m.flow));
  expect(transitionRows.filter(m => m.age < 41).some(m => m.flow.contributions.total > 0)).toBe(true);
  expect(transitionRows.filter(m => m.age >= 41 && m.age < 42).every(m => m.flow.contributions.total === 0 && m.flow.withdrawals.total === 0)).toBe(true);
  if (!candidate.passes) {
    expect(progress.additionalInvestmentsToday).toBeGreaterThan(0);
    expect(progress.requiredInvestmentsToday).toBeCloseTo(invested + progress.additionalInvestmentsToday!, 8);
    const taxableTotal = accountBalances["synthetic-taxable-0"] + accountBalances["synthetic-taxable-1"];
    for (const deposit of progress.deposits) expect(Math.abs(deposit.amountToday - progress.additionalInvestmentsToday! * accountBalances[deposit.accountId] / taxableTotal)).toBeLessThanOrEqual(.011);
    const plan = materializeFireCandidate(p, request, "coast", 41);
    plan.events.push(...progress.deposits.map((d, i) => ({ id: `test-addition-${i}`, label: "Synthetic investment addition", calendarYear: 2027, month: 1, direction: "inflow" as const, amountToday: d.amountToday, targetAccountId: d.accountId })));
    expect(evaluateCareerFunding(plan, 41, 42, "coast", request.coast!.phases).passes).toBe(true);
    plan.events[0].amountToday! -= .01;
    expect(evaluateCareerFunding(plan, 41, 42, "coast", request.coast!.phases).passes).toBe(false);
    expect(progress.adjacentLowerFails).toBe(true);
  }
  expect(p).toEqual(original);
});

it("reports unavailable future Coast balances when a monthly account capture is missing", async () => {
  const engine = await import("@/src/domain/projection/calculate");
  const evaluate = engine.evaluateMilestoneFunding;
  const spy = vi.spyOn(engine, "evaluateMilestoneFunding").mockImplementation((inputs, options) => evaluate(inputs, {
    ...options, onMonth: options.onMonth ? m => options.onMonth!({ ...m, flow: { ...m.flow, accountBalances: {} } }) : undefined,
  }));
  try {
    const p = fireInputs();
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 200000;
    const coast = calculateFireMilestones(p, fireRequest(p)).results.find(r => r.kind === "coast")!;
    const progress = coast.tested.find(c => c.age === 41)!.assetProgress!;
    expect(progress.projectedInvestmentsToday).toBeNull();
    expect(progress.requiredInvestmentsToday).toBeNull();
    expect(progress.deposits).toEqual([]);
    expect(progress.reason).toBe("The transition balances could not be captured.");
  } finally { spy.mockRestore(); }
});

// The zero-work boundary may fund retirement, but cannot fund a job transition.
it.each([1, 12])("excludes zero-work employment milestones on the %s-month grid", stepMonths => {
  const p = zeroWorkBoundaryInputs();
  const before = structuredClone(p);
  const r = { ...fireRequest(p), stepMonths };
  for (const kind of ["coast", "barista"] as const) {
    r[kind]!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 60000 }; });
    expect(evaluateFireCandidate(p, r, kind, 42).passes).toBe(true);
    for (let offset = 0; offset < 24; offset += stepMonths) {
      expect(evaluateFireCandidate(p, r, kind, 40 + offset / 12).passes).toBe(false);
    }
  }
  const result = calculateFireMilestones(p, r);
  for (const kind of ["coast", "barista"] as const) {
    const milestone = result.results.find(x => x.kind === kind)!;
    expect(milestone.status).toBe("not_found");
    expect(milestone.candidate).toBeNull();
    expect(milestone.tested.map(c => c.age)).toEqual(Array.from({ length: 24 / stepMonths }, (_, i) => 40 + i * stepMonths / 12));
  }
  expect(result.results.find(x => x.kind === "full")!.candidate!.age).toBe(40);
  expect(p).toEqual(before);
});

it.each([1, 12])("keeps fractional Full FIRE boundaries and earlier baseline employment endpoints (%s months)", stepMonths => {
  const p = zeroWorkBoundaryInputs();
  const r = { ...fireRequest(p), stepMonths, retirementAge: 41.5 };
  for (const kind of ["coast", "barista"] as const) r[kind]!.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 60000 }; });
  p.returnScenario = { label: "Synthetic constant path", source: "explicit_configuration" };
  p.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2026, annualReturn: 0 }] };
  const result = calculateFireMilestones(p, r);
  expect(result.results).toHaveLength(6);
  for (const milestone of result.results.filter(x => x.kind !== "full")) {
    expect(milestone.status).toBe("not_found");
    expect(milestone.tested.every(c => c.age < 41.5)).toBe(true);
    expect(milestone.tested).toHaveLength(stepMonths === 1 ? 18 : 2);
  }
  // A baseline endpoint before the goal still leaves real work and must be tested.
  r.retirementAge = 43;
  for (const kind of ["coast", "barista"] as const) {
    const phase = r[kind]!.phases[0];
    r[kind]!.retirementAge = 43;
    r[kind]!.phases = [phase, { ...phase, id: "later-job", startAge: 42, endAge: 43, essentialMultiplier: 1 }];
  }
  const laterGoal = calculateFireMilestones(p, r);
  for (const milestone of laterGoal.results.filter(x => x.kind !== "full")) {
    expect(milestone.candidate!.age).toBe(42);
    expect(milestone.candidate!.monthlyFunding!.months).toBe(12);
    expect(evaluateFireCandidate(p, r, milestone.kind, 42).passes).toBe(true);
  }
  // Force Full FIRE to pass only at its fractional final boundary.
  const fullInputs = fireInputs();
  fullInputs.accounts.forEach(a => { a.openingBalance = 0; });
  const fullRequest = { ...fireRequest(fullInputs), stepMonths, retirementAge: 41.5, coast: null, barista: null };
  fullInputs.retirementRequirement.minimumEndingFinancialAssetsToday = evaluateFireCandidate(fullInputs, fullRequest, "full", 41.5).terminalFinancialAssetsToday!;
  const full = calculateFireMilestones(fullInputs, fullRequest).results.find(x => x.kind === "full")!;
  expect(full.candidate!.age).toBe(41.5);
  expect(full.tested.slice(0, -1).every(c => !c.passes)).toBe(true);
  expect(full.candidate!.terminalFinancialAssetsToday).toBe(calculateProjection(materializeFireCandidate(fullInputs, fullRequest, "full", 41.5)).summary.endingFinancialAssetsToday);
});

it("retains a positive-work Coast opportunity later than independently funded Full FIRE", () => {
  const p = fireInputs(), r = fireRequest(p);
  const phase = r.coast!.phases[0];
  r.coast!.phases = [
    { ...phase, endAge: 41, employment: { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 } },
    { ...phase, id: "later-coast", startAge: 41 },
  ];
  const result = calculateFireMilestones(p, r);
  const coast = result.results.find(x => x.kind === "coast")!;
  expect(coast.candidate!.age).toBe(41);
  expect(coast.candidate!.monthlyFunding!.months).toBe(12);
  expect(evaluateFireCandidate(p, r, "coast", 40).passes).toBe(false);
  expect(evaluateFireCandidate(p, r, "coast", 41).passes).toBe(true);
  expect(result.results.find(x => x.kind === "full")!.candidate!.age).toBe(40);
});
