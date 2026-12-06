import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualLedgerData, closestAnnualPoint } from "@/src/domain/projection/presentation";
import { allocationChartData, visibleLedgerColumns } from "@/src/domain/projection/asset-evidence";
import { buildExplanation } from "@/src/domain/explanations/build";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const assetEvidenceInput = z.strictObject({
  view: z.enum(["accounts", "allocation", "ledger", "ledger_explain"]),
  mode: z.enum(["real", "nominal"]).optional(),
  selectedYear: z.number().int().min(1900).max(2300).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined)
  && (a.view === "allocation" ? a.selectedYear !== undefined && a.fromYear === undefined && a.throughYear === undefined : a.selectedYear === undefined));

export function savedAssetEvidence(b: CurrentBaseline, raw: unknown) {
  const a = assetEvidenceInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, selectedYear: a.selectedYear ?? null, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or asset evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b), inputs = structuredClone(b.projectionInputs);
  // Only allowlisted cells leave this adapter. Account labels are replaced before
  // Explain builds its columns, so even duplicate private names remain distinct.
  inputs.accounts.forEach((account, i) => { account.label = `Account ${i + 1}`; });
  const result = calculateProjection(inputs, {}, budget);
  budget();
  const point = a.view === "allocation" ? closestAnnualPoint(result.annual, a.selectedYear!) : undefined;
  const target = a.view === "accounts" ? "account-burndown" : a.view === "allocation" ? "asset-allocation" : "annual-ledger";
  const document = buildExplanation(target, { baseline: b, inputs: result.inputs, projection: result,
    displayMode: mode, overrides: {}, selectedAllocationYear: a.selectedYear ?? result.annual[0]?.calendarYear ?? 0 });
  const title = a.view === "accounts" ? "Data behind this chart" : a.view === "allocation" ? "Selected-year allocation" : "Displayed ledger data";
  const section = document.dataSections.find(s => s.title === title);
  const columns = a.view === "ledger" ? visibleLedgerColumns(result.inputs) : section?.columns ?? [];
  const data = a.view === "ledger" ? buildAnnualLedgerData(result.inputs, result, mode) : section?.rows ?? [];
  const selectedYear = (year: number) => (a.fromYear === undefined || year >= a.fromYear) && (a.throughYear === undefined || year <= a.throughYear);
  const markers = result.annual.filter(p => p.milestones.length > 0);
  const chartAllocation = allocationChartData(point?.[mode]);
  const chartTotal = chartAllocation.reduce((sum, item) => sum + item.value, 0);
  const rows = data.flatMap((source, i) => {
    const period = point ?? result.annual[i];
    if (!period || !selectedYear(period.calendarYear)) return [];
    const cells = Object.fromEntries(columns.map(c => [c.key, source[c.key as keyof typeof source] ?? null]));
    return [{ year: period.calendarYear, startDate: period.period.startDate, endDate: period.period.endDate,
      periodStatus: period.rrif.periodStatus, cells,
      ...(a.view === "allocation" ? {
        chartVisible: Number(cells.value) > 0,
        chartPercentage: Number(cells.value) > 0 && chartTotal > 0 ? Math.round(Number(cells.value) / chartTotal * 100) : 0,
      } : {
        milestones: period.milestones,
        chartMilestoneMarker: markers.indexOf(period) >= 0 && markers.indexOf(period) < 10,
      }),
    }];
  });
  budget();
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    units: { amounts: "CAD", age: "years", percentage: "percent_0_to_100", chartPercentage: "rounded_percent_0_to_100" },
    selectedYear: a.selectedYear ?? null, resolvedYear: point?.calendarYear ?? null,
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: rows.length ? a.view === "allocation" && point?.[mode].balances.financialAssets === 0 ? "zero_financial_assets" : "available" : "no_matching_evidence",
    financialAssets: point?.[mode].balances.financialAssets ?? null,
    fireMarkers: { status: "unavailable", reason: "Requires unsaved browser FIRE analysis inputs; excluded from saved-plan evidence." },
    columns, completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis and all year selectors with nextOffset and evidenceFingerprint. Account N follows saved account order. Restart when saved inputs, source window or selectors change.",
    semantics: "Flows cover the reported period; balances are period-end. Allocation resolves the closest available year as in the browser; zero-value slices are hidden. Explain percentages use financial assets and two decimals; chart labels use positive slices and whole percentages. Ledger columns match the visible table; ledger_explain contains its larger Explain table. Milestones are saved projection labels; only the first ten milestone periods have chart reference lines. Use saved_funding_evidence, saved_outflow_evidence, saved_home_liability_evidence, saved_reserve_evidence, saved_withdrawal_evidence, saved_annual_tax_evidence and saved_baseline_reconciliation registered_room for detailed bridges. Temporary browser edits are excluded.",
  };
}
