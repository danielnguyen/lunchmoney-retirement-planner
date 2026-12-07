import { validateFixedExpenseEvent } from "./expense-schedule";
import {
  liabilityInterestRateConventions,
  monthlyLiabilityInterestRate,
  resolveLiabilityTerm,
  validateLiabilityTerms,
  type LiabilityInterestRateConvention,
} from "./liability-interest";
import type { AnnualCanadianTaxResult } from "./canadian-tax";

export type FundingFailure = {
  date: string;
  category: "required_outflow" | "reserve" | "spendable_cash" | "required_savings" | "withdrawals" | "coast_saving" | "terminal_floor" | "incomplete" | "living_costs";
  shortfallToday: number | null;
  message: string;
  action: string;
};

export const accountTypes = ["cash", "tfsa", "rrsp_rrif", "non_registered"] as const;
export const contributionFundingTypes = ["cash", "income_withheld"] as const;

export type AccountType = (typeof accountTypes)[number];
export type ContributionFunding = (typeof contributionFundingTypes)[number];

export type AssetAllocation = {
  cash: number;
  fixedIncome: number;
  equity: number;
};

export type CppBenefitInput = {
  startAge: number;
  monthlyAmountAt65Today: number;
  indexingRate: number;
};

export type OasEligibilityInput = {
  mode: "full" | "partial" | "none";
  qualifyingResidenceYearsAfter18: number | null;
  fraction: number;
};

export type OasBenefitInput = {
  startAge: number;
  fullMonthlyAmountAt65Today: number;
  eligibility: OasEligibilityInput;
  indexingRate: number;
  age75IncreaseRate: number;
};

export type EmploymentIncomePhase = {
  phaseLocalIndexing?: boolean;
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  annualNetCashToday: number;
  annualTaxableEmploymentIncomeToday?: number;
  annualGrowth: number;
  rrspRoomGeneration?: {
    annualEligibleEarnedIncomeToday: number;
    annualPensionAdjustmentToday: number;
    annualOtherRoomReductionToday: number;
    annualGrowth: number;
  };
};

export type SpendingPhase = {
  monthlyEssentialExceptionToday?: number;
  monthlyDiscretionaryExceptionToday?: number;
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  essentialMultiplier: number;
  discretionaryMultiplier: number;
  source: "explicit_configuration" | "compatibility_default";
};

export type PersonInput = {
  currentAge: number;
  retirementAge: number;
  employmentIncomePhases: EmploymentIncomePhase[];
  annualPensionToday: number;
  pensionStartAge: number;
  pensionIndexingRate: number;
  pensionIncomeCreditEligible: boolean;
  cpp: CppBenefitInput;
  oas: OasBenefitInput;
  rrifConversionAge: number;
};

export type ContributionPhase = {
  contributionRule?: "waterfall" | "tfsa_only";
  phaseLocalIndexing?: boolean;
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  monthlyAmountToday: number;
  funding: ContributionFunding;
  indexingRate: number;
};

export type SavingsPlanPhase = {
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  monthlyAmountToday: number;
  indexingRate: number;
};

export type FinancialAccountOrigin =
  | "lunchmoney"
  | "projection_configuration";

export type FinancialAccountInput = {
  id: string;
  label: string;
  origin: FinancialAccountOrigin;
  type: AccountType;
  openingBalance: number;
  annualReturn: number;
  contributionPhases: ContributionPhase[];
  withdrawalPriority: number;
  allocation: AssetAllocation;
};

export type NonFinancialAssetInput = {
  id: string;
  label: string;
  origin: "lunchmoney" | "projection_configuration";
  type: "primary_residence";
  openingValue: number;
  valueAsOf: string;
  annualAppreciation: number;
  availableForWithdrawals: false;
};

export type LiabilityPaymentFrequency =
  | "monthly"
  | "semimonthly"
  | "biweekly"
  | "weekly";

export type LiabilityRenewalTerm = {
  effectiveDate: string;
  /** Exclusive monthly boundary. Required for contractual terms. */
  endDate?: string;
  kind: "contractual" | "assumed";
  annualInterestRate: number;
  interestRateConvention: LiabilityInterestRateConvention;
  regularPayment: {
    amount: number;
    frequency: LiabilityPaymentFrequency;
    monthlyEquivalent: number;
  };
};

export type LiabilityTreatmentInput =
  | {
      mode: "amortizing";
      annualInterestRate: number;
      interestRateConvention: LiabilityInterestRateConvention;
      regularPayment: {
        amount: number;
        frequency: LiabilityPaymentFrequency;
        monthlyEquivalent: number;
      };
      scheduleStartDate: string;
      /** Exclusive end of the initial contract; absent preserves legacy behavior. */
      termEndDate?: string;
      renewalTerms?: LiabilityRenewalTerm[];
      lumpSumPayments: Array<{
        date: string;
        amount: number;
      }>;
    }
  | {
      mode: "payoff_at_projection_start";
    }
  | {
      mode: "zero_balance";
    };

export type LiabilityInput = {
  id: string;
  label: string;
  origin: "lunchmoney";
  openingBalance: number;
  balanceAsOf: string;
  role: "primary_mortgage" | null;
  treatment: LiabilityTreatmentInput;
  historicalPaymentHandling:
    | "category_mapped"
    | "payee_and_source_account"
    | "already_excluded_or_transfer"
    | "not_applicable";
  historicalMonthlyAverage: number;
};

export type SurplusAllocationPolicyInput = {
  reserveAccountIds: string[];
  reserveRefillAccountId: string;
  targetCashReserveToday: number;
  reserveIndexingRate: number;
  excess:
    | { mode: "retain_as_cash" }
    | {
        mode: "allocate_to_account";
        destinationAccountId: string;
      }
    | {
        mode: "allocate_through_contribution_waterfall";
      };
};

export type StartingRoomSource = {
  source: "official_estimate" | "configured_amount" | "explicit_zero";
  amount: number;
  sourceDescription: string;
  effectiveDate: string;
};

export type RegisteredAccountRoomInput = {
  tfsa: {
    startingAvailableRoom: StartingRoomSource;
    annualNewRoom: {
      source: "canadian_reference";
      futureIndexingRate: number;
      roundingIncrement: number;
    };
    carryForwardUnusedRoom: boolean;
    withdrawalRoomRecredit: "next_calendar_year";
  };
  rrsp: {
    startingAvailableDeductionRoom: StartingRoomSource;
    carryForwardUnusedRoom: boolean;
    newRoom: {
      source: "earned_income";
      annualCap: {
        source: "canadian_reference";
        futureGrowthRate: number;
        futureRoundingIncrement: number;
      };
      startYearBeforeProjectionMonth: {
        calendarYear: number;
        eligibleEarnedIncome: number;
        pensionAdjustment: number;
        otherRoomReduction: number;
      };
    };
  };
};

export type ContributionWaterfallRoute = {
  sourceAccountId: string;
  destinationAccountIds: string[];
};

export type ContributionWaterfallInput = {
  mode: "canonical" | "fixed_source_compatibility" | "simple_policy";
  routes: ContributionWaterfallRoute[];
  surplusDestinationAccountIds: string[];
};

export type SavingsPolicyInput =
  | {
      mode: "advanced";
    }
  | {
      mode: "simple";
      operatingCashAccountId: string;
      reserveAccountIds: string[];
      reserveRefillAccountId: string;
      personalTfsaAccountId: string;
      personalRrspAccountId: string;
      workplaceRrspAccountId: string | null;
      taxableAccountId: string;
      taxableAccountOrigin: FinancialAccountOrigin;
      reserveBuildingPhases: SavingsPlanPhase[];
      operatingCashTarget: {
        targetToday: number;
        indexingRate: number;
      } | null;
      unplannedCash:
        | "retain_in_operating_cash"
        | "sweep_above_targets";
      personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"];
      workplaceRoomPriority: "first";
      workplaceOverflow: "unallocated";
      reserveAfterTarget: "personal_investing";
    };

export type DatedProjectionEventInput = {
  id: string;
  label: string;
  calendarYear: number;
  month: number;
  amountToday: number;
  direction: "inflow" | "outflow";
  targetAccountId?: string;
};

export type FixedExpenseEventInput = {
  id: string;
  label: string;
  direction: "outflow";
  amountNominal: number;
  schedule: {
    cadence: "biweekly" | "monthly";
    firstDate: string;
    endDate: string;
  };
  targetAccountId?: never;
  calendarYear?: never;
  month?: never;
  amountToday?: never;
};

export type ProjectionEventInput = DatedProjectionEventInput | FixedExpenseEventInput;

export type ScheduledExpensePayment = {
  eventId: string;
  dueDate: string;
  amountNominal: number;
  amountToday: number;
};

export type CanadianTaxIncomeLedger = {
  employment: number;
  cpp: number;
  oas: number;
  pension: number;
  rrspWithdrawals: number;
  rrifWithdrawals: number;
  interest?: number;
  eligibleCanadianDividends?: number;
  foreignIncome?: number;
  capitalGains?: number;
  capitalLosses?: number;
  otherTaxableIncome: number;
};

export type TaxAssumptions =
  | {
      mode: "flat_compatibility";
      source: "explicit_configuration" | "compatibility_default";
      effectiveTaxRate: number;
      oasRecoveryThresholdToday: number;
      oasRecoveryRate: number;
    }
  | {
      mode: "canadian_annual";
      source: "explicit_configuration";
      /** Retained only as explicit inactive compatibility evidence. */
      effectiveTaxRate: number;
      /** Retained only as explicit inactive compatibility evidence. */
      oasRecoveryThresholdToday: number;
      /** Retained only as explicit inactive compatibility evidence. */
      oasRecoveryRate: number;
      province: "ON";
      referenceYear: 2026;
      futureIndexingRate: number;
      openingTaxYearBeforeProjectionMonth: {
        calendarYear: number;
        throughMonth: number;
        income: CanadianTaxIncomeLedger;
        source: "explicit_configuration" | "january_zero";
      };
      limitations: Array<
        | "rrif_minimum_withdrawals_not_modelled"
        | "non_registered_investment_income_not_modelled"
        | "full_tax_return_deductions_and_refundable_credits_not_modelled"
      >;
    };

export type RrifMinimumWithdrawalsAssumptions =
  | {
      mode: "not_modelled_compatibility";
      source: "explicit_configuration" | "compatibility_default";
    }
  | {
      mode: "statutory";
      source: "explicit_configuration";
      ageBasis: "owner_age";
      settlementTiming: "december_true_up";
      supportedRrifClass: "all_other_rrifs";
    };

export type NonRegisteredDistributionYields = {
  interest: number;
  eligibleCanadianDividends: number;
  foreignIncome: number;
  capitalGains: number;
};

export type NonRegisteredTaxationAssumptions =
  | {
      mode: "not_modelled_compatibility";
      source: "explicit_configuration" | "compatibility_default";
    }
  | {
      mode: "simplified_canadian";
      source: "explicit_configuration";
      accounts: Array<{
        accountId: string;
        openingAdjustedCostBase: {
          amount: number;
          effectiveDate: string;
          sourceDescription: string;
          source:
            | "explicit_configuration"
            | "projection_zero_balance_default";
        };
        annualDistributionYields: NonRegisteredDistributionYields;
      }>;
      limitations: string[];
    };

export type RetirementRequirementBaselineSource =
  | "explicit_configuration"
  | "compatibility_default";

export type RetirementRequirementActiveValueSource =
  | RetirementRequirementBaselineSource
  | "scenario_override";

export type RetirementRequirementInput = {
  minimumEndingFinancialAssetsToday: number;
  baselineSource: RetirementRequirementBaselineSource;
  activeValueSource: RetirementRequirementActiveValueSource;
};

/** Explicit today-dollar retirement consumption and gross bridge drawdown settings. */
export type RetirementDrawdown = {
  strategy: "static_priority" | "planned_registered_bridge";
  annualSpendableCashTargetToday?: number;
  annualRegisteredWithdrawalToday?: number;
};

