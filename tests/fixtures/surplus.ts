import type { ProjectionInputs } from "@/src/domain/projection/types";
import { projectionFixture } from "./projection";

export function simpleSavingsFixture(months = 1): ProjectionInputs {
  const input = structuredClone(projectionFixture);
  const endAge = 40 + months / 12;
  input.startDate = "2026-01-15";
  input.person.currentAge = 40;
  input.person.retirementAge = endAge;
  input.endAge = endAge;
  input.annualInflation = 0;
  input.monthlyEssentialSpendingToday = 0;
  input.monthlyDiscretionarySpendingToday = 0;
  input.tax.effectiveTaxRate = 0;
  input.tax.oasRecoveryRate = 0;
  input.person.employmentIncomePhases = [
    {
      id: "working",
      label: "Working",
      startAge: 40,
      endAge,
      annualNetCashToday: 60000,
      annualGrowth: 0,
      rrspRoomGeneration: {
        annualEligibleEarnedIncomeToday: 0,
        annualPensionAdjustmentToday: 0,
        annualOtherRoomReductionToday: 0,
        annualGrowth: 0,
      },
    },
  ];
  input.person.annualPensionToday = 0;
  input.person.cpp.startAge = 65;
  input.person.oas.startAge = 65;
  input.accounts = [
    {
      id: "manual:operating",
      label: "Operating cash",
      origin: "lunchmoney",
      type: "cash",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 1,
      allocation: { cash: 1, fixedIncome: 0, equity: 0 },
    },
    {
      id: "manual:reserve-refill",
      label: "Reserve refill",
      origin: "lunchmoney",
      type: "cash",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 2,
      allocation: { cash: 1, fixedIncome: 0, equity: 0 },
    },
    {
      id: "plaid:personal-tfsa",
      label: "Personal TFSA",
      origin: "lunchmoney",
      type: "tfsa",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [
        {
          id: "personal-plan",
          label: "Personal plan",
          startAge: 40,
          endAge,
          monthlyAmountToday: 1000,
          funding: "cash",
          indexingRate: 0,
        },
      ],
      withdrawalPriority: 3,
      allocation: { cash: 0, fixedIncome: 0.2, equity: 0.8 },
    },
    {
      id: "plaid:personal-rrsp",
      label: "Personal RRSP",
      origin: "lunchmoney",
      type: "rrsp_rrif",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 4,
      allocation: { cash: 0, fixedIncome: 0.3, equity: 0.7 },
    },
    {
      id: "plaid:workplace-rrsp",
      label: "Workplace RRSP",
      origin: "lunchmoney",
      type: "rrsp_rrif",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [
        {
          id: "workplace-plan",
          label: "Workplace plan",
          startAge: 40,
          endAge,
          monthlyAmountToday: 1800,
          funding: "income_withheld",
          indexingRate: 0,
        },
      ],
      withdrawalPriority: 5,
      allocation: { cash: 0, fixedIncome: 0.3, equity: 0.7 },
    },
    {
      id: "projection:future-taxable",
      label: "Future taxable",
      origin: "projection_configuration",
      type: "non_registered",
      openingBalance: 0,
      annualReturn: 0,
      contributionPhases: [],
      withdrawalPriority: 6,
      allocation: { cash: 0.05, fixedIncome: 0.25, equity: 0.7 },
    },
  ];
  input.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 500;
  input.registeredAccountRoom!.rrsp.startingAvailableDeductionRoom.amount =
    2000;
  input.registeredAccountRoom!.rrsp.newRoom.startYearBeforeProjectionMonth = {
    calendarYear: 2026,
    eligibleEarnedIncome: 0,
    pensionAdjustment: 0,
    otherRoomReduction: 0,
  };
  input.contributionWaterfall = {
    mode: "simple_policy",
    routes: [
      {
        sourceAccountId: "plaid:workplace-rrsp",
        destinationAccountIds: ["plaid:workplace-rrsp"],
      },
      {
        sourceAccountId: "plaid:personal-tfsa",
        destinationAccountIds: [
          "plaid:personal-tfsa",
          "plaid:personal-rrsp",
          "projection:future-taxable",
        ],
      },
    ],
    surplusDestinationAccountIds: [
      "plaid:personal-tfsa",
      "plaid:personal-rrsp",
      "projection:future-taxable",
    ],
  };
  input.surplusAllocation = {
    reserveAccountIds: ["manual:operating", "manual:reserve-refill"],
    reserveRefillAccountId: "manual:reserve-refill",
    targetCashReserveToday: 400,
    reserveIndexingRate: 0,
    excess: { mode: "allocate_through_contribution_waterfall" },
  };
  input.savingsPolicy = {
    mode: "simple",
    operatingCashAccountId: "manual:operating",
    reserveAccountIds: ["manual:operating", "manual:reserve-refill"],
    reserveRefillAccountId: "manual:reserve-refill",
    personalTfsaAccountId: "plaid:personal-tfsa",
    personalRrspAccountId: "plaid:personal-rrsp",
    workplaceRrspAccountId: "plaid:workplace-rrsp",
    taxableAccountId: "projection:future-taxable",
    taxableAccountOrigin: "projection_configuration",
    reserveBuildingPhases: [
      {
        id: "reserve-plan",
        label: "Reserve plan",
        startAge: 40,
        endAge,
        monthlyAmountToday: 1500,
        indexingRate: 0,
      },
    ],
    operatingCashTarget: null,
    unplannedCash: "retain_in_operating_cash",
    personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"],
    workplaceRoomPriority: "first",
    workplaceOverflow: "unallocated",
    reserveAfterTarget: "personal_investing",
  };
  input.events = [];
  return input;
}

/** Fractional synthetic fixed bill and TFSA-only plan from issue #110. */
export function balancedSavingsFixture(months = 12): ProjectionInputs {
  const input = simpleSavingsFixture(months);
  input.startDate = "2026-01-01";
  input.annualInflation = 0.02417;
  input.monthlyEssentialSpendingToday = 721.147;
  input.person.employmentIncomePhases[0].annualNetCashToday = 63007.13;
  input.accounts[2].contributionPhases[0].monthlyAmountToday = 747.573;
  input.accounts[2].contributionPhases[0].contributionRule = "tfsa_only";
  input.accounts[4].contributionPhases[0].monthlyAmountToday = 1302.449;
  input.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 3601.147;
  input.registeredAccountRoom!.rrsp.startingAvailableDeductionRoom.amount = 60000;
  if (input.savingsPolicy.mode !== "simple") throw new Error("Synthetic simple policy required");
  input.savingsPolicy.reserveBuildingPhases[0].monthlyAmountToday = 406.023;
  input.savingsPolicy.unplannedCash = "sweep_above_targets";
  input.savingsPolicy.operatingCashTarget = { targetToday: 0, indexingRate: 0 };
  input.events = [{ id: "synthetic-bill", label: "Synthetic fixed bill", direction: "outflow",
    amountNominal: 179.87, schedule: { cadence: "biweekly", firstDate: "2026-02-13", endDate: "2026-08-28" } }];
  return input;
}
