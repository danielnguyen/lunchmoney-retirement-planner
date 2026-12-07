import type {
  RetirementDrawdown,
  AssetAllocation,
  ContributionFunding,
  ProjectionEventInput,
  RegisteredAccountRoomInput,
  ContributionWaterfallInput,
  SurplusAllocationPolicyInput,
} from "@/src/domain/projection/types";
import type { LiabilityInterestRateConvention } from "@/src/domain/projection/liability-interest";

export const plannerAccountTypes = [
  "cash",
  "tfsa",
  "rrsp",
  "non_registered",
  "real_estate",
  "debt",
  "exclude",
] as const;

export type PlannerAccountType = (typeof plannerAccountTypes)[number];

export const transactionClassifications = [
  "essential",
  "discretionary",
  "income",
  "investment_contribution",
  "debt_payment",
  "transfer",
  "exclude",
] as const;

export type TransactionClassification = (typeof transactionClassifications)[number];

export type LiveBaselineAmount = number | "live_baseline";

export const accountRoles = [
  "operating_cash",
  "reserve_member",
  "reserve_refill",
  "personal_tfsa",
  "personal_rrsp",
  "workplace_rrsp",
  "personal_taxable",
  "primary_residence",
  "primary_mortgage",
] as const;

export type AccountRole = (typeof accountRoles)[number];

export type AnnualReturnPathConfig = {
  mode: "annual";
  entries: Array<{
    calendarYear: number;
    annualReturn: number;
  }>;
};

export type MonthlyReturnPathConfig = {
  mode: "monthly";
  entries: Array<{
    calendarMonth: string;
    monthlyReturn: number;
  }>;
};

export type ReturnPathConfig = AnnualReturnPathConfig | MonthlyReturnPathConfig;

export type AnnualInflationPathConfig = {
  mode: "annual";
  entries: Array<{
    calendarYear: number;
    annualInflation: number;
  }>;
};

export type MonthlyInflationPathConfig = {
  mode: "monthly";
  entries: Array<{
    calendarMonth: string;
    monthlyInflation: number;
  }>;
};

export type InflationPathConfig =
  | AnnualInflationPathConfig
  | MonthlyInflationPathConfig;

export type ReturnScenarioConfig = {
  label: string;
  inflationPath?: InflationPathConfig;
};

export type EmploymentIncomePhaseConfig = {
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  annualNetCashToday: LiveBaselineAmount;
  annualTaxableEmploymentIncomeToday?: number;
  annualGrowth: number;
  rrspRoomGeneration?: {
    annualEligibleEarnedIncomeToday: number;
    annualPensionAdjustmentToday: number;
    annualOtherRoomReductionToday: number;
    annualGrowth: number;
  };
  rrspRoom?: {
    eligibleEarnedIncomeToday: number;
    pensionAdjustmentToday: number;
    otherReductionToday: number;
    annualGrowth: number;
  };
};

export type CanadianTaxIncomeConfig = {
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

export type PlannerTaxConfig =
  | {
      mode: "flat_compatibility";
      source: "explicit_configuration" | "compatibility_default";
    }
  | {
      mode: "canadian_annual";
      source: "explicit_configuration";
      province: "ON";
      referenceYear: 2026;
      futureIndexingRate: number;
      pensionIncomeCreditEligible: boolean;
      openingTaxYearBeforeProjectionMonth?: {
        calendarYear: number;
        throughMonth: number;
        income: CanadianTaxIncomeConfig;
      };
    };

export type PlannerRrifMinimumWithdrawalsConfig =
  | {
      mode: "not_modelled_compatibility";
      source: "explicit_configuration" | "compatibility_default";
    }
  | {
      mode: "statutory";
      source: "explicit_configuration";
      ageBasis: "owner_age";
      settlementTiming: "december_true_up";
    };

export type PlannerNonRegisteredTaxationConfig =
  | {
      mode: "not_modelled_compatibility";
      source: "explicit_configuration" | "compatibility_default";
    }
  | {
      mode: "simplified_canadian";
      source: "explicit_configuration";
      accounts: Array<{
        accountId: string;
        openingAdjustedCostBase?: {
          amount?: number;
          effectiveDate: string;
          sourceDescription: string;
        };
        annualDistributionYields: {
          interest: number;
          eligibleCanadianDividends: number;
          foreignIncome: number;
          capitalGains: number;
        };
      }>;
    };

export type SpendingPhaseConfig = {
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  essentialMultiplier: number;
  discretionaryMultiplier: number;
};

export type ContributionPhaseConfig = {
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  monthlyAmountToday: LiveBaselineAmount;
  funding: ContributionFunding;
  indexingRate: number;
};

export type AccountMapping = {
  include: boolean;
  /** Opt in to categorized historical expenses while keeping the balance excluded. */
  includeHistoricalSpending?: boolean;
  type: PlannerAccountType;
  roles?: AccountRole[];
  monthlyContribution?: number;
  contributionFunding?: ContributionFunding;
  contributionPhases?: ContributionPhaseConfig[];
  annualReturn?: number;
  returnPath?: ReturnPathConfig;
  annualAppreciation?: number;
  withdrawalPriority?: number;
  allocation?: AssetAllocation;
  liability?: LiabilityTreatmentConfig;
};

export const liabilityPaymentFrequencies = [
  "monthly",
  "semimonthly",
  "biweekly",
  "weekly",
] as const;

export type LiabilityPaymentFrequency =
  (typeof liabilityPaymentFrequencies)[number];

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
  };
};

