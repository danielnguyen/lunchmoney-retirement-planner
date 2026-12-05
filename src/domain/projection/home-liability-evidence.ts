import { annualPeriodLabel, type DisplayMode } from "./presentation";
import type { ProjectionInputs, ProjectionResult } from "./types";

/** Shared annual loan table; the caller supplies either the local label or a safe alias. */
export function liabilityExplainRow(inputs: ProjectionInputs, point: ProjectionResult["annual"][number], mode: DisplayMode, id: string, label: string) {
  const schedule = point[mode].liabilitySchedules[id];
  return {
    period: annualPeriodLabel(inputs, point.calendarYear, point.period),
    liability: label,
    openingPrincipal: schedule?.openingBalance ?? 0,
    interest: schedule?.interest ?? 0,
    regularPayment: schedule?.regularPayment ?? 0,
    principal: schedule?.principal ?? 0,
    lumpSums: schedule?.lumpSumPrincipal ?? 0,
    closingBalance: schedule?.closingBalance ?? 0,
  };
}

/** Nominal terms used by both the dated Explain table and saved evidence. */
export function liabilityTerms(treatment: ProjectionInputs["liabilities"][number]["treatment"]) {
  if (treatment.mode !== "amortizing") return [];
  return [{ effectiveDate: treatment.scheduleStartDate, endDate: treatment.termEndDate,
    kind: treatment.termEndDate ? "contractual" : "legacy",
    annualInterestRate: treatment.annualInterestRate, interestRateConvention: treatment.interestRateConvention,
    regularPayment: treatment.regularPayment }, ...(treatment.renewalTerms ?? [])];
}
