import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualChartData, buildBalanceSheetReconciliation } from "@/src/domain/projection/presentation";
import { liabilityExplainRow, liabilityTerms } from "@/src/domain/projection/home-liability-evidence";
import { calculationBudget, context, date, McpPlannerError } from "./planner";

export const homeLiabilityEvidenceInput = z.strictObject({
  view: z.enum(["annual", "retirement", "loans", "terms"]),
  mode: z.enum(["real", "nominal"]).optional(),
  loan: z.number().int().min(1).max(100000).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(),
  throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(a => (a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear)
  && (!(a.offset && a.offset > 0) || a.evidenceFingerprint !== undefined)
  && (a.loan === undefined || a.view === "loans" || a.view === "terms")
  && (a.view !== "terms" || (a.mode !== "real" && a.fromYear === undefined && a.throughYear === undefined)));

export function savedHomeLiabilityEvidence(b: CurrentBaseline, raw: unknown) {
  const a = homeLiabilityEvidenceInput.parse(raw), mode = a.mode ?? (a.view === "terms" ? "nominal" : "real"), offset = a.offset ?? 0;
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, dataThrough: b.dataThrough, window: b.transactionWindow,
    view: a.view, mode, loan: a.loan ?? null, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null,
  })).digest("hex");
  if (a.evidenceFingerprint && a.evidenceFingerprint !== evidenceFingerprint)
    throw new McpPlannerError("Saved plan or home and liability evidence selection changed. Restart before reading more pages.");
  const budget = calculationBudget(b);
  const result = calculateProjection(structuredClone(b.projectionInputs), {}, budget);
  budget();
  const chart = buildAnnualChartData(result.inputs, result, mode);
  const inRange = (year: number) => (a.fromYear === undefined || year >= a.fromYear) && (a.throughYear === undefined || year <= a.throughYear);
  const amounts = (r: { residenceValue: number; mortgageBalance: number; homeEquity: number; otherLiabilities: number; totalLiabilities: number }) => ({
    residenceValue: r.residenceValue, mortgageBalance: r.mortgageBalance, homeEquity: r.homeEquity,
    otherLiabilities: r.otherLiabilities, totalLiabilities: r.totalLiabilities,
  });
  const loans = result.inputs.liabilities;
  const mortgage = loans.findIndex(l => l.role === "primary_mortgage");
  let rows: Record<string, unknown>[];
  if (a.view === "terms") {
    rows = loans.flatMap((l, i) => {
      if ((a.loan !== undefined && a.loan !== i + 1) || l.treatment.mode !== "amortizing") return [];
      return liabilityTerms(l.treatment).map(term => ({
        loan: i + 1, effectiveDate: term.effectiveDate, endDate: term.endDate ?? null, kind: term.kind,
        annualInterestRate: term.annualInterestRate, interestRateConvention: term.interestRateConvention,
        paymentAmount: term.regularPayment.amount, paymentFrequency: term.regularPayment.frequency,
        monthlyEquivalent: term.regularPayment.monthlyEquivalent,
      }));
    });
  } else if (a.view === "retirement") {
    const r = result.retirementSnapshot;
    rows = inRange(Number(r.calendarDate.slice(0, 4))) ? [{ calendarDate: r.calendarDate, age: r.age, flowPeriod: r.flowPeriod,
      ...amounts(r[mode].balances), retirementFundingAssets: r[mode].balances.retirementFundingAssets }] : [];
  } else {
    rows = result.annual.flatMap<Record<string, unknown>>((p, i) => {
      if (!inRange(p.calendarYear)) return [];
      const period = { year: p.calendarYear, periodLabel: chart[i].periodLabel, startDate: p.period.startDate,
        endDate: p.period.endDate, periodStatus: p.rrif.periodStatus };
      if (a.view === "loans") return loans.flatMap((l, index) => {
        if (a.loan !== undefined && a.loan !== index + 1) return [];
        const schedule = p[mode].liabilitySchedules[l.id];
        return [{ ...period, loan: index + 1, linkedMortgage: index === mortgage, treatment: l.treatment.mode,
          payoffDate: date(result.liabilityPayoffDates[l.id] ?? ""),
          scheduleAvailable: schedule !== undefined,
          explain: l.openingBalance > 0 && schedule ? liabilityExplainRow(result.inputs, p, mode, l.id, `Loan ${index + 1}`) : null,
          closingBalance: p[mode].liabilityBalances[l.id] ?? null }];
      });
      return [{ ...period, ...amounts(chart[i]), liabilityCashPayment: chart[i].liabilityCashPayment,
        liabilityInterest: chart[i].liabilityInterest, liabilityPrincipal: chart[i].liabilityPrincipal,
        liabilityLumpSumPrincipal: chart[i].liabilityLumpSumPrincipal }];
    });
  }
  const reconciliation = buildBalanceSheetReconciliation(result, mode);
  budget();
  return { ...context(b), identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    evidenceFingerprint, view: a.view, mode, amounts: mode === "real" ? "today_dollars" : "nominal_dollars",
    fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, loan: a.loan ?? null,
    status: rows.length ? "available" : "no_matching_evidence",
    residenceStatus: result.inputs.nonFinancialAssets.some(a => a.type === "primary_residence") ? "configured" : "no_residence",
    linkedMortgage: mortgage < 0 ? null : mortgage + 1, mortgagePayoffDate: date(result.summary.mortgagePayoffDate ?? ""),
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    reconciliation,
    rows: rows.slice(offset, offset + 4), totalRows: rows.length, offset, nextOffset: offset + 4 < rows.length ? offset + 4 : null,
    continuation: "Repeat view, basis, loan and year selectors with nextOffset and evidenceFingerprint. Loan aliases follow saved liability order. Restart after saved inputs, source window or selectors change.",
    semantics: "CAD. Annual balances are period-end snapshots; payments, interest and principal are period flows. Residence value minus linked mortgage equals home equity; mortgage plus other liabilities equals total liabilities. Home equity is excluded from retirement funding. Funded regular payment equals interest plus regular principal; opening principal plus interest minus funded regular payment and lump sums equals closing principal. Principal reduces cash and debt together and is not a second consumption expense. Reconciliation covers the full projection in the selected basis. Loan Explain uses the shared browser table; missing schedules are null. Null payoff means no recorded payoff, not a forecast beyond completion. Retirement is the planner snapshot, which may precede retirement if projection stops. Terms are contractual nominal amounts and explicit assumptions, never inflation-adjusted; rates are annual fractions, end dates exclusive, effective terms apply before monthly interest/payment. Temporary browser edits are excluded.",
  };
}