export type LiabilityTreatmentConfig =
  | {
      mode: "amortizing";
      annualInterestRate: number;
      interestRateConvention: LiabilityInterestRateConvention;
      regularPayment: {
        amount: number;
        frequency: LiabilityPaymentFrequency;
      };
      scheduleStartDate: string;
      /** Exclusive end of the initial contract; absent preserves legacy behavior. */
      termEndDate?: string;
      renewalTerms?: LiabilityRenewalTerm[];
      lumpSumPayments: Array<{
        date: string;
        amount: number;
      }>;
      historicalPayment?:
        | {
            mode: "payee_and_source_account";
            sourceAccountId: string;
            payee: string;
          }
        | {
            mode: "already_excluded_or_transfer";
          };
      /** @deprecated Use historicalPayment.mode: already_excluded_or_transfer. */
      historicalPaymentHandling?: "already_excluded_or_transfer";
    }
  | {
      mode: "payoff_at_projection_start";
      historicalPayment?: {
        mode: "already_excluded_or_transfer";
      };
      /** @deprecated Use historicalPayment.mode: already_excluded_or_transfer. */
      historicalPaymentHandling?: "already_excluded_or_transfer";
    };

export type PrimaryResidenceConfig = {
  currentValue: number;
  asOf: string;
  annualAppreciation: number;
};

export type ProjectionAccountConfig = {
  label: string;
  type: Exclude<PlannerAccountType, "debt" | "exclude" | "real_estate">;
  annualReturn: number;
  returnPath?: ReturnPathConfig;
  withdrawalPriority: number;
  allocation: AssetAllocation;
  contributionPhases: ContributionPhaseConfig[];
};

export type RegisteredRoomConfig = {
  tfsa: {
    availableAtStart: number;
    asOf: string;
  };
  rrsp: {
    availableAtStart: number;
    asOf: string;
    currentYearBeforePlanStart?: {
      eligibleEarnedIncome: number;
      pensionAdjustment: number;
      otherReduction: number;
    };
  };
};

export type SavingsPlanPhaseConfig = {
  contributionRule?: "waterfall" | "tfsa_only";
  id: string;
  label: string;
  startAge: number;
  endAge: number;
  monthlyAmountToday: number;
  indexingRate: number;
};

export type SavingsPolicyConfig = {
  operatingCash?: {
    targetToday: number;
    indexingRate: number;
  };
  unplannedCash:
    | "retain_in_operating_cash"
    | "sweep_above_targets";
  personalInvesting: {
    order: ["personal_tfsa", "personal_rrsp", "taxable"];
    phases: SavingsPlanPhaseConfig[];
  };
  reserveBuilding: {
    targetToday: number;
    indexingRate: number;
    phases: SavingsPlanPhaseConfig[];
    afterTarget: "personal_investing";
  };
  workplaceRrsp?: {
    roomPriority: "first";
    overflow: "unallocated";
    phases: SavingsPlanPhaseConfig[];
  };
};

export type CategoryMapping =
  | TransactionClassification
  | {
      classification: TransactionClassification;
      contributionAccountId?: string;
      contributionDirection?: "debit" | "credit";
      liabilityRole?: "primary_mortgage";
      liabilityId?: string;
    };

export type PlannerAssumptions = {
  inflation: number;
  cashReturn: number;
  tfsaReturn: number;
  rrspReturn: number;
  nonRegisteredReturn: number;
  debtReturn?: number;
  incomeGrowth: number;
  contributionIndexing: number;
  cppIndexing?: number;
  oasIndexing?: number;
  effectiveTaxRate: number;
  oasRecoveryThreshold: number;
  oasRecoveryRate: number;
  pensionAnnualIncome: number;
  pensionStartAge: number;
  pensionIndexing: number;
  rrifConversionAge: number;
  allocations: Record<"cash" | "tfsa" | "rrsp" | "non_registered", AssetAllocation> & {
    debt?: AssetAllocation;
  };
};

