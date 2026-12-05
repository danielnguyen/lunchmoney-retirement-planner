import { currentBaselineFixture } from "./projection";
import { drawdownFixture } from "./withdrawal";

export function taxableBaseline() {
  const b = structuredClone(currentBaselineFixture), p = drawdownFixture();
  b.projectionInputs = p;
  delete p.retirementDrawdown;
  p.startDate = "2026-07-01";
  p.annualInflation = .023;
  p.endAge = 69;
  p.spendingPhases[0].endAge = 69;
  p.accounts[0].openingBalance = 0;
  p.accounts[1].openingBalance = 30000;
  p.accounts.push({ ...p.accounts[1], id: "synthetic:second-taxable", label: "Synthetic private taxable label", openingBalance: 280000, withdrawalPriority: 2 });
  if (p.tax.mode === "canadian_annual") {
    p.tax.openingTaxYearBeforeProjectionMonth.throughMonth = 6;
    p.tax.openingTaxYearBeforeProjectionMonth.source = "explicit_configuration";
  }
  if (p.nonRegisteredTaxation.mode === "simplified_canadian") {
    const first = p.nonRegisteredTaxation.accounts[0];
    first.openingAdjustedCostBase.effectiveDate = p.startDate;
    first.annualDistributionYields = { interest: .005, eligibleCanadianDividends: .01, foreignIncome: .002, capitalGains: .003 };
    p.nonRegisteredTaxation.accounts.push({ ...structuredClone(first), accountId: "synthetic:second-taxable", openingAdjustedCostBase: { ...first.openingAdjustedCostBase, amount: 500000 } });
  }
  return b;
}
