import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { annualTaxAmounts, annualTaxExplainRows } from "@/src/domain/projection/annual-tax-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const annualTaxEvidenceInput = z.strictObject({
  view: z.enum(["summary", "annual", "explain"]),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (a.view !== "summary" || (a.fromYear === undefined && a.throughYear === undefined)));

export function savedAnnualTaxEvidence(b: CurrentBaseline, raw: unknown) {
  const a = annualTaxEvidenceInput.parse(raw), offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or annual tax evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget();
  const summary = result.taxation, inputs = result.inputs.tax;
  const selected = a.view === "summary" ? summary.annual.slice(-1) : summary.annual.filter(t =>
    (a.fromYear === undefined || t.taxYear >= a.fromYear) && (a.throughYear === undefined || t.taxYear <= a.throughYear));
  const explain = annualTaxExplainRows(result);
  const rows = selected.map(tax => {
    const period = result.annual.find(p => p.calendarYear === tax.taxYear)?.period;
    return {
      year: tax.taxYear, periodStatus: tax.periodStatus,
      startDate: period?.startDate ?? null, endDate: period?.endDate ?? null,
      reference: tax.mode === "canadian_annual" ? {
        year: tax.fullAnnualTax.referenceYear,
        effectiveDate: tax.fullAnnualTax.provenance.effectiveDate,
        sourceKind: tax.fullAnnualTax.provenance.sourceKind,
        oasThresholdSourceKind: tax.fullAnnualTax.provenance.oasThresholdSourceKind,
      } : null,
      mode: tax.mode, provisional: tax.mode === "canadian_annual" ? tax.provisional : summary.provisional,
      ...(a.view === "explain" && tax.mode === "canadian_annual"
        ? { explain: explain.find(r => r.year === tax.taxYear)! }
        : annualTaxAmounts(tax)),
    };
  });
  return {
    ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode: "nominal", amounts: "nominal_tax_year_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: rows.length ? "available" : "no_matching_evidence",
    taxationMode: summary.mode, taxationSource: inputs.source,
    coverageStatus: summary.coverageStatus, provisional: summary.provisional,
    fullTaxReturnFidelity: summary.fullTaxReturnFidelity,
    province: summary.province, referenceYear: summary.referenceYear,
    forecastIndexingRate: summary.forecastIndexingRate,
    openingContext: inputs.mode === "canadian_annual" ? {
      year: inputs.openingTaxYearBeforeProjectionMonth.calendarYear,
      throughMonth: inputs.openingTaxYearBeforeProjectionMonth.throughMonth,
      source: inputs.openingTaxYearBeforeProjectionMonth.source,
      treatment: "bracket_context_not_projected_cash",
    } : null,
    completion: result.projectionCompletion.status,
    completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset,
    nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view and year selectors with nextOffset and evidenceFingerprint. Restart if saved inputs, source window or selection change.",
    semantics: "CAD in nominal tax-year dollars, independent of browser display basis. Rates are fractions. Annual credits are not prorated for partial/stopped years. Embedded tax is already reflected in net employment or opening context; only projection-funded liability is funded again. Recognized tax is the signed cumulative cash recognition. Ontario income tax includes surtax; the separately reported surtax is a subset. Flat compatibility retains its displayed estimate; progressive and recognized fields are unavailable (null). Missing years have no rows. Temporary browser overrides are excluded.",
  };
}
