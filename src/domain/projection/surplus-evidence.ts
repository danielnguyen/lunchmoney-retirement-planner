import type { AnnualChartRow } from "./presentation";

// Shared annual Explain cells; chart rows already own dollar-basis conversion.
export function surplusExplainRows(rows: AnnualChartRow[]) {
  return rows.map((row) => ({
    period: row.periodLabel,
    generated: row.surplusGenerated,
    reserveRefill: row.surplusReserveRefill,
    retainedAsCash: row.surplusRetainedAsCash,
    redirected: row.surplusRedirected,
    reserveTarget: row.surplusReserveTarget,
    positiveCashAvailable: row.positiveCashAvailable,
    personalPlanned: row.personalPlanAmount,
    personalAllowed: row.personalPlanAllowed,
    personalUnallocated: row.personalPlanUnallocated,
    personalRetainedAsCash: row.personalRetainedAsCash,
    reservePlanned: row.reserveBuildingPlanAmount,
    reserveFunded: row.reserveBuildingFunded,
    reserveRetainedAsCash: row.reserveCashRetained,
    reserveRedirected: row.reservePlanRedirected,
    reserveUnfunded: row.reservePlanUnfunded,
    workplacePlanned: row.workplacePlanned,
    workplaceAllowed: row.workplaceAllowed,
    workplaceUnallocated: row.workplaceUnallocated,
    operatingCashTarget: row.operatingCashTarget,
    operatingCashBalance: row.operatingCashBalance,
    combinedReserveTarget: row.combinedReserveTarget,
    combinedReserveBalance: row.combinedReserveBalance,
    targetFundingRetained: row.targetFundingRetained,
    unplannedCashRetained: row.unplannedCashRetained,
    unplannedCashSwept: row.unplannedCashSwept,
    operatingTargetUnfunded: row.operatingTargetUnfunded,
    reserveTargetUnfunded: row.reserveTargetUnfunded,
    totalInvestmentDeposits: row.totalInvestmentDeposits,
  }));
}
