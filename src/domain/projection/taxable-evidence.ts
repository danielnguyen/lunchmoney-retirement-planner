import type { NonRegisteredAnnualAccountResult, ProjectionResult } from "./types";

// Scalar presentation allowlist shared by Plan details and MCP. Amounts already
// have the engine's snapshot/flow conversion; never deflate annual sums here.
export const taxableAmountFields = [
  "openingMarketValue", "openingAdjustedCostBase", "contributions",
  "interestDistributions", "eligibleCanadianDividends", "foreignIncomeDistributions",
  "capitalGainDistributions", "totalDistributions", "unrealizedChange",
  "dispositionProceeds", "adjustedCostBaseDisposed", "realizedCapitalGains",
  "realizedCapitalLosses", "closingMarketValue", "closingAdjustedCostBase",
  "closingUnrealizedGainOrLoss",
] as const;

export function taxableAmounts(period: NonRegisteredAnnualAccountResult | Omit<NonRegisteredAnnualAccountResult, "accountId">, mode: "real" | "nominal") {
  return Object.fromEntries(taxableAmountFields.map(key => [key, period[mode === "nominal" ? key : `${key}Today` as const]])) as Record<typeof taxableAmountFields[number], number>;
}

export function taxableExplainRows(result: ProjectionResult) {
  if (result.nonRegisteredTaxation.mode !== "simplified_canadian") return [];
  return result.nonRegisteredTaxation.annual.map(period => ({
    year: period.calendarYear, openingAcb: period.openingAdjustedCostBase,
    distributions: period.totalDistributions, unrealized: period.unrealizedChange,
    proceeds: period.dispositionProceeds, acbDisposed: period.adjustedCostBaseDisposed,
    gains: period.realizedCapitalGains, losses: period.realizedCapitalLosses,
    closingAcb: period.closingAdjustedCostBase,
  }));
}
