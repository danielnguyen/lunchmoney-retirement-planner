import type { ProjectionInputs, ProjectionView } from "./types";
import type { AnnualLedgerRow } from "./presentation";

export function hasPersonalSavingLedger(inputs: ProjectionInputs): boolean {
  return inputs.accounts.some(account =>
    account.contributionPhases.some(phase => phase.contributionRule === "tfsa_only"));
}

export function visibleLedgerColumns(inputs: ProjectionInputs) {
  const columns: Array<{ key: keyof AnnualLedgerRow; label: string; format: "text" | "currency" | "exactCurrency" }> = [
    { key: "periodLabel", label: "Year", format: "text" },
    { key: "age", label: "Age", format: "text" },
    { key: "income", label: "Income", format: "currency" },
    { key: "withdrawals", label: "Withdrawals", format: "currency" },
    { key: "tax", label: "Tax", format: "currency" },
    { key: "spending", label: "Spending", format: "currency" },
    { key: "liabilityCashPayment", label: "Liability payments", format: "currency" },
    { key: "actualContributions", label: "Actual contributions", format: "currency" },
    { key: "surplusFundedContributions", label: "Surplus funded", format: "currency" },
  ];
  if (hasPersonalSavingLedger(inputs)) columns.push(
    { key: "personalPlanAmount", label: "Personal planned", format: "exactCurrency" },
    { key: "personalPlanAllowed", label: "Personal invested", format: "exactCurrency" },
    { key: "personalRetainedAsCash", label: "Personal retained cash", format: "exactCurrency" },
  );
  return columns.concat([
    { key: "financialAssets", label: "Financial assets", format: "currency" },
    { key: "totalNetWorth", label: "Total net worth", format: "currency" },
    { key: "milestones", label: "Milestones", format: "text" },
  ]);
}

export function allocationChartData(view: ProjectionView | undefined) {
  return view ? [
    { name: "Cash", value: view.allocation.cash },
    { name: "Fixed income", value: view.allocation.fixedIncome },
    { name: "Equity", value: view.allocation.equity },
  ].filter(item => item.value > 0) : [];
}