export function parseRetirementDrawdown(value: unknown): RetirementDrawdown | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("retirementDrawdown must be an object");
  }
  const item = value as RetirementDrawdown;
  if (item.strategy !== "static_priority" && item.strategy !== "planned_registered_bridge") {
    throw new Error("retirementDrawdown.strategy must explicitly select static_priority or planned_registered_bridge");
  }
  for (const key of ["annualSpendableCashTargetToday", "annualRegisteredWithdrawalToday"] as const) {
    if (item[key] !== undefined) assertNonNegative(`retirementDrawdown.${key}`, item[key]);
  }
  if (item.strategy === "planned_registered_bridge" && item.annualRegisteredWithdrawalToday === undefined) {
    throw new Error("Planned registered bridge requires annualRegisteredWithdrawalToday");
  }
  if (item.strategy === "static_priority" && item.annualRegisteredWithdrawalToday !== undefined) {
    throw new Error("Static priority cannot specify a planned registered withdrawal");
  }
  return {
    strategy: item.strategy,
    ...(item.annualSpendableCashTargetToday !== undefined ? { annualSpendableCashTargetToday: item.annualSpendableCashTargetToday } : {}),
    ...(item.annualRegisteredWithdrawalToday !== undefined ? { annualRegisteredWithdrawalToday: item.annualRegisteredWithdrawalToday } : {}),
  };
}

export type SpendableCashLedger = {
  grossInflow: number;
  taxes: number;
  oasRecovery: number;
  netAvailable: number;
  target: number;
  consumption: number;
  otherFundedOutflows: number;
  retainedOrReinvested: number;
  shortfall: number;
  plannedRegisteredWithdrawals: number;
  mandatoryRrifTrueUp: number;
  mandatoryRrifPayments: number;
  electiveRegisteredWithdrawals: number;
};

export type ProjectionInputs = {
  /** Resolved temporary comparison rules; never a saved configuration field. */
  comparisonPolicy?: {
    cashConstrainedPersonalContributions: boolean;
    retainSurplusIntervals: Array<{ startAge: number; endAge: number }>;
  };
  retirementDrawdown?: RetirementDrawdown;
  startDate: string;
  endAge: number;
  annualInflation: number;
  monthlyEssentialSpendingToday: number;
  monthlyDiscretionarySpendingToday: number;
  spendingPhases: SpendingPhase[];
  retirementGoalToday: number;
  retirementRequirement: RetirementRequirementInput;
  rrifMinimumWithdrawals: RrifMinimumWithdrawalsAssumptions;
  nonRegisteredTaxation: NonRegisteredTaxationAssumptions;
  tax: TaxAssumptions;
  person: PersonInput;
  accounts: FinancialAccountInput[];
  nonFinancialAssets: NonFinancialAssetInput[];
  liabilities: LiabilityInput[];
  registeredAccountRoom?: RegisteredAccountRoomInput;
  contributionWaterfall: ContributionWaterfallInput;
  surplusAllocation: SurplusAllocationPolicyInput;
  savingsPolicy: SavingsPolicyInput;
  events: ProjectionEventInput[];
};

export type IncomeBreakdown = {
  employment: number;
  cpp: number;
  oas: number;
  pension: number;
  other: number;
  total: number;
};

export type WithdrawalBreakdown = {
  cash: number;
  tfsa: number;
  rrspRrif: number;
  nonRegistered: number;
  total: number;
};

export type OutflowBreakdown = {
  essential: number;
  discretionary: number;
  liabilityInterest: number;
  liabilityPrincipal: number;
  liabilityLumpSumPrincipal: number;
  liabilityCashPayment: number;
  oneTime: number;
  tax: number;
  oasRecoveryTax: number;
  contributions: number;
  unmetRequiredOutflow: number;
  unmetSpending: number;
  total: number;
};

export type ContributionBreakdown = {
  planned: number;
  allowed: number;
  surplusFunded: number;
  sourceAccount: number;
  redirected: number;
  cashFunded: number;
  incomeWithheld: number;
  unallocatedCashFunded: number;
  unallocatedIncomeWithheld: number;
  unallocated: number;
  total: number;
};

export type AccountContributionDetail = {
  plannedFromAccount: number;
  depositedIntoAccount: number;
  sourceAccountDeposit: number;
  redirectedOut: number;
  redirectedIn: number;
  surplusFundedDeposit: number;
  cashFunded: number;
  incomeWithheld: number;
  unallocatedFromAccount: number;
};

export type RegisteredProgramAnnualBreakdown = {
  openingRoom: number;
  annualNewRoom: number;
  withdrawalRoomRestored: number;
  previousYearEligibleEarnedIncome: number;
  earnedIncomeRate: number;
  annualCap: number;
  pensionAdjustment: number;
  otherRoomReduction: number;
  grossGeneratedRoom: number;
  plannedContributions: number;
  allowedContributions: number;
  redirectedIn: number;
  redirectedOut: number;
  surplusFundedContributions: number;
  unallocatedContributions: number;
  closingRoom: number;
  carryForwardUnusedRoom: boolean;
  sourceKind: "published_reference" | "configured_forecast" | "starting_room";
};

export type RegisteredAccountRoomBreakdown = {
  tfsa: RegisteredProgramAnnualBreakdown;
  rrsp: RegisteredProgramAnnualBreakdown;
};

export type BalanceBreakdown = {
  cash: number;
  tfsa: number;
  rrspRrif: number;
  nonRegistered: number;
  financialAssets: number;
  retirementFundingAssets: number;
  residenceValue: number;
  otherNonFinancialAssets: number;
  totalNonFinancialAssets: number;
  totalAssets: number;
  mortgageBalance: number;
  otherLiabilities: number;
  totalLiabilities: number;
  homeEquity: number;
  totalNetWorth: number;
};

export type LiabilityScheduleBreakdown = {
  openingBalance: number;
  interest: number;
  regularPayment: number;
  principal: number;
  lumpSumPrincipal: number;
  closingBalance: number;
};

export type SurplusAllocationBreakdown = {
  generated: number;
  reserveRefill: number;
  retainedAsCash: number;
  redirected: number;
  reserveTarget: number;
};

export type SavingsPolicyBreakdown = {
  positiveCashAvailable: number;
  personalPlanned: number;
  personalAllowed: number;
  personalUnallocated: number;
  personalRetainedAsCash: number;
  reservePlanned: number;
  reserveFunded: number;
  reserveRetainedAsCash: number;
  reserveRedirected: number;
  reserveUnfunded: number;
  workplacePlanned: number;
  workplaceAllowed: number;
  workplaceUnallocated: number;
  operatingCashTarget: number;
  operatingCashBalance: number;
  combinedReserveTarget: number;
  combinedReserveBalance: number;
  targetFundingRetained: number;
  unplannedCashRetained: number;
  unplannedCashSwept: number;
  operatingTargetUnfunded: number;
  reserveTargetUnfunded: number;
  totalInvestmentDeposits: number;
};

export type ProjectionView = {
  spendableCash?: SpendableCashLedger;
  income: IncomeBreakdown;
  withdrawals: WithdrawalBreakdown;
  outflows: OutflowBreakdown;
  contributions: ContributionBreakdown;
  balances: BalanceBreakdown;
  accountBalances: Record<string, number>;
  nonFinancialAssetValues: Record<string, number>;
  liabilityBalances: Record<string, number>;
  liabilitySchedules: Record<string, LiabilityScheduleBreakdown>;
  accountContributions: Record<string, number>;
  accountContributionDetails: Record<string, AccountContributionDetail>;
  registeredAccountRoom: RegisteredAccountRoomBreakdown;
  surplusAllocation: SurplusAllocationBreakdown;
  savingsPolicy: SavingsPolicyBreakdown;
  accountSurplusAllocations: Record<string, number>;
  accountSweepAllocations: Record<string, number>;
  allocation: AssetAllocation;
};

export type AccountBalanceMovement = {
  roundingAdjustment: number;
  opening: number;
  deposits: number;
  withdrawals: number;
  returns: number;
  inflationAdjustment: number;
  closing: number;
};

export type AnnualProjection = {
  accountBalanceBridge?: { nominal: Record<string, AccountBalanceMovement>; real: Record<string, AccountBalanceMovement> };
  calendarYear: number;
  age: number;
  phase: "accumulation" | "retirement";
  period: {
    startDate: string;
    endDate: string;
    status: "complete_calendar_year" | "partial_period";
  };
  nominal: ProjectionView;
  real: ProjectionView;
  milestones: string[];
  employmentPhaseLabels: string[];
  contributionPhaseLabels: Record<string, string[]>;
  tax: AnnualTaxResult;
  rrif: RrifAnnualAggregate;
  nonRegisteredTaxation: NonRegisteredAnnualAggregate;
};

export type NonRegisteredAnnualAccountResult = {
  calendarYear: number;
  accountId: string;
  periodStatus: "complete_calendar_year" | "partial_period" | "stopped_incomplete";
  openingMarketValue: number;
  openingMarketValueToday: number;
  openingAdjustedCostBase: number;
  openingAdjustedCostBaseToday: number;
  contributions: number;
  contributionsToday: number;
  interestDistributions: number;
  interestDistributionsToday: number;
  eligibleCanadianDividends: number;
  eligibleCanadianDividendsToday: number;
  foreignIncomeDistributions: number;
  foreignIncomeDistributionsToday: number;
  capitalGainDistributions: number;
  capitalGainDistributionsToday: number;
  totalDistributions: number;
  totalDistributionsToday: number;
  unrealizedChange: number;
  unrealizedChangeToday: number;
  dispositionProceeds: number;
  dispositionProceedsToday: number;
  adjustedCostBaseDisposed: number;
  adjustedCostBaseDisposedToday: number;
  realizedCapitalGains: number;
  realizedCapitalGainsToday: number;
  realizedCapitalLosses: number;
  realizedCapitalLossesToday: number;
  closingMarketValue: number;
  closingMarketValueToday: number;
  closingAdjustedCostBase: number;
  closingAdjustedCostBaseToday: number;
  closingUnrealizedGainOrLoss: number;
  closingUnrealizedGainOrLossToday: number;
  reconciled: boolean;
};

export type NonRegisteredAnnualAggregate = Omit<
  NonRegisteredAnnualAccountResult,
  "accountId"
> & {
  accounts: NonRegisteredAnnualAccountResult[];
  unusedCurrentYearCapitalLoss: number;
};

export type NonRegisteredTaxationSummary = {
  mode: NonRegisteredTaxationAssumptions["mode"];
  source: NonRegisteredTaxationAssumptions["source"];
  provisional: boolean;
  supportedAdjustedCostBaseModel: "pooled_account_portfolio" | "not_modelled";
  capitalGainsInclusionRate: 0.5 | null;
  eligibleDividendGrossUp: 1.38 | null;
  federalEligibleDividendCreditRate: 0.150198 | null;
  ontarioEligibleDividendCreditRate: 0.1 | null;
  references: {
    referenceYear: 2026;
    retrievedDate: "2026-07-31";
    effectiveDate: "2026-01-01";
    sourceKind: "published";
    forecastStatus: "fixed_2026_percentages";
    sourceUrls: string[];
  } | null;
  accounts: Array<{
    accountId: string;
    openingAdjustedCostBase: number | null;
    annualDistributionYields: NonRegisteredDistributionYields | null;
  }>;
  annual: NonRegisteredAnnualAggregate[];
  limitations: string[];
};

export type TaxCoverageStatus =
  | "flat_tax_compatibility"
  | "canadian_annual_rrif_compatibility"
  | "canadian_annual_rrif_statutory_non_registered_compatibility"
  | "complete_supported_deterministic_model";

export type RrifLifecycleState = "rrsp" | "rrif";

export type RrifMinimumStatus =
  | "compatibility_mode"
  | "not_yet_converted"
  | "establishment_year_no_minimum"
  | "minimum_active"
  | "satisfied_by_ordinary_withdrawals"
  | "satisfied_by_december_true_up"
  | "account_exhausted"
  | "partial_year_unsettled"
  | "stopped_incomplete";

export type RrifAnnualAccountResult = {
  calendarYear: number;
  accountId: string;
  lifecycleState: RrifLifecycleState;
  establishmentYear: number | null;
  periodStatus: "complete_calendar_year" | "partial_period" | "stopped_incomplete";
  openingFairMarketValue: number | null;
  openingFairMarketValueToday: number | null;
  ownerAgeAtBeginningOfYear: number | null;
  prescribedFactor: number | null;
  prescribedFactorClass:
    | "under_71_formula"
    | "all_other_rrifs_table"
    | "age_95_plus"
    | null;
  rawMinimum: number;
  payableMinimum: number;
  settlementDifference: number;
  ordinaryWithdrawals: number;
  ordinaryWithdrawalsToday: number;
  forcedDecemberWithdrawal: number;
  forcedDecemberWithdrawalToday: number;
  actualWithdrawals: number;
  actualWithdrawalsToday: number;
  remainingMinimum: number;
  remainingMinimumToday: number;
  status: RrifMinimumStatus;
};

