import type { ProjectionResult } from "./types";

// Shared dashboard/MCP presentation allowlist. Never include source labels or inputs.
export function withdrawalComparisonRows(result: ProjectionResult) {
  const comparison = result.drawdownComparison;
  return comparison ? (["baseline", "planned"] as const).map(strategy => {
    const r = comparison[strategy];
    return { strategy, lifetimeTaxesToday: r.lifetimeTaxesToday,
      lifetimeOasRecoveryToday: r.lifetimeOasRecoveryToday,
      terminalAssetsToday: r.terminalAssetsToday,
      terminalLiquidationAssetsToday: r.terminalLiquidationAssetsToday,
      shortfallToday: r.shortfallToday, terminalFloorMet: r.terminalFloorMet };
  }) : [];
}

export function annualSpendableCashRows(result: ProjectionResult, mode: "real" | "nominal") {
  if (!result.inputs.retirementDrawdown) return [];
  return result.annual.flatMap(year => {
    const view = year[mode], cash = view.spendableCash;
    if (!cash) return [];
    const start = new Date(year.period.startDate), end = new Date(year.period.endDate);
    return [{ year: year.calendarYear, startDate: year.period.startDate, endDate: year.period.endDate,
      months: (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1,
      periodStatus: year.period.status,
      externalIncome: view.income.total, electiveRegisteredWithdrawals: cash.electiveRegisteredWithdrawals,
      plannedRegisteredWithdrawals: cash.plannedRegisteredWithdrawals, mandatoryRrifPayments: cash.mandatoryRrifPayments,
      tfsaWithdrawals: view.withdrawals.tfsa, taxableWithdrawals: view.withdrawals.nonRegistered,
      cashWithdrawals: view.withdrawals.cash, modeledTax: view.outflows.tax, fundedTax: cash.taxes,
      oasRecovery: cash.oasRecovery, netAvailable: cash.netAvailable, target: cash.target,
      consumption: cash.consumption, otherFundedOutflows: cash.otherFundedOutflows,
      retainedOrReinvested: cash.retainedOrReinvested, shortfall: cash.shortfall }];
  });
}

export const annualSpendableCashColumns = ["externalIncome", "electiveRegisteredWithdrawals", "plannedRegisteredWithdrawals",
  "mandatoryRrifPayments", "tfsaWithdrawals", "taxableWithdrawals", "cashWithdrawals", "modeledTax", "fundedTax",
  "oasRecovery", "netAvailable", "target", "consumption", "otherFundedOutflows", "retainedOrReinvested", "shortfall"] as const;
