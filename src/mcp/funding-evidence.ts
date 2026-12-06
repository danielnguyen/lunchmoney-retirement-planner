import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualChartData, buildBalanceSheetReconciliation } from "@/src/domain/projection/presentation";
import { fundingExplainRow } from "@/src/domain/projection/funding-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const fundingEvidenceInput = z.strictObject({
  view: z.enum(["annual", "explain"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined));

export function savedFundingEvidence(b: CurrentBaseline, raw: unknown) {
  const a = fundingEvidenceInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or funding evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const inputs = structuredClone(b.projectionInputs);
  // Labels are presentation-only. Assign aliases before projection so even
  // duplicate private phase labels preserve their distinct annual identities.
  inputs.person.employmentIncomePhases.forEach((phase, i) => { phase.label = `Employment phase ${i + 1}`; });
  const result = calculateProjection(inputs, {}, budget);
  budget();
  const chart = buildAnnualChartData(result.inputs, result, mode);
  const rows = result.annual.flatMap((p, i) => {
    if ((a.fromYear !== undefined && p.calendarYear < a.fromYear) || (a.throughYear !== undefined && p.calendarYear > a.throughYear)) return [];
    const evidence = fundingExplainRow(chart[i]);
    return [{ year: p.calendarYear, periodLabel: chart[i].periodLabel,
      startDate: p.period.startDate, endDate: p.period.endDate, periodStatus: p.rrif.periodStatus,
      explain: a.view === "explain" ? evidence : undefined,
      funding: a.view === "annual" ? evidence : undefined,
      externalIncome: a.view === "annual" ? p[mode].income.total : undefined,
      assetWithdrawals: a.view === "annual" ? p[mode].withdrawals.total : undefined }];
  });
  const reconciliation = buildBalanceSheetReconciliation(result, mode);
  budget();
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: rows.length ? "available" : "no_matching_evidence",
    taxMode: result.inputs.tax.mode, reconciliation,
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis and year selectors with nextOffset and evidenceFingerprint. Employment phase aliases follow saved phase order. Restart if saved inputs, source window or selectors change.",
    semantics: "CAD period flows. External income includes net deposited employment, CPP, OAS, pension and other external inflows including dated one-time receipts. Asset withdrawals are not external income. Gross cash inflow includes both and retains net employment deposits, not gross salary. Net available subtracts the chart modeled tax line, which is recognized projection-funded tax, not full annual tax or necessarily cash tax paid. Use saved_annual_tax_evidence for the full annual calculation. Reconciliation covers the full resolved projection. Temporary browser edits are excluded.",
  };
}
