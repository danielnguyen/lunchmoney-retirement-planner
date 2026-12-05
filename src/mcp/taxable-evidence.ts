import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { taxableAmounts, taxableExplainRows } from "@/src/domain/projection/taxable-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const taxableEvidenceInput = z.strictObject({
  view: z.enum(["summary", "annual", "accounts", "explain", "assumptions"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  account: z.number().int().min(1).max(100000).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!["summary", "assumptions"].includes(a.view) || (a.fromYear === undefined && a.throughYear === undefined))
  && (!["explain", "assumptions"].includes(a.view) || a.mode !== "real")
  && (a.account === undefined || a.view === "accounts" || a.view === "assumptions"));

export function savedTaxableEvidence(b: CurrentBaseline, raw: unknown) {
  const a = taxableEvidenceInput.parse(raw), offset = a.offset ?? 0;
  const mode = a.mode ?? (["explain", "assumptions"].includes(a.view) ? "nominal" : "real");
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, account: a.account ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or taxable evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget();
  const tax = result.nonRegisteredTaxation;
  const aliases = new Map(result.inputs.accounts.filter(r => r.type === "non_registered").map((r, i) => [r.id, i + 1]));
  const period = (year: number, periodStatus: string) => {
    const p = result.annual.find(r => r.calendarYear === year)?.period;
    return { year, periodStatus, startDate: p?.startDate ?? null, endDate: p?.endDate ?? null };
  };
  const selected = tax.annual.filter(r => (a.fromYear === undefined || r.calendarYear >= a.fromYear)
    && (a.throughYear === undefined || r.calendarYear <= a.throughYear));
  const available = tax.mode === "simplified_canadian";
  const rows = !available ? [] : a.view === "assumptions" ? tax.accounts.flatMap(r => {
    const account = aliases.get(r.accountId);
    if (account === undefined || (a.account !== undefined && a.account !== account)) return [];
    const yields = r.annualDistributionYields;
    return [{ account, openingAdjustedCostBase: r.openingAdjustedCostBase,
      effectiveDate: result.inputs.startDate,
      annualDistributionYields: yields === null ? null : { interest: yields.interest,
        eligibleCanadianDividends: yields.eligibleCanadianDividends, foreignIncome: yields.foreignIncome, capitalGains: yields.capitalGains } }];
  }) : a.view === "explain" ? taxableExplainRows(result)
    .filter(r => (a.fromYear === undefined || r.year >= a.fromYear) && (a.throughYear === undefined || r.year <= a.throughYear))
    .map(r => ({ ...period(r.year, tax.annual.find(p => p.calendarYear === r.year)!.periodStatus), ...r }))
    : a.view === "accounts" ? selected.flatMap(p => p.accounts.flatMap(r => {
      const account = aliases.get(r.accountId);
      return account === undefined || (a.account !== undefined && a.account !== account) ? []
        : [{ ...period(r.calendarYear, r.periodStatus), account, ...taxableAmounts(r, mode), reconciled: r.reconciled }];
    })) : (a.view === "summary" ? tax.annual.slice(-1) : selected).map(r => ({
      ...period(r.calendarYear, r.periodStatus), ...taxableAmounts(r, mode), reconciled: r.reconciled,
    }));
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, account: a.account ?? null,
    status: !available ? "unavailable_compatibility" : rows.length ? "available" : "no_matching_evidence",
    taxationMode: tax.mode, taxationSource: tax.source,
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 8), totalRows: rows.length, offset, nextOffset: offset + 8 < rows.length ? offset + 8 : null,
    continuation: "Repeat the same view, basis, account and year selectors with nextOffset and evidenceFingerprint. Aliases follow saved taxable-account order. Restart if saved inputs or selection change.",
    semantics: "CAD. Opening/closing amounts are snapshots; distributions, contributions, unrealized change and dispositions cover reported months only. Real amounts use the engine's existing snapshot/flow conversions. Explain is native nominal tax-year evidence. Assumptions are nominal opening ACB and annual fractional yields (0.01 = 1%), never deflated or partial-year amounts. Missing evidence is unavailable, not a calculated zero. Temporary browser overrides are excluded.",
  };
}
