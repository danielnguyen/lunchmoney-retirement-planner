import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualChartData, buildBalanceSheetReconciliation } from "@/src/domain/projection/presentation";
import { outflowExplainRow } from "@/src/domain/projection/outflow-evidence";
import { buildExplanation } from "@/src/domain/explanations/build";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

const sections = {
  explain: "Data behind this chart",
  expense_rules: "Fixed expense rules",
  expense_payments: "Scheduled expense payments",
  contributions: "Contribution phase amounts by period",
  cash_contributions: "Cash-funded contributions by period",
  active_funding: "Active contribution funding",
  contribution_phases: "Resolved contribution path",
} as const;
const staticViews = new Set(["expense_rules", "active_funding", "contribution_phases"]);
export const outflowEvidenceInput = z.strictObject({
  view: z.enum(["annual", "explain", "expense_rules", "expense_payments", "contributions", "cash_contributions", "active_funding", "contribution_phases"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined)
  && (!staticViews.has(a.view) || (a.fromYear === undefined && a.throughYear === undefined)));

export function savedOutflowEvidence(b: CurrentBaseline, raw: unknown) {
  const a = outflowEvidenceInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or outflow evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b), inputs = structuredClone(b.projectionInputs);
  // Keep identifiers internal for normal resolution; alias presentation labels
  // before projection so duplicate private labels retain distinct identities.
  inputs.accounts.forEach((account, i) => {
    account.label = `Account ${i + 1}`;
    account.contributionPhases.forEach((phase, j) => { phase.label = `Account ${i + 1} contribution phase ${j + 1}`; });
  });
  inputs.events.forEach((event, i) => { event.label = `Event ${i + 1}`; });
  const result = calculateProjection(inputs, {}, budget);
  budget();
  const chart = buildAnnualChartData(result.inputs, result, mode);
  const document = buildExplanation("annual-outflows", { baseline: b, inputs: result.inputs, projection: result,
    displayMode: mode, overrides: {}, selectedAllocationYear: result.annual[0]?.calendarYear ?? 0 });
  const section = a.view === "annual" ? undefined : document.dataSections.find(s => s.title === sections[a.view as keyof typeof sections]);
  const columns = section?.columns ?? [];
  const selectedYear = (year: number) => (a.fromYear === undefined || year >= a.fromYear) && (a.throughYear === undefined || year <= a.throughYear);
  const period = (i: number) => ({ year: result.annual[i].calendarYear, periodLabel: chart[i].periodLabel,
    startDate: result.annual[i].period.startDate, endDate: result.annual[i].period.endDate, periodStatus: result.annual[i].rrif.periodStatus });
  let rows: Array<Record<string, unknown>>;
  if (a.view === "annual") {
    rows = result.annual.flatMap((p, i) => selectedYear(p.calendarYear) ? [{ ...period(i), outflow: outflowExplainRow(chart[i]),
      liabilityInterest: p[mode].outflows.liabilityInterest, liabilityPrincipal: p[mode].outflows.liabilityPrincipal,
      liabilityLumpSumPrincipal: p[mode].outflows.liabilityLumpSumPrincipal,
      incomeWithheldContributions: p[mode].contributions.incomeWithheld,
      requiredOutflow: p[mode].outflows.total, unmetRequiredOutflow: p[mode].outflows.unmetRequiredOutflow,
      unmetSpending: p[mode].outflows.unmetSpending }] : []);
  } else {
    rows = (section?.rows ?? []).flatMap((row, i) => {
      // Only the visible shared Explain cells cross the MCP boundary.
      const explain = Object.fromEntries(columns.map(c => [c.key, row[c.key]]));
      if (staticViews.has(a.view)) return [{ explain }];
      if (a.view === "expense_payments") {
        const year = Number(String(row.dueDate).slice(0, 4));
        return selectedYear(year) ? [{ year, explain }] : [];
      }
      return selectedYear(result.annual[i].calendarYear) ? [{ ...period(i), explain }] : [];
    });
  }
  const reconciliation = buildBalanceSheetReconciliation(result, mode);
  budget();
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode,
    amounts: a.view === "expense_rules" ? "nominal_dollars" : a.view === "expense_payments" ? "explicit_nominal_and_today_dollars"
      : a.view === "active_funding" || a.view === "contribution_phases" ? "today_dollars_monthly_and_formatted_annual_indexing" : mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: rows.length ? "available" : "no_matching_evidence", columns,
    taxMode: result.inputs.tax.mode, reconciliation,
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis and year selectors with nextOffset and evidenceFingerprint. Account/event aliases follow saved order; contribution phase aliases follow each account's saved phase order. Restart if saved inputs, sources or selectors change. Rules, active funding at baseline age and resolved phases do not accept year filters.",
    semantics: "CAD. Total cash outflow sums the six chart components, excluding unmet amounts; requiredOutflow also includes unmet obligations/spending. Full liability payments include regular principal, interest and lump sums: do not add principal again. Contributions are asset deposits, not consumption; income-withheld amounts are excluded from cash outflow. The contributions section shows all deposits; cash_contributions excludes withholding. Scheduled payments are modeled obligations, not proof of payment. Chart tax is recognized projection-funded tax, not full annual or necessarily cash-paid tax. Use saved_annual_tax_evidence, saved_home_liability_evidence, saved_reserve_evidence and saved_baseline_reconciliation registered_room for their existing detailed bridges. Reconciliation covers the full resolved projection. Temporary browser edits are excluded.",
  };
}
