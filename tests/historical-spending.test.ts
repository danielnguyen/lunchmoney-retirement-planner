import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { historicalSpendingFixture } from "./fixtures/historical-spending";
import { validatePlannerConfig, loadPlannerConfig } from "../src/config/loader";
import { createLunchMoneyReadService } from "../src/integrations/lunchmoney/read-service";
import { deriveCurrentBaseline } from "../src/domain/baseline/derive";
import { GET } from "../app/api/v1/baseline/current/route";
import { POST } from "../app/api/v1/projections/route";
import { buildExplanation } from "../src/domain/explanations/build";
import { createProjectionSnapshot, projectionSnapshotToCsv } from "../src/domain/projection/export";
import { savedBaselineReconciliation } from "../src/mcp/analysis";
import type { CurrentBaseline } from "../src/domain/baseline/types";

vi.mock("../src/integrations/lunchmoney/read-service", async original => ({
  ...await original<typeof import("../src/integrations/lunchmoney/read-service")>(),
  createLunchMoneyReadService: vi.fn(),
}));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("validates the explicit expense-only opt-in without changing old mappings", async () => {
  const { config } = await historicalSpendingFixture();
  expect(validatePlannerConfig(config).accountMappings["manual:96"]).toEqual({ include: false, type: "exclude" });
  for (const value of ["true", 1, null, {}, []]) {
    config.accountMappings["manual:96"].includeHistoricalSpending = value;
    expect(() => validatePlannerConfig(config)).toThrow("includeHistoricalSpending must be a boolean");
  }
  for (const value of [false, true]) {
    config.accountMappings["manual:96"].includeHistoricalSpending = value;
    expect(validatePlannerConfig(config).accountMappings["manual:96"].includeHistoricalSpending).toBe(value);
  }
  config.accountMappings["manual:synthetic-operating-cash"].includeHistoricalSpending = true;
  expect(() => validatePlannerConfig(config)).toThrow("only supported for excluded accounts");
});

it("reconciles opt-in through saved YAML, baseline/projection APIs, Explain and private export boundaries", async () => {
  const { config, data } = await historicalSpendingFixture();
  const directory = await mkdtemp(join(tmpdir(), "historical-spending-"));
  const path = join(directory, "synthetic.yaml");
  vi.stubEnv("PLANNER_CONFIG_PATH", path);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
  const getTransactions = vi.fn(async (start: string, end: string) => data.transactions.filter(t => t.date >= start && t.date <= end));
  vi.mocked(createLunchMoneyReadService).mockReturnValue({
    getCategories: async () => data.categories,
    getManualAccounts: async () => data.manualAccounts,
    getPlaidAccounts: async () => data.plaidAccounts,
    getRecurringItems: async () => data.recurringItems,
    getTransactions,
  } as unknown as ReturnType<typeof createLunchMoneyReadService>);
  const baselines: CurrentBaseline[] = [];
  try {
    for (const enabled of [undefined, false, true]) {
      if (enabled !== undefined) config.accountMappings["manual:96"].includeHistoricalSpending = enabled;
      await writeFile(path, stringify(config));
      const loaded = await loadPlannerConfig(path);
      expect(loaded.accountMappings["manual:96"].includeHistoricalSpending).toBe(enabled);
      const response = await GET();
      const baseline = await response.json() as CurrentBaseline;
      expect(response.status, JSON.stringify(baseline)).toBe(200);
      baselines.push(baseline);
      expect(getTransactions).toHaveBeenLastCalledWith("2025-07-01", "2026-07-01");
      expect(baseline.transactionWindow).toMatchObject({ startDate: "2025-07-01", endDate: "2026-07-01", trailingMonths: 12 });
      expect(baseline.derived.essentialSpending.trailingTotal).toBe(enabled ? 1200 : 240);
      expect(baseline.derived.discretionarySpending.trailingTotal).toBe(enabled ? 480 : 0);
      expect(baseline.projectionInputs.monthlyEssentialSpendingToday).toBe(enabled ? 100 : 20);
      expect(baseline.projectionInputs.monthlyDiscretionarySpendingToday).toBe(enabled ? 40 : 0);
      expect(baseline.projectionInputs.accounts.some(a => a.id === "manual:96")).toBe(false);
      expect(baseline.projectionInputs.liabilities.some(a => a.id === "manual:96")).toBe(false);
      expect(baseline.cashFlowAudit.income.history).toEqual(baselines[0].cashFlowAudit.income.history);
      const projected = await POST(new Request("http://localhost/api/v1/projections", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs: baseline.projectionInputs }),
      }));
      expect(projected.status).toBe(200);
      const projection = await projected.json();
      for (const target of ["baseline-essential", "baseline-discretionary"] as const) {
        const explanation = buildExplanation(target, { baseline, inputs: baseline.projectionInputs, projection, overrides: {}, displayMode: "nominal", selectedAllocationYear: 2026 });
        const rows = explanation.dataSections!.find(s => s.title === "Category and account audit")!.rows;
        expect(rows.reduce((sum, row) => sum + Number(row.trailingTotal), 0)).toBe(target === "baseline-essential" ? (enabled ? 1200 : 240) : (enabled ? 480 : 0));
        if (enabled) expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ accountTreatment: "Historical spending only", transactionCount: 2 })]));
      }
      const snapshot = createProjectionSnapshot(projection, baseline, {});
      const exported = JSON.stringify(snapshot) + projectionSnapshotToCsv(snapshot, "nominal") + JSON.stringify(savedBaselineReconciliation(baseline, { topic: "income_history" }));
      for (const marker of ["manual:96", "plaid:96", "Synthetic excluded card", "Synthetic private payee marker", "987654", "includeHistoricalSpending"]) expect(exported).not.toContain(marker);
    }
    expect(baselines[1]).toEqual(baselines[0]);
    expect(baselines[2].projectionInputs.accounts).toEqual(baselines[0].projectionInputs.accounts);
    expect(baselines[2].projectionInputs.liabilities).toEqual(baselines[0].projectionInputs.liabilities);
    expect(baselines[2].derived.monthlyIncome).toEqual(baselines[0].derived.monthlyIncome);
    expect(baselines[2].derived.investmentContributions).toEqual(baselines[0].derived.investmentContributions);
    expect(baselines[2].provenance["accountMappings.manual:96.includeHistoricalSpending"]).toMatchObject({ value: true, sourceType: "local_configuration", effectiveDate: "2026-07-01" });
  } finally { await rm(directory, { recursive: true, force: true }); }
}, 30000);

it("opts in a Plaid source independently of a manual source with the same numeric ID", async () => {
  const { config, data } = await historicalSpendingFixture();
  config.accountMappings["plaid:96"].includeHistoricalSpending = true;
  const window = { startDate: "2025-07-01", endDate: "2026-07-01", trailingMonths: 12 };
  data.transactions = data.transactions.filter(t => t.date >= window.startDate && t.date <= window.endDate);
  const baseline = deriveCurrentBaseline(validatePlannerConfig(config), data, window, window.endDate);
  expect(baseline.derived.essentialSpending.trailingTotal).toBe(360);
  expect(baseline.derived.discretionarySpending.trailingTotal).toBe(0);
  expect(baseline.cashFlowAudit.essentialSpending.breakdown).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId: "plaid:96", accountTreatment: "Historical spending only", trailingTotal: 120 }),
  ]));
  expect(baseline.projectionInputs.accounts.some(a => a.id === "plaid:96")).toBe(false);
});
