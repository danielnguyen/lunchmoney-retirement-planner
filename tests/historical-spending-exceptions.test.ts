import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { historicalSpendingFixture } from "./fixtures/historical-spending";
import { validatePlannerConfig, loadPlannerConfig } from "../src/config/loader";
import { deriveCurrentBaseline } from "../src/domain/baseline/derive";
import { createLunchMoneyReadService } from "../src/integrations/lunchmoney/read-service";
import { GET } from "../app/api/v1/baseline/current/route";
import { POST } from "../app/api/v1/projections/route";
import { createProjectionSnapshot } from "../src/domain/projection/export";
import { projectedPhaseSpending } from "../src/domain/projection/expense-schedule";
import { careerPreset } from "../src/domain/scenario/career";
import { materializeComparisonInputs } from "../src/domain/scenario/comparison";
import { evaluateMilestoneFunding } from "../src/domain/projection/calculate";
import type { CurrentBaseline } from "../src/domain/baseline/types";

vi.mock("../src/integrations/lunchmoney/read-service", async original => ({
  ...await original<typeof import("../src/integrations/lunchmoney/read-service")>(),
  createLunchMoneyReadService: vi.fn(),
}));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const window = { startDate: "2025-07-01", endDate: "2026-07-01", trailingMonths: 12 };
async function fixture() {
  const { config, data } = await historicalSpendingFixture();
  config.accountMappings["manual:96"].includeHistoricalSpending = true;
  const purchase = { ...data.transactions[0], id: 139001, to_base: 1200 };
  data.transactions = [purchase, purchase, { ...purchase, id: 139002, to_base: 600 }];
  config.spendingPhases = [
    { id: "before", label: "Synthetic before", startAge: 38, endAge: 39, essentialMultiplier: 2, discretionaryMultiplier: 1 },
    { id: "after", label: "Synthetic after", startAge: 39, endAge: 95, essentialMultiplier: 0.5, discretionaryMultiplier: 1 },
  ];
  return { config, data };
}

it("rejects duplicate selectors and invalid phase references, and preserves old YAML", async () => {
  const { config } = await fixture();
  expect(validatePlannerConfig(config).historicalSpendingExceptions).toBeUndefined();
  for (const rules of [null, {}, [{ transactionId: -1 }], [{ transactionId: 1.5 }], [{ transactionId: "1" }],
    [{ transactionId: 1 }, { transactionId: 1, spendingPhaseIds: ["after"] }],
    [{ transactionId: 1, spendingPhaseIds: [] }], [{ transactionId: 1, spendingPhaseIds: ["after", "after"] }],
    [{ transactionId: 1, spendingPhaseIds: ["missing"] }]]) {
    config.historicalSpendingExceptions = rules;
    expect(() => validatePlannerConfig(config)).toThrow();
  }
});

it.each([undefined, ["after"]])("keeps observed purchases and applies normalized omission only in selected phases: %j", async spendingPhaseIds => {
  const { config, data } = await fixture();
  const original = structuredClone(data);
  const derive = () => deriveCurrentBaseline(validatePlannerConfig(config), data, window, "2026-07-01T12:00:00Z");
  const before = derive();
  config.historicalSpendingExceptions = [{ transactionId: 139001, ...(spendingPhaseIds ? { spendingPhaseIds } : {}) }];
  const after = derive();
  expect(after.derived).toEqual(before.derived);
  expect(after.cashFlowAudit).toEqual(before.cashFlowAudit);
  expect(after.derived.essentialSpending.trailingTotal).toBe(1800);
  expect(after.cashFlowAudit.spendingHistory!.reduce((n, m) => n + m.essential, 0)).toBe(1800);
  expect(after.projectionInputs.monthlyEssentialSpendingToday).toBe(150);
  const inputs = after.projectionInputs;
  expect(inputs.accounts).toEqual(before.projectionInputs.accounts);
  expect(inputs.person).toEqual(before.projectionInputs.person);
  expect(inputs.events).toEqual(before.projectionInputs.events);
  expect(inputs.liabilities).toEqual(before.projectionInputs.liabilities);
  expect(inputs.spendingPhases.map(p => projectedPhaseSpending(inputs, p).essential)).toEqual(spendingPhaseIds ? [300, 25] : [100, 25]);
  const monthly: number[] = [];
  evaluateMilestoneFunding(inputs, { onMonth: month => { monthly.push(month.flow.outflows.essential / month.inflationFactor); } });
  expect(monthly[11]).toBeCloseTo(spendingPhaseIds ? 300 : 100, 8);
  expect(monthly[12]).toBeCloseTo(25, 8);
  expect(data).toEqual(original);
  const moved = deriveCurrentBaseline(validatePlannerConfig(config), data,
    { ...window, startDate: "2026-07-02", endDate: "2027-07-02" }, "2027-07-02T00:00:00Z");
  expect(moved.projectionInputs.spendingPhases.every(p => p.monthlyEssentialExceptionToday === 0)).toBe(true);
  // Ordinary source reads drop the expired observation while retaining other purchases.
  const expiredData = { ...data, transactions: data.transactions.map(t =>
    t.id === 139001 ? { ...t, date: "2025-06-30" } : t).filter(t => t.date >= window.startDate && t.date <= window.endDate) };
  const expired = deriveCurrentBaseline(validatePlannerConfig(config), expiredData, window, "2026-07-01T12:00:00Z");
  expect(expired.derived.essentialSpending.trailingTotal).toBe(600);
  expect(expired.projectionInputs.spendingPhases.every(p => p.monthlyEssentialExceptionToday === 0)).toBe(true);
  expect(expired.projectionInputs.spendingPhases.map(p => projectedPhaseSpending(expired.projectionInputs, p).essential)).toEqual([100, 25]);
});

