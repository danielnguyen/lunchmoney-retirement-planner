import type { ProjectionInputs } from "../../src/domain/projection/types";
import { projectionFixture } from "./projection";
import { simpleSavingsFixture } from "./surplus";

// Public synthetic inputs only. Independent expected values are in the test/docs,
// never obtained from the production tax or projection helpers.
function annualTax(throughMonth = 0, employment = 0): ProjectionInputs["tax"] {
  return {
    mode: "canadian_annual", source: "explicit_configuration", province: "ON",
    referenceYear: 2026, futureIndexingRate: 0, effectiveTaxRate: 0,
    oasRecoveryThresholdToday: 95323, oasRecoveryRate: .15,
    openingTaxYearBeforeProjectionMonth: { calendarYear: 2026, throughMonth,
      source: "explicit_configuration", income: { employment, cpp: 0, oas: 0,
        pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0 } },
    limitations: ["full_tax_return_deductions_and_refundable_credits_not_modelled"],
  };
}

export function accumulationBenchmark(): ProjectionInputs {
  const p = simpleSavingsFixture(18);
  p.startDate = "2026-07-01";
  p.retirementGoalToday = 0;
  p.person.retirementAge = 41;
  p.tax = annualTax(6, 30001.5);
  p.person.employmentIncomePhases[0].endAge = 41;
  p.person.employmentIncomePhases[0].annualNetCashToday = 48000;
  p.person.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 60003;
  p.person.employmentIncomePhases[0].rrspRoomGeneration = {
    annualEligibleEarnedIncomeToday: 60003, annualPensionAdjustmentToday: 1200,
    annualOtherRoomReductionToday: 300, annualGrowth: 0,
  };
  p.registeredAccountRoom!.rrsp.newRoom.startYearBeforeProjectionMonth = {
    calendarYear: 2026, eligibleEarnedIncome: 30001.5,
    pensionAdjustment: 600, otherRoomReduction: 150,
  };
  p.registeredAccountRoom!.tfsa.startingAvailableRoom.effectiveDate = p.startDate;
  p.registeredAccountRoom!.rrsp.startingAvailableDeductionRoom.effectiveDate = p.startDate;
  p.registeredAccountRoom!.tfsa.annualNewRoom.futureIndexingRate = 0;
  for (const a of p.accounts) for (const phase of a.contributionPhases) {
    phase.endAge = 41;
    if (phase.funding === "income_withheld") phase.monthlyAmountToday = 100;
  }
  if (p.savingsPolicy.mode !== "simple") throw new Error("Synthetic fixture");
  p.savingsPolicy.reserveBuildingPhases[0].endAge = 41;
  p.monthlyEssentialSpendingToday = 1000;
  return p;
}

export function withdrawalBenchmark(): ProjectionInputs {
  const p = structuredClone(projectionFixture);
  p.startDate = "2026-01-01";
  p.retirementGoalToday = 0;
  p.person.currentAge = 70;
  p.person.retirementAge = 70;
  p.person.rrifConversionAge = 70.5;
  p.endAge = 72;
  p.annualInflation = 0;
  p.monthlyEssentialSpendingToday = 2000;
  p.monthlyDiscretionarySpendingToday = 0;
  p.spendingPhases = [{ ...p.spendingPhases[0], startAge: 70, endAge: 72 }];
  p.person.employmentIncomePhases = [];
  p.person.annualPensionToday = 12000;
  p.person.pensionIndexingRate = 0;
  p.person.pensionIncomeCreditEligible = true;
  p.person.cpp = { startAge: 65, monthlyAmountAt65Today: 1000, indexingRate: 0 };
  p.person.oas.fullMonthlyAmountAt65Today = 700;
  p.person.oas.indexingRate = 0;
  p.tax = annualTax();
  p.rrifMinimumWithdrawals = { mode: "statutory", source: "explicit_configuration",
    ageBasis: "owner_age", settlementTiming: "december_true_up", supportedRrifClass: "all_other_rrifs" };
  p.accounts.forEach((a, i) => { a.openingBalance = i === 0 ? 10000 : 100000;
    a.annualReturn = 0; a.contributionPhases = []; });
  delete p.registeredAccountRoom;
  p.contributionWaterfall.routes = [];
  p.surplusAllocation.targetCashReserveToday = 0;
  p.surplusAllocation.reserveIndexingRate = 0;
  p.events = [];
  return p;
}
