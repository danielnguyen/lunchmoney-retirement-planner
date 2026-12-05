import { expect, it } from "vitest";
import { POST } from "../app/api/v1/projections/route";
import { assertSavingsPolicyReconciled, calculateProjection } from "../src/domain/projection/calculate";
import type { ProjectionInputs, ProjectionResult, ProjectionView } from "../src/domain/projection/types";
import { balancedSavingsFixture } from "./fixtures/surplus";

async function project(inputs: ProjectionInputs) {
  const response = await POST(new Request("http://localhost/api/v1/projections", {
    method: "POST", body: JSON.stringify({ inputs }),
  }));
  const result = await response.json();
  expect(response.status, JSON.stringify(result)).toBe(200);
  return result as ProjectionResult;
}

const pointFields = new Set(["operatingCashTarget", "operatingCashBalance", "combinedReserveTarget",
  "combinedReserveBalance", "operatingTargetUnfunded", "reserveTargetUnfunded"]);

it.each([12, 17, 7])("reconciles %s months through the ordinary endpoint in both dollar bases", async months => {
  const inputs = balancedSavingsFixture(months);
  if (months !== 12) {
    inputs.startDate = "2026-03-17";
    inputs.annualInflation = .03129;
    inputs.monthlyEssentialSpendingToday = 817.391;
    inputs.person.employmentIncomePhases[0].annualNetCashToday = 67913.27;
    inputs.accounts[2].contributionPhases[0].monthlyAmountToday = 819.137;
    inputs.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 4102.319;
  }
  const original = structuredClone(inputs);
  const result = await project(inputs);
  const monthly: { date: string; factor: number; flow: ProjectionView }[] = [];
  calculateProjection(inputs, { onMonth: m => monthly.push({ date: m.date, factor: m.inflationFactor, flow: m.flow }) });
  expect(inputs).toEqual(original);
  expect(monthly).toHaveLength(months);
  for (const basis of ["nominal", "real"] as const) {
    for (const row of result.annual) {
      const period = monthly.filter(m => m.date.startsWith(String(row.calendarYear)));
      const view = row[basis];
      for (const key of Object.keys(view.savingsPolicy) as (keyof ProjectionView["savingsPolicy"])[]) {
        const selected = pointFields.has(key) ? period.slice(-1) : period;
        const raw = selected.reduce((sum, m) => sum + m.flow.savingsPolicy[key] / (basis === "real" ? m.factor : 1), 0);
        expect(view.savingsPolicy[key], `${basis} ${key}`).toBeCloseTo(raw, 2);
      }
      for (const key of ["accountContributions", "accountSweepAllocations"] as const) {
        for (const [id, amount] of Object.entries(view[key])) {
          expect(amount).toBeCloseTo(period.reduce((sum, m) => sum + (m.flow[key][id] ?? 0) / (basis === "real" ? m.factor : 1), 0), 2);
        }
      }
      const last = period.at(-1)!;
      for (const [id, amount] of Object.entries(view.accountBalances)) {
        expect(amount).toBeCloseTo(last.flow.accountBalances[id] / (basis === "real" ? last.factor : 1), 2);
      }
    }
    const last = monthly.at(-1)!;
    for (const key of Object.keys(last.flow.savingsPolicy) as (keyof ProjectionView["savingsPolicy"])[]) {
      expect(result.retirementSnapshot[basis].savingsPolicy[key]).toBeCloseTo(last.flow.savingsPolicy[key] / (basis === "real" ? last.factor : 1), 2);
    }
  }
  const savings = result.annual[0].nominal.savingsPolicy;
  for (const key of ["personalAllowed", "personalRetainedAsCash", "workplaceAllowed", "reserveRetainedAsCash", "reserveRedirected", "unplannedCashSwept"] as const) {
    expect(savings[key], key).toBeGreaterThan(0);
  }
  expect(result.scheduledExpensePayments!.every(p => p.amountNominal === 179.87)).toBe(true);
  expect(result.scheduledExpensePayments!.at(-1)!.dueDate).toBe("2026-08-28");
  if (months === 12) {
    // This rounded report is the original false-positive; raw validation must pass.
    expect(() => assertSavingsPolicyReconciled(result.annual[0].real, "rounded", inputs.savingsPolicy)).toThrow("failed to reconcile");
    const withoutBill = structuredClone(inputs); withoutBill.events = [];
    expect((await project(withoutBill)).annual[0].nominal.outflows.oneTime).toBe(0);
    expect(result.annual[0].nominal.outflows.oneTime).toBe(2698.05);
  }
});

it.each(["positiveCashAvailable", "totalInvestmentDeposits", "reserveTargetUnfunded"] as const)(
  "rejects a genuine five-cent raw %s mismatch without changing the threshold", key => {
    const inputs = balancedSavingsFixture();
    let raw: ProjectionView | undefined;
    calculateProjection(inputs, { onMonth: m => { raw = m.flow; } });
    expect(raw).toBeDefined();
    expect(() => assertSavingsPolicyReconciled(raw!, "raw ledger", inputs.savingsPolicy)).not.toThrow();
    raw!.savingsPolicy[key] += .05;
    expect(() => assertSavingsPolicyReconciled(raw!, "raw ledger", inputs.savingsPolicy)).toThrow("Simple savings policy failed to reconcile for raw ledger");
  },
);