it("uses the selected divisor and the compatibility phase when spending phases are omitted", async () => {
  const { config, data } = await fixture();
  delete config.spendingPhases;
  config.historicalSpendingExceptions = [{ transactionId: 139001 }];
  const inputs = deriveCurrentBaseline(validatePlannerConfig(config), data,
    { ...window, startDate: "2026-01-01", trailingMonths: 6 }, "2026-07-01T00:00:00Z").projectionInputs;
  expect(inputs.spendingPhases).toHaveLength(1);
  expect(inputs.spendingPhases[0].monthlyEssentialExceptionToday).toBe(200);
  expect(projectedPhaseSpending(inputs, inputs.spendingPhases[0]).essential).toBe(100);
});

it("never subtracts refunds, excluded rows, pending rows, transfers or out-of-window purchases", async () => {
  const { config, data } = await historicalSpendingFixture();
  config.accountMappings["manual:96"].includeHistoricalSpending = true;
  config.historicalSpendingExceptions = [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(transactionId => ({ transactionId }));
  const baseline = deriveCurrentBaseline(validatePlannerConfig(config), data, window, "2026-07-01T00:00:00Z");
  expect(baseline.projectionInputs.spendingPhases.every(p => p.monthlyEssentialExceptionToday === 0 && p.monthlyDiscretionaryExceptionToday === 0)).toBe(true);
  config.historicalSpendingExceptions = [{ transactionId: 3 }];
  const discretionary = deriveCurrentBaseline(validatePlannerConfig(config), data, window, "2026-07-01T00:00:00Z").projectionInputs;
  expect(discretionary.spendingPhases[0].monthlyDiscretionaryExceptionToday).toBe(50);
  expect(projectedPhaseSpending(discretionary, discretionary.spendingPhases[0]).discretionary).toBe(0); // signed refunds cannot create an inflow
});

it("carries saved YAML through baseline and projection APIs, career boundaries, and share-safe export", async () => {
  const { config, data } = await fixture();
  config.historicalSpendingExceptions = [{ transactionId: 139001, spendingPhaseIds: ["after"] }];
  const directory = await mkdtemp(join(tmpdir(), "spending-exceptions-"));
  const path = join(directory, "synthetic.yaml");
  vi.stubEnv("PLANNER_CONFIG_PATH", path);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
  vi.mocked(createLunchMoneyReadService).mockReturnValue({
    getCategories: async () => data.categories, getManualAccounts: async () => data.manualAccounts,
    getPlaidAccounts: async () => data.plaidAccounts, getRecurringItems: async () => data.recurringItems,
    getTransactions: async (start: string, end: string) => data.transactions.filter(t => t.date >= start && t.date <= end),
  } as unknown as ReturnType<typeof createLunchMoneyReadService>);
  try {
    await writeFile(path, stringify(config));
    expect((await loadPlannerConfig(path)).historicalSpendingExceptions).toEqual(config.historicalSpendingExceptions);
    const response = await GET();
    expect(response.status).toBe(200);
    const baseline = await response.json() as CurrentBaseline;
    const inputs = baseline.projectionInputs;
    const project = async (active = inputs) => {
      const response = await POST(new Request("http://localhost/api/v1/projections", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: active }),
      }));
      const result = await response.json();
      expect(response.status, JSON.stringify(result)).toBe(200);
      return result;
    };
    const projection = await project();
    const ordinary: number[] = [];
    evaluateMilestoneFunding(inputs, { onMonth: month => { ordinary.push(month.flow.outflows.essential / month.inflationFactor); } });
    expect(ordinary[11]).toBeCloseTo(300, 8);
    expect(ordinary[12]).toBeCloseTo(25, 8);
    const scenario = careerPreset(inputs, "reduced_income");
    const career = scenario.careerTransition!;
    career.transitionAge = 38.5;
    career.phases = [{ ...career.phases[0], startAge: 38.5, endAge: 62 }];
    const unchangedDates = materializeComparisonInputs(inputs, scenario);
    const oldValues: number[] = [];
    evaluateMilestoneFunding(unchangedDates, { onMonth: month => { oldValues.push(month.flow.outflows.essential / month.inflationFactor); } });
    expect(oldValues[6]).toBeCloseTo(300, 8);
    career.phases[0].spendingExceptionPhaseId = "after";
    config.scenarioComparison = [scenario];
    await writeFile(path, stringify(config));
    expect((await loadPlannerConfig(path)).scenarioComparison![0].careerTransition!.phases[0].spendingExceptionPhaseId).toBe("after");
    const comparisonResponse = await POST(new Request("http://localhost/api/v1/projections", {
      method: "POST", body: JSON.stringify({ inputs, scenarioComparison: [scenario] }),
    }));
    expect(comparisonResponse.status).toBe(200);
    const comparison = (await comparisonResponse.json())[0];
    expect(comparison.status).not.toBe("unavailable");
    const changed = materializeComparisonInputs(inputs, scenario);
    const changedProjection = await project(changed);
    expect(changedProjection.summary).toEqual(comparison.summary);
    expect(changedProjection.annual.map((row: { real: { outflows: { essential: number } } }) => row.real.outflows.essential)).toEqual(
      comparison.annual.map((row: { lifestyle: number }) => row.lifestyle));
    const values: number[] = [];
    evaluateMilestoneFunding(changed, { onMonth: month => { values.push(month.flow.outflows.essential / month.inflationFactor); } });
    expect(values[5]).toBeCloseTo(300, 8);
    expect(values[6]).toBeCloseTo(100, 8); // changed career starts the selected treatment
    expect(values[11]).toBeCloseTo(100, 8);
    expect(values[12]).toBeCloseTo(100, 8); // 50 remaining * career multiplier 2
    expect(changed.events).toEqual(inputs.events);
    expect(changed.accounts).toEqual(unchangedDates.accounts);
    expect((await (await GET()).json()).cashFlowAudit).toEqual(baseline.cashFlowAudit);
    expect(await project()).toEqual(projection);
    for (const selection of ["missing", "", null, 42]) {
      const invalid = structuredClone(scenario);
      Object.assign(invalid.careerTransition!.phases[0], { spendingExceptionPhaseId: selection });
      expect(() => materializeComparisonInputs(inputs, invalid)).toThrow();
      expect(() => validatePlannerConfig({ ...config, scenarioComparison: [invalid] })).toThrow();
    }
    const exported = JSON.stringify(createProjectionSnapshot(projection, baseline, {}));
    for (const marker of ["139001", "transactionId", "historicalSpendingExceptions", "Synthetic private payee marker", "manual:96"]) expect(exported).not.toContain(marker);
    expect(exported).toContain('"monthlyEssentialExceptionToday":100');
    const changedExport = JSON.stringify(createProjectionSnapshot(changedProjection, baseline, {}));
    for (const marker of ["spendingExceptionPhaseId", "139001", "transactionId", "historicalSpendingExceptions", "Synthetic private payee marker", "manual:96"]) expect(changedExport).not.toContain(marker);
  } finally { await rm(directory, { recursive: true, force: true }); }
}, 30000);