export type RrifAnnualAggregate = {
  calendarYear: number;
  periodStatus: "complete_calendar_year" | "partial_period" | "stopped_incomplete";
  openingFairMarketValue: number;
  openingFairMarketValueToday: number;
  factorAge: number | null;
  prescribedFactor: number | null;
  minimumRequired: number;
  minimumRequiredToday: number;
  ordinaryWithdrawals: number;
  ordinaryWithdrawalsToday: number;
  forcedDecemberWithdrawal: number;
  forcedDecemberWithdrawalToday: number;
  actualWithdrawals: number;
  actualWithdrawalsToday: number;
  remainingMinimum: number;
  remainingMinimumToday: number;
  satisfied: boolean | null;
  accountExhaustion: boolean;
  accounts: RrifAnnualAccountResult[];
};

export type RrifAccountLifecycleResult = {
  accountId: string;
  lifecycleState: RrifLifecycleState;
  conversionDate: string | null;
  establishmentYear: number | null;
  conversionSource: "configured_age_boundary" | "compatibility_milestone_only";
};

export type RrifCalculationSummary = {
  mode: RrifMinimumWithdrawalsAssumptions["mode"];
  source: RrifMinimumWithdrawalsAssumptions["source"];
  conversionAge: number;
  ownerAgeBasis: "owner_age_at_beginning_of_year" | "not_applicable";
  settlementTiming: "december_true_up" | "not_applicable";
  supportedRrifClass: "all_other_rrifs" | "not_applicable";
  provisional: boolean;
  limitations: string[];
  references: {
    retrievedDate: string;
    maturityUrl: string;
    maturedRrspTransferUrl: string;
    minimumUrl: string;
    factorsUrl: string;
    receivingIncomeUrl: string;
    circularUrl: string;
    pensionIncomeCreditUrl: string;
    effectiveDates: {
      rrspMaturity: string;
      maturedRrspTransfer: string;
      minimumAmount: string;
      prescribedFactors: string;
      receivingIncome: string;
      circular: string;
      pensionIncomeAmount: string;
    };
  };
  accounts: RrifAccountLifecycleResult[];
  annual: RrifAnnualAggregate[];
};

export type AnnualTaxResult =
  | {
      mode: "flat_compatibility";
      source: "explicit_configuration" | "compatibility_default";
      taxYear: number;
      periodStatus: "complete_tax_year" | "partial_tax_year" | "stopped_incomplete";
      projectionFundedTax: number;
      oasRecoveryTax: number;
      effectiveTaxRate: number;
      limitations: ["flat_rate_compatibility_not_a_tax_return"];
    }
  | {
      mode: "canadian_annual";
      province: "ON";
      taxYear: number;
      periodStatus: "complete_tax_year" | "partial_tax_year" | "stopped_incomplete";
      openingIncome: CanadianTaxIncomeLedger;
      projectionIncome: CanadianTaxIncomeLedger;
      totalIncome: CanadianTaxIncomeLedger;
      embeddedIncome: CanadianTaxIncomeLedger;
      fullAnnualTax: AnnualCanadianTaxResult;
      embeddedAnnualTax: AnnualCanadianTaxResult;
      projectionFundedTax: number;
      recognizedProjectionFundedTax: number;
      reconciliation: {
        fullMinusEmbeddedDifference: number;
        recognizedCashDifference: number;
      };
      reconciled: boolean;
      provisional: boolean;
      limitations: string[];
    };

export type TaxCalculationSummary = {
  mode: TaxAssumptions["mode"];
  province: "ON" | null;
  referenceYear: 2026 | null;
  forecastIndexingRate: number | null;
  provisional: boolean;
  coverageStatus: TaxCoverageStatus;
  fullTaxReturnFidelity: false;
  annual: AnnualTaxResult[];
  limitations: string[];
};

export type ProjectionSummary = {
  retirementYear: number;
  retirementDate: string;
  financialAssetsAtRetirementToday: number;
  nonFinancialAssetsAtRetirementToday: number;
  liabilitiesAtRetirementToday: number;
  homeEquityAtRetirementToday: number;
  totalNetWorthAtRetirementToday: number;
  retirementGoalToday: number;
  goalGapToday: number;
  financialAssetsDepletionAge: number | null;
  endingFinancialAssetsToday: number | null;
  endingNetWorthToday: number | null;
  mortgagePayoffDate: string | null;
  mortgagePayoffAge: number | null;
};

type ProjectionCompletionEvidence = {
  plannedTerminalAge: number;
  completedThroughDate: string;
  completedThroughAge: number;
  lastCompletedFinancialAssetsToday: number;
  lastCompletedNetWorthToday: number;
};

export type ProjectionCompletion = ProjectionCompletionEvidence &
  (
    | {
        status: "complete";
        stoppedBeforeMonth: null;
        reason: null;
      }
    | {
        status: "stopped_unfunded_liability";
        stoppedBeforeMonth: string;
        reason: string;
      }
  );

export type RetirementRequirementComposition = {
  accountId: string;
  accountType: AccountType;
  projectedBalanceToday: number;
  weight: number;
  requiredBalanceToday: number | null;
};

export type RetirementRequirementBindingConstraint =
  | "self_funding"
  | "terminal_balance"
  | "retirement_cash_flow"
  | "liability_overlap"
  | "unavailable_composition"
  | "infeasible";

export type RetirementRequirementResult = {
  status: "available" | "unavailable" | "infeasible";
  projectedFinancialAssetsToday: number;
  requiredFinancialAssetsToday: number | null;
  fundingMarginToday: number | null;
  terminalAge: number;
  minimumEndingFinancialAssetsToday: number;
  minimumEndingBalanceBaselineSource: RetirementRequirementBaselineSource;
  minimumEndingBalanceActiveValueSource: RetirementRequirementActiveValueSource;
  ownerGoalToday: number;
  ownerGoalDifferenceToday: number;
  compositionMode: "projected_retirement_account_weights";
  composition: RetirementRequirementComposition[];
  taxModel:
    | "flat_retirement_tax_compatibility"
    | "canadian_annual_federal_ontario_forecast";
  provisionalTax: boolean;
  bindingConstraint: RetirementRequirementBindingConstraint;
  solver: {
    zeroCandidatePassed: boolean;
    highestFailingCandidateCents: number | null;
    acceptedCandidateCents: number | null;
    acceptedCandidatePassed: boolean;
    oneCentBelowFailed: boolean | null;
    upperBoundEvaluations: number;
    binarySearchIterations: number;
  };
  reason: string | null;
};

export type ProjectionObservation = {
  code: string;
  message: string;
  calendarYear?: number;
  age?: number;
};

export type RetirementSnapshot = {
  calendarDate: string;
  age: number;
  flowPeriod: {
    kind: "final_working_month" | "projection_start";
    calendarMonth: string;
  };
  nominal: ProjectionView;
  real: ProjectionView;
};

export type FinancialAssetsBridge = {
  startingFinancialAssets: number;
  employmentNetCash: number;
  publicBenefitsAndPension: number;
  otherInflows: number;
  incomeWithheldContributions: number;
  investmentReturns: number;
  essentialSpending: number;
  discretionarySpending: number;
  liabilityCashPayments: number;
  oneTimeOutflows: number;
  taxes: number;
  endingFinancialAssets: number;
};

export type NetWorthBridge = {
  startingFinancialAssets: number;
  startingNonFinancialAssets: number;
  startingLiabilities: number;
  externalNetCashInflows: number;
  incomeWithheldContributions: number;
  investmentReturns: number;
  nonFinancialAssetAppreciation: number;
  nonDebtEssentialSpending: number;
  discretionarySpending: number;
  liabilityInterest: number;
  liabilityPrincipalPayments: number;
  liabilityPrincipalReduction: number;
  taxes: number;
  oneTimeConsumptionOutflows: number;
  endingNetWorth: number;
};

export type GovernmentBenefitCalculationSummary = {
  cpp: {
    baseMonthlyAmountAt65Today: number;
    claimAge: number;
    claimFactor: number;
    monthlyAmountAtClaimToday: number;
    annualAmountAtClaimToday: number;
  };
  oas: {
    fullBaseMonthlyAmountAt65Today: number;
    eligibilityMode: OasEligibilityInput["mode"];
    qualifyingResidenceYearsAfter18: number | null;
    eligibilityFraction: number;
    claimAge: number;
    claimFactor: number;
    monthlyAmountAtClaimToday: number;
    annualAmountAtClaimToday: number;
    age75IncreaseRate: number;
    monthlyAmountAfterAge75IncreaseToday: number;
  };
};

export type SurplusAllocationTotals = {
  generated: number;
  reserveRefill: number;
  retainedAsCash: number;
  redirected: number;
  accountAllocations: Record<string, number>;
};

export type SurplusAllocationCalculationSummary = {
  policy: {
    reserveAccountIds: string[];
    reserveRefillAccountId: string;
    targetCashReserveToday: number;
    reserveIndexingRate: number;
    excessMode:
      | "retain_as_cash"
      | "allocate_to_account"
      | "allocate_through_contribution_waterfall";
    destinationAccountId: string | null;
  };
  throughRetirement: {
    nominal: SurplusAllocationTotals;
    real: SurplusAllocationTotals;
  };
  reserveTargetAtRetirement: {
    nominal: number;
    real: number;
  };
  reserveAccountsBalanceAtRetirement: {
    nominal: number;
    real: number;
  };
  destinationAccountBalanceAtRetirement: {
    nominal: number;
    real: number;
  } | null;
};

export type RegisteredAccountRoomCalculationSummary = {
  modelled: boolean;
  denomination: "nominal_regulatory_dollars";
  policy: {
    tfsaStartingRoomSource: StartingRoomSource | null;
    rrspStartingRoomSource: StartingRoomSource | null;
    tfsaCarryForwardUnusedRoom: boolean | null;
    rrspCarryForwardUnusedRoom: boolean | null;
    waterfallMode: ContributionWaterfallInput["mode"];
    routes: ContributionWaterfallRoute[];
    surplusDestinationAccountIds: string[];
  };
  references: {
    tfsaAnnualLimit: {
      calendarYear: 2026;
      amount: 7000;
      effectiveDate: "2026-01-01";
      sourceKind: "published_reference";
      referenceUrl: string;
    };
    rrspAnnualCaps: Array<{
      calendarYear: number;
      amount: number;
      effectiveDate: string;
      sourceKind: "published_reference";
      referenceUrl: string;
    }>;
    rrspEarnedIncomeRate: 0.18;
    rrspFormulaReferenceUrl: string;
    tfsaWithdrawalReferenceUrl: string;
  };
  annual: Array<{
    calendarYear: number;
    nominal: RegisteredAccountRoomBreakdown;
    real: RegisteredAccountRoomBreakdown;
  }>;
};

export type SavingsPolicyTotals = SavingsPolicyBreakdown & {
  accountSweepAllocations: Record<string, number>;
};

export type SavingsPolicyCalculationSummary = {
  mode: SavingsPolicyInput["mode"];
  policy:
    | {
        mode: "advanced";
      }
    | {
        mode: "simple";
        reserveAccountIds: string[];
        reserveRefillAccountId: string;
        operatingCashAccountId: string;
        personalTfsaAccountId: string;
        personalRrspAccountId: string;
        workplaceRrspAccountId: string | null;
        taxableAccountId: string;
        taxableAccountOrigin: FinancialAccountOrigin;
        operatingCashTarget: {
          targetToday: number;
          indexingRate: number;
        } | null;
        operatingCashIsReserveMember: boolean;
        personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"];
        workplaceRoomPriority: "first";
        workplaceOverflow: "unallocated";
        reserveAfterTarget: "personal_investing";
        unplannedCash:
          | "retain_in_operating_cash"
          | "sweep_above_targets";
      };
  throughRetirement: {
    nominal: SavingsPolicyTotals;
    real: SavingsPolicyTotals;
  };
};

