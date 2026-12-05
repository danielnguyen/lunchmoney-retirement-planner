import type { ProjectionInputs } from "@/src/domain/projection/types";
import { projectionFixture } from "./projection";
export function drawdownFixture(): ProjectionInputs {
  const input = structuredClone(projectionFixture);
  input.startDate = "2026-01-01";
  input.endAge = 65;
  input.annualInflation = 0;
  input.monthlyEssentialSpendingToday = 5_000;
  input.monthlyDiscretionarySpendingToday = 0;
  input.spendingPhases = [
    {
      id: "synthetic-spending",
      label: "Synthetic spending",
      startAge: 64,
      endAge: 65,
      essentialMultiplier: 1,
      discretionaryMultiplier: 1,
      source: "explicit_configuration",
    },
  ];
  input.person.currentAge = 64;
  input.person.retirementAge = 64 + 1 / 12;
  input.person.rrifConversionAge = 71;
  input.person.employmentIncomePhases = [
    {
      id: "synthetic-zero-employment",
      label: "Synthetic zero employment",
      startAge: 64,
      endAge: 64 + 1 / 12,
      annualNetCashToday: 0,
      annualTaxableEmploymentIncomeToday: 0,
      annualGrowth: 0,
    },
  ];
  input.person.annualPensionToday = 0;
  input.person.cpp.monthlyAmountAt65Today = 0;
  input.person.oas.fullMonthlyAmountAt65Today = 0;
  input.tax = {
    mode: "canadian_annual",
    source: "explicit_configuration",
    effectiveTaxRate: 0,
    oasRecoveryThresholdToday: 1_000_000,
    oasRecoveryRate: 0,
    province: "ON",
    referenceYear: 2026,
    futureIndexingRate: 0,
    openingTaxYearBeforeProjectionMonth: {
      calendarYear: 2026,
      throughMonth: 0,
      income: {
        employment: 0,
        cpp: 0,
        oas: 0,
        pension: 0,
        rrspWithdrawals: 0,
        rrifWithdrawals: 0,
        interest: 0,
        eligibleCanadianDividends: 0,
        foreignIncome: 0,
        capitalGains: 0,
        capitalLosses: 0,
        otherTaxableIncome: 0,
      },
      source: "january_zero",
    },
    limitations: [
      "full_tax_return_deductions_and_refundable_credits_not_modelled",
    ],
  };
  input.rrifMinimumWithdrawals = {
    mode: "statutory",
    source: "explicit_configuration",
    ageBasis: "owner_age",
    settlementTiming: "december_true_up",
    supportedRrifClass: "all_other_rrifs",
  };
  input.accounts = [
    {
      id: "manual:1",
      label: "Synthetic cash",
      origin: "lunchmoney",
      type: "cash",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 1,
      allocation: { cash: 1, fixedIncome: 0, equity: 0 },
    },
    {
      id: "manual:2",
      label: "Synthetic taxable portfolio",
      origin: "lunchmoney",
      type: "non_registered",
      openingBalance: 100_000,
      annualReturn: 0.06,
      contributionPhases: [],
      withdrawalPriority: 2,
      allocation: { cash: 0, fixedIncome: 0.4, equity: 0.6 },
    },
  ];
  input.nonRegisteredTaxation = {
    mode: "simplified_canadian",
    source: "explicit_configuration",
    accounts: [
      {
        accountId: "manual:2",
        openingAdjustedCostBase: {
          amount: 20_000,
          effectiveDate: "2026-01-01",
          sourceDescription: "Synthetic opening ACB",
          source: "explicit_configuration",
        },
        annualDistributionYields: {
          interest: 0.01,
          eligibleCanadianDividends: 0.02,
          foreignIncome: 0.005,
          capitalGains: 0.005,
        },
      },
    ],
    limitations: [],
  };
  input.registeredAccountRoom = undefined;
  input.contributionWaterfall = {
    mode: "fixed_source_compatibility",
    routes: [],
    surplusDestinationAccountIds: ["manual:2"],
  };
  input.surplusAllocation = {
    reserveAccountIds: ["manual:1"],
    reserveRefillAccountId: "manual:1",
    targetCashReserveToday: 0,
    reserveIndexingRate: 0,
    excess: { mode: "retain_as_cash" },
  };
  input.savingsPolicy = { mode: "advanced" };
  input.events = [];
  input.endAge = 85;
  input.person.currentAge = 60;
  input.person.retirementAge = 60 + 1 / 12;
  input.person.employmentIncomePhases[0]!.startAge = 60;
  input.person.employmentIncomePhases[0]!.endAge = input.person.retirementAge;
  input.spendingPhases[0]!.startAge = 60;
  input.spendingPhases[0]!.endAge = input.endAge;
  input.monthlyEssentialSpendingToday = 1_000;
  input.monthlyDiscretionarySpendingToday = 1_000;
  input.accounts[0]!.openingBalance = 300_000;
  input.accounts[1]!.annualReturn = 0.03;
  input.accounts.push({ ...input.accounts[1]!, id: "synthetic:registered", label: "Synthetic registered", type: "rrsp_rrif", openingBalance: 900_000, withdrawalPriority: 3 });
  if (input.nonRegisteredTaxation.mode === "simplified_canadian") input.nonRegisteredTaxation.accounts[0]!.annualDistributionYields = { interest: 0, eligibleCanadianDividends: 0, foreignIncome: 0, capitalGains: 0 };
  input.surplusAllocation.excess = { mode: "allocate_to_account", destinationAccountId: "manual:2" };
  input.retirementDrawdown = { strategy: "planned_registered_bridge", annualRegisteredWithdrawalToday: 40_000, annualSpendableCashTargetToday: 24_000 };
  return input;
}
