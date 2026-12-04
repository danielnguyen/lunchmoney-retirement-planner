import { projectionFixture } from "./projection";
import type { LiabilityTreatmentInput } from "../../src/domain/projection/types";

export function renewalTreatment(): Extract<LiabilityTreatmentInput, { mode: "amortizing" }> {
  return {
    mode: "amortizing", annualInterestRate: 0.036, interestRateConvention: "canadian_mortgage",
    regularPayment: { amount: 1150, frequency: "monthly", monthlyEquivalent: 1150 },
    scheduleStartDate: "2026-01-01", termEndDate: "2027-01-01", lumpSumPayments: [],
    renewalTerms: [
      { effectiveDate: "2027-01-01", endDate: "2028-01-01", kind: "contractual", annualInterestRate: 0.051,
        interestRateConvention: "canadian_mortgage", regularPayment: { amount: 1350, frequency: "monthly", monthlyEquivalent: 1350 } },
      { effectiveDate: "2028-01-01", kind: "assumed", annualInterestRate: 0.044,
        interestRateConvention: "canadian_mortgage", regularPayment: { amount: 1300, frequency: "monthly", monthlyEquivalent: 1300 } },
    ],
  };
}
export function mortgageRenewalInputs() {
  const p = structuredClone(projectionFixture);
  p.startDate = "2026-01-15";
  p.endAge = 43;
  p.person.retirementAge = 42;
  p.annualInflation = 0;
  p.monthlyEssentialSpendingToday = 0;
  p.monthlyDiscretionarySpendingToday = 0;
  p.person.employmentIncomePhases = [{ id: "synthetic-work", label: "Synthetic work", startAge: 40, endAge: 42, annualNetCashToday: 0, annualGrowth: 0 }];
  p.events = [];
  p.accounts = [{ id: "synthetic-cash", label: "Synthetic cash", origin: "lunchmoney", type: "cash", openingBalance: 200000,
    annualReturn: 0, contributionPhases: [], withdrawalPriority: 1, allocation: { cash: 1, fixedIncome: 0, equity: 0 } }];
  p.contributionWaterfall = { mode: "fixed_source_compatibility", routes: [], surplusDestinationAccountIds: [] };
  p.surplusAllocation = { reserveAccountIds: ["synthetic-cash"], reserveRefillAccountId: "synthetic-cash", targetCashReserveToday: 0,
    reserveIndexingRate: 0, excess: { mode: "retain_as_cash" } };
  p.nonFinancialAssets = [{ id: "synthetic-home", label: "Synthetic home", origin: "projection_configuration", type: "primary_residence",
    openingValue: 400000, valueAsOf: "2026-01-01", annualAppreciation: 0, availableForWithdrawals: false }];
  p.liabilities = [{ id: "synthetic-mortgage", label: "Synthetic mortgage", origin: "lunchmoney", openingBalance: 180000,
    balanceAsOf: "2026-01-15", role: "primary_mortgage", historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 1150,
    treatment: renewalTreatment() }];
  return p;
}
