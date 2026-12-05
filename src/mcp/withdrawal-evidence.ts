import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { annualSpendableCashRows, withdrawalComparisonRows } from "@/src/domain/projection/withdrawal-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const withdrawalEvidenceInput = z.strictObject({
  view: z.enum(["comparison", "annual"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (a.view !== "comparison" || (a.mode !== "nominal" && a.fromYear === undefined && a.throughYear === undefined)));

export function savedWithdrawalEvidence(b: CurrentBaseline, raw: unknown) {
  const a = withdrawalEvidenceInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan changed. Restart the withdrawal evidence before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget(); // Reject exhaustion at completion rather than returning a partial page.
  const available = a.view === "comparison" ? !!result.drawdownComparison : !!result.inputs.retirementDrawdown;
  const rows = a.view === "comparison" ? withdrawalComparisonRows(result)
    : annualSpendableCashRows(result, mode).filter(r => (a.fromYear === undefined || r.year >= a.fromYear)
      && (a.throughYear === undefined || r.year <= a.throughYear));
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: available ? "available" : "not_configured", completion: result.projectionCompletion.status,
    completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 12), totalRows: rows.length, offset,
    nextOffset: offset + 12 < rows.length ? offset + 12 : null,
    continuation: "Repeat the same view, mode and year range with nextOffset and evidenceFingerprint. Fresh saved reads can change; restart on a changed fingerprint. Temporary browser selections are excluded.",
    semantics: "Comparison is always today's CAD. Null terminal amounts mean not reached. Annual amounts sum only reported months in the selected basis; missing rows are not zero. External income includes net deposited employment cash. Planned bridge is included in elective registered withdrawals; OAS recovery is included in modeled tax. Funded tax is the paid portion, not additional tax. Mandatory RRIF payments are separate from elective draws. Consumption excludes unfunded cash; other funded uses and retained/reinvested cash are separate uses of cash after funded tax. Terminal floor uses unliquidated assets; liquidation assumes remaining accounts sold together at the terminal month. No optimum or guarantee is claimed.",
  };
}
