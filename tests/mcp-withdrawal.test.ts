import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { savedWithdrawalEvidence, withdrawalEvidenceInput } from "@/src/mcp/withdrawal-evidence";
import { annualSpendableCashRows, withdrawalComparisonRows } from "@/src/domain/projection/withdrawal-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { drawdownFixture } from "./fixtures/withdrawal";

function baseline() {
  const b = structuredClone(currentBaselineFixture);
  b.projectionInputs = drawdownFixture();
  b.projectionInputs.startDate = "2026-07-01";
  b.projectionInputs.annualInflation = .023;
  if (b.projectionInputs.nonRegisteredTaxation.mode === "simplified_canadian") b.projectionInputs.nonRegisteredTaxation.accounts.forEach(a => { a.openingAdjustedCostBase.effectiveDate = b.projectionInputs.startDate; });
  b.projectionInputs.person.oas.fullMonthlyAmountAt65Today = 733;
  b.projectionInputs.accounts[2].openingBalance = 2000000;
  if (b.projectionInputs.tax.mode === "canadian_annual") {
    b.projectionInputs.tax.openingTaxYearBeforeProjectionMonth.throughMonth = 6;
    b.projectionInputs.tax.openingTaxYearBeforeProjectionMonth.source = "explicit_configuration";
  }
  return b;
}

describe("saved withdrawal evidence", () => {
  it.each(["static_priority", "planned_registered_bridge"] as const)("matches normal API and shared dashboard rows for %s", async strategy => {
    const b = baseline(), p = b.projectionInputs;
    if (strategy === "static_priority") p.retirementDrawdown = { strategy, annualSpendableCashTargetToday: 24000 };
    const original = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    const comparison = savedWithdrawalEvidence(b, { view: "comparison" });
    expect(comparison.rows).toEqual(withdrawalComparisonRows(api));
    if (api.drawdownComparison) expect(comparison.rows[1]).toEqual({ strategy: "planned", ...api.drawdownComparison.planned });
    expect(comparison.status).toBe(strategy === "static_priority" ? "not_configured" : "available");
    for (const mode of ["real", "nominal"] as const) {
      const first = savedWithdrawalEvidence(b, { view: "annual", mode });
      const all = [...first.rows]; let next = first.nextOffset;
      while (next !== null) {
        const page = savedWithdrawalEvidence(b, { view: "annual", mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        all.push(...page.rows); next = page.nextOffset;
      }
      const expected = annualSpendableCashRows(api, mode);
      expect(all).toEqual(expected);
      expect(expected[0].months).toBe(6);
      const raw = api.annual[0][mode];
      expect(expected[0]).toMatchObject({ externalIncome: raw.income.total,
        electiveRegisteredWithdrawals: raw.spendableCash!.electiveRegisteredWithdrawals,
        plannedRegisteredWithdrawals: raw.spendableCash!.plannedRegisteredWithdrawals,
        mandatoryRrifPayments: raw.spendableCash!.mandatoryRrifPayments,
        modeledTax: raw.outflows.tax, fundedTax: raw.spendableCash!.taxes,
        oasRecovery: raw.spendableCash!.oasRecovery, consumption: raw.spendableCash!.consumption,
        shortfall: raw.spendableCash!.shortfall });
      expect(expected.some(r => r.mandatoryRrifPayments > 0)).toBe(true);
      expect(expected.some(r => r.modeledTax > 0)).toBe(true);
      expect(expected.some(r => r.oasRecovery > 0)).toBe(true);
      const year = expected[1];
      expect(savedWithdrawalEvidence(b, { view: "annual", mode, fromYear: year.year, throughYear: year.year }).rows).toEqual([year]);
      expect(savedWithdrawalEvidence(b, { view: "annual", mode, offset: 100000 }).rows).toEqual([]);
      expect(savedWithdrawalEvidence(b, { view: "annual", mode, fromYear: 2300 }).rows).toEqual([]);
      expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
      for (const marker of ["manual:", "synthetic:", "sourceDescription", "projectionInputs", "Synthetic registered"]) expect(JSON.stringify(first)).not.toContain(marker);
    }
    expect(b).toEqual(original);
  }, 30000);

  it("preserves disabled, missing annual rows and unreached terminal states", async () => {
    const b = baseline(); delete b.projectionInputs.retirementDrawdown;
    expect(savedWithdrawalEvidence(b, { view: "annual" })).toMatchObject({ rows: [], status: "not_configured" });
    b.projectionInputs = drawdownFixture();
    b.projectionInputs.accounts.forEach(a => { a.openingBalance = 0; });
    if (b.projectionInputs.nonRegisteredTaxation.mode === "simplified_canadian") b.projectionInputs.nonRegisteredTaxation.accounts.forEach(a => { a.openingAdjustedCostBase.amount = 0; });
    const result = savedWithdrawalEvidence(b, { view: "comparison" });
    expect(result.rows.some(r => "shortfallToday" in r && r.shortfallToday > 0)).toBe(true);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    const api: ProjectionResult = await response.json();
    api.annual.forEach(y => { delete y.real.spendableCash; });
    expect(annualSpendableCashRows(api, "real")).toEqual([]);
    b.projectionInputs.person.retirementAge = b.projectionInputs.person.currentAge;
    b.projectionInputs.person.employmentIncomePhases = [];
    b.projectionInputs.liabilities = [{ id: "private-marker", label: "private-marker", origin: "lunchmoney", openingBalance: 1e8, balanceAsOf: b.projectionInputs.startDate, role: null, treatment: { mode: "payoff_at_projection_start" }, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 0 }];
    const stopped = savedWithdrawalEvidence(b, { view: "comparison" });
    expect(stopped.completion).toBe("stopped_unfunded_liability");
    expect(stopped.rows[1]).toMatchObject({ terminalAssetsToday: null, terminalLiquidationAssetsToday: null, terminalFloorMet: false });
  });

  it("rejects changed saved inputs and source windows before continuation", () => {
    const b = baseline(), first = savedWithdrawalEvidence(b, { view: "annual" });
    for (const changed of [() => { b.projectionInputs.accounts[0].openingBalance++; }, () => { b.dataThrough = "2026-12-31"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }]) {
      changed(); expect(() => savedWithdrawalEvidence(b, { view: "annual", offset: 12, evidenceFingerprint: first.evidenceFingerprint })).toThrow("Saved plan changed");
    }
  });

  it.each([{ view: "annual", mode: "invalid" }, { view: "comparison", mode: "nominal" }, { view: "comparison", fromYear: 2026 }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "annual", offset: -1 }, { view: "annual", offset: 100001 }, { view: "annual", inputs: {} }, { view: "annual", evidenceFingerprint: "private" }])("rejects invalid selectors %j", args => {
    expect(withdrawalEvidenceInput.safeParse(args).success).toBe(false);
  });
});
