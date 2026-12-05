import type { AnnualTaxResult, ProjectionResult } from "./types";

// Presentation selectors only: statutory evidence is always nominal tax-year CAD.
export function taxPayment(tax: Extract<AnnualTaxResult, { mode: "canadian_annual" }>) {
  return {
    totalEstimatedTax: tax.fullAnnualTax.totals.totalTax,
    alreadyReflectedTax: tax.embeddedAnnualTax.totals.totalTax,
    additionalTaxPaidByProjection: tax.projectionFundedTax,
  };
}

export function annualTaxExplainRows(result: ProjectionResult) {
  return result.taxation.annual.filter(tax => tax.mode === "canadian_annual").map(tax => ({
    year: tax.taxYear, period: tax.periodStatus.replaceAll("_", " "),
    income: tax.fullAnnualTax.taxableIncomeBasis, full: tax.fullAnnualTax.totals.totalTax,
    embedded: tax.embeddedAnnualTax.totals.totalTax, funded: tax.projectionFundedTax,
  }));
}

export function annualTaxAmounts(tax: AnnualTaxResult) {
  if (tax.mode === "flat_compatibility") return {
    projectionFundedTax: tax.projectionFundedTax, effectiveTaxRate: tax.effectiveTaxRate,
    recognizedProjectionFundedTax: null, progressive: null,
  };
  const full = tax.fullAnnualTax;
  return {
    projectionFundedTax: tax.projectionFundedTax,
    effectiveTaxRate: full.totals.effectiveTaxRate,
    recognizedProjectionFundedTax: tax.recognizedProjectionFundedTax,
    progressive: {
      taxableIncome: full.taxableIncomeBasis, ...taxPayment(tax),
      eligibleCanadianDividends: tax.totalIncome.eligibleCanadianDividends ?? 0,
      capitalGains: tax.totalIncome.capitalGains ?? 0,
      capitalLosses: tax.totalIncome.capitalLosses ?? 0,
      federalTax: full.totals.federalTax, ontarioTax: full.totals.ontarioTax,
      ontarioSurtax: full.ontario.surtax,
      ontarioHealthPremium: full.totals.ontarioHealthPremium,
      oasRecoveryTax: full.totals.oasRecoveryTax,
      eligibleDividendGrossUp: full.incomeAdjustments.eligibleDividendGrossUp,
      taxableEligibleDividends: full.incomeAdjustments.taxableEligibleDividends,
      federalDividendTaxCredit: full.federal.eligibleDividendTaxCredit,
      ontarioDividendTaxCredit: full.ontario.eligibleDividendTaxCredit,
      taxableCapitalGain: full.incomeAdjustments.taxableCapitalGain,
      currentYearExcessCapitalLoss: full.incomeAdjustments.currentYearExcessCapitalLoss,
      reconciled: tax.reconciled,
      fullMinusEmbeddedDifference: tax.reconciliation.fullMinusEmbeddedDifference,
      recognizedCashDifference: tax.reconciliation.recognizedCashDifference,
    },
  };
}
