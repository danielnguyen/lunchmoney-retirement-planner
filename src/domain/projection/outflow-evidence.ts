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

// Subtotals and detail rows overlap; only totalCashOutflow is the total use of cash.
export const cashNeedsColumns = [
  { key: "essential", label: "Essential consumption" },
  { key: "requiredMortgagePayment", label: "Required primary-mortgage payment" },
  { key: "requiredMortgageInterest", label: "Included mortgage interest" },
  { key: "requiredMortgagePrincipal", label: "Included mortgage principal" },
  { key: "essentialCashNeeds", label: "Essential cash needs (consumption + required mortgage)" },
  { key: "mortgageLumpSumPrincipal", label: "Voluntary mortgage lump-sum principal" },
  { key: "liabilityCashPayment", label: "All liability payments (included total)" },
  { key: "otherLiabilityCashPayment", label: "Other liability payments" },
  { key: "discretionary", label: "Discretionary consumption" },
  { key: "oneTime", label: "Dated events" },
  { key: "tax", label: "Additional cash tax" },
  { key: "contributions", label: "Cash-funded saving" },
  { key: "totalCashOutflow", label: "Total cash outflow" },
] as const;

export function cashNeedsExplainRow(row: AnnualChartRow) {
  return Object.fromEntries([
    ["periodLabel", row.periodLabel],
    ...cashNeedsColumns.map(({ key }) => [key, row[key]]),
  ]);
}
