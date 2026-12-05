import { describe, expect, it } from "vitest";
import { POST } from "../app/api/v1/projections/route";
import { calculateProjection } from "../src/domain/projection/calculate";
import { expenseDueDates } from "../src/domain/projection/expense-schedule";
import { validateProjectionInputs, type FixedExpenseEventInput, type ProjectionResult } from "../src/domain/projection/types";
import type { ProjectionInputsWithReturnPaths } from "../src/domain/projection/return-path-model";
import { loadPlannerConfig, validatePlannerConfig } from "../src/config/loader";
import { buildExplanation } from "../src/domain/explanations/build";
import { createProjectionSnapshot, projectionSnapshotToCsv } from "../src/domain/projection/export";
import { mortgageRenewalInputs } from "./fixtures/mortgage-renewals";
import { currentBaselineFixture, baselineContextFixture } from "./fixtures/projection";

const bill: FixedExpenseEventInput = {
  id: "synthetic-lease", label: "Synthetic lease", direction: "outflow", amountNominal: 100,
  schedule: { cadence: "biweekly", firstDate: "2026-01-02", endDate: "2026-03-13" },
};
function inputs(): ProjectionInputsWithReturnPaths {
  const p = mortgageRenewalInputs();
  p.events = [structuredClone(bill), {
    id: "synthetic-premium", label: "Synthetic premium", direction: "outflow", amountNominal: 40,
    schedule: { cadence: "monthly", firstDate: "2026-01-31", endDate: "2026-03-30" },
  }];
  return p;
}

