import { describe, expect, it } from "vitest";
import { calculateProjection, cppClaimFactor } from "../src/domain/projection/calculate";
import { calculateAnnualCanadianTax, ZERO_CANADIAN_TAX_INCOME } from "../src/domain/projection/canadian-tax";
import { rrifPrescribedFactor } from "../src/domain/defaults/rrif-factors";
import type { ComparisonProjectionOptions } from "../src/domain/projection/calculate";
import { accumulationBenchmark, withdrawalBenchmark } from "./fixtures/canadian-benchmark";

// Literal oracles are independently worked arithmetic in docs/architecture.md.
// Production imports are subjects under test, never expectation builders.
const cents = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(.01000001);
type Month = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];

describe("dated independent Canadian benchmark (#89)", () => {
  it("reconciles partial-year taxable income, embedded tax, withholding and room-exhausted saving", () => {
    const months: Month[] = [];
    const r = calculateProjection(accumulationBenchmark(), { onMonth: m => months.push(m) });
    const [first, second] = r.annual;
    expect(first.period).toMatchObject({ startDate: "2026-07-01", endDate: "2026-12-31", status: "partial_period" });
    expect(months.filter(m => m.date.startsWith("2026"))).toHaveLength(6);
    if (first.tax.mode !== "canadian_annual") throw new Error("annual tax required");
    expect(first.tax.openingIncome.employment).toBe(30001.5);
    expect(first.tax.projectionIncome.employment).toBe(30001.5);
    expect(first.tax.fullAnnualTax.taxableIncomeBasis).toBe(60003);
    expect(first.tax.fullAnnualTax.federal.bracketTax).toBe(8496.62);
    expect(first.tax.fullAnnualTax.ontario.bracketTax).toBe(3280.74);
    expect(first.tax.fullAnnualTax.totals).toMatchObject({ federalTax: 5983.20,
      ontarioTax: 2624.80, ontarioHealthPremium: 600, oasRecoveryTax: 0, totalTax: 9208 });
    expect(first.tax.embeddedAnnualTax.totals.totalTax).toBe(9208);
    expect(first.tax.projectionFundedTax).toBe(0);
    expect(first.nominal.income.employment).toBe(24000);
    expect(first.nominal.contributions).toMatchObject({ incomeWithheld: 200,
      unallocatedIncomeWithheld: 400, cashFunded: 14600 });
    expect(first.nominal.balances).toMatchObject({ cash: 3400, tfsa: 500,
      rrspRrif: 2000, nonRegistered: 12300, financialAssets: 18200 });
    expect(second.nominal.balances.financialAssets).toBe(30800);
    expect(second.nominal.withdrawals.cash).toBe(6000);
    expect(second.nominal.balances.cash).toBe(400);
    const room = second.nominal.registeredAccountRoom!;
    cents(room.rrsp.annualNewRoom, 60003 * .18 - 1200 - 300);
    cents(room.rrsp.closingRoom, 700.54);
    expect(room.tfsa.annualNewRoom).toBe(7000);
    // Each monthly balance uses external flows; deposits and withdrawals only move assets.
    let opening = 0;
    for (const { flow } of months) {
      cents(flow.balances.financialAssets, opening + flow.income.total + flow.contributions.incomeWithheld
        - flow.outflows.essential - flow.outflows.discretionary - flow.outflows.tax);
      opening = flow.balances.financialAssets;
    }
    expect(months.filter(m => m.working)).toHaveLength(12);
    expect(months.at(-1)!.flow.balances.cash).toBe(400);
  });

  it("reconciles conversion-year exemption, December minimum, credits and retirement cash", () => {
    const months: Month[] = [];
    const r = calculateProjection(withdrawalBenchmark(), { onMonth: m => months.push(m) });
    const [first, second] = r.annual;
    expect(first.rrif.minimumRequired).toBe(0);
    expect(second.rrif).toMatchObject({ factorAge: 71, openingFairMarketValue: 100000,
      minimumRequired: 5280, forcedDecemberWithdrawal: 5280, remainingMinimum: 0, satisfied: true });
    expect(rrifPrescribedFactor(72).factor * 100000).toBe(5400);
    for (const [row, tax, assets, cash] of [[first, 1502.17, 116897.83, 16897.83],
      [second, 2639.53, 122658.30, 27938.30]] as const) {
      expect(row.nominal.income).toMatchObject({ cpp: 12000, oas: 8400, pension: 12000 });
      cents(row.nominal.outflows.tax, tax);
      cents(row.nominal.balances.financialAssets, assets);
      cents(row.nominal.balances.cash, cash);
      if (row.tax.mode !== "canadian_annual") throw new Error("annual tax required");
      expect(row.tax.embeddedAnnualTax.totals.totalTax).toBe(0);
      cents(row.tax.projectionFundedTax, tax);
    }
    expect(months.filter(m => m.flow.withdrawals.rrspRrif > 0).map(m => m.date)).toEqual(["2027-12"]);
    let opening = 110000;
    for (const { flow } of months) {
      cents(flow.balances.financialAssets, opening + 2700 - 2000 - flow.outflows.tax);
      opening = flow.balances.financialAssets;
    }
  });

  it("checks CPP factors and the OAS first payable month, partial eligibility and recovery cap", () => {
    cents(cppClaimFactor(60) * 1000, 640);
    cents(cppClaimFactor(70) * 1000, 1420);
    for (const [fraction, expected] of [[1, 700], [.5, 350], [0, 0]]) {
      const p = withdrawalBenchmark();
      p.person.currentAge = 74.5; p.person.retirementAge = 74.5; p.endAge = 75.5;
      p.spendingPhases[0].startAge = 74.5; p.spendingPhases[0].endAge = 75.5;
      p.rrifMinimumWithdrawals = { mode: "not_modelled_compatibility", source: "explicit_configuration" };
      p.person.oas.eligibility = { mode: fraction === 1 ? "full" : fraction ? "partial" : "none",
        fraction, qualifyingResidenceYearsAfter18: fraction === .5 ? 20 : null };
      const months: Month[] = [];
      calculateProjection(p, { onMonth: m => months.push(m) });
      // Month-close age reaches 75 in June; July is the first increased month.
      expect(months[5].date).toBe("2026-06");
      cents(months[5].flow.income.oas, expected);
      cents(months[6].flow.income.oas, expected * 1.1);
    }
    for (const [income, oas, expected] of [[95323, 10000, 0], [100000, 10000, 701.55], [201000, 1000, 1000]]) {
      const tax = calculateAnnualCanadianTax({ calendarYear: 2026, province: "ON", ageAtYearEnd: 75,
        incomeBySource: { ...ZERO_CANADIAN_TAX_INCOME, oas, otherTaxableIncome: income - oas },
        eligiblePensionIncome: 0, futureIndexingRate: 0 });
      cents(tax.oasRecovery.recoveryTax, expected);
    }
  });

  it("keeps nominal/real balances explicit and deterministic stress distinct from funding", () => {
    const p = withdrawalBenchmark(); p.annualInflation = .02;
    const r = calculateProjection(p);
    r.annual.forEach((a, i) => cents(a.real.balances.financialAssets,
      a.nominal.balances.financialAssets / 1.02 ** (i + 1)));
    expect(calculateProjection(p)).toEqual(r);
    const stressed = withdrawalBenchmark(); stressed.monthlyEssentialSpendingToday = 3000;
    const downside = calculateProjection(stressed);
    cents(downside.annual.at(-1)!.nominal.balances.financialAssets, 98658.30);
    cents(122658.30 - downside.annual.at(-1)!.nominal.balances.financialAssets, 24 * 1000);
    cents(downside.annual[0].nominal.withdrawals.cash, 5102.17);
    const unfunded = withdrawalBenchmark(); unfunded.monthlyEssentialSpendingToday = 10000;
    expect(calculateProjection(unfunded).annual.some(a => a.nominal.outflows.unmetSpending > 0)).toBe(true);
  });
});
