import type { AnnualChartRow } from "./presentation";

// These values have already been resolved and converted by the chart builder.
export function fundingExplainRow(row: AnnualChartRow) {
  return {
    periodLabel: row.periodLabel,
    employmentPhase: row.employmentPhase || "Retired",
    employmentNetCash: row.employmentNetCash,
    cpp: row.cpp,
    oas: row.oas,
    pension: row.pension,
    otherIncome: row.otherIncome,
    cashWithdrawal: row.cashWithdrawal,
    nonRegisteredWithdrawal: row.nonRegisteredWithdrawal,
    rrspWithdrawal: row.rrspWithdrawal,
    tfsaWithdrawal: row.tfsaWithdrawal,
    grossCashInflow: row.grossCashInflow,
    tax: row.tax,
    netCashAvailable: row.netCashAvailable,
  };
}
