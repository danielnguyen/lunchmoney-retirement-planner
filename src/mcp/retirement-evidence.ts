import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { calculateRetirementReadiness } from "@/src/domain/projection/fire-milestones";
import { startingFinancialAssets } from "@/src/domain/projection/presentation";
import { formatPersonalTargetComparison, formatCalculatedMinimumComparison, retirementSavingsDurationLabel } from "@/src/domain/projection/outlook-presentation";
import { readinessSpendingRows, readinessStatusLabel } from "@/src/domain/projection/readiness-presentation";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const retirementEvidenceInput = z.strictObject({
  view: z.enum(["outlook", "readiness"]),
  mode: z.enum(["real", "nominal"]).optional(),
  path: z.enum(["active", "constant_returns"]).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.view === "readiness" ? a.mode !== "nominal" : a.path === undefined && a.offset === undefined)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined));

export function savedRetirementEvidence(b: CurrentBaseline, raw: unknown) {
  const a = retirementEvidenceInput.parse(raw), mode = a.mode ?? "real", path = a.path ?? "active", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({ inputs: b.projectionInputs,
    dataThrough: b.dataThrough, window: b.transactionWindow, view: a.view, mode, path })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or retirement evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b), inputs = structuredClone(b.projectionInputs);
  // The readiness engine intentionally catches domain failures. Latch budget errors
  // so no partial result can escape the MCP whole-request limit through that catch.
  let exhausted = false;
  const check = () => { try { budget(); } catch (error) { exhausted = true; throw error; } };
  const common = { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode,
    temporaryActiveView: { status: "unavailable", reason: "Unsaved browser career scenarios and temporary controls are not represented. This query reads only the fresh saved plan." },
    units: { amounts: "CAD", age: "years", spending: "CAD_per_month_today" },
    detailTools: ["saved_asset_evidence", "saved_home_liability_evidence", "saved_funding_evidence", "saved_outflow_evidence", "saved_withdrawal_evidence", "saved_annual_tax_evidence", "saved_reserve_evidence"],
  };
  if (a.view === "outlook") {
    const p = calculateProjection(inputs, {}, check), s = p.summary, r = p.retirementRequirement;
    check();
    return { ...common, status: "available", amounts: "today_dollars_except_supporting_snapshot",
      retirementAge: inputs.person.retirementAge, retirementDate: date(s.retirementDate),
      expectedRetirementSavingsToday: s.financialAssetsAtRetirementToday,
      personalTargetToday: s.retirementGoalToday, personalTargetDifferenceToday: r.ownerGoalDifferenceToday,
      personalTargetComparison: formatPersonalTargetComparison(r.ownerGoalDifferenceToday, s.retirementGoalToday),
      depletionAge: s.financialAssetsDepletionAge, completion: p.projectionCompletion.status,
      completedThroughDate: date(p.projectionCompletion.completedThroughDate), completedThroughAge: p.projectionCompletion.completedThroughAge,
      savingsDuration: retirementSavingsDurationLabel(s.financialAssetsDepletionAge, p.projectionCompletion),
      importedStartingFinancialAssetsToday: startingFinancialAssets(b.projectionInputs.accounts),
      importedAsOf: date(b.dataThrough),
      supportingSnapshot: { amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
        date: date(p.retirementSnapshot.calendarDate), age: p.retirementSnapshot.age,
        homeEquity: p.retirementSnapshot[mode].balances.homeEquity,
        liabilities: p.retirementSnapshot[mode].balances.totalLiabilities,
        totalNetWorth: p.retirementSnapshot[mode].balances.totalNetWorth },
      mortgagePayoffDate: date(s.mortgagePayoffDate ?? ""),
      minimum: { status: r.status, requiredAssetsToday: r.status === "available" ? r.requiredFinancialAssetsToday : null,
        fundingMarginToday: r.fundingMarginToday,
        comparison: r.fundingMarginToday === null ? "No model comparison is available" : formatCalculatedMinimumComparison(r.fundingMarginToday),
        terminalAge: r.terminalAge, endingBalanceToday: r.minimumEndingFinancialAssetsToday,
        baselineSource: r.minimumEndingBalanceBaselineSource, activeValueSource: r.minimumEndingBalanceActiveValueSource },
      missingEvidence: "Null payoff means no later mortgage payoff is projected. Unavailable minimums are not zero; private solver reasons are omitted.",
    };
  }
  const readiness = calculateRetirementReadiness(inputs, check);
  check();
  if (exhausted) throw new Error("Calculation limit reached");
  const result = path === "active" ? readiness.active : readiness.constantReturns;
  const rows = result ? readinessSpendingRows(result) : [];
  const r = result?.requirement;
  return { ...common, amounts: "today_dollars", path,
    activePath: readiness.constantReturns ? "configured_dated_paths" : "constant_returns_and_inflation",
    constantReturnsAvailable: readiness.constantReturns !== null,
    status: result?.status ?? "unavailable", statusLabel: result ? readinessStatusLabel(result) : "No configured dated paths; a separate constant-return comparison is unavailable.",
    retirementAge: inputs.person.retirementAge, retirementMonth: result?.date ?? null, terminalAge: inputs.endAge,
    requirement: r ? { status: r.status, projectedAssetsToday: r.projectedFinancialAssetsToday,
      requiredAssetsToday: r.requiredFinancialAssetsToday,
      differenceToday: r.status === "available" && r.requiredFinancialAssetsToday !== null ? r.projectedFinancialAssetsToday - r.requiredFinancialAssetsToday : null } : null,
    extraAssetsAtRetirementToday: result?.extraAssetsAtRetirementToday ?? null,
    failure: result?.failure ? { category: result.failure.category, month: /^\d{4}-\d{2}$/.test(result.failure.date) ? result.failure.date : null,
      shortfallToday: result.failure.shortfallToday } : null,
    spendingStatus: result?.spending ? "available" : "unavailable",
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, path and basis with nextOffset and evidenceFingerprint. Restart after changing the path, saved inputs or source window.",
    missingEvidence: "Null requirement or spending means no verified result. Private failure text and solver reasons are omitted; use the displayed status and structured failure evidence.",
  };
}
