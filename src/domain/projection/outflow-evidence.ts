import type { AnnualChartRow } from "./presentation";

// Chart presentation only: all amounts and phase labels are already resolved.
export function outflowExplainRow(row: AnnualChartRow) {
  return {
    periodLabel: row.periodLabel,
    contributionPhases: row.contributionPhases || "No active contribution phase",
    essential: row.essential,
    discretionary: row.discretionary,
    liabilityCashPayment: row.liabilityCashPayment,
    oneTime: row.oneTime,
    tax: row.tax,
    contributions: row.contributions,
    totalCashOutflow: row.totalCashOutflow,
  };
}