export type CppAmountAt65Config =
  | {
      source: "official_estimate";
      monthlyAmountToday: number;
      effectiveDate: string;
    }
  | {
      source: "configured_amount";
      monthlyAmountToday: number;
      effectiveDate: string;
    }
  | {
      source: "canadian_reference";
    }
  | {
      source: "explicit_zero";
    };

export type OasFullAmountAt65Config =
  | {
      source: "configured_amount";
      monthlyAmountToday: number;
      effectiveDate: string;
    }
  | {
      source: "canadian_reference";
    };

export type OasEligibilityConfig =
  | { mode: "full" | "none" }
  | {
      mode: "partial";
      qualifyingResidenceYearsAfter18: number;
    };

export type GovernmentBenefitsConfig = {
  cpp: {
    startAge: number;
    indexingRate: number;
    amountAt65: CppAmountAt65Config;
  };
  oas: {
    startAge: number;
    indexingRate: number;
    fullAmountAt65: OasFullAmountAt65Config;
    eligibility: OasEligibilityConfig;
  };
};

export type CareerPhaseConfig = {
  /** Use this saved phase's historical spending deductions throughout this career phase. */
  spendingExceptionPhaseId?: string;
  id: string;
  label: string;
  kind: "accumulation" | "coast" | "barista";
  startAge: number;
  endAge: number;
  annualGrowth: number;
  employment:
    | { mode: "gross_estimate"; annualGrossToday: number }
    | { mode: "net_override"; annualNetCashToday: number; annualTaxableEmploymentIncomeToday: number; annualEligibleEarnedIncomeToday: number };
  annualPensionAdjustmentToday: number;
  annualOtherRoomReductionToday: number;
  essentialMultiplier: number;
  discretionaryMultiplier: number;
  surplusInvesting: "retain_as_cash" | "configured";
  contributions: Array<{
    accountId: string;
    monthlyAmountToday: number;
    funding: ContributionFunding;
    employerMonthlyAmountToday: number;
    requirement: "required" | "optional";
    sourceDescription: string;
  }>;
};

export type CareerTransitionConfig = {
  transitionAge: number;
  retirementAge: number;
  cppBenefitMultiplier: number;
  phases: CareerPhaseConfig[];
};

export type ComparisonScenarioConfig = {
  careerTransition?: CareerTransitionConfig;
  id: string;
  label: string;
  spending: Array<{
    phaseId: string;
    adjustment:
      | { mode: "annual_lifestyle_budget"; annualAmountToday: number }
      | { mode: "multipliers"; essentialMultiplier: number; discretionaryMultiplier: number };
  }>;
  personalContributions: Array<{
    target: { mode: "personal_investing" } | { mode: "account"; accountId: string };
    phaseId: string;
    monthlyAmountToday: number;
  }>;
  contributionPolicy: "configured_fixed_plan" | "cash_constrained";
};

export type PlannerConfig = {
  retirementDrawdown?: RetirementDrawdown;
  scenarioComparison?: ComparisonScenarioConfig[];
  configurationMode: "simple" | "advanced";
  currentAge: number;
  retirementAge: number;
  projectionEndAge: number;
  governmentBenefits?: GovernmentBenefitsConfig;
  cppStartAge?: number;
  oasStartAge?: number;
  cppMonthlyAmountAt65?: number;
  oasMonthlyAmountAt65?: number;
  retirementGoal: number;
  retirementRequirement: {
    minimumEndingFinancialAssetsToday: number;
    source: "explicit_configuration" | "compatibility_default";
  };
  rrifMinimumWithdrawals: PlannerRrifMinimumWithdrawalsConfig;
  nonRegisteredTaxation: PlannerNonRegisteredTaxationConfig;
  tax: PlannerTaxConfig;
  transactionTrailingMonths: number;
  employmentIncomePhases?: EmploymentIncomePhaseConfig[];
  spendingPhases?: SpendingPhaseConfig[];
  historicalSpendingExceptions?: Array<{
    transactionId: number;
    /** Omitted means every spending phase. */
    spendingPhaseIds?: string[];
  }>;
  returnScenario?: ReturnScenarioConfig;
  accountMappings: Record<string, AccountMapping>;
  registeredRoom?: RegisteredRoomConfig;
  savingsPolicy?: SavingsPolicyConfig;
  primaryResidence?: PrimaryResidenceConfig;
  projectionAccounts?: Record<string, ProjectionAccountConfig>;
  registeredAccountRoom?: RegisteredAccountRoomInput;
  contributionWaterfall?: Omit<ContributionWaterfallInput, "mode">;
  surplusAllocation?: SurplusAllocationPolicyInput;
  categoryMappings: Record<string, CategoryMapping>;
  assumptions: PlannerAssumptions;
  futureEvents: ProjectionEventInput[];
};
