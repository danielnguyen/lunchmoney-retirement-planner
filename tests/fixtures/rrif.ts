import type { ProjectionInputs } from "@/src/domain/projection/types";
import { projectionFixture } from "./projection";

export function statutoryRrifFixture(): ProjectionInputs {
  const input = structuredClone(projectionFixture);
  input.startDate = "2026-01-01";
  input.person.currentAge = 70;
  input.person.retirementAge = 70.5;
  input.person.rrifConversionAge = 70.5;
  input.endAge = 72;
  input.annualInflation = 0;
  input.monthlyEssentialSpendingToday = 0;
  input.monthlyDiscretionarySpendingToday = 0;
  input.spendingPhases = [
    {
      id: "synthetic-zero-spending",
      label: "Synthetic zero spending",
      startAge: 70,
      endAge: 72,
      essentialMultiplier: 1,
      discretionaryMultiplier: 1,
      source: "explicit_configuration",
    },
  ];
  input.person.employmentIncomePhases = [
    {
      id: "synthetic-zero-employment",
      label: "Synthetic zero employment",
      startAge: 70,
      endAge: 70.5,
      annualNetCashToday: 0,
      annualGrowth: 0,
    },
  ];
  input.person.annualPensionToday = 0;
  input.person.cpp.monthlyAmountAt65Today = 0;
  input.person.oas.fullMonthlyAmountAt65Today = 0;
  input.tax = {
    mode: "flat_compatibility",
    source: "explicit_configuration",
    effectiveTaxRate: 0,
    oasRecoveryThresholdToday: 1_000_000,
    oasRecoveryRate: 0,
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
      id: "synthetic:cash",
      label: "Synthetic cash",
      origin: "lunchmoney",
      type: "cash",
      openingBalance: 1,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 1,
      allocation: { cash: 1, fixedIncome: 0, equity: 0 },
    },
    {
      id: "synthetic:rrsp",
      label: "Synthetic RRSP",
      origin: "lunchmoney",
      type: "rrsp_rrif",
      openingBalance: 1_000,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 2,
      allocation: { cash: 0, fixedIncome: 1, equity: 0 },
    },
  ];
  input.nonFinancialAssets = [];
  input.liabilities = [];
  input.registeredAccountRoom = undefined;
  input.contributionWaterfall = {
    mode: "fixed_source_compatibility",
    routes: [],
    surplusDestinationAccountIds: ["synthetic:cash"],
  };
  input.surplusAllocation = {
    reserveAccountIds: ["synthetic:cash"],
    reserveRefillAccountId: "synthetic:cash",
    targetCashReserveToday: 0,
    reserveIndexingRate: 0,
    excess: { mode: "retain_as_cash" },
  };
  input.savingsPolicy = { mode: "advanced" };
  input.events = [];
  return input;
}
