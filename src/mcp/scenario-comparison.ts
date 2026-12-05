import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateComparison, type ComparisonResult } from "@/src/domain/scenario/comparison";
import { calculationBudget, context, McpPlannerError } from "./planner";

export const savedComparisonInput = z.strictObject({
  view: z.enum(["scorecard", "cash_flow", "trajectory"]),
  scenario: z.number().int().min(1).max(20).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => a.view === "scorecard" ? a.scenario === undefined : a.scenario !== undefined);

// Keep this scalar allowlist separate from the private definition, activeInputs,
// warnings and full summary. Null flags mean unavailable, not a failed calculation.
export function comparisonScorecard(r: ComparisonResult) {
  return {
    status: r.status,
    workingLifeFeasible: r.summary ? r.workingLifeFeasible : null,
    lifetimeViable: r.summary ? r.lifetimeViable : null,
    coastVerified: r.coastVerified,
    coastFundingWithoutSurplusToday: r.coastFundingWithoutSurplusToday,
    retirementAge: r.retirementAge, terminalAge: r.terminalAge,
    requiredFinancialAssetsToday: r.retirementRequirement?.requiredFinancialAssetsToday ?? null,
    financialAssetsAtRetirementToday: r.summary?.financialAssetsAtRetirementToday ?? null,
    mortgagePayoffAge: r.summary?.mortgagePayoffAge ?? null,
    firstFundingShortfallAge: r.firstFundingShortfallAge,
    financialAssetsDepletionAge: r.summary?.financialAssetsDepletionAge ?? null,
    endingFinancialAssetsToday: r.summary?.endingFinancialAssetsToday ?? null,
    maximumSustainableSpending: "not_calculated",
  };
}

export function savedScenarioComparison(b: CurrentBaseline, raw: unknown) {
  const a = savedComparisonInput.parse(raw), offset = a.offset ?? 0;
  const definitions = b.scenarioComparison ?? [];
  if (definitions.length > 20) throw new McpPlannerError("Saved comparison exceeds the 20-scenario calculation limit. Review the saved comparison in the planner.");
  if (a.scenario !== undefined && a.scenario > definitions.length) throw new McpPlannerError("Scenario unavailable. Select a numbered scenario from the saved scorecard.");
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, definitions, dataThrough: b.dataThrough, window: b.transactionWindow,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint) throw new McpPlannerError("Saved comparison changed. Restart from the scorecard before reading more pages.");
  // Evaluate the complete configured set: any career definition changes ALL
  // allocation ledgers to full horizon in the existing browser/API contract.
  const results = calculateComparison(structuredClone(b.projectionInputs), structuredClone(definitions), calculationBudget(b));
  const selected = a.scenario === undefined ? undefined : results[a.scenario - 1];
  const rows = a.view === "scorecard"
    ? results.map((r, i) => ({ scenario: i + 1, allocationHorizon: r.allocationHorizon, ...comparisonScorecard(r) }))
    : a.view === "trajectory"
      ? selected!.trajectory.map(r => ({ age: r.age, financialAssetsToday: r.financialAssetsToday }))
      : selected!.annual.map(r => ({
        year: r.year, months: r.months, takeHome: r.takeHome, lifestyle: r.lifestyle,
        liabilityPayments: r.liabilityPayments, extraDebtPayments: r.extraDebtPayments,
        plannedPersonal: r.plannedPersonal, actualPersonal: r.actualPersonal,
        personalDeposits: r.personalDeposits, withdrawalFundedPersonal: r.withdrawalFundedPersonal,
        withheld: r.withheld, withdrawals: r.withdrawals, tax: r.tax, otherOutflows: r.otherOutflows,
        retained: r.retained, targetedDeposits: r.targetedDeposits, unfunded: r.unfunded,
        unallocatedPersonal: r.unallocatedPersonal, reconciliationDifference: r.reconciliationDifference,
      }));
  const size = a.view === "scorecard" ? 4 : 12;
  return {
    ...context(b), identity: "saved_comparison_with_fresh_baseline_no_temporary_overrides",
    evidenceFingerprint, view: a.view, scenario: a.scenario ?? null,
    totalScenarios: definitions.length, status: selected?.status ?? (definitions.length ? "configured" : "empty"),
    allocationHorizon: selected?.allocationHorizon ?? null,
    rows: rows.slice(offset, offset + size), offset, totalRows: rows.length,
    nextOffset: offset + size < rows.length ? offset + size : null,
    continuation: "Repeat the same view and scenario with nextOffset and evidenceFingerprint. Restart if the fingerprint changes. Numbered scenarios are aliases within this saved comparison only.",
    semantics: "Cash-flow amounts sum reported months in today's CAD; trajectory balances are reported annual endpoints. Missing periods are not filled. Null scorecard values are unavailable or no observed event; status distinguishes unavailable calculations. Coast null means not selected. Maximum sustainable spending is not calculated.",
  };
}
