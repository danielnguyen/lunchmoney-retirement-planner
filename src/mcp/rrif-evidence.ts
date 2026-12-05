import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { rrifAmounts, rrifClosingValue, rrifExplainRows } from "@/src/domain/projection/rrif-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const rrifEvidenceInput = z.strictObject({
  view: z.enum(["summary", "annual", "accounts", "explain"]),
  mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  account: z.number().int().min(1).max(100000).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (a.view !== "summary" || (a.fromYear === undefined && a.throughYear === undefined))
  && (!["explain", "accounts"].includes(a.view) || a.mode !== "real")
  && (a.account === undefined || a.view === "accounts"));

export function savedRrifEvidence(b: CurrentBaseline, raw: unknown) {
  const a = rrifEvidenceInput.parse(raw), offset = a.offset ?? 0;
  const mode = a.mode ?? (["accounts", "explain"].includes(a.view) ? "nominal" : "real");
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, account: a.account ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or RRIF evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget();
  const rrif = result.rrif, available = rrif.mode === "statutory";
  const aliases = new Map(result.inputs.accounts.filter(r => r.type === "rrsp_rrif").map((r, i) => [r.id, i + 1]));
  const selected = a.view === "summary" ? rrif.annual.slice(-1) : rrif.annual.filter(r =>
    (a.fromYear === undefined || r.calendarYear >= a.fromYear) && (a.throughYear === undefined || r.calendarYear <= a.throughYear));
  const explain = rrifExplainRows(result);
  const rows = !available && a.view === "accounts" ? [] : selected.flatMap<Record<string, unknown>>(p => {
    const annual = result.annual.find(r => r.calendarYear === p.calendarYear);
    const period = { year: p.calendarYear, periodStatus: p.periodStatus,
      startDate: annual?.period.startDate ?? null, endDate: annual?.period.endDate ?? null };
    if (a.view === "accounts") return p.accounts.flatMap(r => {
      const account = aliases.get(r.accountId);
      if (account === undefined || (a.account !== undefined && a.account !== account)) return [];
      const lifecycle = rrif.accounts.find(l => l.accountId === r.accountId);
      return [{ ...period, account, lifecycleState: r.lifecycleState, establishmentYear: r.establishmentYear,
        conversionDate: lifecycle?.conversionDate ?? null, conversionSource: lifecycle?.conversionSource ?? null,
        openingFairMarketValue: r.openingFairMarketValue, ownerAgeAtBeginningOfYear: r.ownerAgeAtBeginningOfYear,
        prescribedFactor: r.prescribedFactor, prescribedFactorClass: r.prescribedFactorClass,
        rawMinimum: r.rawMinimum, payableMinimum: r.payableMinimum, settlementDifference: r.settlementDifference,
        ordinaryWithdrawals: r.ordinaryWithdrawals, forcedDecemberWithdrawal: r.forcedDecemberWithdrawal,
        actualWithdrawals: r.actualWithdrawals, remainingMinimum: r.remainingMinimum, status: r.status,
        closingValue: annual?.nominal.accountBalances[r.accountId] ?? null }];
    });
    return [{ ...period, ...(a.view === "explain" ? { explain: explain.find(r => r.year === p.calendarYear)! }
      : { ...rrifAmounts(p, mode), closingValue: rrifClosingValue(result, p.calendarYear, mode),
        factorAge: p.factorAge, prescribedFactor: p.prescribedFactor, satisfied: p.satisfied, accountExhaustion: p.accountExhaustion }) }];
  });
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, account: a.account ?? null,
    status: !available ? "unavailable_compatibility" : rows.length ? "available" : "no_matching_evidence",
    statutoryMinimumAvailable: available, rrifMode: rrif.mode, rrifSource: rrif.source, conversionAge: rrif.conversionAge,
    ownerAgeBasis: rrif.ownerAgeBasis, settlementTiming: rrif.settlementTiming, supportedRrifClass: rrif.supportedRrifClass,
    provisional: rrif.provisional,
    reference: { minimumUrl: rrif.references.minimumUrl, factorsUrl: rrif.references.factorsUrl, retrievedDate: rrif.references.retrievedDate, minimumEffectiveDate: rrif.references.effectiveDates.minimumAmount,
      factorsEffectiveDate: rrif.references.effectiveDates.prescribedFactors },
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis, account and year selectors with nextOffset and evidenceFingerprint. Account aliases follow saved RRSP/RRIF account order across all pages. Restart if saved inputs, source window or selection change.",
    semantics: "CAD. Summary and annual amounts follow the browser display basis. Account and Explain evidence is always nominal; prescribed factors are fractions. Account lifecycle/status applies at period end; conversionDate describes the saved projection lifecycle, potentially after the selected period. January 1 basis and factor are null before a minimum applies. Zero minimum in the establishment year is not missing evidence. Closing values are at reported period end, not a fabricated December balance. Partial/stopped periods do not invent a true-up. Compatibility retains displayed summary/annual/Explain values and conversion age as a milestone only; statutoryMinimumAvailable is false and account statutory evidence is unavailable. Temporary browser overrides are excluded.",
  };
}