describe("fixed nominal expense schedules", () => {
  it("counts actual due dates, partial boundaries and three-payment months without touching debt or contributions", () => {
    const p = inputs();
    const months: { total: number; debt: number; contributions: number }[] = [];
    const result = calculateProjection(p, { onMonth: m => months.push({ total: m.flow.outflows.oneTime, debt: m.flow.outflows.liabilityCashPayment, contributions: m.flow.contributions.total }) });
    expect(months.slice(0, 4).map(m => m.total)).toEqual([240, 240, 100, 0]);
    expect(months.slice(4).every(m => m.total === 0)).toBe(true);
    expect(result.scheduledExpensePayments!.filter(p => p.eventId === bill.id).map(p => p.dueDate)).toEqual([
      "2026-01-16", "2026-01-30", "2026-02-13", "2026-02-27", "2026-03-13",
    ]);
    expect(result.annual[0].nominal.outflows.oneTime).toBe(580);
    const without = structuredClone(p); without.events = [];
    const baseline = calculateProjection(without);
    expect(result.annual[0].nominal.liabilitySchedules).toEqual(baseline.annual[0].nominal.liabilitySchedules);
    expect(result.annual[0].nominal.contributions).toEqual(baseline.annual[0].nominal.contributions);
    expect(result.annual[0].nominal.balances.financialAssets).toBeCloseTo(baseline.annual[0].nominal.balances.financialAssets - 580, 2);
    p.startDate = "2026-01-01";
    const first = calculateProjection(p);
    expect(first.scheduledExpensePayments!.filter(p => p.eventId === bill.id && p.dueDate.startsWith("2026-01"))).toHaveLength(3);
    expect(first.annual[0].nominal.outflows.oneTime).toBe(680);
  });

  it("keeps the same due-date nominal value after moving the forecast and changing inflation", () => {
    const p = inputs();
    p.returnScenario = { label: "Synthetic inflation", source: "explicit_configuration", inflationPath: {
      mode: "monthly", source: "explicit_configuration", entries: [
        { calendarMonth: "2026-01", monthlyInflation: .01 },
        { calendarMonth: "2026-02", monthlyInflation: .02 },
        { calendarMonth: "2026-03", monthlyInflation: -.01 },
      ],
    } };
    const a = calculateProjection(p);
    const due = a.scheduledExpensePayments!.find(p => p.dueDate === "2026-02-27")!;
    expect(due.amountNominal).toBe(100);
    expect(due.amountToday).toBeCloseTo(100 / (1.01 * 1.02), 10);
    expect(a.annual[0].real.outflows.oneTime).toBeCloseTo(240 / 1.01 + 240 / (1.01 * 1.02) + 100 / (1.01 * 1.02 * .99), 2);
    p.startDate = "2026-02-15";
    p.annualInflation = .12;
    delete p.returnScenario;
    const b = calculateProjection(p);
    const shifted = b.scheduledExpensePayments!.find(p => p.dueDate === "2026-02-27")!;
    expect(shifted.amountNominal).toBe(due.amountNominal);
    expect(shifted.amountToday).toBeCloseTo(100 / Math.pow(1.12, 1 / 12), 10);
    expect(b.scheduledExpensePayments!.every(p => p.dueDate >= "2026-02-15")).toBe(true);
    expect(b.annual[0].nominal.outflows.oneTime).toBe(240);
  });

  it("clamps monthly dates from the original day and handles leap years and inclusive final dates", () => {
    const event = { ...bill, schedule: { cadence: "monthly" as const, firstDate: "2028-01-31", endDate: "2028-03-31" } };
    expect(expenseDueDates(event, 2028, 2, "2028-01-01")).toEqual(["2028-02-29"]);
    expect(expenseDueDates(event, 2028, 3, "2028-01-01")).toEqual(["2028-03-31"]);
    expect(expenseDueDates(event, 2028, 4, "2028-01-01")).toEqual([]);
    expect(expenseDueDates({ ...bill, schedule: { ...bill.schedule, endDate: bill.schedule.firstDate } }, 2026, 1, "2026-01-01")).toEqual(["2026-01-02"]);
  });

  it("preserves older today-dollar events and limits scheduled payments to the forecast", () => {
    const p = inputs(); p.annualInflation = .12;
    p.events.push({ id: "old", label: "Old event", calendarYear: 2026, month: 1, direction: "outflow", amountToday: 50 });
    const months: number[] = [];
    const r = calculateProjection(p, { onMonth: m => months.push(m.flow.outflows.oneTime) });
    expect(months[0]).toBeCloseTo(240 + 50 * Math.pow(1.12, 1 / 12), 10);
    expect(r.inputs.events.at(-1)).toEqual(p.events.at(-1));
    p.endAge = 40 + 1 / 12; p.person.retirementAge = p.endAge;
    p.person.employmentIncomePhases[0].endAge = p.endAge;
    p.spendingPhases[0].endAge = p.endAge;
    expect(calculateProjection(p).scheduledExpensePayments!.every(p => p.dueDate < "2026-02-01")).toBe(true);
  });

  it("returns exact totals through the normal API and uses calculated payments in Explain", async () => {
    const p = inputs();
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p }) }));
    expect(response.status).toBe(200);
    const result = await response.json() as ProjectionResult;
    expect(result.annual[0].nominal.outflows.oneTime).toBe(580);
    const document = buildExplanation("annual-outflows", { baseline: currentBaselineFixture, inputs: p, projection: result, overrides: {}, displayMode: "real", selectedAllocationYear: 2026 });
    const rows = document.dataSections!.find(s => s.title === "Scheduled expense payments")!.rows;
    expect(rows.map(row => row.amountNominal)).toEqual(result.scheduledExpensePayments!.map(row => row.amountNominal));
    expect(rows.map(row => row.amountToday)).toEqual(result.scheduledExpensePayments!.map(row => row.amountToday));
    expect(document.dataSections!.find(s => s.title === "Fixed expense rules")!.rows[0]).toMatchObject({ firstDate: bill.schedule.firstDate, endDate: bill.schedule.endDate, cadence: "biweekly" });
  });

  it("parses one config rule and preserves safe schedule evidence without private text or unknown fields", async () => {
    const config = await loadPlannerConfig("config/planner.example.yaml");
    config.futureEvents = inputs().events;
    expect(validatePlannerConfig(config).futureEvents).toEqual(config.futureEvents);
    const p = inputs();
    Object.assign(p.events[0], { id: "private-marker-id", label: "private-marker-label", secret: "private-marker-secret" });
    Object.assign((p.events[0] as FixedExpenseEventInput).schedule, { payee: "private-marker-payee" });
    const b = { ...structuredClone(baselineContextFixture), projectionInputs: p };
    b.derived.investmentContributions.accounts = [];
    b.derived.recurringExpenses.items = [];
    const snapshot = createProjectionSnapshot(calculateProjection(p), b, {});
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain("private-marker");
    expect(projectionSnapshotToCsv(snapshot)).not.toContain("private-marker");
    expect(json).toContain('"scheduledExpensePayments"');
    expect(json).toContain('"firstDate":"2026-01-02"');
    const exported = JSON.parse(json) as { projection: ProjectionResult };
    expect(exported.projection.scheduledExpensePayments![0].eventId).toBe(exported.projection.inputs.events[0].id);
    expect(exported.projection.scheduledExpensePayments![0].amountNominal).toBe(100);
    expect(snapshot.schemaVersion).toBe("13.0");
  });

  it.each([
    { amountNominal: -1 }, { amountNominal: Infinity }, { amountToday: 1 }, { month: 1 }, { targetAccountId: "synthetic-cash" },
    { direction: "inflow" }, { schedule: {} }, { schedule: { ...bill.schedule, cadence: "weekly" } },
    { schedule: { ...bill.schedule, firstDate: "2026-02-30" } },
    { schedule: { ...bill.schedule, endDate: "2025-12-31" } },
  ])("rejects malformed or mixed schedules %j at both boundaries", async patch => {
    const p = inputs(); Object.assign(p.events[0], patch);
    expect(() => validateProjectionInputs(p)).toThrow("Fixed expense");
    const config = await loadPlannerConfig("config/planner.example.yaml"); config.futureEvents = p.events;
    expect(() => validatePlannerConfig(config)).toThrow(patch.targetAccountId ? "targeted event account references" : "Fixed expense");
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p }) }));
    expect(response.status).toBe(400);
  });
});