export type ProjectionResult = {
  drawdownComparison?: {
    baseline: { terminalAssetsToday: number | null; terminalLiquidationAssetsToday: number | null; lifetimeTaxesToday: number; lifetimeOasRecoveryToday: number; shortfallToday: number; terminalFloorMet: boolean };
    planned: { terminalAssetsToday: number | null; terminalLiquidationAssetsToday: number | null; lifetimeTaxesToday: number; lifetimeOasRecoveryToday: number; shortfallToday: number; terminalFloorMet: boolean };
    description: string;
  };
  scheduledExpensePayments?: ScheduledExpensePayment[];
  schemaVersion: "13.0";
  inputs: ProjectionInputs;
  summary: ProjectionSummary;
  projectionCompletion: ProjectionCompletion;
  retirementRequirement: RetirementRequirementResult;
  retirementSnapshot: RetirementSnapshot;
  financialAssetsBridge: {
    nominal: FinancialAssetsBridge;
    real: FinancialAssetsBridge;
  };
  netWorthBridge: {
    nominal: NetWorthBridge;
    real: NetWorthBridge;
  };
  liabilityPayoffDates: Record<string, string | null>;
  governmentBenefits: GovernmentBenefitCalculationSummary;
  surplusAllocation: SurplusAllocationCalculationSummary;
  registeredAccountRoom: RegisteredAccountRoomCalculationSummary;
  savingsPolicy: SavingsPolicyCalculationSummary;
  taxation: TaxCalculationSummary;
  rrif: RrifCalculationSummary;
  nonRegisteredTaxation: NonRegisteredTaxationSummary;
  annual: AnnualProjection[];
  observations: ProjectionObservation[];
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function assertNonNegative(name: string, value: number): void {
  if (!isFiniteNumber(value) || value < 0) throw new Error(`${name} must be non-negative`);
}

function assertRate(name: string, value: number, min = -0.99, max = 1): void {
  if (!isFiniteNumber(value) || value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max}`);
  }
}

export const PROJECTION_AGE_TOLERANCE = 1e-6;

export function projectionMonthOffset(
  age: number,
  referenceAge: number,
): number | null {
  if (!isFiniteNumber(age) || !isFiniteNumber(referenceAge)) return null;
  const months = (age - referenceAge) * 12;
  const roundedMonths = Math.round(months);
  return Math.abs(months - roundedMonths) <= PROJECTION_AGE_TOLERANCE
    ? roundedMonths
    : null;
}

function assertNonEmptyString(name: string, value: unknown): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${name} must be a non-empty string`);
  }
}

function assertMonthAligned(name: string, age: number, currentAge: number): void {
  if (!isFiniteNumber(age)) throw new Error(`${name} must be a finite age`);
  if (projectionMonthOffset(age, currentAge) === null) {
    throw new Error(`${name} must align to a projection month`);
  }
}

function sameAge(left: number, right: number): boolean {
  return Math.abs(left - right) <= PROJECTION_AGE_TOLERANCE;
}

function isIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function validateProjectionInputs(value: unknown): ProjectionInputs {
  if (!value || typeof value !== "object") {
    throw new Error("Projection inputs must be an object");
  }

  const input = value as ProjectionInputs;
  parseRetirementDrawdown(input.retirementDrawdown);
  if (input.retirementDrawdown?.strategy === "planned_registered_bridge" &&
      (input.tax?.mode !== "canadian_annual" || input.rrifMinimumWithdrawals?.mode !== "statutory" || input.nonRegisteredTaxation?.mode !== "simplified_canadian")) {
    throw new Error("Planned registered bridge requires Canadian annual tax, statutory RRIF and simplified Canadian non-registered taxation");
  }
  if (!isIsoCalendarDate(input.startDate)) {
    throw new Error("startDate must be a valid ISO calendar date");
  }
  if (!input.person || typeof input.person !== "object") {
    throw new Error("A person projection input is required");
  }
  if (
    !Array.isArray(input.accounts) ||
    input.accounts.length === 0 ||
    !Array.isArray(input.nonFinancialAssets) ||
    !Array.isArray(input.liabilities) ||
    !Array.isArray(input.events)
  ) {
    throw new Error(
      "Financial accounts, nonFinancialAssets, liabilities, and events must be resolved arrays",
    );
  }
  if (!isFiniteNumber(input.person.currentAge) || input.person.currentAge < 18 || input.person.currentAge > 100) {
    throw new Error("currentAge must be between 18 and 100");
  }
  if (!isFiniteNumber(input.endAge) || input.endAge <= input.person.currentAge || input.endAge > 120) {
    throw new Error("endAge must exceed currentAge and be no greater than 120");
  }
  if (input.person.retirementAge < input.person.currentAge || input.person.retirementAge > input.endAge) {
    throw new Error("retirementAge must be at or after currentAge and no later than endAge");
  }
  assertMonthAligned("retirementAge", input.person.retirementAge, input.person.currentAge);
  assertMonthAligned("endAge", input.endAge, input.person.currentAge);
  assertMonthAligned("CPP start age", input.person.cpp.startAge, input.person.currentAge);
  if (input.person.cpp.startAge < 60 || input.person.cpp.startAge > 70) {
    throw new Error("CPP start age must be between 60 and 70");
  }
  assertMonthAligned("OAS start age", input.person.oas.startAge, input.person.currentAge);
  if (input.person.oas.startAge < 65 || input.person.oas.startAge > 70) {
    throw new Error("OAS start age must be between 65 and 70");
  }

  assertRate("annualInflation", input.annualInflation, -0.2, 0.5);
  if (!input.tax || typeof input.tax !== "object") {
    throw new Error("A resolved tax input is required");
  }
  if (input.tax.mode === "flat_compatibility") {
    assertRate("effectiveTaxRate", input.tax.effectiveTaxRate, 0, 0.8);
    assertRate("oasRecoveryRate", input.tax.oasRecoveryRate, 0, 1);
    assertNonNegative(
      "oasRecoveryThresholdToday",
      input.tax.oasRecoveryThresholdToday,
    );
  } else if (input.tax.mode === "canadian_annual") {
    if (input.tax.province !== "ON") {
      throw new Error("Canadian annual tax currently supports Ontario (ON) only");
    }
    if (input.tax.referenceYear !== 2026) {
      throw new Error("Canadian annual tax referenceYear must be 2026");
    }
    assertRate("tax.futureIndexingRate", input.tax.futureIndexingRate, -0.2, 0.5);
    const opening = input.tax.openingTaxYearBeforeProjectionMonth;
    if (!opening || !Number.isInteger(opening.calendarYear)) {
      throw new Error("Canadian annual tax requires resolved opening tax-year context");
    }
    if (!Number.isInteger(opening.throughMonth) || opening.throughMonth < 0 || opening.throughMonth > 11) {
      throw new Error("opening tax-year throughMonth must be between 0 and 11");
    }
    const projectionStartYear = Number(input.startDate.slice(0, 4));
    const projectionStartMonth = Number(input.startDate.slice(5, 7));
    if (
      opening.calendarYear !== projectionStartYear ||
      opening.throughMonth !== projectionStartMonth - 1
    ) {
      throw new Error(
        "Canadian annual tax opening context must cover the starting tax year through the month before projection start",
      );
    }
    for (const [source, amount] of Object.entries(opening.income)) {
      assertNonNegative(`opening tax income ${source}`, amount);
    }
  } else {
    throw new Error("tax.mode must be flat_compatibility or canadian_annual");
  }
  if (typeof input.person.pensionIncomeCreditEligible !== "boolean") {
    throw new Error("pensionIncomeCreditEligible must be true or false");
  }
  assertMonthAligned(
    "RRIF conversion age",
    input.person.rrifConversionAge,
    0,
  );
  if (
    input.person.rrifConversionAge < 18 ||
    input.person.rrifConversionAge > 100
  ) {
    throw new Error("RRIF conversion age must be between 18 and 100");
  }
  if (!input.rrifMinimumWithdrawals || typeof input.rrifMinimumWithdrawals !== "object") {
    throw new Error("rrifMinimumWithdrawals must be resolved");
  }
  if (input.rrifMinimumWithdrawals.mode === "statutory") {
    if (
      input.rrifMinimumWithdrawals.source !== "explicit_configuration" ||
      input.rrifMinimumWithdrawals.ageBasis !== "owner_age" ||
      input.rrifMinimumWithdrawals.settlementTiming !== "december_true_up" ||
      input.rrifMinimumWithdrawals.supportedRrifClass !== "all_other_rrifs"
    ) {
      throw new Error("Statutory RRIF minimum inputs must use owner_age, december_true_up, and all_other_rrifs");
    }
    if (input.person.rrifConversionAge > 71 + PROJECTION_AGE_TOLERANCE) {
      throw new Error("Statutory RRIF conversion age must be no greater than 71");
    }
  } else if (
    input.rrifMinimumWithdrawals.mode !== "not_modelled_compatibility" ||
    !["explicit_configuration", "compatibility_default"].includes(
      input.rrifMinimumWithdrawals.source,
    )
  ) {
    throw new Error("RRIF minimum mode must be statutory or not_modelled_compatibility");
  }
  if (!input.nonRegisteredTaxation || typeof input.nonRegisteredTaxation !== "object") {
    throw new Error("nonRegisteredTaxation must be resolved");
  }
  if (input.nonRegisteredTaxation.mode === "simplified_canadian") {
    if (input.tax.mode !== "canadian_annual") {
      throw new Error("Simplified non-registered taxation requires Canadian annual tax");
    }
    for (const source of [
      "interest",
      "eligibleCanadianDividends",
      "foreignIncome",
      "capitalGains",
      "capitalLosses",
    ] as const) {
      if (input.tax.openingTaxYearBeforeProjectionMonth.income[source] === undefined) {
        throw new Error(
          `Simplified non-registered taxation requires explicit opening ${source}, including zero`,
        );
      }
    }
    const treatments = new Map<string, typeof input.nonRegisteredTaxation.accounts[number]>();
    for (const treatment of input.nonRegisteredTaxation.accounts) {
      if (treatments.has(treatment.accountId)) {
        throw new Error(`Duplicate non-registered tax treatment for ${treatment.accountId}`);
      }
      treatments.set(treatment.accountId, treatment);
      const account = input.accounts.find((candidate) => candidate.id === treatment.accountId);
      if (!account || account.type !== "non_registered") {
        throw new Error(`Non-registered tax treatment ${treatment.accountId} must match an included non_registered account`);
      }
      assertNonNegative(
        `opening adjusted cost base for ${treatment.accountId}`,
        treatment.openingAdjustedCostBase.amount,
      );
      if (
        account.openingBalance === 0 &&
        treatment.openingAdjustedCostBase.amount > 0
      ) {
        throw new Error(
          `Positive opening adjusted cost base for zero-balance account ${treatment.accountId} is unsupported`,
        );
      }
      if (treatment.openingAdjustedCostBase.effectiveDate !== input.startDate) {
        throw new Error(`Opening adjusted cost base date for ${treatment.accountId} must match projection start`);
      }
      let combined = 0;
      for (const [source, rate] of Object.entries(treatment.annualDistributionYields)) {
        assertRate(`${source} distribution yield for ${treatment.accountId}`, rate, 0, 1);
        combined += rate;
      }
      if (combined > 1 + Number.EPSILON) {
        throw new Error(`Combined distribution yield for ${treatment.accountId} must not exceed 1`);
      }
    }
    const taxableAccounts = input.accounts.filter((account) => account.type === "non_registered");
    if (taxableAccounts.length !== treatments.size || taxableAccounts.some((account) => !treatments.has(account.id))) {
      throw new Error("Every non_registered account requires exactly one simplified tax treatment");
    }
  } else if (
    input.nonRegisteredTaxation.mode !== "not_modelled_compatibility" ||
    !["explicit_configuration", "compatibility_default"].includes(input.nonRegisteredTaxation.source)
  ) {
    throw new Error("Non-registered taxation mode must be simplified_canadian or compatibility");
  }
  assertRate("pensionIndexingRate", input.person.pensionIndexingRate, -0.2, 0.5);
  assertRate("CPP indexingRate", input.person.cpp.indexingRate, -0.2, 0.5);
  assertRate("OAS indexingRate", input.person.oas.indexingRate, -0.2, 0.5);
  assertNonNegative("monthlyEssentialSpendingToday", input.monthlyEssentialSpendingToday);
  assertNonNegative("monthlyDiscretionarySpendingToday", input.monthlyDiscretionarySpendingToday);
  if (!Array.isArray(input.spendingPhases) || input.spendingPhases.length === 0) {
    throw new Error("At least one resolved spending phase is required");
  }
  const spendingIds = new Set<string>();
  for (const [index, phase] of input.spendingPhases.entries()) {
    const field = `spendingPhases[${index}]`;
    assertNonEmptyString(`${field}.id`, phase.id);
    assertNonEmptyString(`${field}.label`, phase.label);
    if (spendingIds.has(phase.id)) {
      throw new Error(`Spending phase ids must be unique: ${phase.id}`);
    }
    spendingIds.add(phase.id);
    for (const key of ["monthlyEssentialExceptionToday", "monthlyDiscretionaryExceptionToday"] as const) {
      if (phase[key] !== undefined) assertNonNegative(`${field}.${key}`, phase[key]);
    }
    assertNonNegative(`${field}.essentialMultiplier`, phase.essentialMultiplier);
    assertNonNegative(
      `${field}.discretionaryMultiplier`,
      phase.discretionaryMultiplier,
    );
    if (
      phase.source !== "explicit_configuration" &&
      phase.source !== "compatibility_default"
    ) {
      throw new Error(`${field}.source must identify configuration or compatibility normalization`);
    }
    assertMonthAligned(`${field}.startAge`, phase.startAge, input.person.currentAge);
    assertMonthAligned(`${field}.endAge`, phase.endAge, input.person.currentAge);
    if (
      phase.source !== "compatibility_default" &&
      phase.startAge < input.person.currentAge - PROJECTION_AGE_TOLERANCE
    ) {
      throw new Error(`${field}.startAge must not be before currentAge`);
    }
    if (phase.endAge <= phase.startAge + PROJECTION_AGE_TOLERANCE) {
      throw new Error(`${field}.endAge must be greater than startAge`);
    }
    const previous = input.spendingPhases[index - 1];
    if (previous) {
      if (phase.startAge < previous.endAge - PROJECTION_AGE_TOLERANCE) {
        throw new Error(`Spending phases overlap between ${previous.id} and ${phase.id}`);
      }
      if (phase.startAge > previous.endAge + PROJECTION_AGE_TOLERANCE) {
        throw new Error(`Spending phases have a gap between ${previous.id} and ${phase.id}`);
      }
    }
  }
  const compatibilityDefault =
    input.spendingPhases.length === 1 &&
    input.spendingPhases[0]!.source === "compatibility_default";
  if (
    compatibilityDefault
      ? input.spendingPhases[0]!.startAge >
        input.person.currentAge + PROJECTION_AGE_TOLERANCE
      : !sameAge(
          input.spendingPhases[0]!.startAge,
          input.person.currentAge,
        )
  ) {
    throw new Error("The first spending phase must begin at currentAge");
  }
  if (
    input.spendingPhases.at(-1)!.endAge <
    input.endAge - PROJECTION_AGE_TOLERANCE
  ) {
    throw new Error("The final spending phase must cover endAge");
  }
  assertNonNegative("retirementGoalToday", input.retirementGoalToday);
  if (!input.retirementRequirement || typeof input.retirementRequirement !== "object") {
    throw new Error("retirementRequirement must be resolved");
  }
  assertNonNegative(
    "retirementRequirement.minimumEndingFinancialAssetsToday",
    input.retirementRequirement.minimumEndingFinancialAssetsToday,
  );
  if (
    input.retirementRequirement.baselineSource !== "explicit_configuration" &&
    input.retirementRequirement.baselineSource !== "compatibility_default"
  ) {
    throw new Error(
      "retirementRequirement.baselineSource must identify configuration or compatibility normalization",
    );
  }
  if (
    input.retirementRequirement.activeValueSource !== "scenario_override" &&
    input.retirementRequirement.activeValueSource !==
      input.retirementRequirement.baselineSource
  ) {
    throw new Error(
      "retirementRequirement.activeValueSource must identify the baseline source or a scenario override",
    );
  }
  assertNonNegative("annualPensionToday", input.person.annualPensionToday);
  assertNonNegative("CPP monthlyAmountAt65Today", input.person.cpp.monthlyAmountAt65Today);
  assertNonNegative(
    "OAS fullMonthlyAmountAt65Today",
    input.person.oas.fullMonthlyAmountAt65Today,
  );
  assertRate("OAS age75IncreaseRate", input.person.oas.age75IncreaseRate, 0, 1);
  if (Math.abs(input.person.oas.age75IncreaseRate - 0.1) > PROJECTION_AGE_TOLERANCE) {
    throw new Error("OAS age75IncreaseRate must use the statutory 10% increase");
  }
  const eligibility = input.person.oas.eligibility;
  if (!eligibility || !["full", "partial", "none"].includes(eligibility.mode)) {
    throw new Error("OAS eligibility mode must be full, partial, or none");
  }
  assertRate("OAS eligibility fraction", eligibility.fraction, 0, 1);
  if (eligibility.mode === "full") {
    if (eligibility.qualifyingResidenceYearsAfter18 !== null || eligibility.fraction !== 1) {
      throw new Error("Full OAS eligibility must have no qualifying years and a fraction of 1");
    }
  } else if (eligibility.mode === "none") {
    if (eligibility.qualifyingResidenceYearsAfter18 !== null || eligibility.fraction !== 0) {
      throw new Error("No OAS eligibility must have no qualifying years and a fraction of 0");
    }
  } else {
    const years = eligibility.qualifyingResidenceYearsAfter18;
    if (
      years === null ||
      !Number.isInteger(years) ||
      years < 1 ||
      years > 39 ||
      Math.abs(eligibility.fraction - years / 40) > PROJECTION_AGE_TOLERANCE
    ) {
      throw new Error(
        "Partial OAS eligibility must use 1 through 39 qualifying years and years / 40",
      );
    }
  }

  const personRecord = input.person as unknown as Record<string, unknown>;
  if (
    "annualEmploymentNetCashToday" in personRecord ||
    "annualIncomeGrowth" in personRecord
  ) {
    throw new Error(
      "Projection inputs must use employmentIncomePhases instead of scalar employment income fields",
    );
  }
  if (
    !Array.isArray(input.person.employmentIncomePhases) ||
    (input.person.employmentIncomePhases.length === 0 && input.person.retirementAge > input.person.currentAge)
  ) {
    throw new Error("At least one resolved employment income phase is required");
  }
  const employmentIds = new Set<string>();
  for (const [index, phase] of input.person.employmentIncomePhases.entries()) {
    const field = `employmentIncomePhases[${index}]`;
    if (phase.phaseLocalIndexing !== undefined && typeof phase.phaseLocalIndexing !== "boolean") throw new Error(`${field}.phaseLocalIndexing must be boolean`);
    assertNonEmptyString(`${field}.id`, phase.id);
    assertNonEmptyString(`${field}.label`, phase.label);
    if (employmentIds.has(phase.id)) {
      throw new Error(`Employment income phase ids must be unique: ${phase.id}`);
    }
    employmentIds.add(phase.id);
    if ((phase as unknown as Record<string, unknown>).annualNetCashToday === "live_baseline") {
      throw new Error(`${field}.annualNetCashToday must be resolved before projection`);
    }
    assertNonNegative(`${field}.annualNetCashToday`, phase.annualNetCashToday);
    if (input.tax.mode === "canadian_annual") {
      if (phase.annualTaxableEmploymentIncomeToday === undefined) {
        throw new Error(
          `${field}.annualTaxableEmploymentIncomeToday is required in Canadian annual tax mode`,
        );
      }
      assertNonNegative(
        `${field}.annualTaxableEmploymentIncomeToday`,
        phase.annualTaxableEmploymentIncomeToday,
      );
    } else if (phase.annualTaxableEmploymentIncomeToday !== undefined) {
      assertNonNegative(
        `${field}.annualTaxableEmploymentIncomeToday`,
        phase.annualTaxableEmploymentIncomeToday,
      );
    }
    assertRate(`${field}.annualGrowth`, phase.annualGrowth, -0.2, 0.5);
    if (phase.rrspRoomGeneration) {
      assertNonNegative(
        `${field}.rrspRoomGeneration.annualEligibleEarnedIncomeToday`,
        phase.rrspRoomGeneration.annualEligibleEarnedIncomeToday,
      );
      assertNonNegative(
        `${field}.rrspRoomGeneration.annualPensionAdjustmentToday`,
        phase.rrspRoomGeneration.annualPensionAdjustmentToday,
      );
      assertNonNegative(
        `${field}.rrspRoomGeneration.annualOtherRoomReductionToday`,
        phase.rrspRoomGeneration.annualOtherRoomReductionToday,
      );
      assertRate(
        `${field}.rrspRoomGeneration.annualGrowth`,
        phase.rrspRoomGeneration.annualGrowth,
        -0.2,
        0.5,
      );
    }
    assertMonthAligned(`${field}.startAge`, phase.startAge, input.person.currentAge);
    assertMonthAligned(`${field}.endAge`, phase.endAge, input.person.currentAge);
    if (
      phase.startAge < input.person.currentAge - PROJECTION_AGE_TOLERANCE ||
      phase.endAge > input.person.retirementAge + PROJECTION_AGE_TOLERANCE
    ) {
      throw new Error(`${field} must stay within currentAge and retirementAge`);
    }
    if (phase.endAge <= phase.startAge + PROJECTION_AGE_TOLERANCE) {
      throw new Error(`${field}.endAge must be greater than startAge`);
    }
    const previous = input.person.employmentIncomePhases[index - 1];
    if (previous) {
      if (phase.startAge < previous.endAge - PROJECTION_AGE_TOLERANCE) {
        throw new Error(
          `Employment income phases overlap between ${previous.id} and ${phase.id}`,
        );
      }
      if (phase.startAge > previous.endAge + PROJECTION_AGE_TOLERANCE) {
        throw new Error(
          `Employment income phases have a gap between ${previous.id} and ${phase.id}`,
        );
      }
    }
  }
  if (
    input.person.employmentIncomePhases.length > 0 && !sameAge(
      input.person.employmentIncomePhases[0]!.startAge,
      input.person.currentAge,
    )
  ) {
    throw new Error("The first employment income phase must begin at currentAge");
  }
  if (
    input.person.employmentIncomePhases.length > 0 && !sameAge(
      input.person.employmentIncomePhases.at(-1)!.endAge,
      input.person.retirementAge,
    )
  ) {
    throw new Error("The final employment income phase must end at retirementAge");
  }

  const accountIds = new Set<string>();
  const accountsById = new Map<string, FinancialAccountInput>();
  let hasCashAccount = false;
  for (const account of input.accounts) {
    if (!account.id || accountIds.has(account.id)) {
      throw new Error("Financial account ids must be unique and non-empty");
    }
    accountIds.add(account.id);
    accountsById.set(account.id, account);
    assertNonEmptyString(`label for ${account.id}`, account.label);
    if (
      account.origin !== "lunchmoney" &&
      account.origin !== "projection_configuration"
    ) {
      throw new Error(`Unsupported account origin for ${account.id}`);
    }
    if (account.origin === "projection_configuration") {
      if (!account.id.startsWith("projection:")) {
        throw new Error(
          `Projection-configured account ${account.id} must use an id beginning with projection:`,
        );
      }
      if (account.openingBalance !== 0) {
        throw new Error(
          `Projection-configured account ${account.id} must have a fixed zero opening balance`,
        );
      }
    }
    if (!accountTypes.includes(account.type)) {
      throw new Error(`Unsupported account type ${account.type}`);
    }
    if (account.type === "cash") hasCashAccount = true;
    assertNonNegative(`openingBalance for ${account.id}`, account.openingBalance);
    const accountRecord = account as unknown as Record<string, unknown>;
    if (
      "monthlyContributionToday" in accountRecord ||
      "contributionFunding" in accountRecord ||
      "contributionIndexingRate" in accountRecord
    ) {
      throw new Error(
        `Projection account ${account.id} must use contributionPhases instead of scalar contribution fields`,
      );
    }
    if (!Array.isArray(account.contributionPhases)) {
      throw new Error(`contributionPhases must be an array for ${account.id}`);
    }
    if (
      account.contributionPhases.length > 0 &&
      !["tfsa", "rrsp_rrif", "non_registered"].includes(account.type)
    ) {
      throw new Error(
        `Contribution phases may only be configured for investment account ${account.id}`,
      );
    }
    const contributionIds = new Set<string>();
    for (const [index, phase] of account.contributionPhases.entries()) {
      const field = `contributionPhases[${index}] for ${account.id}`;
      if (phase.phaseLocalIndexing !== undefined && typeof phase.phaseLocalIndexing !== "boolean") throw new Error(`${field}.phaseLocalIndexing must be boolean`);
      if (phase.contributionRule !== undefined &&
          (!["waterfall", "tfsa_only"].includes(phase.contributionRule) ||
           input.savingsPolicy.mode !== "simple" ||
           account.id !== input.savingsPolicy.personalTfsaAccountId || phase.funding !== "cash")) {
        throw new Error(`${field}.contributionRule is only supported for simple personal TFSA saving`);
      }
      assertNonEmptyString(`${field}.id`, phase.id);
      assertNonEmptyString(`${field}.label`, phase.label);
      if (contributionIds.has(phase.id)) {
        throw new Error(`Contribution phase ids must be unique for ${account.id}: ${phase.id}`);
      }
      contributionIds.add(phase.id);
      if ((phase as unknown as Record<string, unknown>).monthlyAmountToday === "live_baseline") {
        throw new Error(`${field}.monthlyAmountToday must be resolved before projection`);
      }
      assertNonNegative(`${field}.monthlyAmountToday`, phase.monthlyAmountToday);
      assertRate(`${field}.indexingRate`, phase.indexingRate, -0.2, 0.5);
      if (!contributionFundingTypes.includes(phase.funding)) {
        throw new Error(`Unsupported contribution funding for ${account.id}`);
      }
      assertMonthAligned(`${field}.startAge`, phase.startAge, input.person.currentAge);
      assertMonthAligned(`${field}.endAge`, phase.endAge, input.person.currentAge);
      if (
        phase.startAge < input.person.currentAge - PROJECTION_AGE_TOLERANCE ||
        phase.endAge > input.person.retirementAge + PROJECTION_AGE_TOLERANCE
      ) {
        throw new Error(`${field} must stay within currentAge and retirementAge`);
      }
      if (phase.endAge <= phase.startAge + PROJECTION_AGE_TOLERANCE) {
        throw new Error(`${field}.endAge must be greater than startAge`);
      }
      const previous = account.contributionPhases[index - 1];
      if (previous && phase.startAge < previous.endAge - PROJECTION_AGE_TOLERANCE) {
        throw new Error(
          `Contribution phases overlap between ${previous.id} and ${phase.id} for ${account.id}`,
        );
      }
    }
    assertRate(`annualReturn for ${account.id}`, account.annualReturn);
    if (
      !Number.isInteger(account.withdrawalPriority) ||
      account.withdrawalPriority < 1
    ) {
      throw new Error(
        `withdrawalPriority for ${account.id} must be a positive integer`,
      );
    }
    if (!account.allocation || typeof account.allocation !== "object") {
      throw new Error(`allocation is required for ${account.id}`);
    }
    assertNonNegative(`allocation.cash for ${account.id}`, account.allocation.cash);
    assertNonNegative(
      `allocation.fixedIncome for ${account.id}`,
      account.allocation.fixedIncome,
    );
    assertNonNegative(
      `allocation.equity for ${account.id}`,
      account.allocation.equity,
    );
    const allocationTotal =
      account.allocation.cash + account.allocation.fixedIncome + account.allocation.equity;
    if (Math.abs(allocationTotal - 1) > 0.001) {
      throw new Error(`Allocation must total 1 for ${account.id}`);
    }
  }
  if (!hasCashAccount) {
    throw new Error("At least one included cash account is required for cash-flow projection");
  }
  if (
    input.rrifMinimumWithdrawals.mode === "statutory" &&
    input.person.currentAge >= input.person.rrifConversionAge - PROJECTION_AGE_TOLERANCE &&
    input.accounts.some(
      (account) => account.type === "rrsp_rrif" && account.openingBalance > 0,
    )
  ) {
    throw new Error(
      "Statutory RRIF projections that begin after conversion require opening RRIF context; January 1 value and year-to-date withdrawals cannot be inferred",
    );
  }

  const nonFinancialAssetIds = new Set<string>();
  for (const asset of input.nonFinancialAssets) {
    assertNonEmptyString("non-financial asset id", asset.id);
    assertNonEmptyString(`label for ${asset.id}`, asset.label);
    if (
      nonFinancialAssetIds.has(asset.id) ||
      accountIds.has(asset.id)
    ) {
      throw new Error(
        "Financial account and non-financial asset ids must be unique",
      );
    }
    nonFinancialAssetIds.add(asset.id);
    if (
      (asset.origin !== "projection_configuration" &&
        asset.origin !== "lunchmoney") ||
      asset.type !== "primary_residence"
    ) {
      throw new Error(`Unsupported non-financial asset ${asset.id}`);
    }
    if (asset.availableForWithdrawals !== false) {
      throw new Error(
        `Non-financial asset ${asset.id} must remain unavailable for withdrawals`,
      );
    }
    assertNonNegative(`openingValue for ${asset.id}`, asset.openingValue);
    assertRate(
      `annualAppreciation for ${asset.id}`,
      asset.annualAppreciation,
      -0.99,
      1,
    );
    if (!isIsoCalendarDate(asset.valueAsOf)) {
      throw new Error(
        `valueAsOf for ${asset.id} must be a valid ISO calendar date`,
      );
    }
  }
  const residences = input.nonFinancialAssets.filter(
    (asset) => asset.type === "primary_residence",
  );
  if (residences.length > 1) {
    throw new Error("At most one primary residence may be configured");
  }

  const projectionMonths = Math.round(
    (input.endAge - input.person.currentAge) * 12,
  );
  const projectionStartYear = Number(input.startDate.slice(0, 4));
  const projectionStartMonth = Number(input.startDate.slice(5, 7));
  const projectionEndMonthIndex =
    projectionStartMonth - 1 + projectionMonths - 1;
  const projectionEndMonthKey =
    `${projectionStartYear + Math.floor(projectionEndMonthIndex / 12)}-` +
    String((projectionEndMonthIndex % 12) + 1).padStart(2, "0");

  const liabilityIds = new Set<string>();
  let primaryMortgage: LiabilityInput | undefined;
  for (const liability of input.liabilities) {
    assertNonEmptyString("liability id", liability.id);
    assertNonEmptyString(`label for ${liability.id}`, liability.label);
    if (
      liabilityIds.has(liability.id) ||
      accountIds.has(liability.id) ||
      nonFinancialAssetIds.has(liability.id)
    ) {
      throw new Error(
        "Financial account, non-financial asset, and liability ids must be unique",
      );
    }
    liabilityIds.add(liability.id);
    if (liability.origin !== "lunchmoney") {
      throw new Error(`Unsupported liability origin for ${liability.id}`);
    }
    assertNonNegative(
      `openingBalance for liability ${liability.id}`,
      liability.openingBalance,
    );
    if (!isIsoCalendarDate(liability.balanceAsOf)) {
      throw new Error(
        `balanceAsOf for liability ${liability.id} must be a valid ISO calendar date`,
      );
    }
    if (
      ![
        "category_mapped",
        "payee_and_source_account",
        "already_excluded_or_transfer",
        "not_applicable",
      ].includes(liability.historicalPaymentHandling)
    ) {
      throw new Error(
        `historicalPaymentHandling for liability ${liability.id} is invalid`,
      );
    }
    assertNonNegative(
      `historicalMonthlyAverage for liability ${liability.id}`,
      liability.historicalMonthlyAverage,
    );
    if (liability.role === "primary_mortgage") {
      if (primaryMortgage) {
        throw new Error("The primary_mortgage liability role must be unique");
      }
      primaryMortgage = liability;
    } else if (liability.role !== null) {
      throw new Error(`Unsupported liability role for ${liability.id}`);
    }
    const treatment = liability.treatment;
    if (!treatment || typeof treatment !== "object") {
      throw new Error(`Liability ${liability.id} requires a treatment`);
    }
    if (treatment.mode === "zero_balance") {
      if (liability.openingBalance !== 0) {
        throw new Error(
          `Positive liability ${liability.id} requires amortizing or payoff_at_projection_start treatment`,
        );
      }
      continue;
    }
    if (liability.openingBalance <= 0) {
      throw new Error(
        `Liability ${liability.id} cannot use ${treatment.mode} with a zero opening balance`,
      );
    }
    if (treatment.mode === "payoff_at_projection_start") continue;
    if (treatment.mode !== "amortizing") {
      throw new Error(`Unsupported liability treatment for ${liability.id}`);
    }
    assertRate(
      `annualInterestRate for liability ${liability.id}`,
      treatment.annualInterestRate,
      0,
      1,
    );
    if (
      !liabilityInterestRateConventions.includes(
        treatment.interestRateConvention,
      )
    ) {
      throw new Error(
        `interestRateConvention for liability ${liability.id} must be canadian_mortgage or effective_annual`,
      );
    }
    if (
      !["monthly", "semimonthly", "biweekly", "weekly"].includes(
        treatment.regularPayment.frequency,
      )
    ) {
      throw new Error(
        `regular payment frequency for liability ${liability.id} is invalid`,
      );
    }
    if (
      !isFiniteNumber(treatment.regularPayment.amount) ||
      treatment.regularPayment.amount <= 0
    ) {
      throw new Error(
        `regular payment amount for liability ${liability.id} must be positive`,
      );
    }
    const paymentsPerYear = {
      monthly: 12,
      semimonthly: 24,
      biweekly: 26,
      weekly: 52,
    }[treatment.regularPayment.frequency];
    const expectedMonthly =
      (treatment.regularPayment.amount * paymentsPerYear) / 12;
    if (
      !isFiniteNumber(treatment.regularPayment.monthlyEquivalent) ||
      Math.abs(
        treatment.regularPayment.monthlyEquivalent - expectedMonthly
      ) > 0.005
    ) {
      throw new Error(
        `regular payment monthly equivalent for liability ${liability.id} is inconsistent`,
      );
    }
    if (!isIsoCalendarDate(treatment.scheduleStartDate)) {
      throw new Error(
        `scheduleStartDate for liability ${liability.id} must be a valid ISO calendar date`,
      );
    }
    if (treatment.scheduleStartDate > input.startDate) {
      throw new Error(
        `scheduleStartDate for liability ${liability.id} must be on or before projection startDate; future debt origination is not modelled`,
      );
    }
    validateLiabilityTerms(treatment);
    for (const term of treatment.renewalTerms ?? []) {
      if (!isFiniteNumber(term.regularPayment.monthlyEquivalent)) throw new Error("Renewal monthly equivalent is required");
    }
    const firstTerm = resolveLiabilityTerm(treatment, input.startDate.slice(0, 7));
    if (!firstTerm) throw new Error(`Missing liability term coverage for ${liability.id} at projection start`);
    const firstMonthInterest = liability.openingBalance * monthlyLiabilityInterestRate(
      firstTerm.annualInterestRate, firstTerm.interestRateConvention,
    );
    if (firstTerm.regularPayment.monthlyEquivalent <= firstMonthInterest) {
      throw new Error(`Regular payment for liability ${liability.id} must exceed monthly interest`);
    }
    if (!Array.isArray(treatment.lumpSumPayments)) {
      throw new Error(
        `lumpSumPayments for liability ${liability.id} must be an array`,
      );
    }
    const lumpDates = new Set<string>();
    for (const [index, lump] of treatment.lumpSumPayments.entries()) {
      if (!isIsoCalendarDate(lump.date)) {
        throw new Error(
          `lumpSumPayments[${index}].date for liability ${liability.id} must be a valid ISO calendar date`,
        );
      }
      if (lump.date < input.startDate) {
        throw new Error(
          `Lump-sum payment for liability ${liability.id} cannot precede projection start`,
        );
      }
      if (lump.date.slice(0, 7) > projectionEndMonthKey) {
        throw new Error(
          `Lump-sum payment for liability ${liability.id} must occur within the projection so it cannot be ignored`,
        );
      }
      if (lumpDates.has(lump.date)) {
        throw new Error(
          `Lump-sum payment dates for liability ${liability.id} must be unique`,
        );
      }
      lumpDates.add(lump.date);
      if (!isFiniteNumber(lump.amount) || lump.amount <= 0) {
        throw new Error(
          `lumpSumPayments[${index}].amount for liability ${liability.id} must be positive`,
        );
      }
    }
  }
  if (primaryMortgage && residences.length !== 1) {
    throw new Error(
      "The primary_mortgage role requires one configured primary residence",
    );
  }
  if (
    primaryMortgage &&
    primaryMortgage.treatment.mode !== "amortizing" &&
    primaryMortgage.treatment.mode !== "zero_balance"
  ) {
    throw new Error(
      "The primary_mortgage role requires amortizing or zero_balance liability treatment",
    );
  }

  const registeredAccountIds = new Set(
    input.accounts
      .filter((account) => account.type === "tfsa" || account.type === "rrsp_rrif")
      .map((account) => account.id),
  );
  const hasPositiveRegisteredContribution = input.accounts.some(
    (account) =>
      registeredAccountIds.has(account.id) &&
      account.contributionPhases.some((phase) => phase.monthlyAmountToday > 0),
  );
  if (hasPositiveRegisteredContribution && !input.registeredAccountRoom) {
    throw new Error(
      "registeredAccountRoom is required when positive TFSA or RRSP/RRIF contributions are configured",
    );
  }
  if (input.registeredAccountRoom) {
    const room = input.registeredAccountRoom;
    for (const [field, source] of [
      ["TFSA starting room", room.tfsa.startingAvailableRoom],
      ["RRSP starting deduction room", room.rrsp.startingAvailableDeductionRoom],
    ] as const) {
      if (
        !["official_estimate", "configured_amount", "explicit_zero"].includes(
          source.source,
        )
      ) {
        throw new Error(`${field} source is invalid`);
      }
      assertNonNegative(`${field} amount`, source.amount);
      assertNonEmptyString(`${field} sourceDescription`, source.sourceDescription);
      if (!isIsoCalendarDate(source.effectiveDate)) {
        throw new Error(`${field} effectiveDate must be a valid ISO calendar date`);
      }
      if (source.source === "explicit_zero" && source.amount !== 0) {
        throw new Error(`${field} explicit_zero must resolve to zero`);
      }
    }
    assertRate(
      "TFSA futureIndexingRate",
      room.tfsa.annualNewRoom.futureIndexingRate,
      -0.2,
      0.5,
    );
    assertNonNegative(
      "TFSA roundingIncrement",
      room.tfsa.annualNewRoom.roundingIncrement,
    );
    if (room.tfsa.annualNewRoom.roundingIncrement <= 0) {
      throw new Error("TFSA roundingIncrement must be positive");
    }
    assertRate(
      "RRSP futureGrowthRate",
      room.rrsp.newRoom.annualCap.futureGrowthRate,
      -0.2,
      0.5,
    );
    if (room.rrsp.newRoom.annualCap.futureRoundingIncrement <= 0) {
      throw new Error("RRSP futureRoundingIncrement must be positive");
    }
    const projectionStartYear = Number(input.startDate.slice(0, 4));
    if (projectionStartYear < 2026) {
      throw new Error(
        "registeredAccountRoom requires a projection start year with bundled Canadian room references (2026 or later)",
      );
    }
    const preStart = room.rrsp.newRoom.startYearBeforeProjectionMonth;
    if (preStart.calendarYear !== projectionStartYear) {
      throw new Error(
        "RRSP startYearBeforeProjectionMonth.calendarYear must match the projection start year",
      );
    }
    assertNonNegative("RRSP pre-start eligible earned income", preStart.eligibleEarnedIncome);
    assertNonNegative("RRSP pre-start pension adjustment", preStart.pensionAdjustment);
    assertNonNegative("RRSP pre-start other room reduction", preStart.otherRoomReduction);
    if (
      Number(input.startDate.slice(5, 7)) === 1 &&
      (preStart.eligibleEarnedIncome !== 0 ||
        preStart.pensionAdjustment !== 0 ||
        preStart.otherRoomReduction !== 0)
    ) {
      throw new Error(
        "RRSP startYearBeforeProjectionMonth values must all be zero when projection starts in January because January has no pre-projection months",
      );
    }
  }

  if (!input.contributionWaterfall || typeof input.contributionWaterfall !== "object") {
    throw new Error("contributionWaterfall must be resolved before projection");
  }
  const waterfall = input.contributionWaterfall;
  if (
    waterfall.mode !== "canonical" &&
    waterfall.mode !== "fixed_source_compatibility" &&
    waterfall.mode !== "simple_policy"
  ) {
    throw new Error("contributionWaterfall.mode is invalid");
  }
  if (!Array.isArray(waterfall.routes) || !Array.isArray(waterfall.surplusDestinationAccountIds)) {
    throw new Error("contributionWaterfall routes and surplus destinations must be arrays");
  }
  if (waterfall.mode === "fixed_source_compatibility") {
    waterfall.routes = input.accounts
      .filter((account) => account.contributionPhases.length > 0)
      .map((account) => ({
        sourceAccountId: account.id,
        destinationAccountIds: [account.id],
      }));
    waterfall.surplusDestinationAccountIds = [];
  }
  const routeSources = new Set<string>();
  for (const route of waterfall.routes) {
    assertNonEmptyString("contributionWaterfall sourceAccountId", route.sourceAccountId);
    if (routeSources.has(route.sourceAccountId)) {
      throw new Error(`Duplicate contribution waterfall source ${route.sourceAccountId}`);
    }
    routeSources.add(route.sourceAccountId);
    const source = accountsById.get(route.sourceAccountId);
    if (!source) throw new Error(`Unknown contribution waterfall source ${route.sourceAccountId}`);
    if (source.contributionPhases.length === 0) {
      throw new Error(`Contribution waterfall source ${source.id} has no contribution phases`);
    }
    if (!Array.isArray(route.destinationAccountIds) || route.destinationAccountIds.length === 0) {
      throw new Error(`Contribution waterfall route ${source.id} requires destinations`);
    }
    if (route.destinationAccountIds[0] !== source.id) {
      throw new Error(`Contribution waterfall route ${source.id} must start with its source account`);
    }
    const destinations = new Set<string>();
    for (const [index, destinationId] of route.destinationAccountIds.entries()) {
      if (destinations.has(destinationId)) {
        throw new Error(`Duplicate destination ${destinationId} in contribution route ${source.id}`);
      }
      destinations.add(destinationId);
      const destination = accountsById.get(destinationId);
      if (!destination) throw new Error(`Unknown contribution waterfall destination ${destinationId}`);
      if (!["tfsa", "rrsp_rrif", "non_registered"].includes(destination.type)) {
        throw new Error(`Contribution waterfall destination ${destinationId} must be an investment account`);
      }
      if (
        destination.type === "non_registered" &&
        index !== route.destinationAccountIds.length - 1
      ) {
        throw new Error(`Non-registered destination ${destinationId} must be last`);
      }
      if (
        (destination.type === "tfsa" || destination.type === "rrsp_rrif") &&
        !input.registeredAccountRoom
      ) {
        throw new Error(`Registered destination ${destinationId} requires registeredAccountRoom`);
      }
    }
  }
  if (waterfall.mode === "canonical" || waterfall.mode === "simple_policy") {
    for (const account of input.accounts.filter((item) => item.contributionPhases.length > 0)) {
      if (!routeSources.has(account.id)) {
        throw new Error(`Canonical contribution waterfall requires a route for ${account.id}`);
      }
    }
  }
  const surplusDestinations = new Set<string>();
  for (const [index, destinationId] of waterfall.surplusDestinationAccountIds.entries()) {
    if (surplusDestinations.has(destinationId)) {
      throw new Error(`Duplicate surplus waterfall destination ${destinationId}`);
    }
    surplusDestinations.add(destinationId);
    const destination = accountsById.get(destinationId);
    if (!destination || !["tfsa", "rrsp_rrif", "non_registered"].includes(destination.type)) {
      throw new Error(`Invalid surplus waterfall destination ${destinationId}`);
    }
    if (
      destination.type === "non_registered" &&
      index !== waterfall.surplusDestinationAccountIds.length - 1
    ) {
      throw new Error(
        `Non-registered surplus destination ${destinationId} must be last`,
      );
    }
    if (
      (destination.type === "tfsa" || destination.type === "rrsp_rrif") &&
      !input.registeredAccountRoom
    ) {
      throw new Error(`Registered surplus destination ${destinationId} requires registeredAccountRoom`);
    }
  }

  const surplus = input.surplusAllocation;
  if (!surplus || typeof surplus !== "object") {
    throw new Error(
      "surplusAllocation is required; configure explicit reserve accounts, a refill account, and an excess strategy",
    );
  }
  if (
    !Array.isArray(surplus.reserveAccountIds) ||
    surplus.reserveAccountIds.length === 0
  ) {
    throw new Error(
      "surplusAllocation.reserveAccountIds must be a non-empty array",
    );
  }
  const reserveAccountIds = new Set<string>();
  for (const [index, accountId] of surplus.reserveAccountIds.entries()) {
    assertNonEmptyString(
      `surplusAllocation.reserveAccountIds[${index}]`,
      accountId,
    );
    if (reserveAccountIds.has(accountId)) {
      throw new Error(
        `surplusAllocation.reserveAccountIds contains duplicate account ${accountId}`,
      );
    }
    reserveAccountIds.add(accountId);
  }
  assertNonEmptyString(
    "surplusAllocation.reserveRefillAccountId",
    surplus.reserveRefillAccountId,
  );
  if (!reserveAccountIds.has(surplus.reserveRefillAccountId)) {
    throw new Error(
      "surplusAllocation.reserveRefillAccountId must be included in reserveAccountIds",
    );
  }
  assertNonNegative(
    "surplusAllocation.targetCashReserveToday",
    surplus.targetCashReserveToday,
  );
  assertRate(
    "surplusAllocation.reserveIndexingRate",
    surplus.reserveIndexingRate,
    -0.2,
    0.5,
  );
  if (!surplus.excess || typeof surplus.excess !== "object") {
    throw new Error("surplusAllocation.excess is required");
  }
  const excess = surplus.excess as SurplusAllocationPolicyInput["excess"] &
    Record<string, unknown>;
  if (
    excess.mode !== "retain_as_cash" &&
    excess.mode !== "allocate_to_account" &&
    excess.mode !== "allocate_through_contribution_waterfall"
  ) {
    throw new Error(
      "surplusAllocation.excess.mode must be retain_as_cash, allocate_to_account, or allocate_through_contribution_waterfall",
    );
  }
  if (excess.mode === "retain_as_cash" && "destinationAccountId" in excess) {
    throw new Error(
      "surplusAllocation.excess.destinationAccountId is not allowed for retain_as_cash",
    );
  }
  if (
    excess.mode === "allocate_through_contribution_waterfall" &&
    waterfall.surplusDestinationAccountIds.length === 0
  ) {
    throw new Error(
      "allocate_through_contribution_waterfall requires surplusDestinationAccountIds",
    );
  }
  if (excess.mode === "allocate_to_account") {
    assertNonEmptyString(
      "surplusAllocation.excess.destinationAccountId",
      excess.destinationAccountId,
    );
    if (reserveAccountIds.has(excess.destinationAccountId)) {
      throw new Error(
        "surplusAllocation reserve and destination accounts must be different",
      );
    }
    const destination = accountsById.get(excess.destinationAccountId);
    if (!destination) {
      throw new Error(
        `Unknown surplusAllocation excess destination account ${excess.destinationAccountId}`,
      );
    }
    if (destination.type !== "non_registered") {
      throw new Error(
        `Surplus allocation destination ${destination.id} must be a non-registered account; automatic TFSA, RRSP/RRIF, cash, and debt routing is unavailable`,
      );
    }
  }

  const rrspMayReceiveContributions =
    input.accounts.some(
      (account) =>
        account.type === "rrsp_rrif" &&
        account.contributionPhases.some(
          (phase) => phase.monthlyAmountToday > 0,
        ),
    ) ||
    waterfall.routes.some((route) =>
      route.destinationAccountIds.some(
        (accountId) => accountsById.get(accountId)?.type === "rrsp_rrif",
      ),
    ) ||
    (excess.mode === "allocate_through_contribution_waterfall" &&
      waterfall.surplusDestinationAccountIds.some(
        (accountId) => accountsById.get(accountId)?.type === "rrsp_rrif",
      ));
  if (rrspMayReceiveContributions && !input.registeredAccountRoom) {
    throw new Error(
      "registeredAccountRoom is required whenever RRSP/RRIF can receive contributions",
    );
  }
  if (rrspMayReceiveContributions) {
    for (const [index, phase] of input.person.employmentIncomePhases.entries()) {
      if (!phase.rrspRoomGeneration) {
        throw new Error(
          `employmentIncomePhases[${index}].rrspRoomGeneration is required whenever RRSP/RRIF can receive contributions; configure explicit values, including zeros`,
        );
      }
    }
  }
  for (const reserveAccountId of surplus.reserveAccountIds) {
    const reserveAccount = accountsById.get(reserveAccountId);
    if (!reserveAccount) {
      throw new Error(
        `Unknown surplusAllocation reserve account ${reserveAccountId}`,
      );
    }
    if (reserveAccount.type !== "cash") {
      throw new Error(
        `Surplus allocation reserve account ${reserveAccount.id} must be a cash account`,
      );
    }
  }

  const savingsPolicy = input.savingsPolicy;
  if (!savingsPolicy || typeof savingsPolicy !== "object") {
    throw new Error("savingsPolicy must be resolved before projection");
  }
  if (savingsPolicy.mode !== "advanced" && savingsPolicy.mode !== "simple") {
    throw new Error("savingsPolicy.mode must be advanced or simple");
  }
  if (savingsPolicy.mode === "simple") {
    if (waterfall.mode !== "simple_policy") {
      throw new Error(
        "Simple savings policy requires the compiled simple_policy contribution waterfall",
      );
    }
    const accountFor = (field: string, accountId: string) => {
      assertNonEmptyString(field, accountId);
      const account = accountsById.get(accountId);
      if (!account) throw new Error(`${field} references an unknown account`);
      return account;
    };
    const operatingCash = accountFor(
      "savingsPolicy.operatingCashAccountId",
      savingsPolicy.operatingCashAccountId,
    );
    const reserveRefill = accountFor(
      "savingsPolicy.reserveRefillAccountId",
      savingsPolicy.reserveRefillAccountId,
    );
    const personalTfsa = accountFor(
      "savingsPolicy.personalTfsaAccountId",
      savingsPolicy.personalTfsaAccountId,
    );
    const personalRrsp = accountFor(
      "savingsPolicy.personalRrspAccountId",
      savingsPolicy.personalRrspAccountId,
    );
    const taxable = accountFor(
      "savingsPolicy.taxableAccountId",
      savingsPolicy.taxableAccountId,
    );
    const workplace =
      savingsPolicy.workplaceRrspAccountId === null
        ? null
        : accountFor(
            "savingsPolicy.workplaceRrspAccountId",
            savingsPolicy.workplaceRrspAccountId,
          );
    if (operatingCash.type !== "cash") {
      throw new Error("savingsPolicy operating cash account must be cash");
    }
    if (reserveRefill.type !== "cash") {
      throw new Error("savingsPolicy reserve refill account must be cash");
    }
    if (personalTfsa.type !== "tfsa") {
      throw new Error("savingsPolicy personal TFSA account must be TFSA");
    }
    if (personalRrsp.type !== "rrsp_rrif") {
      throw new Error("savingsPolicy personal RRSP account must be RRSP/RRIF");
    }
    if (workplace && workplace.type !== "rrsp_rrif") {
      throw new Error("savingsPolicy workplace RRSP account must be RRSP/RRIF");
    }
    if (workplace && workplace.id === personalRrsp.id) {
      throw new Error(
        "savingsPolicy personal and workplace RRSP accounts must be different",
      );
    }
    if (taxable.type !== "non_registered") {
      throw new Error(
        "savingsPolicy taxable destination must be non-registered",
      );
    }
    if (taxable.origin !== savingsPolicy.taxableAccountOrigin) {
      throw new Error(
        "savingsPolicy taxable destination origin must match the resolved account",
      );
    }
    if (
      !Array.isArray(savingsPolicy.reserveAccountIds) ||
      savingsPolicy.reserveAccountIds.length === 0 ||
      !savingsPolicy.reserveAccountIds.includes(reserveRefill.id)
    ) {
      throw new Error(
        "savingsPolicy reserve accounts must include the reserve refill account",
      );
    }
    if (
      savingsPolicy.reserveAccountIds.length !==
        surplus.reserveAccountIds.length ||
      savingsPolicy.reserveAccountIds.some(
        (accountId, index) =>
          accountId !== surplus.reserveAccountIds[index],
      ) ||
      savingsPolicy.reserveRefillAccountId !==
        surplus.reserveRefillAccountId
    ) {
      throw new Error(
        "savingsPolicy reserve references must match the resolved surplus allocation policy",
      );
    }
    if (
      (savingsPolicy.unplannedCash !== "retain_in_operating_cash" &&
        savingsPolicy.unplannedCash !== "sweep_above_targets") ||
      savingsPolicy.workplaceRoomPriority !== "first" ||
      savingsPolicy.workplaceOverflow !== "unallocated" ||
      savingsPolicy.reserveAfterTarget !== "personal_investing" ||
      !Array.isArray(savingsPolicy.personalOrder) ||
      savingsPolicy.personalOrder.length !== 3 ||
      savingsPolicy.personalOrder[0] !== "personal_tfsa" ||
      savingsPolicy.personalOrder[1] !== "personal_rrsp" ||
      savingsPolicy.personalOrder[2] !== "taxable"
    ) {
      throw new Error("savingsPolicy contains an unsupported simple policy");
    }
    if (savingsPolicy.operatingCashTarget !== null) {
      assertNonNegative(
        "savingsPolicy.operatingCashTarget.targetToday",
        savingsPolicy.operatingCashTarget.targetToday,
      );
      assertRate(
        "savingsPolicy.operatingCashTarget.indexingRate",
        savingsPolicy.operatingCashTarget.indexingRate,
        -0.2,
        0.5,
      );
    }
    if (
      savingsPolicy.unplannedCash === "sweep_above_targets" &&
      savingsPolicy.operatingCashTarget === null
    ) {
      throw new Error(
        "savingsPolicy sweep_above_targets requires an explicit operating cash target",
      );
    }
    const personalRoute = waterfall.routes.find(
      (route) => route.sourceAccountId === personalTfsa.id,
    );
    if (
      personalTfsa.contributionPhases.length > 0 &&
      (!personalRoute ||
        personalRoute.destinationAccountIds.length !== 3 ||
        personalRoute.destinationAccountIds[0] !== personalTfsa.id ||
        personalRoute.destinationAccountIds[1] !== personalRrsp.id ||
        personalRoute.destinationAccountIds[2] !== taxable.id)
    ) {
      throw new Error(
        "Simple personal contribution route must be personal TFSA, personal RRSP, then taxable",
      );
    }
    if (workplace) {
      const workplaceRoute = waterfall.routes.find(
        (route) => route.sourceAccountId === workplace.id,
      );
      if (
        workplace.contributionPhases.length > 0 &&
        (!workplaceRoute ||
          workplaceRoute.destinationAccountIds.length !== 1 ||
          workplaceRoute.destinationAccountIds[0] !== workplace.id ||
          waterfall.routes[0]?.sourceAccountId !== workplace.id)
      ) {
        throw new Error(
          "Simple workplace RRSP route must be first and must not redirect overflow",
        );
      }
    }
    if (
      waterfall.surplusDestinationAccountIds.length !== 3 ||
      waterfall.surplusDestinationAccountIds[0] !== personalTfsa.id ||
      waterfall.surplusDestinationAccountIds[1] !== personalRrsp.id ||
      waterfall.surplusDestinationAccountIds[2] !== taxable.id
    ) {
      throw new Error(
        "Simple reserve redirect route must use personal TFSA, personal RRSP, then taxable",
      );
    }
    if (!Array.isArray(savingsPolicy.reserveBuildingPhases)) {
      throw new Error(
        "savingsPolicy.reserveBuildingPhases must be an array",
      );
    }
    const phaseIds = new Set<string>();
    let previousReservePhase: SavingsPlanPhase | undefined;
    for (const [index, phase] of savingsPolicy.reserveBuildingPhases.entries()) {
      const field = `savingsPolicy.reserveBuildingPhases[${index}]`;
      assertNonEmptyString(`${field}.id`, phase.id);
      assertNonEmptyString(`${field}.label`, phase.label);
      if (phaseIds.has(phase.id)) {
        throw new Error(
          `Savings policy reserve-building phase ids must be unique: ${phase.id}`,
        );
      }
      phaseIds.add(phase.id);
      assertNonNegative(
        `${field}.monthlyAmountToday`,
        phase.monthlyAmountToday,
      );
      assertRate(`${field}.indexingRate`, phase.indexingRate, -0.2, 0.5);
      assertMonthAligned(
        `${field}.startAge`,
        phase.startAge,
        input.person.currentAge,
      );
      assertMonthAligned(
        `${field}.endAge`,
        phase.endAge,
        input.person.currentAge,
      );
      if (
        phase.startAge < input.person.currentAge - PROJECTION_AGE_TOLERANCE ||
        phase.endAge >
          input.person.retirementAge + PROJECTION_AGE_TOLERANCE ||
        phase.endAge <= phase.startAge + PROJECTION_AGE_TOLERANCE
      ) {
        throw new Error(
          `${field} must be a positive range within working ages`,
        );
      }
      if (
        previousReservePhase &&
        phase.startAge <
          previousReservePhase.endAge - PROJECTION_AGE_TOLERANCE
      ) {
        throw new Error(
          `${field} overlaps the preceding reserve-building phase`,
        );
      }
      previousReservePhase = phase;
    }
  } else if (waterfall.mode === "simple_policy") {
    throw new Error(
      "Advanced savings policy cannot use a simple_policy contribution waterfall",
    );
  }

  for (const event of input.events) {
    if (!event.id || !event.label) throw new Error("Events require an id and label");
    if ("schedule" in event || "amountNominal" in event) {
      validateFixedExpenseEvent(event);
      continue;
    }
    if (event.month < 1 || event.month > 12 || !Number.isInteger(event.month)) {
      throw new Error(`Event month must be between 1 and 12 for ${event.id}`);
    }
    assertNonNegative(`amountToday for ${event.id}`, event.amountToday);
    if (event.targetAccountId && !accountIds.has(event.targetAccountId)) {
      throw new Error(`Unknown event target account ${event.targetAccountId}`);
    }
    if (event.direction === "inflow" && event.targetAccountId) {
      const target = accountsById.get(event.targetAccountId);
      if (target?.type === "tfsa" || target?.type === "rrsp_rrif") {
        throw new Error(
          `Targeted event inflow ${event.id} cannot deposit directly into a registered account because contribution-room treatment is not modelled`,
        );
      }
    }
  }

  if (input.comparisonPolicy !== undefined) {
    const policy = input.comparisonPolicy;
    if (!policy || typeof policy.cashConstrainedPersonalContributions !== "boolean" ||
        !Array.isArray(policy.retainSurplusIntervals) || policy.retainSurplusIntervals.length > 100) {
      throw new Error("Invalid resolved comparison policy");
    }
    for (const interval of policy.retainSurplusIntervals) {
      if (!interval || !isFiniteNumber(interval.startAge) || !isFiniteNumber(interval.endAge) ||
          interval.startAge < input.person.currentAge || interval.endAge > input.endAge || interval.endAge <= interval.startAge) {
        throw new Error("Invalid comparison surplus interval");
      }
      assertMonthAligned("comparison surplus start", interval.startAge, input.person.currentAge);
      assertMonthAligned("comparison surplus end", interval.endAge, input.person.currentAge);
    }
  }
  return input;
}

export const projectionInputsSchema = {
  parse: validateProjectionInputs,
};
