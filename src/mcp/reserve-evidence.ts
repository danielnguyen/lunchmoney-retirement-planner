import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { surplusExplainRows } from "@/src/domain/projection/surplus-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const reserveEvidenceInput = z.strictObject({
  view: z.enum(["annual", "explain", "accounts"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined));

export function savedReserveEvidence(b: CurrentBaseline, raw: unknown) {
  const a = reserveEvidenceInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or reserve evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget();
  const policy = result.savingsPolicy.policy, surplus = result.surplusAllocation.policy;
  const simple = policy.mode === "simple";
  const chart = buildAnnualChartData(result.inputs, result, mode);
  const explain = surplusExplainRows(chart);
  const rows = result.annual.flatMap<Record<string, unknown>>((p, i) => {
    if ((a.fromYear !== undefined && p.calendarYear < a.fromYear) || (a.throughYear !== undefined && p.calendarYear > a.throughYear)) return [];
    const period = { year: p.calendarYear, periodLabel: chart[i].periodLabel,
      startDate: p.period.startDate, endDate: p.period.endDate, periodStatus: p.rrif.periodStatus };
    if (a.view === "accounts") return result.inputs.accounts.flatMap((account, index) => {
      const reserveMember = surplus.reserveAccountIds.includes(account.id);
      const operating = simple ? account.id === policy.operatingCashAccountId : null;
      const refill = account.id === surplus.reserveRefillAccountId;
      const allocation = p[mode].accountSurplusAllocations[account.id] ?? 0;
      const sweep = simple ? p[mode].accountSweepAllocations[account.id] ?? 0 : null;
      if (!reserveMember && !operating && !refill && allocation === 0 && !sweep) return [];
      return [{ ...period, account: index + 1, reserveMember, operating, refill,
        closingBalance: p[mode].accountBalances[account.id], surplusAllocation: allocation, sweepAllocation: sweep }];
    });
    const r = explain[i];
    const { period: _period, reserveTarget, operatingCashTarget, operatingCashBalance,
      combinedReserveTarget, combinedReserveBalance, operatingTargetUnfunded, reserveTargetUnfunded,
      generated, reserveRefill, retainedAsCash, redirected, ...simpleFlows } = r;
    void _period;
    const flows = { generated, reserveRefill, retainedAsCash, redirected };
    if (a.view === "explain") return [{ ...period, explain: simple ? r : { period: r.period, ...flows, reserveTarget } }];
    return [{ ...period,
      snapshots: { reserveTarget, operatingCashTarget: simple ? operatingCashTarget : null,
        operatingCashBalance: simple ? operatingCashBalance : null,
        combinedReserveTarget: simple ? combinedReserveTarget : null,
        combinedReserveBalance: simple ? combinedReserveBalance : null,
        operatingTargetUnfunded: simple ? operatingTargetUnfunded : null,
        reserveTargetUnfunded: simple ? reserveTargetUnfunded : null },
      flows: { ...flows, simple: simple ? simpleFlows : null } }];
  });
  budget();
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
    status: rows.length ? "available" : "no_matching_evidence", policyMode: policy.mode,
    unplannedCash: simple ? policy.unplannedCash : null, excessMode: surplus.excessMode,
    operatingCashIsReserveMember: simple ? policy.operatingCashIsReserveMember : null,
    operatingTargetConfigured: simple ? policy.operatingCashTarget !== null : null,
    simpleEvidenceAvailable: simple,
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis and year selectors with nextOffset and evidenceFingerprint. Account aliases follow saved account order. Restart if saved inputs, source window or selectors change.",
    semantics: "CAD. Targets, balances and target shortfalls are reported period-end snapshots; allocation and funding are period flows. Explain uses the same annual chart values in the selected basis. When operating cash is a reserve member its balance counts toward both targets: never add overlapping targets or shortfalls as separate obligations. Reserve refill is included in retained cash; reserve funding, target funding, retained cash and sweep evidence overlap and must not be added as independent flows. Account surplus allocations include sweep allocations. Advanced mode has no recorded simple-policy balances, target shortfalls or flow splits; these are null, while its active reserve target and surplus allocations remain available. No funding dates are inferred. Temporary browser edits are excluded.",
  };
}
