import { expenseDueDates } from "./expense-schedule";
import type { ScheduledExpensePayment } from "./types";
import { parseSpendingCapacityRequest, scaleRetirementSpending, solveSpendingCapacity, type SpendingEvaluation } from "./spending-capacity";
import type {
  AccountType,
  AccountBalanceMovement,
  FundingFailure,
  AnnualTaxResult,
  AnnualProjection,
  AssetAllocation,
  BalanceBreakdown,
  AccountContributionDetail,
  ContributionBreakdown,
  ContributionPhase,
  EmploymentIncomePhase,
  FinancialAccountInput,
  FinancialAssetsBridge,
  GovernmentBenefitCalculationSummary,
  IncomeBreakdown,
  LiabilityInput,
  LiabilityScheduleBreakdown,
  NetWorthBridge,
  NonFinancialAssetInput,
  OutflowBreakdown,
  ProjectionCompletion,
  ProjectionInputs,
  ProjectionObservation,
  ProjectionResult,
  ProjectionView,
  RegisteredProgramAnnualBreakdown,
  RrifAnnualAggregate,
  RetirementSnapshot,
  SavingsPolicyBreakdown,
  SavingsPolicyTotals,
  SpendingPhase,
  SurplusAllocationBreakdown,
  SurplusAllocationTotals,
  WithdrawalBreakdown,
} from "./types";
import { validateProjectionInputs } from "./types";
import {
  solveRetirementRequirement,
} from "./retirement-requirement";
import {
  cppClaimRules,
  oasClaimRules,
} from "@/src/domain/defaults/canadian-public-benefits";
import { CANADIAN_TAX_REFERENCE_URLS } from "@/src/domain/defaults/canadian-tax-2026";
import {
  RRSP_EARNED_INCOME_RATE,
  RRSP_ANNUAL_LIMITS,
  RRSP_FORMULA_REFERENCE_URL,
  TFSA_ANNUAL_LIMITS,
  TFSA_WITHDRAWAL_REFERENCE_URL,
  rrspAnnualCap,
  tfsaAnnualLimit,
} from "@/src/domain/defaults/canadian-registered-account-room";
import {
  centDifference,
  monetaryValue,
} from "./monetary-reconciliation";
import { monthlyLiabilityInterestRate, resolveLiabilityTerm } from "./liability-interest";
import {
  addCanadianTaxIncome,
  annualCanadianTaxResult,
  canadianTaxPosition,
  cloneCanadianTaxYearState,
  createCanadianTaxYearState,
  recognizeCanadianProjectionTax,
  type CanadianTaxYearState,
} from "./canadian-tax-ledger";
import {
  settleWithdrawalFunding,
  solveTaxableWithdrawal,
  type WithdrawalFundingResult,
} from "./taxable-withdrawal";
import {
  NON_REGISTERED_TAX_LIMITATIONS,
  cloneNonRegisteredSimulationState,
  commitNonRegisteredDisposition,
  createNonRegisteredSimulationState,
  depositNonRegistered,
  nonRegisteredAnnualAggregate,
  nonRegisteredTreatment,
  previewNonRegisteredDisposition,
  recordNonRegisteredReturn,
  type NonRegisteredSimulationState,
} from "./non-registered-taxation";
import {
  beginRrifCalendarYear,
  cloneRrifSimulationState,
  convertRrspAccounts,
  createRrifSimulationState,
  recordForcedRrifWithdrawal,
  recordOrdinaryRrifWithdrawal,
  registeredAccounts,
  remainingRrifMinimum,
  rrifAnnualAggregate,
  rrifCalculationSummary,
  rrifLifecycleForAccount,
  type RrifSimulationState,
} from "./rrif";
import {
  buildInflationFactors,
  resolveMonthlyReturn,
} from "./return-path";
import { validateReturnPathProjectionInputs } from "./return-path-model";

const MONTHS_PER_YEAR = 12;
const AGE_TOLERANCE = 1e-6;
const ZERO_ALLOCATION: AssetAllocation = { cash: 0, fixedIncome: 0, equity: 0 };

function resolveTaxCoverage(inputs: ProjectionInputs) {
  if (inputs.tax.mode === "flat_compatibility") {
    return {
      status: "flat_tax_compatibility" as const,
      supportedComplete: false,
    };
  }
  if (inputs.rrifMinimumWithdrawals.mode !== "statutory") {
    return {
      status: "canadian_annual_rrif_compatibility" as const,
      supportedComplete: false,
    };
  }
  if (inputs.nonRegisteredTaxation.mode !== "simplified_canadian") {
    return {
      status:
        "canadian_annual_rrif_statutory_non_registered_compatibility" as const,
      supportedComplete: false,
    };
  }
  return {
    status: "complete_supported_deterministic_model" as const,
    supportedComplete: true,
  };
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function monthlyRate(annualRate: number): number {
  return Math.pow(1 + annualRate, 1 / MONTHS_PER_YEAR) - 1;
}

function indexedFactor(annualRate: number, month: number): number {
  return Math.pow(1 + annualRate, month / MONTHS_PER_YEAR);
}

function phaseMonth(endAge: number, startAge: number): number {
  return Math.max(0, Math.round((endAge - startAge) * MONTHS_PER_YEAR));
}

function activeEmploymentPhase(
  phases: EmploymentIncomePhase[],
  workingAge: number,
): EmploymentIncomePhase | undefined {
  return phases.find(
    (phase) =>
      workingAge >= phase.startAge - AGE_TOLERANCE &&
      workingAge < phase.endAge - AGE_TOLERANCE,
  );
}

function activeContributionPhase(
  phases: ContributionPhase[],
  workingAge: number,
): ContributionPhase | undefined {
  return phases.find(
    (phase) =>
      workingAge >= phase.startAge - AGE_TOLERANCE &&
      workingAge < phase.endAge - AGE_TOLERANCE,
  );
}

function activeSpendingPhase(
  phases: SpendingPhase[],
  workingAge: number,
): SpendingPhase | undefined {
  return phases.find(
    (phase) =>
      workingAge >= phase.startAge - AGE_TOLERANCE &&
      workingAge < phase.endAge - AGE_TOLERANCE,
  );
}

function lastDayOfMonth(calendarYear: number, calendarMonth: number): string {
  return new Date(Date.UTC(calendarYear, calendarMonth, 0)).toISOString().slice(0, 10);
}

type LiabilityPaymentDemand = {
  liabilityId: string;
  schedule: LiabilityScheduleBreakdown;
  cashPayment: number;
};

function buildLiabilityPaymentDemand(
  liability: LiabilityInput,
  openingBalance: number,
  projectionMonth: number,
  calendarMonthKey: string,
): LiabilityPaymentDemand {
  let interest = 0;
  let regularPayment = 0;
  let principal = 0;
  let lumpSumPrincipal = 0;
  let closingBalance = openingBalance;

  if (
    openingBalance > 0 &&
    liability.treatment.mode === "payoff_at_projection_start" &&
    projectionMonth === 1
  ) {
    regularPayment = openingBalance;
    principal = openingBalance;
    closingBalance = 0;
  } else if (liability.treatment.mode === "amortizing") {
    const configuredLumpSum = liability.treatment.lumpSumPayments
      .filter((payment) => payment.date.slice(0, 7) === calendarMonthKey)
      .reduce((total, payment) => total + payment.amount, 0);

    if (openingBalance <= 0 && configuredLumpSum > 0) {
      throw new Error(
        `Lump-sum payment for liability ${liability.id} occurs after its projected payoff`,
      );
    }
    if (openingBalance > 0) {
      const term = resolveLiabilityTerm(liability.treatment, calendarMonthKey);
      if (!term) throw new Error(`Missing liability term coverage for ${liability.id} in ${calendarMonthKey}`);
      interest =
        openingBalance *
        monthlyLiabilityInterestRate(
          term.annualInterestRate,
          term.interestRateConvention,
        );
      if (term.regularPayment.monthlyEquivalent <= interest) {
        throw new Error(`Regular payment for liability ${liability.id} must exceed monthly interest in ${calendarMonthKey}`);
      }
      regularPayment = Math.min(
        term.regularPayment.monthlyEquivalent,
        openingBalance + interest,
      );
      principal = Math.max(0, regularPayment - interest);
      const afterRegular =
        openingBalance + interest - regularPayment;
      if (configuredLumpSum > afterRegular + 0.01) {
        throw new Error(
          `Lump-sum payment for liability ${liability.id} exceeds its remaining projected principal`,
        );
      }
      lumpSumPrincipal = Math.min(
        configuredLumpSum,
        Math.max(0, afterRegular),
      );
      closingBalance = Math.max(
        0,
        afterRegular - lumpSumPrincipal,
      );
    }
  }

  if (closingBalance <= 0.005) closingBalance = 0;
  return {
    liabilityId: liability.id,
    schedule: {
      openingBalance,
      interest,
      regularPayment,
      principal,
      lumpSumPrincipal,
      closingBalance,
    },
    cashPayment: regularPayment + lumpSumPrincipal,
  };
}

export function cppClaimFactor(startAge: number): number {
  if (startAge < cppClaimRules.standardAge) {
    return Math.max(
      0,
      1 -
        (cppClaimRules.standardAge - startAge) *
          MONTHS_PER_YEAR *
          cppClaimRules.reductionPerMonth,
    );
  }
  return (
    1 +
    (startAge - cppClaimRules.standardAge) *
      MONTHS_PER_YEAR *
      cppClaimRules.increasePerMonth
  );
}

export function oasClaimFactor(startAge: number): number {
  return (
    1 +
    Math.max(0, startAge - oasClaimRules.earliestAge) *
      MONTHS_PER_YEAR *
      oasClaimRules.increasePerMonth
  );
}

function governmentBenefitSummary(
  inputs: ProjectionInputs,
): GovernmentBenefitCalculationSummary {
  const cppFactor = cppClaimFactor(inputs.person.cpp.startAge);
  const cppMonthly =
    inputs.person.cpp.monthlyAmountAt65Today * cppFactor;
  const oasFactor = oasClaimFactor(inputs.person.oas.startAge);
  const oasMonthly =
    inputs.person.oas.fullMonthlyAmountAt65Today *
    inputs.person.oas.eligibility.fraction *
    oasFactor;
  return {
    cpp: {
      baseMonthlyAmountAt65Today: inputs.person.cpp.monthlyAmountAt65Today,
      claimAge: inputs.person.cpp.startAge,
      claimFactor: cppFactor,
      monthlyAmountAtClaimToday: cppMonthly,
      annualAmountAtClaimToday: cppMonthly * MONTHS_PER_YEAR,
    },
    oas: {
      fullBaseMonthlyAmountAt65Today:
        inputs.person.oas.fullMonthlyAmountAt65Today,
      eligibilityMode: inputs.person.oas.eligibility.mode,
      qualifyingResidenceYearsAfter18:
        inputs.person.oas.eligibility.qualifyingResidenceYearsAfter18,
      eligibilityFraction: inputs.person.oas.eligibility.fraction,
      claimAge: inputs.person.oas.startAge,
      claimFactor: oasFactor,
      monthlyAmountAtClaimToday: oasMonthly,
      annualAmountAtClaimToday: oasMonthly * MONTHS_PER_YEAR,
      age75IncreaseRate: inputs.person.oas.age75IncreaseRate,
      monthlyAmountAfterAge75IncreaseToday:
        oasMonthly * (1 + inputs.person.oas.age75IncreaseRate),
    },
  };
}

function emptyIncome(): IncomeBreakdown {
  return { employment: 0, cpp: 0, oas: 0, pension: 0, other: 0, total: 0 };
}

function emptyWithdrawals(): WithdrawalBreakdown {
  return { cash: 0, tfsa: 0, rrspRrif: 0, nonRegistered: 0, total: 0 };
}

function emptyOutflows(): OutflowBreakdown {
  return {
    essential: 0,
    discretionary: 0,
    liabilityInterest: 0,
    liabilityPrincipal: 0,
    liabilityLumpSumPrincipal: 0,
    liabilityCashPayment: 0,
    oneTime: 0,
    tax: 0,
    oasRecoveryTax: 0,
    contributions: 0,
    unmetRequiredOutflow: 0,
    unmetSpending: 0,
    total: 0,
  };
}

function emptyContributions(): ContributionBreakdown {
  return {
    planned: 0,
    allowed: 0,
    surplusFunded: 0,
    sourceAccount: 0,
    redirected: 0,
    cashFunded: 0,
    incomeWithheld: 0,
    unallocatedCashFunded: 0,
    unallocatedIncomeWithheld: 0,
    unallocated: 0,
    total: 0,
  };
}

function emptyAccountContributionDetail(): AccountContributionDetail {
  return {
    plannedFromAccount: 0,
    depositedIntoAccount: 0,
    sourceAccountDeposit: 0,
    redirectedOut: 0,
    redirectedIn: 0,
    surplusFundedDeposit: 0,
    cashFunded: 0,
    incomeWithheld: 0,
    unallocatedFromAccount: 0,
  };
}

function emptyRegisteredProgram(): RegisteredProgramAnnualBreakdown {
  return {
    openingRoom: 0,
    annualNewRoom: 0,
    withdrawalRoomRestored: 0,
    previousYearEligibleEarnedIncome: 0,
    earnedIncomeRate: 0,
    annualCap: 0,
    pensionAdjustment: 0,
    otherRoomReduction: 0,
    grossGeneratedRoom: 0,
    plannedContributions: 0,
    allowedContributions: 0,
    redirectedIn: 0,
    redirectedOut: 0,
    surplusFundedContributions: 0,
    unallocatedContributions: 0,
    closingRoom: 0,
    carryForwardUnusedRoom: true,
    sourceKind: "starting_room",
  };
}

function emptyBalances(): BalanceBreakdown {
  return {
    cash: 0,
    tfsa: 0,
    rrspRrif: 0,
    nonRegistered: 0,
    financialAssets: 0,
    retirementFundingAssets: 0,
    residenceValue: 0,
    otherNonFinancialAssets: 0,
    totalNonFinancialAssets: 0,
    totalAssets: 0,
    mortgageBalance: 0,
    otherLiabilities: 0,
    totalLiabilities: 0,
    homeEquity: 0,
    totalNetWorth: 0,
  };
}

function emptySurplusAllocation(): SurplusAllocationBreakdown {
  return {
    generated: 0,
    reserveRefill: 0,
    retainedAsCash: 0,
    redirected: 0,
    reserveTarget: 0,
  };
}

function emptySurplusTotals(): SurplusAllocationTotals {
  return {
    generated: 0,
    reserveRefill: 0,
    retainedAsCash: 0,
    redirected: 0,
    accountAllocations: {},
  };
}

function emptySavingsPolicy(): SavingsPolicyBreakdown {
  return {
    positiveCashAvailable: 0,
    personalPlanned: 0,
    personalAllowed: 0,
    personalUnallocated: 0,
    personalRetainedAsCash: 0,
    reservePlanned: 0,
    reserveFunded: 0,
    reserveRetainedAsCash: 0,
    reserveRedirected: 0,
    reserveUnfunded: 0,
    workplacePlanned: 0,
    workplaceAllowed: 0,
    workplaceUnallocated: 0,
    operatingCashTarget: 0,
    operatingCashBalance: 0,
    combinedReserveTarget: 0,
    combinedReserveBalance: 0,
    targetFundingRetained: 0,
    unplannedCashRetained: 0,
    unplannedCashSwept: 0,
    operatingTargetUnfunded: 0,
    reserveTargetUnfunded: 0,
    totalInvestmentDeposits: 0,
  };
}

function emptySavingsTotals(): SavingsPolicyTotals {
  return {
    ...emptySavingsPolicy(),
    accountSweepAllocations: {},
  };
}

function snapshotSpendableCash(cash: NonNullable<ProjectionView["spendableCash"]>) {
  const rounded = Object.fromEntries(Object.entries(cash).map(([key, value]) =>
    [key, round(value)])) as NonNullable<ProjectionView["spendableCash"]>;
  rounded.netAvailable = round(rounded.grossInflow - rounded.taxes);
  rounded.retainedOrReinvested = round(rounded.netAvailable - rounded.consumption - rounded.otherFundedOutflows);
  return rounded;
}

function emptyView(): ProjectionView {
  return {
    income: emptyIncome(),
    withdrawals: emptyWithdrawals(),
    outflows: emptyOutflows(),
    contributions: emptyContributions(),
    balances: emptyBalances(),
    accountBalances: {},
    nonFinancialAssetValues: {},
    liabilityBalances: {},
    liabilitySchedules: {},
    accountContributions: {},
    accountContributionDetails: {},
    registeredAccountRoom: {
      tfsa: emptyRegisteredProgram(),
      rrsp: emptyRegisteredProgram(),
    },
    surplusAllocation: emptySurplusAllocation(),
    savingsPolicy: emptySavingsPolicy(),
    accountSurplusAllocations: {},
    accountSweepAllocations: {},
    allocation: { ...ZERO_ALLOCATION },
  };
}

function emptyBridge(startingFinancialAssets: number): FinancialAssetsBridge {
  return {
    startingFinancialAssets,
    employmentNetCash: 0,
    publicBenefitsAndPension: 0,
    otherInflows: 0,
    incomeWithheldContributions: 0,
    investmentReturns: 0,
    essentialSpending: 0,
    discretionarySpending: 0,
    liabilityCashPayments: 0,
    oneTimeOutflows: 0,
    taxes: 0,
    endingFinancialAssets: 0,
  };
}

function emptyNetWorthBridge(
  startingFinancialAssets: number,
  startingNonFinancialAssets: number,
  startingLiabilities: number,
): NetWorthBridge {
  return {
    startingFinancialAssets,
    startingNonFinancialAssets,
    startingLiabilities,
    externalNetCashInflows: 0,
    incomeWithheldContributions: 0,
    investmentReturns: 0,
    nonFinancialAssetAppreciation: 0,
    nonDebtEssentialSpending: 0,
    discretionarySpending: 0,
    liabilityInterest: 0,
    liabilityPrincipalPayments: 0,
    liabilityPrincipalReduction: 0,
    taxes: 0,
    oneTimeConsumptionOutflows: 0,
    endingNetWorth: 0,
  };
}

function bridgeDifferenceInCents(
  bridge: FinancialAssetsBridge,
): number {
  return centDifference(
    [
      bridge.startingFinancialAssets,
      bridge.employmentNetCash,
      bridge.publicBenefitsAndPension,
      bridge.otherInflows,
      bridge.incomeWithheldContributions,
      bridge.investmentReturns,
    ],
    [
      bridge.essentialSpending,
      bridge.discretionarySpending,
      bridge.liabilityCashPayments,
      bridge.oneTimeOutflows,
      bridge.taxes,
      bridge.endingFinancialAssets,
    ],
  );
}

function netWorthBridgeDifferenceInCents(
  bridge: NetWorthBridge,
): number {
  return centDifference(
    [
      bridge.startingFinancialAssets,
      bridge.startingNonFinancialAssets,
      bridge.externalNetCashInflows,
      bridge.incomeWithheldContributions,
      bridge.investmentReturns,
      bridge.nonFinancialAssetAppreciation,
      bridge.liabilityPrincipalReduction,
    ],
    [
      bridge.startingLiabilities,
      bridge.nonDebtEssentialSpending,
      bridge.discretionarySpending,
      bridge.liabilityInterest,
      bridge.liabilityPrincipalPayments,
      bridge.taxes,
      bridge.oneTimeConsumptionOutflows,
      bridge.endingNetWorth,
    ],
  );
}

function addWithdrawal(target: WithdrawalBreakdown, accountType: AccountType, amount: number): void {
  if (accountType === "cash") target.cash += amount;
  if (accountType === "tfsa") target.tfsa += amount;
  if (accountType === "rrsp_rrif") target.rrspRrif += amount;
  if (accountType === "non_registered") target.nonRegistered += amount;
  target.total += amount;
}

function balanceSheet(
  accounts: FinancialAccountInput[],
  balances: Map<string, number>,
  nonFinancialAssets: NonFinancialAssetInput[] = [],
  nonFinancialAssetValues: Map<string, number> = new Map(),
  liabilities: LiabilityInput[] = [],
  liabilityBalances: Map<string, number> = new Map(),
): BalanceBreakdown {
  const result = emptyBalances();
  for (const account of accounts) {
    const balance = balances.get(account.id) ?? 0;
    if (account.type === "cash") result.cash += balance;
    if (account.type === "tfsa") result.tfsa += balance;
    if (account.type === "rrsp_rrif") result.rrspRrif += balance;
    if (account.type === "non_registered") result.nonRegistered += balance;
  }
  result.financialAssets = result.cash + result.tfsa + result.rrspRrif + result.nonRegistered;
  result.retirementFundingAssets = result.financialAssets;
  for (const asset of nonFinancialAssets) {
    const value = nonFinancialAssetValues.get(asset.id) ?? asset.openingValue;
    if (asset.type === "primary_residence") {
      result.residenceValue += value;
    } else {
      result.otherNonFinancialAssets += value;
    }
  }
  result.totalNonFinancialAssets =
    result.residenceValue + result.otherNonFinancialAssets;
  result.totalAssets =
    result.financialAssets + result.totalNonFinancialAssets;
  for (const liability of liabilities) {
    const balance =
      liabilityBalances.get(liability.id) ?? liability.openingBalance;
    if (liability.role === "primary_mortgage") {
      result.mortgageBalance += balance;
    } else {
      result.otherLiabilities += balance;
    }
  }
  result.totalLiabilities =
    result.mortgageBalance + result.otherLiabilities;
  result.homeEquity =
    result.residenceValue - result.mortgageBalance;
  result.totalNetWorth = result.totalAssets - result.totalLiabilities;
  return result;
}

function accountAllocation(
  accounts: FinancialAccountInput[],
  balances: Map<string, number>,
): AssetAllocation {
  const result = { ...ZERO_ALLOCATION };
  for (const account of accounts) {
    const balance = balances.get(account.id) ?? 0;
    result.cash += balance * account.allocation.cash;
    result.fixedIncome += balance * account.allocation.fixedIncome;
    result.equity += balance * account.allocation.equity;
  }
  return result;
}

function snapshotAccountBalances(
  accounts: FinancialAccountInput[],
  balances: Map<string, number>,
): Record<string, number> {
  return Object.fromEntries(accounts.map((account) => [account.id, balances.get(account.id) ?? 0]));
}

function snapshotValues<T extends { id: string }>(
  items: T[],
  values: Map<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    items.map((item) => [item.id, values.get(item.id) ?? 0]),
  );
}

function snapshotView(
  flow: ProjectionView,
  accounts: FinancialAccountInput[],
  balances: Map<string, number>,
  nonFinancialAssets: NonFinancialAssetInput[],
  nonFinancialAssetValues: Map<string, number>,
  liabilities: LiabilityInput[],
  liabilityBalances: Map<string, number>,
  factor: number,
  nominalLiabilitySchedules: ProjectionView["liabilitySchedules"] =
    flow.liabilitySchedules,
): ProjectionView {
  const divide = (value: number) => round(value / factor);
  const balancesAtSnapshot = balanceSheet(
    accounts,
    balances,
    nonFinancialAssets,
    nonFinancialAssetValues,
    liabilities,
    liabilityBalances,
  );
  const accountBalancesAtSnapshot = snapshotAccountBalances(accounts, balances);
  const nonFinancialAssetValuesAtSnapshot = snapshotValues(
    nonFinancialAssets,
    nonFinancialAssetValues,
  );
  const liabilityBalancesAtSnapshot = snapshotValues(
    liabilities,
    liabilityBalances,
  );
  const allocationAtSnapshot = accountAllocation(accounts, balances);
  const displayedBalances = {
    cash: divide(balancesAtSnapshot.cash),
    tfsa: divide(balancesAtSnapshot.tfsa),
    rrspRrif: divide(balancesAtSnapshot.rrspRrif),
    nonRegistered: divide(balancesAtSnapshot.nonRegistered),
    residenceValue: divide(balancesAtSnapshot.residenceValue),
    otherNonFinancialAssets: divide(
      balancesAtSnapshot.otherNonFinancialAssets,
    ),
    mortgageBalance: divide(balancesAtSnapshot.mortgageBalance),
    otherLiabilities: divide(balancesAtSnapshot.otherLiabilities),
  };
  const financialAssets = round(
    displayedBalances.cash +
      displayedBalances.tfsa +
      displayedBalances.rrspRrif +
      displayedBalances.nonRegistered,
  );
  const totalNonFinancialAssets = round(
    displayedBalances.residenceValue +
      displayedBalances.otherNonFinancialAssets,
  );
  const totalAssets = round(
    financialAssets + totalNonFinancialAssets,
  );
  const totalLiabilities = round(
    displayedBalances.mortgageBalance +
      displayedBalances.otherLiabilities,
  );
  return {
    ...(flow.spendableCash ? { spendableCash: snapshotSpendableCash(flow.spendableCash) } : {}),
    income: {
      employment: round(flow.income.employment),
      cpp: round(flow.income.cpp),
      oas: round(flow.income.oas),
      pension: round(flow.income.pension),
      other: round(flow.income.other),
      total: round(flow.income.total),
    },
    withdrawals: {
      cash: round(flow.withdrawals.cash),
      tfsa: round(flow.withdrawals.tfsa),
      rrspRrif: round(flow.withdrawals.rrspRrif),
      nonRegistered: round(flow.withdrawals.nonRegistered),
      total: round(flow.withdrawals.total),
    },
    outflows: {
      essential: round(flow.outflows.essential),
      discretionary: round(flow.outflows.discretionary),
      liabilityInterest: round(flow.outflows.liabilityInterest),
      liabilityPrincipal: round(flow.outflows.liabilityPrincipal),
      liabilityLumpSumPrincipal: round(
        flow.outflows.liabilityLumpSumPrincipal,
      ),
      liabilityCashPayment: round(
        flow.outflows.liabilityCashPayment,
      ),
      oneTime: round(flow.outflows.oneTime),
      tax: round(flow.outflows.tax),
      oasRecoveryTax: round(flow.outflows.oasRecoveryTax),
      contributions: round(flow.outflows.contributions),
      unmetRequiredOutflow: round(
        flow.outflows.unmetRequiredOutflow,
      ),
      unmetSpending: round(flow.outflows.unmetSpending),
      total: round(flow.outflows.total),
    },
    contributions: {
      planned: round(flow.contributions.planned),
      allowed: round(flow.contributions.allowed),
      surplusFunded: round(flow.contributions.surplusFunded),
      sourceAccount: round(flow.contributions.sourceAccount),
      redirected: round(flow.contributions.redirected),
      cashFunded: round(flow.contributions.cashFunded),
      incomeWithheld: round(flow.contributions.incomeWithheld),
      unallocatedCashFunded: round(flow.contributions.unallocatedCashFunded),
      unallocatedIncomeWithheld: round(
        flow.contributions.unallocatedIncomeWithheld,
      ),
      unallocated: round(flow.contributions.unallocated),
      total: round(flow.contributions.total),
    },
    balances: {
      ...displayedBalances,
      financialAssets,
      retirementFundingAssets: financialAssets,
      totalNonFinancialAssets,
      totalAssets,
      totalLiabilities,
      homeEquity: round(
        displayedBalances.residenceValue -
          displayedBalances.mortgageBalance,
      ),
      totalNetWorth: round(totalAssets - totalLiabilities),
    },
    accountBalances: Object.fromEntries(
      Object.entries(accountBalancesAtSnapshot).map(([id, balance]) => [id, divide(balance)]),
    ),
    nonFinancialAssetValues: Object.fromEntries(
      Object.entries(nonFinancialAssetValuesAtSnapshot).map(
        ([id, value]) => [id, divide(value)],
      ),
    ),
    liabilityBalances: Object.fromEntries(
      Object.entries(liabilityBalancesAtSnapshot).map(([id, value]) => [
        id,
        divide(value),
      ]),
    ),
    liabilitySchedules: Object.fromEntries(
      Object.entries(nominalLiabilitySchedules).map(([id, schedule]) => {
        const openingBalance = divide(schedule.openingBalance);
        const interest = divide(schedule.interest);
        const regularPayment = divide(schedule.regularPayment);
        const lumpSumPrincipal = divide(schedule.lumpSumPrincipal);
        return [
          id,
          {
            openingBalance,
            interest,
            regularPayment,
            principal: round(regularPayment - interest),
            lumpSumPrincipal,
            closingBalance: round(
              openingBalance +
                interest -
                regularPayment -
                lumpSumPrincipal,
            ),
          } satisfies LiabilityScheduleBreakdown,
        ];
      }),
    ),
    accountContributions: Object.fromEntries(
      Object.entries(flow.accountContributions).map(([id, amount]) => [id, round(amount)]),
    ),
    accountContributionDetails: Object.fromEntries(
      Object.entries(flow.accountContributionDetails).map(([id, detail]) => [
        id,
        Object.fromEntries(
          Object.entries(detail).map(([key, amount]) => [key, round(amount)]),
        ) as AccountContributionDetail,
      ]),
    ),
    registeredAccountRoom: {
      tfsa: { ...flow.registeredAccountRoom.tfsa },
      rrsp: { ...flow.registeredAccountRoom.rrsp },
    },
    surplusAllocation: {
      generated: round(flow.surplusAllocation.generated),
      reserveRefill: round(flow.surplusAllocation.reserveRefill),
      retainedAsCash: round(flow.surplusAllocation.retainedAsCash),
      redirected: round(flow.surplusAllocation.redirected),
      reserveTarget: round(flow.surplusAllocation.reserveTarget),
    },
    savingsPolicy: Object.fromEntries(
      Object.entries(flow.savingsPolicy).map(([key, value]) => [
        key,
        round(value),
      ]),
    ) as SavingsPolicyBreakdown,
    accountSurplusAllocations: Object.fromEntries(
      Object.entries(flow.accountSurplusAllocations).map(([id, amount]) => [
        id,
        round(amount),
      ]),
    ),
    accountSweepAllocations: Object.fromEntries(
      Object.entries(flow.accountSweepAllocations).map(([id, amount]) => [
        id,
        round(amount),
      ]),
    ),
    allocation: {
      cash: divide(allocationAtSnapshot.cash),
      fixedIncome: divide(allocationAtSnapshot.fixedIncome),
      equity: divide(allocationAtSnapshot.equity),
    },
  };
}

function addMonthlyFlow(target: ProjectionView, monthly: ProjectionView, factor: number): void {
  if (monthly.spendableCash) {
    target.spendableCash ??= Object.fromEntries(Object.keys(monthly.spendableCash).map((key) => [key, 0])) as NonNullable<ProjectionView["spendableCash"]>;
    for (const key of Object.keys(monthly.spendableCash) as Array<keyof NonNullable<ProjectionView["spendableCash"]>>) {
      target.spendableCash[key] += monthly.spendableCash[key] / factor;
    }
  }
  for (const key of Object.keys(monthly.income) as Array<keyof IncomeBreakdown>) {
    target.income[key] += monthly.income[key] / factor;
  }
  for (const key of Object.keys(monthly.withdrawals) as Array<keyof WithdrawalBreakdown>) {
    target.withdrawals[key] += monthly.withdrawals[key] / factor;
  }
  for (const key of Object.keys(monthly.outflows) as Array<keyof OutflowBreakdown>) {
    target.outflows[key] += monthly.outflows[key] / factor;
  }
  for (const key of Object.keys(monthly.contributions) as Array<keyof ContributionBreakdown>) {
    target.contributions[key] += monthly.contributions[key] / factor;
  }
  const savingsPointFields: Array<keyof SavingsPolicyBreakdown> = [
    "operatingCashTarget",
    "operatingCashBalance",
    "combinedReserveTarget",
    "combinedReserveBalance",
    "operatingTargetUnfunded",
    "reserveTargetUnfunded",
  ];
  for (const key of Object.keys(monthly.savingsPolicy) as Array<
    keyof SavingsPolicyBreakdown
  >) {
    if (savingsPointFields.includes(key)) {
      target.savingsPolicy[key] = monthly.savingsPolicy[key] / factor;
    } else {
      target.savingsPolicy[key] += monthly.savingsPolicy[key] / factor;
    }
  }
  for (const [accountId, amount] of Object.entries(monthly.accountContributions)) {
    target.accountContributions[accountId] =
      (target.accountContributions[accountId] ?? 0) + amount / factor;
  }
  for (const [accountId, detail] of Object.entries(
    monthly.accountContributionDetails,
  )) {
    const targetDetail =
      target.accountContributionDetails[accountId] ??
      (target.accountContributionDetails[accountId] =
        emptyAccountContributionDetail());
    for (const key of Object.keys(detail) as Array<
      keyof AccountContributionDetail
    >) {
      targetDetail[key] += detail[key] / factor;
    }
  }
  for (const [liabilityId, schedule] of Object.entries(
    monthly.liabilitySchedules,
  )) {
    const targetSchedule =
      target.liabilitySchedules[liabilityId] ??
      (target.liabilitySchedules[liabilityId] = {
        openingBalance: schedule.openingBalance / factor,
        interest: 0,
        regularPayment: 0,
        principal: 0,
        lumpSumPrincipal: 0,
        closingBalance: schedule.closingBalance / factor,
      });
    targetSchedule.interest += schedule.interest / factor;
    targetSchedule.regularPayment +=
      schedule.regularPayment / factor;
    targetSchedule.principal += schedule.principal / factor;
    targetSchedule.lumpSumPrincipal +=
      schedule.lumpSumPrincipal / factor;
    targetSchedule.closingBalance = schedule.closingBalance / factor;
  }
  for (const program of ["tfsa", "rrsp"] as const) {
    const source = monthly.registeredAccountRoom[program];
    const destination = target.registeredAccountRoom[program];
    const flowFields: Array<keyof RegisteredProgramAnnualBreakdown> = [
      "annualNewRoom",
      "withdrawalRoomRestored",
      "plannedContributions",
      "allowedContributions",
      "redirectedIn",
      "redirectedOut",
      "surplusFundedContributions",
      "unallocatedContributions",
    ];
    for (const key of flowFields) {
      const value = source[key];
      if (typeof value === "number") {
        (destination[key] as number) += value;
      }
    }
    const pointFields: Array<keyof RegisteredProgramAnnualBreakdown> = [
      "openingRoom",
      "previousYearEligibleEarnedIncome",
      "annualCap",
      "pensionAdjustment",
      "otherRoomReduction",
      "grossGeneratedRoom",
    ];
    for (const key of pointFields) {
      const value = source[key];
      if (typeof value === "number" && value !== 0) {
        (destination[key] as number) = value;
      }
    }
    destination.earnedIncomeRate = source.earnedIncomeRate;
    destination.closingRoom = source.closingRoom;
    destination.carryForwardUnusedRoom = source.carryForwardUnusedRoom;
    destination.sourceKind = source.sourceKind;
  }
  target.surplusAllocation.generated +=
    monthly.surplusAllocation.generated / factor;
  target.surplusAllocation.reserveRefill +=
    monthly.surplusAllocation.reserveRefill / factor;
  target.surplusAllocation.retainedAsCash +=
    monthly.surplusAllocation.retainedAsCash / factor;
  target.surplusAllocation.redirected +=
    monthly.surplusAllocation.redirected / factor;
  target.surplusAllocation.reserveTarget =
    monthly.surplusAllocation.reserveTarget / factor;
  for (const [accountId, amount] of Object.entries(
    monthly.accountSurplusAllocations,
  )) {
    target.accountSurplusAllocations[accountId] =
      (target.accountSurplusAllocations[accountId] ?? 0) + amount / factor;
  }
  for (const [accountId, amount] of Object.entries(
    monthly.accountSweepAllocations,
  )) {
    target.accountSweepAllocations[accountId] =
      (target.accountSweepAllocations[accountId] ?? 0) + amount / factor;
  }
}

function addSavingsTotals(
  target: SavingsPolicyTotals,
  monthly: ProjectionView,
  factor: number,
): void {
  const pointFields: Array<keyof SavingsPolicyBreakdown> = [
    "operatingCashTarget",
    "operatingCashBalance",
    "combinedReserveTarget",
    "combinedReserveBalance",
    "operatingTargetUnfunded",
    "reserveTargetUnfunded",
  ];
  for (const key of Object.keys(monthly.savingsPolicy) as Array<
    keyof SavingsPolicyBreakdown
  >) {
    if (pointFields.includes(key)) {
      target[key] = monthly.savingsPolicy[key] / factor;
    } else {
      target[key] += monthly.savingsPolicy[key] / factor;
    }
  }
  for (const [accountId, amount] of Object.entries(
    monthly.accountSweepAllocations,
  )) {
    target.accountSweepAllocations[accountId] =
      (target.accountSweepAllocations[accountId] ?? 0) + amount / factor;
  }
}

function addSurplusTotals(
  target: SurplusAllocationTotals,
  monthly: ProjectionView,
  factor: number,
): void {
  target.generated += monthly.surplusAllocation.generated / factor;
  target.reserveRefill += monthly.surplusAllocation.reserveRefill / factor;
  target.retainedAsCash +=
    monthly.surplusAllocation.retainedAsCash / factor;
  target.redirected += monthly.surplusAllocation.redirected / factor;
  for (const [accountId, amount] of Object.entries(
    monthly.accountSurplusAllocations,
  )) {
    target.accountAllocations[accountId] =
      (target.accountAllocations[accountId] ?? 0) + amount / factor;
  }
}

function assertSurplusReconciled(view: ProjectionView, period: string): void {
  const generatedDifference =
    view.surplusAllocation.generated -
    view.surplusAllocation.retainedAsCash -
    view.surplusAllocation.redirected;
  const accountDifference =
    Object.values(view.accountSurplusAllocations).reduce(
      (total, value) => total + value,
      0,
    ) - view.surplusAllocation.generated;
  if (
    round(Math.abs(generatedDifference)) > 0.01 ||
    round(Math.abs(accountDifference)) > 0.01 ||
    round(
      view.surplusAllocation.reserveRefill -
        view.surplusAllocation.retainedAsCash,
    ) > 0.01
  ) {
    throw new Error(`Surplus allocation failed to reconcile for ${period}`);
  }
}

function assertBalanceSheetReconciled(
  view: ProjectionView,
  period: string,
): void {
  const balances = view.balances;
  const differencesInCents = [
    centDifference(
      [balances.financialAssets],
      [
        balances.cash,
        balances.tfsa,
        balances.rrspRrif,
        balances.nonRegistered,
      ],
    ),
    centDifference(
      [balances.totalNonFinancialAssets],
      [
        balances.residenceValue,
        balances.otherNonFinancialAssets,
      ],
    ),
    centDifference(
      [balances.totalAssets],
      [
        balances.financialAssets,
        balances.totalNonFinancialAssets,
      ],
    ),
    centDifference(
      [balances.totalLiabilities],
      [balances.mortgageBalance, balances.otherLiabilities],
    ),
    centDifference(
      [balances.homeEquity, balances.mortgageBalance],
      [balances.residenceValue],
    ),
    centDifference(
      [balances.totalNetWorth, balances.totalLiabilities],
      [balances.totalAssets],
    ),
  ];
  if (
    differencesInCents.some(
      (difference) => Math.abs(difference) > 1,
    )
  ) {
    throw new Error(`Balance sheet failed to reconcile for ${period}`);
  }
}

function assertLiabilitySchedulesReconciled(
  view: ProjectionView,
  period: string,
): void {
  for (const [liabilityId, schedule] of Object.entries(
    view.liabilitySchedules,
  )) {
    const scheduleDifferenceInCents = centDifference(
      [schedule.openingBalance, schedule.interest],
      [
        schedule.regularPayment,
        schedule.lumpSumPrincipal,
        schedule.closingBalance,
      ],
    );
    const principalDifferenceInCents = centDifference(
      [schedule.regularPayment],
      [schedule.interest, schedule.principal],
    );
    if (
      Math.abs(scheduleDifferenceInCents) > 1 ||
      Math.abs(principalDifferenceInCents) > 1 ||
      schedule.closingBalance < -0.01
    ) {
      throw new Error(
        `Liability schedule failed to reconcile for ${liabilityId} in ${period}`,
      );
    }
  }
}

function assertSurplusTotalsReconciled(
  totals: SurplusAllocationTotals,
  period: string,
): void {
  const routed =
    totals.retainedAsCash + totals.redirected;
  const allocated = Object.values(totals.accountAllocations).reduce(
    (sum, value) => sum + value,
    0,
  );
  if (
    round(Math.abs(totals.generated - routed)) > 0.01 ||
    round(Math.abs(totals.generated - allocated)) > 0.01 ||
    round(totals.reserveRefill - totals.retainedAsCash) > 0.01
  ) {
    throw new Error(
      `Surplus allocation totals failed to reconcile for ${period}`,
    );
  }
}

function assertRegisteredRoomReconciled(
  view: ProjectionView,
  period: string,
): void {
  const tfsa = view.registeredAccountRoom.tfsa;
  const rrsp = view.registeredAccountRoom.rrsp;
  const tfsaDifference =
    tfsa.openingRoom +
    tfsa.annualNewRoom +
    tfsa.withdrawalRoomRestored -
    tfsa.allowedContributions -
    tfsa.closingRoom;
  const rrspDifference =
    rrsp.openingRoom +
    rrsp.annualNewRoom -
    rrsp.allowedContributions -
    rrsp.closingRoom;
  if (
    Math.abs(tfsaDifference) > 0.01 ||
    Math.abs(rrspDifference) > 0.01
  ) {
    throw new Error(
      `Registered account room failed to reconcile for ${period}`,
    );
  }
}

function assertContributionsReconciled(
  view: ProjectionView,
  period: string,
): void {
  const plannedDifference =
    view.contributions.planned -
    view.contributions.allowed -
    view.contributions.unallocated;
  const totalDifference =
    view.contributions.total -
    view.contributions.allowed -
    view.contributions.surplusFunded;
  const fundingDifference =
    view.contributions.cashFunded +
    view.contributions.incomeWithheld -
    view.contributions.total;
  const outflowDifference =
    view.outflows.contributions - view.contributions.cashFunded;
  const accountDepositDifference =
    Object.values(view.accountContributionDetails).reduce(
      (total, detail) => total + detail.depositedIntoAccount,
      0,
    ) - view.contributions.total;
  let accountDifference = 0;
  for (const detail of Object.values(view.accountContributionDetails)) {
    accountDifference = Math.max(
      accountDifference,
      Math.abs(
        detail.depositedIntoAccount -
          detail.sourceAccountDeposit -
          detail.redirectedIn -
          detail.surplusFundedDeposit,
      ),
      detail.plannedFromAccount > 0
        ? Math.abs(
            detail.plannedFromAccount -
              detail.sourceAccountDeposit -
              detail.redirectedOut -
              detail.unallocatedFromAccount,
          )
        : 0,
    );
  }
  if (
    round(Math.abs(plannedDifference)) > 0.01 ||
    round(Math.abs(totalDifference)) > 0.01 ||
    round(Math.abs(fundingDifference)) > 0.01 ||
    round(Math.abs(outflowDifference)) > 0.01 ||
    round(Math.abs(accountDepositDifference)) > 0.01 ||
    round(accountDifference) > 0.01
  ) {
    throw new Error(`Contribution routing failed to reconcile for ${period}`);
  }
}

// Validate ledger precision: independently rounded report components can differ
// by multiple cents even when the underlying savings equations balance.
export function assertSavingsPolicyReconciled(
  view: ProjectionView,
  period: string,
  policy: ProjectionInputs["savingsPolicy"],
  careerRetention = false,
): void {
  if (policy.mode !== "simple") return;
  const savings = view.savingsPolicy;
  const sweepAllocations = Object.values(
    view.accountSweepAllocations,
  ).reduce((total, amount) => total + amount, 0);
  const differences = [
    savings.reserveFunded -
      savings.reserveRetainedAsCash -
      savings.reserveRedirected,
    savings.personalPlanned -
      savings.personalAllowed -
      savings.personalUnallocated,
    savings.workplacePlanned -
      savings.workplaceAllowed -
      savings.workplaceUnallocated,
    savings.totalInvestmentDeposits -
      savings.personalAllowed -
      savings.workplaceAllowed -
      savings.reserveRedirected -
      savings.unplannedCashSwept,
    savings.positiveCashAvailable -
      savings.personalRetainedAsCash -
      savings.personalAllowed -
      savings.reserveFunded -
      savings.unplannedCashRetained -
      savings.unplannedCashSwept,
    view.contributions.planned -
      savings.personalPlanned -
      savings.workplacePlanned,
    view.contributions.allowed -
      savings.personalAllowed -
      savings.workplaceAllowed,
    view.contributions.unallocated -
      savings.personalUnallocated -
      savings.workplaceUnallocated,
    view.contributions.surplusFunded -
      savings.reserveRedirected -
      savings.unplannedCashSwept,
    view.contributions.total - savings.totalInvestmentDeposits,
    sweepAllocations - savings.unplannedCashSwept,
    // Career retention can split unplanned cash between targets and free cash.
    // Its target funding must remain within the exactly reconciled cash total.
    careerRetention
      ? Math.max(0, savings.reserveRetainedAsCash - savings.targetFundingRetained,
          savings.targetFundingRetained - savings.reserveRetainedAsCash - savings.unplannedCashRetained)
      : savings.targetFundingRetained - savings.reserveRetainedAsCash -
          (policy.unplannedCash === "sweep_above_targets" ? savings.unplannedCashRetained : 0),
    savings.operatingTargetUnfunded -
      Math.max(
        0,
        savings.operatingCashTarget - savings.operatingCashBalance,
      ),
    savings.reserveTargetUnfunded -
      Math.max(
        0,
        savings.combinedReserveTarget - savings.combinedReserveBalance,
      ),
  ];
  if (
    differences.some(
      (difference) => round(Math.abs(difference)) > 0.01,
    )
  ) {
    throw new Error(
      `Simple savings policy failed to reconcile for ${period}`,
    );
  }
}

function milestoneLabels(inputs: ProjectionInputs, previousMonth: number, month: number): string[] {
  const previousAge = inputs.person.currentAge + previousMonth / MONTHS_PER_YEAR;
  const age = inputs.person.currentAge + month / MONTHS_PER_YEAR;
  const checks: Array<[number, string]> = [
    [inputs.person.retirementAge, "Retirement"],
    [inputs.person.cpp.startAge, "CPP begins"],
    [inputs.person.oas.startAge, "OAS begins"],
    [inputs.person.rrifConversionAge, "RRIF conversion age"],
  ];
  return checks.filter(([target]) => previousAge < target && age >= target).map(([, label]) => label);
}

type CoreProjectionResult = Omit<
  ProjectionResult,
  "retirementRequirement"
>;

export type ComparisonProjectionOptions = {
  cashConstrainedPersonalContributions?: boolean;
  cashConstrainedPersonalContributionsAtAge?: (age: number) => boolean;
  retainSurplusAtAge?: (age: number) => boolean;
  /** Counterfactual Coast check only: consume cash above required liquidity. */
  consumeUncommittedSurplusAtAge?: (age: number) => boolean;
  onMonth?: (month: {
    date: string;
    age: number;
    working: boolean;
    inflationFactor: number;
    flow: ProjectionView;
    targetedEventDeposits: number;
    reserveShortfall: number;
  }) => void;
};

type RetirementSimulationOptions = ComparisonProjectionOptions & {
  fundingCheckOnly?: boolean;
  liquidateAtTerminal?: boolean;
  candidateBalancesToday?: ReadonlyMap<string, number>;
  continuation?: RetirementContinuationState;
};

type RawRetirementState = {
  accountBalances: Map<string, number>;
  financialAssetsToday: number;
  totalLiabilitiesToday: number;
  inflationFactor: number;
};

type RetirementContinuationState = {
  retirementState: RawRetirementState;
  nonFinancialAssetValues: Map<string, number>;
  liabilityBalances: Map<string, number>;
  liabilityPayoffDates: Record<string, string | null>;
  tfsaRoom: number;
  rrspRoom: number;
  tfsaWithdrawalsByYear: Map<number, number>;
  rrspGenerationByYear: Map<
    number,
    { eligible: number; pensionAdjustment: number; otherReduction: number }
  >;
  canadianTaxYearState: CanadianTaxYearState | null;
  rrifState: RrifSimulationState;
  nonRegisteredState: NonRegisteredSimulationState;
};

type SimulationOutcome = {
  result: CoreProjectionResult | null;
  retirementState: RawRetirementState;
  retirementContinuation: RetirementContinuationState;
  candidateEvaluation: SpendingEvaluation | null;
};

function restoreMap<K, V>(target: Map<K, V>, source: ReadonlyMap<K, V>): void {
  target.clear();
  for (const [key, value] of source) target.set(key, value);
}

/** Shared reserve policy for opening eligibility and monthly funding checks. */
function reserveFundingShortfall(inputs: ProjectionInputs, balances: ReadonlyMap<string, number>, month: number): number {
  const policy = inputs.surplusAllocation;
  const reserveBalance = policy.reserveAccountIds.reduce((total, id) => total + (balances.get(id) ?? 0), 0);
  const reserveGap = Math.max(0, policy.targetCashReserveToday * indexedFactor(policy.reserveIndexingRate, month) - reserveBalance);
  const simplePolicy = inputs.savingsPolicy.mode === "simple" ? inputs.savingsPolicy : null;
  if (!simplePolicy?.operatingCashTarget) return reserveGap;
  const operatingGap = Math.max(0,
    simplePolicy.operatingCashTarget.targetToday * indexedFactor(simplePolicy.operatingCashTarget.indexingRate, month) -
    (balances.get(simplePolicy.operatingCashAccountId) ?? 0),
  );
  return simplePolicy.reserveAccountIds.includes(simplePolicy.operatingCashAccountId)
    ? Math.max(reserveGap, operatingGap) : reserveGap + operatingGap;
}

/** Before salary, returns, events or any other first-month cash flow. */
export function openingReserveShortfall(inputs: ProjectionInputs): number {
  return reserveFundingShortfall(inputs, new Map(inputs.accounts.map(account => [account.id, account.openingBalance])), 0);
}

/** Explicit hypothetical external cash, allocated once across overlapping targets. */
export function fundOpeningReserve(rawInputs: ProjectionInputs) {
  const inputs = structuredClone(rawInputs);
  const deposits: Array<{ accountId: string; amount: number }> = [];
  const add = (id: string, amount: number) => {
    if (amount <= 0) return;
    const account = inputs.accounts.find(a => a.id === id && a.type === "cash");
    if (!account) throw new Error("No cash account is available to fund the reserve.");
    account.openingBalance += amount;
    deposits.push({ accountId: id, amount });
  };
  const simple = inputs.savingsPolicy.mode === "simple" ? inputs.savingsPolicy : null;
  if (simple?.operatingCashTarget) add(simple.operatingCashAccountId, Math.max(0,
    simple.operatingCashTarget.targetToday - (inputs.accounts.find(a => a.id === simple.operatingCashAccountId)?.openingBalance ?? 0)));
  const policy = inputs.surplusAllocation;
  const balance = policy.reserveAccountIds.reduce((sum, id) => sum + (inputs.accounts.find(a => a.id === id)?.openingBalance ?? 0), 0);
  add(policy.reserveRefillAccountId, Math.max(0, policy.targetCashReserveToday - balance));
  return { inputs, deposits, amount: deposits.reduce((sum, d) => sum + d.amount, 0) };
}

type MilestoneFundingEvaluation = { failure?: FundingFailure; complete: boolean; terminalFinancialAssetsToday: number; terminalFloorMet: boolean; provisionalTax: boolean };
function simulateProjection(rawInputs: ProjectionInputs, options: RetirementSimulationOptions & { fundingCheckOnly: true }): MilestoneFundingEvaluation;
function simulateProjection(rawInputs: ProjectionInputs, options?: RetirementSimulationOptions): SimulationOutcome;
function simulateProjection(
  rawInputs: ProjectionInputs,
  options: RetirementSimulationOptions = {},
): SimulationOutcome | MilestoneFundingEvaluation {
  const inputs = validateReturnPathProjectionInputs(
    validateProjectionInputs(rawInputs),
  );
  // Explicit analysis options retain their established semantics. Ordinary
  // projections and analysis baselines inherit the selected comparison rules.
  if (inputs.comparisonPolicy) options = {
    cashConstrainedPersonalContributions: inputs.comparisonPolicy.cashConstrainedPersonalContributions,
    ...(inputs.comparisonPolicy.retainSurplusIntervals.length ? {
      retainSurplusAtAge: (age: number) => inputs.comparisonPolicy!.retainSurplusIntervals
        .some(interval => age >= interval.startAge - 1e-8 && age < interval.endAge - 1e-8),
    } : {}),
    ...options,
  };
  const taxCoverage = resolveTaxCoverage(inputs);
  const evaluationOnly = options.candidateBalancesToday !== undefined;
  const buildReport = !evaluationOnly && !options.fundingCheckOnly;
  const benefits = governmentBenefitSummary(inputs);
  const startYear = Number(inputs.startDate.slice(0, 4));
  const startMonth = Number(inputs.startDate.slice(5, 7));
  const ageAtEndOfTaxYear = (calendarYear: number) =>
    inputs.person.currentAge +
    ((calendarYear - startYear) * MONTHS_PER_YEAR +
      (MONTHS_PER_YEAR - startMonth + 1)) /
      MONTHS_PER_YEAR;
  const totalMonths = Math.round((inputs.endAge - inputs.person.currentAge) * MONTHS_PER_YEAR);
  const inflationFactors = buildInflationFactors({
    fallbackAnnualInflation: inputs.annualInflation,
    path: inputs.returnScenario?.inflationPath,
    startYear,
    startMonth,
    totalMonths,
  });
  const retirementMonth = Math.round(
    (inputs.person.retirementAge - inputs.person.currentAge) * MONTHS_PER_YEAR,
  );
  const continuation = options.continuation;
  const balances = new Map(
    inputs.accounts.map((account) => [
      account.id,
      continuation && options.candidateBalancesToday
        ? (options.candidateBalancesToday.get(account.id) ?? 0) *
          continuation.retirementState.inflationFactor
        : account.openingBalance,
    ]),
  );
  const nonFinancialAssetValues = continuation
    ? new Map(continuation.nonFinancialAssetValues)
    : new Map(
        inputs.nonFinancialAssets.map((asset) => [
          asset.id,
          asset.openingValue,
        ]),
      );
  const liabilityBalances = continuation
    ? new Map(continuation.liabilityBalances)
    : new Map(
        inputs.liabilities.map((liability) => [
          liability.id,
          liability.openingBalance,
        ]),
      );
  const liabilityPayoffDates: Record<string, string | null> = continuation
    ? { ...continuation.liabilityPayoffDates }
    : Object.fromEntries(
        inputs.liabilities.map((liability) => [
          liability.id,
          liability.openingBalance === 0 ? inputs.startDate : null,
        ]),
      );
  const reserveAccounts = inputs.surplusAllocation.reserveAccountIds.map(
    (accountId) =>
      inputs.accounts.find((account) => account.id === accountId)!,
  );
  const reserveRefillAccount = inputs.accounts.find(
    (account) =>
      account.id === inputs.surplusAllocation.reserveRefillAccountId,
  )!;
  const destinationAccountId =
    inputs.surplusAllocation.excess.mode === "allocate_to_account"
      ? inputs.surplusAllocation.excess.destinationAccountId
      : null;
  const destinationAccount =
    destinationAccountId
      ? inputs.accounts.find(
          (account) => account.id === destinationAccountId,
        )!
      : null;
  const annual: AnnualProjection[] = [];
  const observations: ProjectionObservation[] = [];
  const startingSheet = balanceSheet(
    inputs.accounts,
    balances,
    inputs.nonFinancialAssets,
    nonFinancialAssetValues,
    inputs.liabilities,
    liabilityBalances,
  );
  const startingFinancialAssets = startingSheet.financialAssets;
  const nominalBridge = emptyBridge(startingFinancialAssets);
  const realBridge = emptyBridge(startingFinancialAssets);
  const nominalNetWorthBridge = emptyNetWorthBridge(
    startingFinancialAssets,
    startingSheet.totalNonFinancialAssets,
    startingSheet.totalLiabilities,
  );
  const realNetWorthBridge = emptyNetWorthBridge(
    startingFinancialAssets,
    startingSheet.totalNonFinancialAssets,
    startingSheet.totalLiabilities,
  );
  const roundedMovement = (raw: AccountBalanceMovement): AccountBalanceMovement => {
    const value = Object.fromEntries(Object.entries(raw).map(([key, amount]) => [key, round(amount) + 0])) as AccountBalanceMovement;
    // Report only presentation rounding, not an unexplained balance residual.
    const rounding = (key: keyof AccountBalanceMovement) => value[key] - raw[key];
    value.roundingAdjustment = round(rounding("closing") - rounding("opening") - rounding("deposits")
      - rounding("returns") + rounding("withdrawals") - rounding("inflationAdjustment")) + 0;
    return value;
  };
  let annualAccountBridge: NonNullable<AnnualProjection["accountBalanceBridge"]> = { nominal: {}, real: {} };
  let annualNominalFlow = emptyView();
  let annualRealFlow = emptyView();
  let annualEmploymentPhaseLabels = new Set<string>();
  let annualContributionPhaseLabels = new Map<string, Set<string>>();
  let financialAssetsDepletionAge: number | null = null;
  let previousSnapshotMonth = 0;
  let retirementSnapshot: RetirementSnapshot | undefined;
  let rawRetirementState: RawRetirementState | undefined = continuation
    ? {
        ...continuation.retirementState,
        accountBalances: new Map(continuation.retirementState.accountBalances),
      }
    : undefined;
  let retirementContinuation: RetirementContinuationState | undefined =
    continuation;
  let terminalFinancialAssetsToday = continuation
    ? balanceSheet(inputs.accounts, balances).financialAssets /
      continuation.retirementState.inflationFactor
    : 0;
  let retirementUnmetRequiredOutflow = 0;
  let retirementUnmetSpending = 0;
  let firstShortfallAge: number | null = null;
  let depletionAge: number | null = null;
  let projectedRetirementLiabilityShortfall: {
    calendarMonth: string;
    calendarYear: number;
    age: number;
  } | null = null;
  let canadianTaxYearState: CanadianTaxYearState | null =
    inputs.tax.mode === "canadian_annual"
      ? continuation?.canadianTaxYearState
        ? cloneCanadianTaxYearState(continuation.canadianTaxYearState)
        : createCanadianTaxYearState(
            startYear,
            inputs.tax.openingTaxYearBeforeProjectionMonth.income,
            inputs.tax.futureIndexingRate,
          )
      : null;
  let rrifState = continuation
    ? cloneRrifSimulationState(continuation.rrifState)
    : createRrifSimulationState(inputs);
  let nonRegisteredState = continuation
    ? cloneNonRegisteredSimulationState(continuation.nonRegisteredState)
    : createNonRegisteredSimulationState({
        assumptions: inputs.nonRegisteredTaxation,
        accounts: inputs.accounts,
      });
  if (continuation && options.candidateBalancesToday) {
    for (const [accountId, state] of nonRegisteredState.accounts) {
      const projectedMarketValue = state.currentMarketValue;
      const candidateMarketValue = balances.get(accountId) ?? 0;
      if (projectedMarketValue === 0 && candidateMarketValue > 0) {
        throw new Error(
          `Cannot scale non-registered ACB for ${accountId} from zero projected market value to a positive retirement candidate`,
        );
      }
      state.currentAdjustedCostBase =
        projectedMarketValue === 0
          ? 0
          : candidateMarketValue *
            (state.currentAdjustedCostBase / projectedMarketValue);
      state.currentMarketValue = candidateMarketValue;
    }
  }
  const nominalSurplusThroughRetirement = emptySurplusTotals();
  const realSurplusThroughRetirement = emptySurplusTotals();
  const nominalSavingsThroughRetirement = emptySavingsTotals();
  const realSavingsThroughRetirement = emptySavingsTotals();
  let reserveTargetAtRetirementNominal = 0;
  let reserveTargetAtRetirementReal = 0;
  let reserveBalanceAtRetirementNominal = 0;
  let reserveBalanceAtRetirementReal = 0;
  let destinationBalanceAtRetirementNominal = 0;
  let destinationBalanceAtRetirementReal = 0;
  let tfsaRoom = continuation
    ? continuation.tfsaRoom
    : inputs.registeredAccountRoom?.tfsa.startingAvailableRoom.amount ?? 0;
  let rrspRoom = continuation
    ? continuation.rrspRoom
    : inputs.registeredAccountRoom?.rrsp.startingAvailableDeductionRoom
        .amount ?? 0;
  const tfsaWithdrawalsByYear = continuation
    ? new Map(continuation.tfsaWithdrawalsByYear)
    : new Map<number, number>();
  const rrspGenerationByYear = continuation
    ? new Map(continuation.rrspGenerationByYear)
    : new Map<
        number,
        { eligible: number; pensionAdjustment: number; otherReduction: number }
      >();
  if (inputs.registeredAccountRoom && !continuation) {
    const preStart =
      inputs.registeredAccountRoom.rrsp.newRoom
        .startYearBeforeProjectionMonth;
    rrspGenerationByYear.set(preStart.calendarYear, {
      eligible: preStart.eligibleEarnedIncome,
      pensionAdjustment: preStart.pensionAdjustment,
      otherReduction: preStart.otherRoomReduction,
    });
  }

  function contributionDetail(
    view: ProjectionView,
    accountId: string,
  ): AccountContributionDetail {
    return (
      view.accountContributionDetails[accountId] ??
      (view.accountContributionDetails[accountId] =
        emptyAccountContributionDetail())
    );
  }

  let terminalLiquidationActive = false;
  function availableForAccount(
    account: FinancialAccountInput,
    workingAge: number,
  ): number {
    if (account.type === "tfsa") return tfsaRoom;
    if (account.type === "rrsp_rrif") {
      if (terminalLiquidationActive) return 0;
      // Do not recycle planned retirement withdrawals into another RRSP.
      if (inputs.retirementDrawdown?.strategy === "planned_registered_bridge" && workingAge >= inputs.person.retirementAge - AGE_TOLERANCE) return 0;
      return inputs.rrifMinimumWithdrawals.mode === "statutory" &&
        rrifLifecycleForAccount(rrifState, account.id) === "rrif"
        ? 0
        : workingAge >= inputs.person.rrifConversionAge - AGE_TOLERANCE
        ? 0
        : rrspRoom;
    }
    return Number.POSITIVE_INFINITY;
  }

  function consumeRoom(account: FinancialAccountInput, amount: number): void {
    if (account.type === "tfsa") tfsaRoom = Math.max(0, tfsaRoom - amount);
    if (account.type === "rrsp_rrif") {
      rrspRoom = Math.max(0, rrspRoom - amount);
    }
  }

  function snapshot(month: number, previousMonth: number, calendarYear: number): void {
    const factor = inflationFactors[month]!;
    const age = inputs.person.currentAge + month / MONTHS_PER_YEAR;
    const nominal = snapshotView(
      annualNominalFlow,
      inputs.accounts,
      balances,
      inputs.nonFinancialAssets,
      nonFinancialAssetValues,
      inputs.liabilities,
      liabilityBalances,
      1,
    );
    const real = snapshotView(
      annualRealFlow,
      inputs.accounts,
      balances,
      inputs.nonFinancialAssets,
      nonFinancialAssetValues,
      inputs.liabilities,
      liabilityBalances,
      factor,
      annualNominalFlow.liabilitySchedules,
    );
    assertSurplusReconciled(nominal, `${calendarYear} nominal`);
    assertSurplusReconciled(real, `${calendarYear} real`);
    assertContributionsReconciled(nominal, `${calendarYear} nominal`);
    assertContributionsReconciled(real, `${calendarYear} real`);
    assertSavingsPolicyReconciled(
      annualNominalFlow,
      `${calendarYear} nominal`,
      inputs.savingsPolicy,
      options.retainSurplusAtAge !== undefined,
    );
    assertBalanceSheetReconciled(nominal, `${calendarYear} nominal`);
    assertBalanceSheetReconciled(real, `${calendarYear} real`);
    assertLiabilitySchedulesReconciled(
      nominal,
      `${calendarYear} nominal`,
    );
    assertLiabilitySchedulesReconciled(real, `${calendarYear} real`);
    assertSavingsPolicyReconciled(
      annualRealFlow,
      `${calendarYear} real`,
      inputs.savingsPolicy,
      options.retainSurplusAtAge !== undefined,
    );
    if (inputs.registeredAccountRoom) {
      assertRegisteredRoomReconciled(nominal, `${calendarYear} nominal`);
      assertRegisteredRoomReconciled(real, `${calendarYear} real`);
    }
    const periodStartMonthIndex = startMonth - 1 + previousMonth;
    const periodStartYear =
      startYear + Math.floor(periodStartMonthIndex / MONTHS_PER_YEAR);
    const periodStartMonth =
      (periodStartMonthIndex % MONTHS_PER_YEAR) + 1;
    const periodEndMonthIndex = startMonth - 1 + month - 1;
    const periodEndYear =
      startYear + Math.floor(periodEndMonthIndex / MONTHS_PER_YEAR);
    const periodEndMonth =
      (periodEndMonthIndex % MONTHS_PER_YEAR) + 1;
    const periodStartDate =
      previousMonth === 0
        ? inputs.startDate
        : `${periodStartYear}-${String(periodStartMonth).padStart(2, "0")}-01`;
    const periodEndDate = lastDayOfMonth(
      periodEndYear,
      periodEndMonth,
    );
    const periodStatus =
      projectedRetirementLiabilityShortfall !== null
        ? "stopped_incomplete"
        : periodStartYear === periodEndYear &&
            periodStartMonth === 1 &&
            periodEndMonth === MONTHS_PER_YEAR &&
            periodStartDate.endsWith("-01")
          ? "complete_tax_year"
          : "partial_tax_year";
    const rrifPeriodStatus: RrifAnnualAggregate["periodStatus"] =
      projectedRetirementLiabilityShortfall !== null
        ? "stopped_incomplete"
        : periodStartYear === periodEndYear &&
            periodStartMonth === 1 &&
            periodEndMonth === MONTHS_PER_YEAR &&
            periodStartDate.endsWith("-01")
          ? "complete_calendar_year"
          : "partial_period";
    const annualTax: AnnualTaxResult =
      inputs.tax.mode === "canadian_annual"
        ? annualCanadianTaxResult({
            state: canadianTaxYearState!,
            tax: inputs.tax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
            periodStatus,
            provisional: !taxCoverage.supportedComplete,
          })
        : {
            mode: "flat_compatibility",
            source: inputs.tax.source,
            taxYear: calendarYear,
            periodStatus,
            projectionFundedTax: nominal.outflows.tax,
            oasRecoveryTax: nominal.outflows.oasRecoveryTax,
            effectiveTaxRate: inputs.tax.effectiveTaxRate,
            limitations: ["flat_rate_compatibility_not_a_tax_return"],
          };
    if (
      annualTax.mode === "canadian_annual" &&
      (!annualTax.reconciled ||
        Math.abs(
          centDifference(
            [annualTax.recognizedProjectionFundedTax],
            [nominal.outflows.tax],
          ),
        ) > 0.01)
    ) {
      throw new Error(
        `Canadian annual tax failed to reconcile for ${calendarYear}`,
      );
    }
    const annualNonRegisteredTaxation = nonRegisteredAnnualAggregate({
      state: nonRegisteredState,
      calendarYear,
      closingInflationFactor: factor,
      periodStatus: rrifPeriodStatus,
    });
    if (annualTax.mode === "canadian_annual") {
      annualNonRegisteredTaxation.unusedCurrentYearCapitalLoss = round(
        annualTax.fullAnnualTax.incomeAdjustments
          .currentYearExcessCapitalLoss,
      );
    }
    annual.push({
      calendarYear,
      age: round(age),
      phase: age < inputs.person.retirementAge ? "accumulation" : "retirement",
      period: {
        startDate: periodStartDate,
        endDate: periodEndDate,
        status:
          periodStartYear === periodEndYear &&
          periodStartMonth === 1 &&
          periodEndMonth === MONTHS_PER_YEAR &&
          periodStartDate.endsWith("-01")
            ? "complete_calendar_year"
            : "partial_period",
      },
      nominal,
      real,
      accountBalanceBridge: Object.fromEntries(Object.entries(annualAccountBridge).map(([mode, accounts]) => [mode,
        Object.fromEntries(Object.entries(accounts).map(([id, movement]) => [id,
          roundedMovement(movement)])),
      ])) as NonNullable<AnnualProjection["accountBalanceBridge"]>,
      milestones: milestoneLabels(inputs, previousMonth, month),
      employmentPhaseLabels: [...annualEmploymentPhaseLabels],
      contributionPhaseLabels: Object.fromEntries(
        [...annualContributionPhaseLabels.entries()].map(([accountId, labels]) => [
          accountId,
          [...labels],
        ]),
      ),
      tax: annualTax,
      rrif: rrifAnnualAggregate({
        mode: inputs.rrifMinimumWithdrawals.mode,
        state: rrifState,
        calendarYear,
        periodStatus: rrifPeriodStatus,
      }),
      nonRegisteredTaxation: annualNonRegisteredTaxation,
    });
    annualAccountBridge = { nominal: {}, real: {} };
    annualNominalFlow = emptyView();
    annualRealFlow = emptyView();
    annualEmploymentPhaseLabels = new Set<string>();
    annualContributionPhaseLabels = new Map<string, Set<string>>();
    previousSnapshotMonth = month;
  }

  // A candidate can retire at the opening boundary, before any modeled pay or return.
  if (retirementMonth === 0 && !continuation) {
    rawRetirementState = { accountBalances: new Map(balances), financialAssetsToday: startingFinancialAssets,
      totalLiabilitiesToday: startingSheet.totalLiabilities, inflationFactor: 1 };
    retirementContinuation = { retirementState: rawRetirementState,
      nonFinancialAssetValues: new Map(nonFinancialAssetValues), liabilityBalances: new Map(liabilityBalances),
      liabilityPayoffDates: { ...liabilityPayoffDates }, tfsaRoom, rrspRoom,
      tfsaWithdrawalsByYear: new Map(tfsaWithdrawalsByYear), rrspGenerationByYear: new Map(rrspGenerationByYear),
      canadianTaxYearState: canadianTaxYearState ? cloneCanadianTaxYearState(canadianTaxYearState) : null,
      rrifState: cloneRrifSimulationState(rrifState), nonRegisteredState: cloneNonRegisteredSimulationState(nonRegisteredState) };
    const opening = snapshotView(emptyView(), inputs.accounts, balances, inputs.nonFinancialAssets,
      nonFinancialAssetValues, inputs.liabilities, liabilityBalances, 1);
    retirementSnapshot = { calendarDate: inputs.startDate, age: inputs.person.currentAge,
      flowPeriod: { kind: "projection_start", calendarMonth: inputs.startDate.slice(0, 7) }, nominal: opening, real: structuredClone(opening) };
    reserveTargetAtRetirementNominal = reserveTargetAtRetirementReal = inputs.surplusAllocation.targetCashReserveToday;
    reserveBalanceAtRetirementNominal = reserveBalanceAtRetirementReal = reserveAccounts.reduce((sum, a) => sum + (balances.get(a.id) ?? 0), 0);
    destinationBalanceAtRetirementNominal = destinationBalanceAtRetirementReal = destinationAccount ? balances.get(destinationAccount.id) ?? 0 : 0;
    nominalBridge.endingFinancialAssets = realBridge.endingFinancialAssets = startingFinancialAssets;
    nominalNetWorthBridge.endingNetWorth = realNetWorthBridge.endingNetWorth = startingSheet.totalNetWorth;
  }

  const scheduledExpensePayments: ScheduledExpensePayment[] = [];
  const firstSimulationMonth = continuation ? retirementMonth + 1 : 1;
  projectionMonths: for (
    let month = firstSimulationMonth;
    month <= totalMonths;
    month += 1
  ) {
    const previousFactor = inflationFactors[month - 1]!;
    const factor = inflationFactors[month]!;
    const workingAge = inputs.person.currentAge + (month - 1) / MONTHS_PER_YEAR;
    const age = inputs.person.currentAge + month / MONTHS_PER_YEAR;
    const calendarMonthIndex = startMonth - 1 + month - 1;
    const calendarYear = startYear + Math.floor(calendarMonthIndex / MONTHS_PER_YEAR);
    const calendarMonth = (calendarMonthIndex % MONTHS_PER_YEAR) + 1;
    if (
      inputs.tax.mode === "canadian_annual" &&
      canadianTaxYearState!.calendarYear !== calendarYear
    ) {
      canadianTaxYearState = createCanadianTaxYearState(
        calendarYear,
        undefined,
        inputs.tax.futureIndexingRate,
      );
    }
    const movements = new Map<string, AccountBalanceMovement>();
    if (buildReport) for (const account of inputs.accounts) movements.set(account.id, {
      roundingAdjustment: 0, opening: balances.get(account.id) ?? 0, deposits: 0, withdrawals: 0, returns: 0, inflationAdjustment: 0, closing: 0,
    });
    const monthlyFlow = emptyView();
    const depositIntoAccount = (accountId: string, amount: number) => {
      if (amount <= 0) return;
      if (buildReport) movements.get(accountId)!.deposits += amount;
      balances.set(accountId, (balances.get(accountId) ?? 0) + amount);
      depositNonRegistered({
        state: nonRegisteredState,
        accountId,
        calendarYear,
        inflationFactor: factor,
        openingInflationFactor: previousFactor,
        amount,
      });
    };
    if (
      inputs.rrifMinimumWithdrawals.mode === "statutory" &&
      calendarMonth === 1
    ) {
      beginRrifCalendarYear({
        state: rrifState,
        calendarYear,
        ownerAgeAtBeginningOfYear: workingAge,
        balances,
        inflationFactor: previousFactor,
      });
    }
    const ordinaryRetirementMonthOpening =
      buildReport && month > retirementMonth
        ? {
            balances: new Map(balances),
            nonFinancialAssetValues: new Map(nonFinancialAssetValues),
            liabilityBalances: new Map(liabilityBalances),
            tfsaRoom,
            rrspRoom,
            tfsaWithdrawalsByYear: new Map(tfsaWithdrawalsByYear),
            rrspGenerationByYear: new Map(rrspGenerationByYear),
            canadianTaxYearState: canadianTaxYearState
              ? cloneCanadianTaxYearState(canadianTaxYearState)
              : null,
            rrifState: cloneRrifSimulationState(rrifState),
            nonRegisteredState:
              cloneNonRegisteredSimulationState(nonRegisteredState),
          }
        : null;
    if (inputs.registeredAccountRoom) {
      const tfsaLedger = monthlyFlow.registeredAccountRoom.tfsa;
      const rrspLedger = monthlyFlow.registeredAccountRoom.rrsp;
      tfsaLedger.carryForwardUnusedRoom =
        inputs.registeredAccountRoom.tfsa.carryForwardUnusedRoom;
      rrspLedger.carryForwardUnusedRoom =
        inputs.registeredAccountRoom.rrsp.carryForwardUnusedRoom;
      rrspLedger.earnedIncomeRate = RRSP_EARNED_INCOME_RATE;
      if (month === 1) {
        tfsaLedger.openingRoom = tfsaRoom;
        rrspLedger.openingRoom = rrspRoom;
      } else if (calendarMonth === 1) {
        const tfsaReference = tfsaAnnualLimit(
          calendarYear,
          inputs.registeredAccountRoom.tfsa.annualNewRoom
            .futureIndexingRate,
          inputs.registeredAccountRoom.tfsa.annualNewRoom.roundingIncrement,
        );
        const restored =
          tfsaWithdrawalsByYear.get(calendarYear - 1) ?? 0;
        const tfsaCarry =
          inputs.registeredAccountRoom.tfsa.carryForwardUnusedRoom
            ? tfsaRoom
            : 0;
        tfsaRoom =
          tfsaCarry +
          tfsaReference.amount +
          restored;
        tfsaLedger.openingRoom = tfsaCarry;
        tfsaLedger.annualNewRoom = tfsaReference.amount;
        tfsaLedger.withdrawalRoomRestored = restored;
        tfsaLedger.sourceKind = tfsaReference.sourceKind;

        const previousGeneration =
          rrspGenerationByYear.get(calendarYear - 1) ?? {
            eligible: 0,
            pensionAdjustment: 0,
            otherReduction: 0,
          };
        const rrspReference = rrspAnnualCap(
          calendarYear,
          inputs.registeredAccountRoom.rrsp.newRoom.annualCap
            .futureGrowthRate,
          inputs.registeredAccountRoom.rrsp.newRoom.annualCap
            .futureRoundingIncrement,
        );
        const grossGenerated = Math.min(
          previousGeneration.eligible * RRSP_EARNED_INCOME_RATE,
          rrspReference.amount,
        );
        const newRoom = Math.max(
          0,
          grossGenerated -
            previousGeneration.pensionAdjustment -
            previousGeneration.otherReduction,
        );
        const rrspCarry =
          inputs.registeredAccountRoom.rrsp.carryForwardUnusedRoom
            ? rrspRoom
            : 0;
        rrspRoom = rrspCarry + newRoom;
        rrspLedger.openingRoom = rrspCarry;
        rrspLedger.annualNewRoom = newRoom;
        rrspLedger.previousYearEligibleEarnedIncome =
          previousGeneration.eligible;
        rrspLedger.annualCap = rrspReference.amount;
        rrspLedger.pensionAdjustment =
          previousGeneration.pensionAdjustment;
        rrspLedger.otherRoomReduction =
          previousGeneration.otherReduction;
        rrspLedger.grossGeneratedRoom = grossGenerated;
        rrspLedger.sourceKind = rrspReference.sourceKind;
      }
    }
    monthlyFlow.surplusAllocation.reserveTarget =
      inputs.surplusAllocation.targetCashReserveToday *
      indexedFactor(inputs.surplusAllocation.reserveIndexingRate, month);

    const balancesBeforeReturn = balanceSheet(
      inputs.accounts,
      balances,
    ).financialAssets;
    for (const account of inputs.accounts) {
      const current = balances.get(account.id) ?? 0;
      const totalReturnAmount =
        current *
        resolveMonthlyReturn({
          fallbackAnnualReturn: account.annualReturn,
          path: account.returnPath,
          calendarYear,
          calendarMonth,
        }).monthlyReturn;
      const treatment = nonRegisteredTreatment(
        inputs.nonRegisteredTaxation,
        account.id,
      );
      if (account.type === "non_registered" && treatment) {
        const distributions = {
          interest:
            current * monthlyRate(treatment.annualDistributionYields.interest),
          eligibleCanadianDividends:
            current *
            monthlyRate(
              treatment.annualDistributionYields.eligibleCanadianDividends,
            ),
          foreignIncome:
            current *
            monthlyRate(treatment.annualDistributionYields.foreignIncome),
          capitalGains:
            current *
            monthlyRate(treatment.annualDistributionYields.capitalGains),
        };
        recordNonRegisteredReturn({
          state: nonRegisteredState,
          accountId: account.id,
          calendarYear,
          inflationFactor: factor,
          openingInflationFactor: previousFactor,
          totalReturnAmount,
          distributions,
        });
        balances.set(
          account.id,
          nonRegisteredState.accounts.get(account.id)!.currentMarketValue,
        );
        addCanadianTaxIncome(
          canadianTaxYearState!,
          "interest",
          distributions.interest,
          false,
        );
        addCanadianTaxIncome(
          canadianTaxYearState!,
          "eligibleCanadianDividends",
          distributions.eligibleCanadianDividends,
          false,
        );
        addCanadianTaxIncome(
          canadianTaxYearState!,
          "foreignIncome",
          distributions.foreignIncome,
          false,
        );
        addCanadianTaxIncome(
          canadianTaxYearState!,
          "capitalGains",
          distributions.capitalGains,
          false,
        );
      } else {
        balances.set(account.id, Math.max(0, current + totalReturnAmount));
      }
    }
    if (buildReport) for (const account of inputs.accounts) {
      const movement = movements.get(account.id)!;
      movement.returns = (balances.get(account.id) ?? 0) - movement.opening;
    }
    const balancesAfterReturn = balanceSheet(
      inputs.accounts,
      balances,
    ).financialAssets;
    const nonFinancialAssetsBeforeAppreciation =
      inputs.nonFinancialAssets.reduce(
        (total, asset) =>
          total + (nonFinancialAssetValues.get(asset.id) ?? 0),
        0,
      );
    for (const asset of inputs.nonFinancialAssets) {
      const current = nonFinancialAssetValues.get(asset.id) ?? 0;
      nonFinancialAssetValues.set(
        asset.id,
        Math.max(
          0,
          current * (1 + monthlyRate(asset.annualAppreciation)),
        ),
      );
    }
    const nonFinancialAssetsAfterAppreciation =
      inputs.nonFinancialAssets.reduce(
        (total, asset) =>
          total + (nonFinancialAssetValues.get(asset.id) ?? 0),
        0,
      );
    if (month <= retirementMonth) {
      nominalBridge.investmentReturns += balancesAfterReturn - balancesBeforeReturn;
      realBridge.investmentReturns +=
        balancesAfterReturn / factor - balancesBeforeReturn / previousFactor;
      nominalNetWorthBridge.investmentReturns +=
        balancesAfterReturn - balancesBeforeReturn;
      realNetWorthBridge.investmentReturns +=
        balancesAfterReturn / factor -
        balancesBeforeReturn / previousFactor;
      nominalNetWorthBridge.nonFinancialAssetAppreciation +=
        nonFinancialAssetsAfterAppreciation -
        nonFinancialAssetsBeforeAppreciation;
      realNetWorthBridge.nonFinancialAssetAppreciation +=
        nonFinancialAssetsAfterAppreciation / factor -
        nonFinancialAssetsBeforeAppreciation / previousFactor;
    }

    const income = emptyIncome();
    const careerIndex = (phase: { startAge: number; phaseLocalIndexing?: boolean }, rate: number) => phase.phaseLocalIndexing
      ? inflationFactors[Math.round((phase.startAge - inputs.person.currentAge) * 12)]! * indexedFactor(rate, phaseMonth(age, phase.startAge))
      : indexedFactor(rate, month);
    const employmentPhase =
      workingAge < inputs.person.retirementAge - AGE_TOLERANCE
        ? activeEmploymentPhase(inputs.person.employmentIncomePhases, workingAge)
        : undefined;
    if (employmentPhase) {
      income.employment =
        (employmentPhase.annualNetCashToday *
          careerIndex(employmentPhase, employmentPhase.annualGrowth)) /
        MONTHS_PER_YEAR;
      annualEmploymentPhaseLabels.add(employmentPhase.label);
      if (employmentPhase.rrspRoomGeneration) {
        const generation =
          rrspGenerationByYear.get(calendarYear) ?? {
            eligible: 0,
            pensionAdjustment: 0,
            otherReduction: 0,
          };
        const generationFactor = careerIndex(employmentPhase, employmentPhase.rrspRoomGeneration.annualGrowth);
        generation.eligible +=
          (employmentPhase.rrspRoomGeneration
            .annualEligibleEarnedIncomeToday *
            generationFactor) /
          MONTHS_PER_YEAR;
        generation.pensionAdjustment +=
          (employmentPhase.rrspRoomGeneration
            .annualPensionAdjustmentToday *
            generationFactor) /
          MONTHS_PER_YEAR;
        generation.otherReduction +=
          (employmentPhase.rrspRoomGeneration
            .annualOtherRoomReductionToday *
            generationFactor) /
          MONTHS_PER_YEAR;
        rrspGenerationByYear.set(calendarYear, generation);
      }
    }
    if (age >= inputs.person.cpp.startAge) {
      income.cpp =
        benefits.cpp.monthlyAmountAtClaimToday *
        indexedFactor(inputs.person.cpp.indexingRate, month);
    }
    if (age >= inputs.person.oas.startAge) {
      const age75Factor =
        age > 75 + AGE_TOLERANCE
          ? 1 + inputs.person.oas.age75IncreaseRate
          : 1;
      income.oas =
        benefits.oas.monthlyAmountAtClaimToday *
        age75Factor *
        indexedFactor(inputs.person.oas.indexingRate, month);
    }
    if (age >= inputs.person.pensionStartAge) {
      income.pension =
        (inputs.person.annualPensionToday *
          indexedFactor(inputs.person.pensionIndexingRate, month)) /
        MONTHS_PER_YEAR;
    }
    income.total = income.employment + income.cpp + income.oas + income.pension;
    for (const key of Object.keys(income) as Array<keyof IncomeBreakdown>) {
      monthlyFlow.income[key] += income[key];
    }

    const grossRetirementIncome = income.cpp + income.oas + income.pension;
    let regularTax = 0;
    let recoveryTax = 0;
    if (inputs.tax.mode === "flat_compatibility") {
      const threshold =
        (inputs.tax.oasRecoveryThresholdToday * factor) /
        MONTHS_PER_YEAR;
      recoveryTax = Math.min(
        income.oas,
        Math.max(0, grossRetirementIncome - threshold) *
          inputs.tax.oasRecoveryRate,
      );
      regularTax = grossRetirementIncome * inputs.tax.effectiveTaxRate;
    } else {
      if (employmentPhase) {
        addCanadianTaxIncome(
          canadianTaxYearState!,
          "employment",
          ((employmentPhase.annualTaxableEmploymentIncomeToday ?? 0) *
            careerIndex(employmentPhase, employmentPhase.annualGrowth)) /
            MONTHS_PER_YEAR,
          true,
        );
      }
      addCanadianTaxIncome(
        canadianTaxYearState!,
        "cpp",
        income.cpp,
        false,
      );
      addCanadianTaxIncome(
        canadianTaxYearState!,
        "oas",
        income.oas,
        false,
      );
      addCanadianTaxIncome(
        canadianTaxYearState!,
        "pension",
        income.pension,
        false,
      );
      const recognized = recognizeCanadianProjectionTax({
        state: canadianTaxYearState!,
        tax: inputs.tax,
        ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
        pensionIncomeCreditEligible:
          inputs.person.pensionIncomeCreditEligible,
      });
      recoveryTax = recognized.newlyRecognizedOasRecoveryTax;
      regularTax = recognized.newlyRecognizedTax - recoveryTax;
    }
    monthlyFlow.outflows.tax += regularTax + recoveryTax;
    monthlyFlow.outflows.oasRecoveryTax += recoveryTax;

    const spendingPhase = activeSpendingPhase(
      inputs.spendingPhases,
      workingAge,
    );
    if (!spendingPhase) {
      throw new Error(
        `No spending phase resolves for projection month ${month}`,
      );
    }
    const essential =
      inputs.monthlyEssentialSpendingToday *
      spendingPhase.essentialMultiplier *
      factor;
    const spendingTarget = month > retirementMonth
      ? inputs.retirementDrawdown?.annualSpendableCashTargetToday
      : undefined;
    let discretionary = spendingTarget === undefined
      ? inputs.monthlyDiscretionarySpendingToday * spendingPhase.discretionaryMultiplier * factor
      : Math.max(0, spendingTarget * factor / MONTHS_PER_YEAR - essential);
    monthlyFlow.outflows.essential += essential;
    monthlyFlow.outflows.discretionary += discretionary;

    const monthlyScheduledPayments: ScheduledExpensePayment[] = [];
    let eventInflows = 0;
    let unassignedEventInflows = 0;
    let eventOutflows = 0;
    const matchingEvents = inputs.events.filter(
      (event) =>
        "schedule" in event || (event.calendarYear === calendarYear &&
        event.month === calendarMonth),
    );
    for (const event of matchingEvents) {
      const dueDates = "schedule" in event ? expenseDueDates(event, calendarYear, calendarMonth, inputs.startDate) : [];
      const amount = "schedule" in event ? dueDates.length * event.amountNominal : event.amountToday * factor;
      if (buildReport && "schedule" in event) for (const dueDate of dueDates) {
        monthlyScheduledPayments.push({ eventId: event.id, dueDate, amountNominal: event.amountNominal, amountToday: event.amountNominal / factor });
      }
      if (event.direction === "inflow") {
        eventInflows += amount;
        monthlyFlow.income.other += amount;
        monthlyFlow.income.total += amount;
        if (event.targetAccountId) {
          depositIntoAccount(event.targetAccountId, amount);
        } else {
          unassignedEventInflows += amount;
        }
      } else {
        eventOutflows += amount;
        monthlyFlow.outflows.oneTime += amount;
      }
    }

    let liabilityCashPayment = 0;
    let liabilityInterest = 0;
    let liabilityPrincipal = 0;
    let liabilityLumpSumPrincipal = 0;
    const calendarMonthKey = `${calendarYear}-${String(
      calendarMonth,
    ).padStart(2, "0")}`;
    const liabilityPaymentDemands = inputs.liabilities.map(
      (liability) =>
        buildLiabilityPaymentDemand(
          liability,
          liabilityBalances.get(liability.id) ?? 0,
          month,
          calendarMonthKey,
        ),
    );
    const requiredLiabilityCashPayment =
      liabilityPaymentDemands.reduce(
        (total, demand) => total + demand.cashPayment,
        0,
      );

    let cashFundedContributions = 0;
    let incomeWithheldContributions = 0;
    const processContributionRoute = (
      route: ProjectionInputs["contributionWaterfall"]["routes"][number],
      availableCash: number,
    ): {
      planned: number;
      deposited: number;
      unallocated: number;
      funding: "cash" | "income_withheld" | null;
    } => {
      if (workingAge >= inputs.person.retirementAge - AGE_TOLERANCE) {
        return {
          planned: 0,
          deposited: 0,
          unallocated: 0,
          funding: null,
        };
      }
      const account = inputs.accounts.find(
        (candidate) => candidate.id === route.sourceAccountId,
      )!;
      const contributionPhase = activeContributionPhase(
        account.contributionPhases,
        workingAge,
      );
      if (!contributionPhase) {
        return {
          planned: 0,
          deposited: 0,
          unallocated: 0,
          funding: null,
        };
      }
      const planned =
        contributionPhase.monthlyAmountToday *
        (contributionPhase.phaseLocalIndexing ? inflationFactors[Math.round((contributionPhase.startAge - inputs.person.currentAge) * 12)]! : 1) *
        indexedFactor(
          contributionPhase.indexingRate,
          phaseMonth(age, contributionPhase.startAge),
        );
      annualContributionPhaseLabels.set(
        account.id,
        (annualContributionPhaseLabels.get(account.id) ?? new Set<string>()).add(
          contributionPhase.label,
        ),
      );
      if (planned <= 0) {
        return {
          planned: 0,
          deposited: 0,
          unallocated: 0,
          funding: contributionPhase.funding,
        };
      }
      monthlyFlow.contributions.planned += planned;
      const sourceDetail = contributionDetail(monthlyFlow, account.id);
      sourceDetail.plannedFromAccount += planned;
      const sourceProgram =
        account.type === "tfsa"
          ? monthlyFlow.registeredAccountRoom.tfsa
          : account.type === "rrsp_rrif"
            ? monthlyFlow.registeredAccountRoom.rrsp
            : null;
      if (sourceProgram) sourceProgram.plannedContributions += planned;

      let remaining =
        contributionPhase.funding === "cash"
          ? Math.min(planned, Math.max(0, availableCash))
          : planned;
      let deposited = 0;
      const destinations = contributionPhase.contributionRule === "tfsa_only"
        ? [account.id] : route.destinationAccountIds;
      for (const destinationId of destinations) {
        if (remaining <= 0) break;
        const destination = inputs.accounts.find(
          (candidate) => candidate.id === destinationId,
        )!;
        const amount = Math.min(
          remaining,
          availableForAccount(destination, workingAge),
        );
        if (amount <= 0) continue;
        consumeRoom(destination, amount);
        depositIntoAccount(destination.id, amount);
        monthlyFlow.accountContributions[destination.id] =
          (monthlyFlow.accountContributions[destination.id] ?? 0) + amount;
        const destinationDetail = contributionDetail(
          monthlyFlow,
          destination.id,
        );
        destinationDetail.depositedIntoAccount += amount;
        if (destination.id === account.id) {
          destinationDetail.sourceAccountDeposit += amount;
          monthlyFlow.contributions.sourceAccount += amount;
        } else {
          sourceDetail.redirectedOut += amount;
          destinationDetail.redirectedIn += amount;
          monthlyFlow.contributions.redirected += amount;
          const destinationProgram =
            destination.type === "tfsa"
              ? monthlyFlow.registeredAccountRoom.tfsa
              : destination.type === "rrsp_rrif"
                ? monthlyFlow.registeredAccountRoom.rrsp
                : null;
          if (destinationProgram) destinationProgram.redirectedIn += amount;
          if (sourceProgram) sourceProgram.redirectedOut += amount;
        }
        const destinationProgram =
          destination.type === "tfsa"
            ? monthlyFlow.registeredAccountRoom.tfsa
            : destination.type === "rrsp_rrif"
              ? monthlyFlow.registeredAccountRoom.rrsp
              : null;
        if (destinationProgram) {
          destinationProgram.allowedContributions += amount;
        }
        if (contributionPhase.funding === "cash") {
          destinationDetail.cashFunded += amount;
        } else {
          destinationDetail.incomeWithheld += amount;
        }
        deposited += amount;
        remaining -= amount;
      }
      if (contributionPhase.contributionRule === "tfsa_only") {
        monthlyFlow.savingsPolicy.personalRetainedAsCash =
          Math.min(planned, Math.max(0, availableCash)) - deposited;
      }
      const unallocated = planned - deposited;
      monthlyFlow.contributions.allowed += deposited;
      monthlyFlow.contributions.total += deposited;
      if (contributionPhase.funding === "cash") {
        monthlyFlow.outflows.contributions += deposited;
        monthlyFlow.contributions.cashFunded += deposited;
        monthlyFlow.contributions.unallocatedCashFunded += unallocated;
        cashFundedContributions += deposited;
      } else {
        monthlyFlow.contributions.incomeWithheld += deposited;
        monthlyFlow.contributions.unallocatedIncomeWithheld += unallocated;
        incomeWithheldContributions += deposited;
      }
      monthlyFlow.contributions.unallocated += unallocated;
      sourceDetail.unallocatedFromAccount += unallocated;
      if (sourceProgram) sourceProgram.unallocatedContributions += unallocated;
      return {
        planned,
        deposited,
        unallocated,
        funding: contributionPhase.funding,
      };
    };

    const simplePolicy =
      inputs.savingsPolicy.mode === "simple" ? inputs.savingsPolicy : null;
    const workplaceRoute = simplePolicy?.workplaceRrspAccountId
      ? inputs.contributionWaterfall.routes.find(
          (route) =>
            route.sourceAccountId ===
            simplePolicy.workplaceRrspAccountId,
        )
      : undefined;
    if (simplePolicy) {
      if (workplaceRoute) {
        const workplace = processContributionRoute(
          workplaceRoute,
          Number.POSITIVE_INFINITY,
        );
        monthlyFlow.savingsPolicy.workplacePlanned = workplace.planned;
        monthlyFlow.savingsPolicy.workplaceAllowed = workplace.deposited;
        monthlyFlow.savingsPolicy.workplaceUnallocated =
          workplace.unallocated;
      }
    }

    const withdrawalAccounts = [...inputs.accounts].sort(
      (left, right) =>
        left.withdrawalPriority - right.withdrawalPriority,
    );
    const registeredWithdrawalSource = (
      account: FinancialAccountInput,
    ): "rrspWithdrawals" | "rrifWithdrawals" =>
      inputs.rrifMinimumWithdrawals.mode === "statutory" &&
      rrifLifecycleForAccount(rrifState, account.id) === "rrif"
        ? "rrifWithdrawals"
        : "rrspWithdrawals";
    let withdrawalTaxTotal = 0;
    let mandatoryRrifPayments = 0;
    const fundCashNeedFromWithdrawals = (
      requestedNetCash: number,
      plannedGross = false,
    ): WithdrawalFundingResult => {
      let netCashGenerated = 0;
      let grossProceedsGenerated = 0;
      let signedTaxAdjustment = 0;
      for (const account of withdrawalAccounts) {
        if (plannedGross && account.type !== "rrsp_rrif") continue;
        const remaining = Math.max(
          0,
          requestedNetCash - (plannedGross ? grossProceedsGenerated : netCashGenerated),
        );
        if (remaining <= 0) break;
        const balance = balances.get(account.id) ?? 0;
        if (balance <= 0) continue;
        let grossWithdrawal = Math.min(balance, remaining);
        let netCash = grossWithdrawal;
        let withdrawalTaxAdjustment = 0;
        let committedNonRegisteredDisposition = false;
        if (account.type === "rrsp_rrif") {
          const taxIncomeSource = registeredWithdrawalSource(account);
          let withdrawalTax: number;
          if (inputs.tax.mode === "flat_compatibility") {
            const netRate = 1 - inputs.tax.effectiveTaxRate;
            grossWithdrawal = Math.min(balance, remaining / netRate);
            withdrawalTax =
              grossWithdrawal * inputs.tax.effectiveTaxRate;
            netCash = grossWithdrawal - withdrawalTax;
          } else {
            const canadianTax = inputs.tax;
            const currentPosition = canadianTaxPosition({
              state: canadianTaxYearState!,
              tax: canadianTax,
              ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
              pensionIncomeCreditEligible:
                inputs.person.pensionIncomeCreditEligible,
            });
            const solution = plannedGross ? { grossWithdrawal: Math.max(0, Math.floor((Math.min(balance, remaining) + 1e-9) * 100) / 100) } : solveTaxableWithdrawal({
              incomeSource: taxIncomeSource,
              availableBalance: balance,
              requiredNetCash: remaining,
              minimumIncrementalTax:
                -currentPosition.projectionFundedTax,
              incrementalTax: (candidate) => {
                const candidateState = cloneCanadianTaxYearState(
                  canadianTaxYearState!,
                );
                addCanadianTaxIncome(
                  candidateState,
                  taxIncomeSource,
                  candidate,
                  false,
                );
                const candidatePosition = canadianTaxPosition({
                  state: candidateState,
                  unchangedEmbeddedTax: currentPosition.embedded,
                  tax: canadianTax,
                  ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
                  pensionIncomeCreditEligible:
                    inputs.person.pensionIncomeCreditEligible,
                });
                return (
                  candidatePosition.projectionFundedTax -
                  currentPosition.projectionFundedTax
                );
              },
            });
            grossWithdrawal = solution.grossWithdrawal;
            addCanadianTaxIncome(
              canadianTaxYearState!,
              taxIncomeSource,
              grossWithdrawal,
              false,
            );
            const recognized = recognizeCanadianProjectionTax({
              state: canadianTaxYearState!,
              tax: canadianTax,
              ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
              pensionIncomeCreditEligible:
                inputs.person.pensionIncomeCreditEligible,
            });
            withdrawalTax = recognized.newlyRecognizedTax;
            netCash = grossWithdrawal - withdrawalTax;
            monthlyFlow.outflows.oasRecoveryTax +=
              recognized.newlyRecognizedOasRecoveryTax;
            if (
              Math.abs(centDifference(
                [grossWithdrawal],
                [withdrawalTax, netCash],
              )) > 0.01
            ) {
              throw new Error(
                "Canadian taxable withdrawal failed to reconcile gross, tax, and net proceeds",
              );
            }
          }
          monthlyFlow.outflows.tax += withdrawalTax;
          withdrawalTaxTotal += withdrawalTax;
          withdrawalTaxAdjustment = withdrawalTax;
        } else if (
          account.type === "non_registered" &&
          inputs.nonRegisteredTaxation.mode === "simplified_canadian"
        ) {
          if (inputs.tax.mode !== "canadian_annual") {
            throw new Error("Simplified non-registered dispositions require Canadian annual tax");
          }
          const canadianTax = inputs.tax;
          const currentPosition = canadianTaxPosition({
            state: canadianTaxYearState!,
            tax: canadianTax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
          });
          const solution = solveTaxableWithdrawal({
            incomeSource: "nonRegisteredDisposition",
            availableBalance: balance,
            requiredNetCash: remaining,
            minimumIncrementalTax: -currentPosition.projectionFundedTax,
            incrementalTax: (candidate) => {
              const preview = previewNonRegisteredDisposition({
                state: nonRegisteredState,
                accountId: account.id,
                grossProceeds: candidate,
              });
              const candidateTaxState = cloneCanadianTaxYearState(
                canadianTaxYearState!,
              );
              addCanadianTaxIncome(
                candidateTaxState,
                "capitalGains",
                preview.realizedCapitalGain,
                false,
              );
              addCanadianTaxIncome(
                candidateTaxState,
                "capitalLosses",
                preview.realizedCapitalLoss,
                false,
              );
              const candidatePosition = canadianTaxPosition({
                state: candidateTaxState,
                unchangedEmbeddedTax: currentPosition.embedded,
                tax: canadianTax,
                ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
                pensionIncomeCreditEligible:
                  inputs.person.pensionIncomeCreditEligible,
              });
              return (
                candidatePosition.projectionFundedTax -
                currentPosition.projectionFundedTax
              );
            },
          });
          grossWithdrawal = solution.grossWithdrawal;
          const preview = previewNonRegisteredDisposition({
            state: nonRegisteredState,
            accountId: account.id,
            grossProceeds: grossWithdrawal,
          });
          commitNonRegisteredDisposition({
            state: nonRegisteredState,
            preview,
            calendarYear,
            inflationFactor: factor,
            openingInflationFactor: previousFactor,
          });
          committedNonRegisteredDisposition = true;
          addCanadianTaxIncome(
            canadianTaxYearState!,
            "capitalGains",
            preview.realizedCapitalGain,
            false,
          );
          addCanadianTaxIncome(
            canadianTaxYearState!,
            "capitalLosses",
            preview.realizedCapitalLoss,
            false,
          );
          const recognized = recognizeCanadianProjectionTax({
            state: canadianTaxYearState!,
            tax: canadianTax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
          });
          const dispositionTax = recognized.newlyRecognizedTax;
          netCash = grossWithdrawal - dispositionTax;
          monthlyFlow.outflows.tax += dispositionTax;
          monthlyFlow.outflows.oasRecoveryTax +=
            recognized.newlyRecognizedOasRecoveryTax;
          withdrawalTaxTotal += dispositionTax;
          withdrawalTaxAdjustment = dispositionTax;
          if (
            Math.abs(
              centDifference(
                [grossWithdrawal],
                [dispositionTax, netCash],
              ),
            ) > 0.01
          ) {
            throw new Error(
              "Non-registered disposition failed to reconcile gross proceeds, signed tax, and net cash",
            );
          }
        }
        if (buildReport) movements.get(account.id)!.withdrawals += grossWithdrawal;
        balances.set(
          account.id,
          committedNonRegisteredDisposition
            ? nonRegisteredState.accounts.get(account.id)!.currentMarketValue
            : balance - grossWithdrawal,
        );
        if (
          account.type === "rrsp_rrif" &&
          inputs.rrifMinimumWithdrawals.mode === "statutory" &&
          rrifLifecycleForAccount(rrifState, account.id) === "rrif"
        ) {
          mandatoryRrifPayments += Math.min(grossWithdrawal, remainingRrifMinimum(rrifState, calendarYear, account.id));
          recordOrdinaryRrifWithdrawal({
            state: rrifState,
            calendarYear,
            accountId: account.id,
            amount: grossWithdrawal,
            inflationFactor: factor,
          });
        }
        addWithdrawal(
          monthlyFlow.withdrawals,
          account.type,
          grossWithdrawal,
        );
        if (account.type === "tfsa") {
          tfsaWithdrawalsByYear.set(
            calendarYear,
            (tfsaWithdrawalsByYear.get(calendarYear) ?? 0) +
              grossWithdrawal,
          );
        }
        grossProceedsGenerated += grossWithdrawal;
        signedTaxAdjustment += withdrawalTaxAdjustment;
        netCashGenerated += netCash;
      }
      const result = settleWithdrawalFunding({
        requestedNetCash,
        netCashGenerated,
      });
      const differences = [
        centDifference(
          [grossProceedsGenerated],
          [signedTaxAdjustment, result.netCashGenerated],
        ),
        centDifference(
          [result.netCashGenerated],
          [result.netCashApplied, result.excessNetCash],
        ),
        centDifference(
          [requestedNetCash],
          [result.netCashApplied, result.unmetNetCash],
        ),
      ];
      if (differences.some((difference) => Math.abs(difference) > 0.01)) {
        throw new Error(
          "Withdrawal funding failed to reconcile gross proceeds, signed tax, generated cash, applied cash, excess cash, and unmet cash",
        );
      }
      return result;
    };

    let plannedRegisteredWithdrawals = 0;
    let plannedNetCash = 0;
    const mandatoryRrifYear = inputs.retirementDrawdown?.strategy === "planned_registered_bridge" && [...rrifState.accounts.values()].some((account) =>
      account.establishmentYear !== null && calendarYear > account.establishmentYear);
    if (inputs.retirementDrawdown?.strategy === "planned_registered_bridge" &&
        month > retirementMonth && !mandatoryRrifYear &&
        age < Math.min(inputs.person.cpp.startAge, inputs.person.oas.startAge) - AGE_TOLERANCE) {
      const before = monthlyFlow.withdrawals.rrspRrif;
      const funding = fundCashNeedFromWithdrawals(
        inputs.retirementDrawdown.annualRegisteredWithdrawalToday! * factor / MONTHS_PER_YEAR,
        true,
      );
      plannedRegisteredWithdrawals = monthlyFlow.withdrawals.rrspRrif - before;
      plannedNetCash = funding.netCashGenerated;
    }
    let mandatoryRrifTrueUp = 0;
    let availableCurrentMonthCash =
      income.total + unassignedEventInflows + plannedNetCash;
    // Liquidation is only a preflight for debt that current cash cannot fund.
    // Its hypothetical tax positions are otherwise unused.
    let availableNetWithdrawalCash = 0;
    if (requiredLiabilityCashPayment > availableCurrentMonthCash) {
      const previewCanadianTaxState = canadianTaxYearState
        ? cloneCanadianTaxYearState(canadianTaxYearState)
        : null;
      const previewNonRegisteredState =
        cloneNonRegisteredSimulationState(nonRegisteredState);
      availableNetWithdrawalCash = withdrawalAccounts.reduce(
        (total, account) => {
          const balance = balances.get(account.id) ?? 0;
          if (
            account.type === "non_registered" &&
            inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ) {
            if (inputs.tax.mode !== "canadian_annual") {
              throw new Error("Simplified non-registered preview requires Canadian annual tax");
            }
            const canadianTax = inputs.tax;
            const gross = Math.max(
              0,
              Math.floor((balance + 1e-9) * 100) / 100,
            );
            const before = canadianTaxPosition({
              state: previewCanadianTaxState!,
              tax: canadianTax,
              ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
              pensionIncomeCreditEligible:
                inputs.person.pensionIncomeCreditEligible,
            });
            const preview = previewNonRegisteredDisposition({
              state: previewNonRegisteredState,
              accountId: account.id,
              grossProceeds: gross,
            });
            addCanadianTaxIncome(
              previewCanadianTaxState!,
              "capitalGains",
              preview.realizedCapitalGain,
              false,
            );
            addCanadianTaxIncome(
              previewCanadianTaxState!,
              "capitalLosses",
              preview.realizedCapitalLoss,
              false,
            );
            const after = canadianTaxPosition({
              state: previewCanadianTaxState!,
              tax: canadianTax,
              ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
              pensionIncomeCreditEligible:
                inputs.person.pensionIncomeCreditEligible,
            });
            commitNonRegisteredDisposition({
              state: previewNonRegisteredState,
              preview,
              calendarYear,
              inflationFactor: factor,
              openingInflationFactor: previousFactor,
            });
            return total + gross -
              (after.projectionFundedTax - before.projectionFundedTax);
          }
          if (
            account.type !== "rrsp_rrif" ||
            inputs.tax.mode === "flat_compatibility"
          ) {
            return (
              total +
              (account.type === "rrsp_rrif"
                ? balance * (1 - inputs.tax.effectiveTaxRate)
                : balance)
            );
          }
          const gross = Math.max(0, Math.floor((balance + 1e-9) * 100) / 100);
          const taxIncomeSource = registeredWithdrawalSource(account);
          const before = canadianTaxPosition({
            state: previewCanadianTaxState!,
            tax: inputs.tax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
          });
          addCanadianTaxIncome(
            previewCanadianTaxState!,
            taxIncomeSource,
            gross,
            false,
          );
          const after = canadianTaxPosition({
            state: previewCanadianTaxState!,
            tax: inputs.tax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
          });
          const incrementalTax =
            after.projectionFundedTax - before.projectionFundedTax;
          return (
            total +
            gross -
            incrementalTax
          );
        },
        0,
      );
    }
    const anticipatedRequiredLiabilityShortfall = Math.max(
      0,
      requiredLiabilityCashPayment -
        availableCurrentMonthCash -
        availableNetWithdrawalCash,
    );
    if (anticipatedRequiredLiabilityShortfall > 0.005) {
      if (options.fundingCheckOnly) return { complete: false, terminalFinancialAssetsToday: 0, terminalFloorMet: false, provisionalTax: !taxCoverage.supportedComplete,
        failure: { date: calendarMonthKey, category: "required_outflow", shortfallToday: anticipatedRequiredLiabilityShortfall / factor,
          message: "Required liability payment is unfunded.", action: "Review the debt payment and available cash or withdrawal assets." } };
      if (month <= retirementMonth) {
        throw new Error(
          `Required liability payment could not be funded for ${calendarMonthKey}`,
        );
      }
      retirementUnmetRequiredOutflow +=
        anticipatedRequiredLiabilityShortfall;
      firstShortfallAge ??= inputs.person.currentAge + month / MONTHS_PER_YEAR;
      if (evaluationOnly) break projectionMonths;
      if (!ordinaryRetirementMonthOpening) {
        throw new Error(
          "The projected retirement month opening state was not captured",
        );
      }
      restoreMap(balances, ordinaryRetirementMonthOpening.balances);
      restoreMap(
        nonFinancialAssetValues,
        ordinaryRetirementMonthOpening.nonFinancialAssetValues,
      );
      restoreMap(
        liabilityBalances,
        ordinaryRetirementMonthOpening.liabilityBalances,
      );
      tfsaRoom = ordinaryRetirementMonthOpening.tfsaRoom;
      rrspRoom = ordinaryRetirementMonthOpening.rrspRoom;
      restoreMap(
        tfsaWithdrawalsByYear,
        ordinaryRetirementMonthOpening.tfsaWithdrawalsByYear,
      );
      restoreMap(
        rrspGenerationByYear,
        ordinaryRetirementMonthOpening.rrspGenerationByYear,
      );
      canadianTaxYearState =
        ordinaryRetirementMonthOpening.canadianTaxYearState
          ? cloneCanadianTaxYearState(
              ordinaryRetirementMonthOpening.canadianTaxYearState,
            )
          : null;
      rrifState = cloneRrifSimulationState(
        ordinaryRetirementMonthOpening.rrifState,
      );
      nonRegisteredState = cloneNonRegisteredSimulationState(
        ordinaryRetirementMonthOpening.nonRegisteredState,
      );
      projectedRetirementLiabilityShortfall = {
        calendarMonth: calendarMonthKey,
        calendarYear,
        age: workingAge,
      };
      const lastCompletedMonth = month - 1;
      if (lastCompletedMonth > previousSnapshotMonth) {
        const lastCompletedCalendarMonthIndex =
          startMonth - 1 + lastCompletedMonth - 1;
        const lastCompletedCalendarYear =
          startYear +
          Math.floor(
            lastCompletedCalendarMonthIndex / MONTHS_PER_YEAR,
          );
        snapshot(
          lastCompletedMonth,
          previousSnapshotMonth,
          lastCompletedCalendarYear,
        );
      }
      break projectionMonths;
    }
    const liabilityPaymentFromCurrentCash = Math.min(
      availableCurrentMonthCash,
      requiredLiabilityCashPayment,
    );
    availableCurrentMonthCash -= liabilityPaymentFromCurrentCash;
    const liabilityWithdrawalFunding =
      fundCashNeedFromWithdrawals(
        requiredLiabilityCashPayment -
          liabilityPaymentFromCurrentCash,
      );
    availableCurrentMonthCash +=
      liabilityWithdrawalFunding.excessNetCash;
    if (liabilityWithdrawalFunding.unmetNetCash > 0.005) {
      if (options.fundingCheckOnly) return { complete: false, terminalFinancialAssetsToday: 0, terminalFloorMet: false, provisionalTax: !taxCoverage.supportedComplete,
        failure: { date: calendarMonthKey, category: "required_outflow", shortfallToday: liabilityWithdrawalFunding.unmetNetCash / factor,
          message: "Required liability payment is unfunded.", action: "Review the debt payment and available cash or withdrawal assets." } };
      throw new Error(
        `Required liability payment could not be funded for ${calendarMonthKey}`,
      );
    }

    for (const demand of liabilityPaymentDemands) {
      const schedule = demand.schedule;
      liabilityBalances.set(
        demand.liabilityId,
        schedule.closingBalance,
      );
      if (
        schedule.openingBalance > 0 &&
        schedule.closingBalance === 0 &&
        liabilityPayoffDates[demand.liabilityId] === null
      ) {
        liabilityPayoffDates[demand.liabilityId] = lastDayOfMonth(
          calendarYear,
          calendarMonth,
        );
      }
      monthlyFlow.liabilitySchedules[demand.liabilityId] = schedule;
      liabilityInterest += schedule.interest;
      liabilityPrincipal += schedule.principal;
      liabilityLumpSumPrincipal += schedule.lumpSumPrincipal;
      liabilityCashPayment += demand.cashPayment;

      if (month <= retirementMonth) {
        nominalNetWorthBridge.liabilityPrincipalPayments +=
          schedule.principal + schedule.lumpSumPrincipal;
        nominalNetWorthBridge.liabilityPrincipalReduction +=
          schedule.openingBalance - schedule.closingBalance;
        realNetWorthBridge.liabilityPrincipalPayments +=
          (schedule.principal + schedule.lumpSumPrincipal) / factor;
        realNetWorthBridge.liabilityPrincipalReduction +=
          schedule.openingBalance / previousFactor -
          schedule.closingBalance / factor;
      }
    }
    monthlyFlow.outflows.liabilityInterest = liabilityInterest;
    monthlyFlow.outflows.liabilityPrincipal = liabilityPrincipal;
    monthlyFlow.outflows.liabilityLumpSumPrincipal =
      liabilityLumpSumPrincipal;
    monthlyFlow.outflows.liabilityCashPayment =
      liabilityCashPayment;

    // Comparison is opt-in. Existing projections retain their funding policy.
    const reserveDeficit = () => reserveFundingShortfall(inputs, balances, month);
    if (!simplePolicy) {
      for (const route of inputs.contributionWaterfall.routes) {
        const available = (options.cashConstrainedPersonalContributions || options.cashConstrainedPersonalContributionsAtAge?.(workingAge))
          ? Math.max(0, availableCurrentMonthCash - essential - discretionary - regularTax - recoveryTax - eventOutflows - cashFundedContributions - reserveDeficit())
          : Number.POSITIVE_INFINITY;
        processContributionRoute(route, available);
      }
    }

    let cashPosition =
      availableCurrentMonthCash -
      essential -
      discretionary -
      regularTax -
      recoveryTax -
      cashFundedContributions -
      eventOutflows;
    if (cashPosition < 0) {
      const spendingWithdrawalFunding = fundCashNeedFromWithdrawals(
        -cashPosition,
      );
      if (spendingWithdrawalFunding.unmetNetCash > 0) {
        monthlyFlow.outflows.unmetSpending +=
          spendingWithdrawalFunding.unmetNetCash;
      }
      cashPosition = spendingWithdrawalFunding.excessNetCash;
    }

    if (
      inputs.rrifMinimumWithdrawals.mode === "statutory" &&
      calendarMonth === MONTHS_PER_YEAR
    ) {
      for (const account of registeredAccounts(inputs.accounts)) {
        if (rrifLifecycleForAccount(rrifState, account.id) !== "rrif") {
          continue;
        }
        const remainingMinimum = remainingRrifMinimum(
          rrifState,
          calendarYear,
          account.id,
        );
        if (remainingMinimum <= 0.000001) continue;
        const balance = balances.get(account.id) ?? 0;
        const payableTrueUp = remainingMinimum;
        const grossWithdrawal = Math.min(balance, payableTrueUp);
        if (grossWithdrawal <= 0) {
          recordForcedRrifWithdrawal({
            state: rrifState,
            calendarYear,
            accountId: account.id,
            amount: 0,
            inflationFactor: factor,
            exhausted: true,
          });
          continue;
        }
        let taxAdjustment: number;
        if (inputs.tax.mode === "flat_compatibility") {
          taxAdjustment = grossWithdrawal * inputs.tax.effectiveTaxRate;
        } else {
          addCanadianTaxIncome(
            canadianTaxYearState!,
            "rrifWithdrawals",
            grossWithdrawal,
            false,
          );
          const recognized = recognizeCanadianProjectionTax({
            state: canadianTaxYearState!,
            tax: inputs.tax,
            ageAtYearEnd: ageAtEndOfTaxYear(calendarYear),
            pensionIncomeCreditEligible:
              inputs.person.pensionIncomeCreditEligible,
          });
          taxAdjustment = recognized.newlyRecognizedTax;
          monthlyFlow.outflows.oasRecoveryTax +=
            recognized.newlyRecognizedOasRecoveryTax;
        }
        const netCash = grossWithdrawal - taxAdjustment;
        if (
          Math.abs(
            centDifference(
              [grossWithdrawal],
              [taxAdjustment, netCash],
            ),
          ) > 0.01
        ) {
          throw new Error(
            "Forced RRIF withdrawal failed to reconcile gross, tax, and net cash",
          );
        }
        if (buildReport) movements.get(account.id)!.withdrawals += grossWithdrawal;
        balances.set(account.id, Math.max(0, balance - grossWithdrawal));
        addWithdrawal(
          monthlyFlow.withdrawals,
          account.type,
          grossWithdrawal,
        );
        monthlyFlow.outflows.tax += taxAdjustment;
        withdrawalTaxTotal += taxAdjustment;
        cashPosition += netCash;
        mandatoryRrifTrueUp += grossWithdrawal;
        mandatoryRrifPayments += grossWithdrawal;
        recordForcedRrifWithdrawal({
          state: rrifState,
          calendarYear,
          accountId: account.id,
          amount: grossWithdrawal,
          inflationFactor: factor,
          exhausted: balance + 0.000001 < payableTrueUp,
        });
      }
    }

    if (options.liquidateAtTerminal && month === totalMonths) {
      // A comparison-only hypothetical liquidation, using the same ACB and
      // annual tax ledger. No parallel terminal tax approximation.
      terminalLiquidationActive = true;
      cashPosition += fundCashNeedFromWithdrawals(Number.MAX_SAFE_INTEGER / 100).netCashGenerated;
    }

    if (options.consumeUncommittedSurplusAtAge?.(workingAge)) {
      // Verification only, never the displayed scenario: remove uncommitted cash
      // from future retirement funding while preserving required liquidity.
      const consumed = Math.max(0, cashPosition - reserveDeficit());
      cashPosition -= consumed;
      discretionary += consumed;
      monthlyFlow.outflows.discretionary += consumed;
    }

    if (simplePolicy) {
      const positiveCashAvailable = Math.max(0, cashPosition);
      monthlyFlow.savingsPolicy.positiveCashAvailable =
        positiveCashAvailable;
      const personalRoute = inputs.contributionWaterfall.routes.find(
        (route) =>
          route.sourceAccountId ===
          simplePolicy.personalTfsaAccountId,
      );
      if (personalRoute) {
        const personal = processContributionRoute(
          personalRoute,
          (options.cashConstrainedPersonalContributions || options.cashConstrainedPersonalContributionsAtAge?.(workingAge))
            ? Math.max(0, positiveCashAvailable - reserveDeficit())
            : positiveCashAvailable,
        );
        monthlyFlow.savingsPolicy.personalPlanned = personal.planned;
        monthlyFlow.savingsPolicy.personalAllowed = personal.deposited;
        monthlyFlow.savingsPolicy.personalUnallocated =
          personal.unallocated;
        cashPosition -= personal.deposited;
      }

      // Reserve this plan's rejected, cash-backed share before other allocations.
      // It remains spendable operating cash in later calculation periods.
      const personalRetained = monthlyFlow.savingsPolicy.personalRetainedAsCash;
      if (personalRetained > 0) {
        depositIntoAccount(simplePolicy.operatingCashAccountId, personalRetained);
        monthlyFlow.accountSurplusAllocations[simplePolicy.operatingCashAccountId] =
          (monthlyFlow.accountSurplusAllocations[simplePolicy.operatingCashAccountId] ?? 0) + personalRetained;
        cashPosition -= personalRetained;
      }

      const routeThroughPersonalWaterfall = (
        requested: number,
        source: "reserve_building" | "unplanned_sweep",
      ): number => {
        let remaining = requested;
        let deposited = 0;
        for (const destinationId of
          inputs.contributionWaterfall.surplusDestinationAccountIds) {
          if (remaining <= 0) break;
          const destination = inputs.accounts.find(
            (account) => account.id === destinationId,
          )!;
          const amount = Math.min(
            remaining,
            availableForAccount(destination, workingAge),
          );
          if (amount <= 0) continue;
          consumeRoom(destination, amount);
          depositIntoAccount(destination.id, amount);
          monthlyFlow.accountSurplusAllocations[destination.id] =
            (monthlyFlow.accountSurplusAllocations[destination.id] ?? 0) +
            amount;
          if (source === "unplanned_sweep") {
            monthlyFlow.accountSweepAllocations[destination.id] =
              (monthlyFlow.accountSweepAllocations[destination.id] ?? 0) +
              amount;
          }
          monthlyFlow.accountContributions[destination.id] =
            (monthlyFlow.accountContributions[destination.id] ?? 0) + amount;
          const detail = contributionDetail(monthlyFlow, destination.id);
          detail.depositedIntoAccount += amount;
          detail.surplusFundedDeposit += amount;
          detail.cashFunded += amount;
          monthlyFlow.contributions.surplusFunded += amount;
          monthlyFlow.contributions.cashFunded += amount;
          monthlyFlow.contributions.total += amount;
          monthlyFlow.outflows.contributions += amount;
          if (destination.type === "tfsa") {
            monthlyFlow.registeredAccountRoom.tfsa
              .surplusFundedContributions += amount;
            monthlyFlow.registeredAccountRoom.tfsa.allowedContributions +=
              amount;
          }
          if (destination.type === "rrsp_rrif") {
            monthlyFlow.registeredAccountRoom.rrsp
              .surplusFundedContributions += amount;
            monthlyFlow.registeredAccountRoom.rrsp.allowedContributions +=
              amount;
          }
          deposited += amount;
          remaining -= amount;
        }
        if (remaining > 0.01) {
          throw new Error(
            "Simple personal investment waterfall left cash unallocated",
          );
        }
        return deposited;
      };

      const operatingTarget = simplePolicy.operatingCashTarget
        ? simplePolicy.operatingCashTarget.targetToday *
          indexedFactor(
            simplePolicy.operatingCashTarget.indexingRate,
            month,
          )
        : 0;
      const reserveTarget = monthlyFlow.surplusAllocation.reserveTarget;
      const combinedReserveBalance = () =>
        reserveAccounts.reduce(
          (total, account) => total + (balances.get(account.id) ?? 0),
          0,
        );
      const fundCashTargets = (available: number) => {
        let remaining = available;
        const operatingBalance =
          balances.get(simplePolicy.operatingCashAccountId) ?? 0;
        const operatingFunding = Math.min(
          remaining,
          Math.max(0, operatingTarget - operatingBalance),
        );
        if (operatingFunding > 0) {
          depositIntoAccount(simplePolicy.operatingCashAccountId, operatingFunding);
          monthlyFlow.accountSurplusAllocations[
            simplePolicy.operatingCashAccountId
          ] =
            (monthlyFlow.accountSurplusAllocations[
              simplePolicy.operatingCashAccountId
            ] ?? 0) + operatingFunding;
          remaining -= operatingFunding;
        }
        const reserveFunding = Math.min(
          remaining,
          Math.max(0, reserveTarget - combinedReserveBalance()),
        );
        if (reserveFunding > 0) {
          depositIntoAccount(reserveRefillAccount.id, reserveFunding);
          monthlyFlow.accountSurplusAllocations[reserveRefillAccount.id] =
            (monthlyFlow.accountSurplusAllocations[
              reserveRefillAccount.id
            ] ?? 0) + reserveFunding;
          remaining -= reserveFunding;
        }
        return { operatingFunding, reserveFunding, remaining };
      };

      const reservePhase =
        workingAge < inputs.person.retirementAge - AGE_TOLERANCE
          ? simplePolicy.reserveBuildingPhases.find(
              (phase) =>
                workingAge >= phase.startAge - AGE_TOLERANCE &&
                workingAge < phase.endAge - AGE_TOLERANCE,
            )
          : undefined;
      const reservePlanned = reservePhase
        ? reservePhase.monthlyAmountToday *
          indexedFactor(
            reservePhase.indexingRate,
            phaseMonth(age, reservePhase.startAge),
          )
        : 0;
      const reserveFunded = Math.min(
        reservePlanned,
        Math.max(0, cashPosition),
      );
      const reserveTargetFunding = fundCashTargets(reserveFunded);
      const reserveRetained =
        reserveTargetFunding.operatingFunding +
        reserveTargetFunding.reserveFunding;
      const reserveRedirected = routeThroughPersonalWaterfall(
        reserveTargetFunding.remaining,
        "reserve_building",
      );
      cashPosition -= reserveFunded;
      const unplannedCash = Math.max(0, cashPosition);
      let unplannedCashRetained = 0;
      let unplannedCashSwept = 0;
      let unplannedReserveRefill = 0;
      let unplannedTargetRetained = 0;
      const retainCareerSurplus = options.retainSurplusAtAge?.(workingAge);
      if (simplePolicy.unplannedCash === "retain_in_operating_cash" || retainCareerSurplus) {
        // Career retention still funds protected liquidity before retaining the
        // remainder. Keep the legacy non-career retention policy unchanged.
        const targetFunding = retainCareerSurplus ? fundCashTargets(unplannedCash) : null;
        unplannedTargetRetained = targetFunding
          ? targetFunding.operatingFunding + targetFunding.reserveFunding
          : 0;
        unplannedReserveRefill = targetFunding?.reserveFunding ?? 0;
        unplannedCashRetained = targetFunding?.remaining ?? unplannedCash;
        if (unplannedCashRetained > 0) {
          depositIntoAccount(
            simplePolicy.operatingCashAccountId,
            unplannedCashRetained,
          );
          monthlyFlow.accountSurplusAllocations[
            simplePolicy.operatingCashAccountId
          ] =
            (monthlyFlow.accountSurplusAllocations[
              simplePolicy.operatingCashAccountId
            ] ?? 0) + unplannedCashRetained;
        }
        unplannedCashRetained += unplannedTargetRetained;
      } else {
        const unplannedTargetFunding = fundCashTargets(unplannedCash);
        unplannedCashRetained =
          unplannedTargetFunding.operatingFunding +
          unplannedTargetFunding.reserveFunding;
        unplannedTargetRetained = unplannedCashRetained;
        unplannedReserveRefill = unplannedTargetFunding.reserveFunding;
        unplannedCashSwept = routeThroughPersonalWaterfall(
          unplannedTargetFunding.remaining,
          "unplanned_sweep",
        );
      }
      const policyGenerated =
        personalRetained + reserveFunded + unplannedCashRetained + unplannedCashSwept;
      monthlyFlow.surplusAllocation.generated = policyGenerated;
      monthlyFlow.surplusAllocation.reserveRefill =
        reserveTargetFunding.reserveFunding + unplannedReserveRefill;
      monthlyFlow.surplusAllocation.retainedAsCash =
        personalRetained + reserveRetained + unplannedCashRetained;
      monthlyFlow.surplusAllocation.redirected =
        reserveRedirected + unplannedCashSwept;
      monthlyFlow.savingsPolicy.reservePlanned = reservePlanned;
      monthlyFlow.savingsPolicy.reserveFunded = reserveFunded;
      monthlyFlow.savingsPolicy.reserveRetainedAsCash =
        reserveRetained;
      monthlyFlow.savingsPolicy.reserveRedirected =
        reserveRedirected;
      monthlyFlow.savingsPolicy.reserveUnfunded =
        reservePlanned - reserveFunded;
      monthlyFlow.savingsPolicy.operatingCashTarget = operatingTarget;
      monthlyFlow.savingsPolicy.operatingCashBalance =
        balances.get(simplePolicy.operatingCashAccountId) ?? 0;
      monthlyFlow.savingsPolicy.combinedReserveTarget = reserveTarget;
      monthlyFlow.savingsPolicy.combinedReserveBalance =
        combinedReserveBalance();
      monthlyFlow.savingsPolicy.targetFundingRetained =
        reserveRetained + unplannedTargetRetained;
      monthlyFlow.savingsPolicy.unplannedCashRetained =
        unplannedCashRetained;
      monthlyFlow.savingsPolicy.unplannedCashSwept =
        unplannedCashSwept;
      monthlyFlow.savingsPolicy.operatingTargetUnfunded = Math.max(
        0,
        operatingTarget - monthlyFlow.savingsPolicy.operatingCashBalance,
      );
      monthlyFlow.savingsPolicy.reserveTargetUnfunded = Math.max(
        0,
        reserveTarget - monthlyFlow.savingsPolicy.combinedReserveBalance,
      );
      monthlyFlow.savingsPolicy.totalInvestmentDeposits =
        monthlyFlow.contributions.total;
      cashPosition = 0;
    } else if (cashPosition > 0) {
      const generated = cashPosition;
      const reserveBalance = reserveAccounts.reduce(
        (total, account) => total + (balances.get(account.id) ?? 0),
        0,
      );
      const reserveShortfall = Math.max(
        0,
        monthlyFlow.surplusAllocation.reserveTarget - reserveBalance,
      );
      const reserveRefill = Math.min(generated, reserveShortfall);
      if (reserveRefill > 0) {
        depositIntoAccount(reserveRefillAccount.id, reserveRefill);
        monthlyFlow.accountSurplusAllocations[reserveRefillAccount.id] =
          reserveRefill;
      }
      const excess = generated - reserveRefill;
      let retainedAsCash = reserveRefill;
      let redirected = 0;
      if (inputs.surplusAllocation.excess.mode === "retain_as_cash" || options.retainSurplusAtAge?.(workingAge)) {
        if (excess > 0) {
          depositIntoAccount(reserveRefillAccount.id, excess);
          monthlyFlow.accountSurplusAllocations[reserveRefillAccount.id] =
            (monthlyFlow.accountSurplusAllocations[
              reserveRefillAccount.id
            ] ?? 0) +
            excess;
        }
        retainedAsCash += excess;
      } else if (
        inputs.surplusAllocation.excess.mode === "allocate_to_account"
      ) {
        if (excess > 0) {
          depositIntoAccount(destinationAccount!.id, excess);
          monthlyFlow.accountSurplusAllocations[destinationAccount!.id] =
            excess;
        }
        redirected = excess;
      } else {
        let remainingExcess = excess;
        for (const destinationId of
          inputs.contributionWaterfall.surplusDestinationAccountIds) {
          if (remainingExcess <= 0) break;
          const waterfallDestination = inputs.accounts.find(
            (account) => account.id === destinationId,
          )!;
          const amount = Math.min(
            remainingExcess,
            availableForAccount(waterfallDestination, workingAge),
          );
          if (amount <= 0) continue;
          consumeRoom(waterfallDestination, amount);
          depositIntoAccount(waterfallDestination.id, amount);
          monthlyFlow.accountSurplusAllocations[waterfallDestination.id] =
            (monthlyFlow.accountSurplusAllocations[
              waterfallDestination.id
            ] ?? 0) + amount;
          monthlyFlow.accountContributions[waterfallDestination.id] =
            (monthlyFlow.accountContributions[waterfallDestination.id] ?? 0) +
            amount;
          const detail = contributionDetail(
            monthlyFlow,
            waterfallDestination.id,
          );
          detail.depositedIntoAccount += amount;
          detail.surplusFundedDeposit += amount;
          detail.cashFunded += amount;
          monthlyFlow.contributions.surplusFunded += amount;
          monthlyFlow.contributions.cashFunded += amount;
          monthlyFlow.contributions.total += amount;
          monthlyFlow.outflows.contributions += amount;
          if (waterfallDestination.type === "tfsa") {
            monthlyFlow.registeredAccountRoom.tfsa
              .surplusFundedContributions += amount;
            monthlyFlow.registeredAccountRoom.tfsa.allowedContributions +=
              amount;
          }
          if (waterfallDestination.type === "rrsp_rrif") {
            monthlyFlow.registeredAccountRoom.rrsp
              .surplusFundedContributions += amount;
            monthlyFlow.registeredAccountRoom.rrsp.allowedContributions +=
              amount;
          }
          redirected += amount;
          remainingExcess -= amount;
        }
        if (remainingExcess > 0) {
          depositIntoAccount(reserveRefillAccount.id, remainingExcess);
          monthlyFlow.accountSurplusAllocations[reserveRefillAccount.id] =
            (monthlyFlow.accountSurplusAllocations[
              reserveRefillAccount.id
            ] ?? 0) + remainingExcess;
          retainedAsCash += remainingExcess;
        }
      }
      monthlyFlow.surplusAllocation.generated = generated;
      monthlyFlow.surplusAllocation.reserveRefill = reserveRefill;
      monthlyFlow.surplusAllocation.retainedAsCash = retainedAsCash;
      monthlyFlow.surplusAllocation.redirected = redirected;
      cashPosition = 0;
    }

    monthlyFlow.outflows.total =
      monthlyFlow.outflows.essential +
      monthlyFlow.outflows.discretionary +
      monthlyFlow.outflows.liabilityCashPayment +
      monthlyFlow.outflows.oneTime +
      monthlyFlow.outflows.tax +
      monthlyFlow.outflows.contributions +
      monthlyFlow.outflows.unmetRequiredOutflow +
      monthlyFlow.outflows.unmetSpending;
    if (month > retirementMonth) {
      retirementUnmetRequiredOutflow +=
        monthlyFlow.outflows.unmetRequiredOutflow;
      retirementUnmetSpending += monthlyFlow.outflows.unmetSpending;
      if (retirementUnmetRequiredOutflow > 0.000001 || retirementUnmetSpending > 0.000001) {
        firstShortfallAge ??= inputs.person.currentAge + month / MONTHS_PER_YEAR;
      }
      if (balanceSheet(inputs.accounts, balances).financialAssets <= 0.000001) {
        depletionAge ??= inputs.person.currentAge + month / MONTHS_PER_YEAR;
      }
    }
    monthlyFlow.registeredAccountRoom.tfsa.closingRoom = tfsaRoom;
    monthlyFlow.registeredAccountRoom.rrsp.closingRoom = rrspRoom;

    assertContributionsReconciled(
      monthlyFlow,
      `${calendarYear}-${String(calendarMonth).padStart(2, "0")}`,
    );
    assertSavingsPolicyReconciled(
      monthlyFlow,
      `${calendarYear}-${String(calendarMonth).padStart(2, "0")}`,
      inputs.savingsPolicy,
      options.retainSurplusAtAge !== undefined,
    );

    if (inputs.retirementDrawdown) {
      // Match the existing bridge's explicit proportional treatment of unfunded
      // lifestyle, events and external-income tax. Withdrawal tax is funded at source.
      const requested = essential + discretionary + eventOutflows + regularTax + recoveryTax;
      const fundedRatio = requested > 0 ? Math.max(0, 1 - monthlyFlow.outflows.unmetSpending / requested) : 1;
      const grossInflow = monthlyFlow.income.total + monthlyFlow.withdrawals.total;
      const taxes = (regularTax + recoveryTax) * fundedRatio + withdrawalTaxTotal;
      const consumption = (essential + discretionary) * fundedRatio;
      const otherFundedOutflows = eventOutflows * fundedRatio + liabilityCashPayment + cashFundedContributions + eventInflows - unassignedEventInflows;
      const netAvailable = grossInflow - taxes;
      monthlyFlow.spendableCash = {
        grossInflow, taxes, oasRecovery: monthlyFlow.outflows.oasRecoveryTax,
        netAvailable,
        target: spendingTarget === undefined ? essential + discretionary : spendingTarget * factor / MONTHS_PER_YEAR,
        consumption, otherFundedOutflows,
        retainedOrReinvested: netAvailable - consumption - otherFundedOutflows,
        shortfall: monthlyFlow.outflows.unmetSpending + monthlyFlow.outflows.unmetRequiredOutflow,
        plannedRegisteredWithdrawals, mandatoryRrifTrueUp, mandatoryRrifPayments,
        electiveRegisteredWithdrawals: monthlyFlow.withdrawals.rrspRrif - mandatoryRrifPayments,
      };
    }
    if (buildReport) {
      for (const [id, movement] of movements) {
        movement.closing = balances.get(id) ?? 0;
        for (const mode of ["nominal", "real"] as const) {
          const divisor = mode === "real" ? factor : 1;
          const opening = movement.opening / (mode === "real" ? previousFactor : 1);
          const previous = annualAccountBridge[mode][id];
          annualAccountBridge[mode][id] = {
            roundingAdjustment: 0,
            opening: previous?.opening ?? opening,
            deposits: (previous?.deposits ?? 0) + movement.deposits / divisor,
            withdrawals: (previous?.withdrawals ?? 0) + movement.withdrawals / divisor,
            returns: (previous?.returns ?? 0) + movement.returns / divisor,
            inflationAdjustment: (previous?.inflationAdjustment ?? 0) + movement.opening / divisor - opening,
            closing: movement.closing / divisor,
          };
        }
      }
      addMonthlyFlow(annualNominalFlow, monthlyFlow, 1);
      addMonthlyFlow(annualRealFlow, monthlyFlow, factor);
    }
    if (buildReport && month <= retirementMonth) {
      addSurplusTotals(nominalSurplusThroughRetirement, monthlyFlow, 1);
      addSurplusTotals(realSurplusThroughRetirement, monthlyFlow, factor);
      addSavingsTotals(nominalSavingsThroughRetirement, monthlyFlow, 1);
      addSavingsTotals(realSavingsThroughRetirement, monthlyFlow, factor);
      const requestedExternalOutflows =
        monthlyFlow.outflows.essential +
        monthlyFlow.outflows.discretionary +
        monthlyFlow.outflows.oneTime +
        regularTax +
        recoveryTax;
      const fundedExternalOutflows = Math.max(
        0,
        requestedExternalOutflows - monthlyFlow.outflows.unmetSpending,
      );
      const fundedRatio =
        requestedExternalOutflows > 0
          ? Math.min(1, fundedExternalOutflows / requestedExternalOutflows)
          : 1;
      const publicBenefitsAndPension = income.cpp + income.oas + income.pension;
      nominalBridge.employmentNetCash += income.employment;
      nominalBridge.publicBenefitsAndPension += publicBenefitsAndPension;
      nominalBridge.otherInflows += eventInflows;
      nominalBridge.incomeWithheldContributions += incomeWithheldContributions;
      nominalBridge.essentialSpending += monthlyFlow.outflows.essential * fundedRatio;
      nominalBridge.discretionarySpending +=
        monthlyFlow.outflows.discretionary * fundedRatio;
      nominalBridge.liabilityCashPayments += liabilityCashPayment;
      nominalBridge.oneTimeOutflows += monthlyFlow.outflows.oneTime * fundedRatio;
      nominalBridge.taxes +=
        (regularTax + recoveryTax) * fundedRatio +
        withdrawalTaxTotal;

      nominalNetWorthBridge.externalNetCashInflows +=
        income.total + eventInflows;
      nominalNetWorthBridge.incomeWithheldContributions +=
        incomeWithheldContributions;
      nominalNetWorthBridge.nonDebtEssentialSpending +=
        monthlyFlow.outflows.essential * fundedRatio;
      nominalNetWorthBridge.discretionarySpending +=
        monthlyFlow.outflows.discretionary * fundedRatio;
      nominalNetWorthBridge.liabilityInterest += liabilityInterest;
      nominalNetWorthBridge.taxes +=
        (regularTax + recoveryTax) * fundedRatio +
        withdrawalTaxTotal;
      nominalNetWorthBridge.oneTimeConsumptionOutflows +=
        monthlyFlow.outflows.oneTime * fundedRatio;

      realBridge.employmentNetCash += income.employment / factor;
      realBridge.publicBenefitsAndPension += publicBenefitsAndPension / factor;
      realBridge.otherInflows += eventInflows / factor;
      realBridge.incomeWithheldContributions += incomeWithheldContributions / factor;
      realBridge.essentialSpending +=
        (monthlyFlow.outflows.essential * fundedRatio) / factor;
      realBridge.discretionarySpending +=
        (monthlyFlow.outflows.discretionary * fundedRatio) / factor;
      realBridge.liabilityCashPayments +=
        liabilityCashPayment / factor;
      realBridge.oneTimeOutflows +=
        (monthlyFlow.outflows.oneTime * fundedRatio) / factor;
      realBridge.taxes +=
        ((regularTax + recoveryTax) * fundedRatio +
          withdrawalTaxTotal) /
        factor;

      realNetWorthBridge.externalNetCashInflows +=
        (income.total + eventInflows) / factor;
      realNetWorthBridge.incomeWithheldContributions +=
        incomeWithheldContributions / factor;
      realNetWorthBridge.nonDebtEssentialSpending +=
        (monthlyFlow.outflows.essential * fundedRatio) / factor;
      realNetWorthBridge.discretionarySpending +=
        (monthlyFlow.outflows.discretionary * fundedRatio) / factor;
      realNetWorthBridge.liabilityInterest +=
        liabilityInterest / factor;
      realNetWorthBridge.taxes +=
        ((regularTax + recoveryTax) * fundedRatio +
          withdrawalTaxTotal) /
        factor;
      realNetWorthBridge.oneTimeConsumptionOutflows +=
        (monthlyFlow.outflows.oneTime * fundedRatio) / factor;
    }

    if (
      inputs.rrifMinimumWithdrawals.mode === "statutory" &&
      workingAge < inputs.person.rrifConversionAge - AGE_TOLERANCE &&
      age >= inputs.person.rrifConversionAge - AGE_TOLERANCE
    ) {
      convertRrspAccounts(
        rrifState,
        lastDayOfMonth(calendarYear, calendarMonth),
        calendarYear,
      );
    }

    const currentBalances = balanceSheet(
      inputs.accounts,
      balances,
      inputs.nonFinancialAssets,
      nonFinancialAssetValues,
      inputs.liabilities,
      liabilityBalances,
    );
    if (buildReport) scheduledExpensePayments.push(...monthlyScheduledPayments);
    if (!evaluationOnly && options.onMonth) {
      // Funding checks do not build reports or reuse this fresh monthly view.
      const flow = options.fundingCheckOnly ? monthlyFlow : structuredClone(monthlyFlow);
      flow.balances = currentBalances;
      flow.accountBalances = snapshotAccountBalances(inputs.accounts, balances);
      options.onMonth({
        date: calendarMonthKey, age: workingAge,
        working: workingAge < inputs.person.retirementAge - AGE_TOLERANCE,
        inflationFactor: factor, flow,
        targetedEventDeposits: eventInflows - unassignedEventInflows,
        reserveShortfall: reserveDeficit(),
      });
    }
    if (financialAssetsDepletionAge === null && currentBalances.financialAssets <= 0.01) {
      financialAssetsDepletionAge = age;
    }
    if (month === retirementMonth) {
      const rawRetirementBalanceSheet = balanceSheet(
        inputs.accounts,
        balances,
        inputs.nonFinancialAssets,
        nonFinancialAssetValues,
        inputs.liabilities,
        liabilityBalances,
      );
      rawRetirementState = {
        accountBalances: new Map(balances),
        financialAssetsToday:
          rawRetirementBalanceSheet.financialAssets / factor,
        totalLiabilitiesToday:
          rawRetirementBalanceSheet.totalLiabilities / factor,
        inflationFactor: factor,
      };
      retirementContinuation = {
        retirementState: rawRetirementState,
        nonFinancialAssetValues: new Map(nonFinancialAssetValues),
        liabilityBalances: new Map(liabilityBalances),
        liabilityPayoffDates: { ...liabilityPayoffDates },
        tfsaRoom,
        rrspRoom,
        tfsaWithdrawalsByYear: new Map(tfsaWithdrawalsByYear),
        rrspGenerationByYear: new Map(rrspGenerationByYear),
        canadianTaxYearState: canadianTaxYearState
          ? cloneCanadianTaxYearState(canadianTaxYearState)
          : null,
        rrifState: cloneRrifSimulationState(rrifState),
        nonRegisteredState:
          cloneNonRegisteredSimulationState(nonRegisteredState),
      };
      if (buildReport) {
        const retirementRealMonthlyFlow = emptyView();
        addMonthlyFlow(retirementRealMonthlyFlow, monthlyFlow, factor);
        retirementSnapshot = {
          calendarDate: lastDayOfMonth(calendarYear, calendarMonth),
          age: round(inputs.person.retirementAge),
          flowPeriod: {
            kind: "final_working_month",
            calendarMonth: `${calendarYear}-${String(calendarMonth).padStart(2, "0")}`,
          },
          nominal: snapshotView(
            monthlyFlow,
            inputs.accounts,
            balances,
            inputs.nonFinancialAssets,
            nonFinancialAssetValues,
            inputs.liabilities,
            liabilityBalances,
            1,
          ),
          real: snapshotView(
            retirementRealMonthlyFlow,
            inputs.accounts,
            balances,
            inputs.nonFinancialAssets,
            nonFinancialAssetValues,
            inputs.liabilities,
            liabilityBalances,
            factor,
            monthlyFlow.liabilitySchedules,
          ),
        };
        assertSurplusReconciled(
          retirementSnapshot.nominal,
          "retirement snapshot nominal",
        );
        assertSurplusReconciled(
          retirementSnapshot.real,
          "retirement snapshot real",
        );
        assertSavingsPolicyReconciled(
          monthlyFlow,
          "retirement snapshot nominal",
          inputs.savingsPolicy,
          options.retainSurplusAtAge !== undefined,
        );
        assertBalanceSheetReconciled(
          retirementSnapshot.nominal,
          "retirement snapshot nominal",
        );
        assertBalanceSheetReconciled(
          retirementSnapshot.real,
          "retirement snapshot real",
        );
        assertLiabilitySchedulesReconciled(
          retirementSnapshot.nominal,
          "retirement snapshot nominal",
        );
        assertLiabilitySchedulesReconciled(
          retirementSnapshot.real,
          "retirement snapshot real",
        );
        assertSavingsPolicyReconciled(
          retirementRealMonthlyFlow,
          "retirement snapshot real",
          inputs.savingsPolicy,
          options.retainSurplusAtAge !== undefined,
        );
        reserveTargetAtRetirementNominal =
          monthlyFlow.surplusAllocation.reserveTarget;
        reserveTargetAtRetirementReal =
          reserveTargetAtRetirementNominal / factor;
        reserveBalanceAtRetirementNominal = reserveAccounts.reduce(
          (total, account) => total + (balances.get(account.id) ?? 0),
          0,
        );
        reserveBalanceAtRetirementReal =
          reserveBalanceAtRetirementNominal / factor;
        if (destinationAccount) {
          destinationBalanceAtRetirementNominal =
            balances.get(destinationAccount.id) ?? 0;
          destinationBalanceAtRetirementReal =
            destinationBalanceAtRetirementNominal / factor;
        }
        nominalBridge.endingFinancialAssets =
          rawRetirementBalanceSheet.financialAssets;
        realBridge.endingFinancialAssets =
          rawRetirementBalanceSheet.financialAssets / factor;
        nominalNetWorthBridge.endingNetWorth =
          rawRetirementBalanceSheet.totalNetWorth;
        realNetWorthBridge.endingNetWorth =
          rawRetirementBalanceSheet.totalNetWorth / factor;
      }
    }
    if (
      buildReport &&
      (calendarMonth === MONTHS_PER_YEAR || month === totalMonths)
    ) {
      snapshot(month, previousSnapshotMonth, calendarYear);
    }
    if (month === retirementMonth && options.candidateBalancesToday) {
      for (const account of inputs.accounts) {
        balances.set(
          account.id,
          (options.candidateBalancesToday.get(account.id) ?? 0) * factor,
        );
      }
    }
    if (month === totalMonths) {
      terminalFinancialAssetsToday =
        balanceSheet(inputs.accounts, balances).financialAssets / factor;
    }
  }

  if (options.fundingCheckOnly) {
    return { complete: projectedRetirementLiabilityShortfall === null,
      terminalFinancialAssetsToday,
      terminalFloorMet: terminalFinancialAssetsToday + .005 >= inputs.retirementRequirement.minimumEndingFinancialAssetsToday,
      provisionalTax: !taxCoverage.supportedComplete };
  }

  if (!rawRetirementState) {
    throw new Error("The raw retirement state could not be captured");
  }
  if (!retirementContinuation) {
    throw new Error("The retirement continuation state could not be captured");
  }
  if (evaluationOnly) {
    const terminalMinimum =
      inputs.retirementRequirement.minimumEndingFinancialAssetsToday;
    const candidateEvaluation = {
      firstShortfallAge,
      depletionAge,
      passes:
        retirementUnmetRequiredOutflow <= 0.000001 &&
        retirementUnmetSpending <= 0.000001 &&
        terminalFinancialAssetsToday + 0.000001 >= terminalMinimum,
      terminalFinancialAssetsToday,
      failure:
        retirementUnmetRequiredOutflow > 0.000001
          ? ("unmet_required_outflow" as const)
          : retirementUnmetSpending > 0.000001
            ? ("unmet_spending" as const)
            : terminalFinancialAssetsToday + 0.000001 < terminalMinimum
              ? ("terminal_balance" as const)
              : null,
    };
    return {
      result: null,
      retirementState: rawRetirementState,
      retirementContinuation,
      candidateEvaluation,
    };
  }

  if (!retirementSnapshot) {
    throw new Error("The exact retirement snapshot could not be captured");
  }
  assertSurplusTotalsReconciled(
    nominalSurplusThroughRetirement,
    "through retirement nominal",
  );
  assertSurplusTotalsReconciled(
    realSurplusThroughRetirement,
    "through retirement real",
  );
  const nominalBridgeDifferenceInCents =
    bridgeDifferenceInCents(nominalBridge);
  const realBridgeDifferenceInCents = bridgeDifferenceInCents(realBridge);
  const nominalNetWorthBridgeDifferenceInCents =
    netWorthBridgeDifferenceInCents(nominalNetWorthBridge);
  const realNetWorthBridgeDifferenceInCents =
    netWorthBridgeDifferenceInCents(realNetWorthBridge);
  if (
    Math.abs(nominalBridgeDifferenceInCents) > 1 ||
    Math.abs(realBridgeDifferenceInCents) > 1 ||
    Math.abs(nominalNetWorthBridgeDifferenceInCents) > 1 ||
    Math.abs(realNetWorthBridgeDifferenceInCents) > 1
  ) {
    throw new Error(
      `Balance-sheet bridges failed to reconcile (financial nominal ${monetaryValue(nominalBridgeDifferenceInCents).toFixed(2)}, financial real ${monetaryValue(realBridgeDifferenceInCents).toFixed(2)}, net worth nominal ${monetaryValue(nominalNetWorthBridgeDifferenceInCents).toFixed(2)}, net worth real ${monetaryValue(realNetWorthBridgeDifferenceInCents).toFixed(2)})`,
    );
  }

  const ending = annual.at(-1) ?? {
    period: { endDate: inputs.startDate }, age: inputs.person.currentAge, real: retirementSnapshot.real,
  };
  const projectionCompletionEvidence = {
    plannedTerminalAge: inputs.endAge,
    completedThroughDate: ending.period.endDate,
    completedThroughAge: ending.age,
    lastCompletedFinancialAssetsToday: round(
      ending.real.balances.financialAssets,
    ),
    lastCompletedNetWorthToday: round(
      ending.real.balances.totalNetWorth,
    ),
  };
  const projectionCompletion: ProjectionCompletion =
    projectedRetirementLiabilityShortfall
      ? {
          ...projectionCompletionEvidence,
          status: "stopped_unfunded_liability",
          stoppedBeforeMonth:
            projectedRetirementLiabilityShortfall.calendarMonth,
          reason: `The projected path stopped before ${projectedRetirementLiabilityShortfall.calendarMonth} because the required liability payment could not be fully funded.`,
        }
      : {
          ...projectionCompletionEvidence,
          status: "complete",
          stoppedBeforeMonth: null,
          reason: null,
        };
  const assetsAtRetirement = retirementSnapshot.real.balances.financialAssets;
  const retirementYear = Number(retirementSnapshot.calendarDate.slice(0, 4));
  const mortgage = inputs.liabilities.find(
    (liability) => liability.role === "primary_mortgage",
  );
  const mortgagePayoffDate = mortgage
    ? liabilityPayoffDates[mortgage.id] ?? null
    : null;
  const mortgagePayoffAge = mortgagePayoffDate
    ? (() => {
        const payoffYear = Number(mortgagePayoffDate.slice(0, 4));
        const payoffMonth = Number(mortgagePayoffDate.slice(5, 7));
        const offset =
          (payoffYear - startYear) * 12 +
          (payoffMonth - startMonth) +
          1;
        return round(inputs.person.currentAge + offset / 12);
      })()
    : null;

  if (inputs.returnScenario) {
    observations.push({
      code: "deterministic_return_scenario_active",
      message:
        "An explicit deterministic return or inflation path is active. This is a stress scenario, not a forecast, probability of success, or confidence level.",
    });
  }
  observations.push({
    code: "retirement",
    message: `Retirement begins after ${retirementSnapshot.calendarDate}.`,
    calendarYear: retirementYear,
    age: retirementSnapshot.age,
  });
  if (inputs.rrifMinimumWithdrawals.mode === "statutory") {
    observations.push({
      code: "rrif_statutory_minimums_active",
      message: `Statutory RRIF conversion occurs at the close of the month when age ${inputs.person.rrifConversionAge} is reached; per-account minimums begin in the following calendar year and settle through a December true-up.`,
      age: inputs.person.rrifConversionAge,
    });
    for (const account of rrifState.accounts.values()) {
      if (account.conversionDate) {
        observations.push({
          code: "rrif_conversion",
          message: `A registered account converted directly from RRSP to RRIF on ${account.conversionDate} without creating cash or taxable income.`,
          calendarYear: account.establishmentYear ?? undefined,
          age: inputs.person.rrifConversionAge,
        });
      }
    }
    for (const period of annual.map((point) => point.rrif)) {
      if (period.forcedDecemberWithdrawal > 0) {
        observations.push({
          code: "rrif_december_true_up",
          message: `A statutory RRIF minimum required a December true-up in ${period.calendarYear}; after-tax surplus followed the configured surplus policy.`,
          calendarYear: period.calendarYear,
        });
      }
      if (period.accountExhaustion) {
        observations.push({
          code: "rrif_account_exhausted",
          message: `A RRIF was exhausted before its computed minimum could be fully paid in ${period.calendarYear}; no withdrawal above the remaining account value was created.`,
          calendarYear: period.calendarYear,
        });
      }
    }
  } else {
    observations.push({
      code: "rrif_compatibility_mode",
      message:
        "RRIF conversion remains a milestone-only compatibility assumption; statutory minimum withdrawals are not active.",
      age: inputs.person.rrifConversionAge,
    });
  }
  if (inputs.nonRegisteredTaxation.mode === "simplified_canadian") {
    observations.push({
      code: "non_registered_tax_simplified_active",
      message:
        "Simplified Canadian non-registered taxation is active with pooled account-level adjusted cost base, reinvested distributions, proportional dispositions, and current-year capital-loss netting.",
    });
    for (const period of annual.map((point) => point.nonRegisteredTaxation)) {
      if (period.unusedCurrentYearCapitalLoss > 0) {
        observations.push({
          code: "non_registered_unused_current_year_capital_loss",
          message: `An unused current-year capital loss remains visible for ${period.calendarYear}; carryback and carryforward are outside the supported model.`,
          calendarYear: period.calendarYear,
        });
      }
    }
  } else {
    observations.push({
      code: "non_registered_tax_compatibility",
      message:
        "Non-registered investment income and taxable dispositions remain unmodelled in compatibility mode.",
    });
  }
  observations.push({
    code: "cpp_start",
    message: `CPP begins at age ${inputs.person.cpp.startAge}.`,
    age: inputs.person.cpp.startAge,
  });
  observations.push({
    code: "oas_start",
    message: `OAS begins at age ${inputs.person.oas.startAge}.`,
    age: inputs.person.oas.startAge,
  });
  if (projectedRetirementLiabilityShortfall) {
    observations.push({
      code: "projected_retirement_liability_shortfall",
      message: `The projected path stops before ${projectedRetirementLiabilityShortfall.calendarMonth} because the next required liability payment cannot be fully funded. The derived retirement requirement remains available from the exact retirement boundary.`,
      calendarYear: projectedRetirementLiabilityShortfall.calendarYear,
      age: round(projectedRetirementLiabilityShortfall.age),
    });
  }
  observations.push({
    code: "portfolio_duration",
    message:
      projectionCompletion.status !== "complete"
        ? financialAssetsDepletionAge === null
          ? `The projected path completed through ${projectionCompletion.completedThroughDate} at age ${projectionCompletion.completedThroughAge} before an unfunded liability payment stopped it; financial assets had not reached zero, so duration through age ${inputs.endAge} is not established.`
          : `Financial assets reached zero near age ${round(financialAssetsDepletionAge)} before the projected path stopped at an unfunded liability payment.`
        : financialAssetsDepletionAge === null
        ? `Financial assets remain above zero through age ${inputs.endAge}.`
        : `Financial assets reach zero near age ${round(financialAssetsDepletionAge)}.`,
    age:
      financialAssetsDepletionAge ??
      (projectionCompletion.status === "complete"
        ? inputs.endAge
        : projectionCompletion.completedThroughAge),
  });

  const result: CoreProjectionResult = {
    schemaVersion: "13.0",
    ...(inputs.events.some(event => "schedule" in event) ? { scheduledExpensePayments } : {}),
    inputs,
    summary: {
      retirementYear,
      retirementDate: retirementSnapshot.calendarDate,
      financialAssetsAtRetirementToday: round(assetsAtRetirement),
      nonFinancialAssetsAtRetirementToday: round(
        retirementSnapshot.real.balances.totalNonFinancialAssets,
      ),
      liabilitiesAtRetirementToday: round(
        retirementSnapshot.real.balances.totalLiabilities,
      ),
      homeEquityAtRetirementToday: round(
        retirementSnapshot.real.balances.homeEquity,
      ),
      totalNetWorthAtRetirementToday: round(
        retirementSnapshot.real.balances.totalNetWorth,
      ),
      retirementGoalToday: round(inputs.retirementGoalToday),
      goalGapToday: round(assetsAtRetirement - inputs.retirementGoalToday),
      financialAssetsDepletionAge:
        financialAssetsDepletionAge === null ? null : round(financialAssetsDepletionAge),
      endingFinancialAssetsToday:
        projectionCompletion.status === "complete"
          ? projectionCompletion.lastCompletedFinancialAssetsToday
          : null,
      endingNetWorthToday:
        projectionCompletion.status === "complete"
          ? projectionCompletion.lastCompletedNetWorthToday
          : null,
      mortgagePayoffDate,
      mortgagePayoffAge,
    },
    projectionCompletion,
    retirementSnapshot,
    financialAssetsBridge: {
      nominal: nominalBridge,
      real: realBridge,
    },
    netWorthBridge: {
      nominal: nominalNetWorthBridge,
      real: realNetWorthBridge,
    },
    liabilityPayoffDates,
    governmentBenefits: benefits,
    surplusAllocation: {
      policy: {
        reserveAccountIds: reserveAccounts.map((account) => account.id),
        reserveRefillAccountId: reserveRefillAccount.id,
        targetCashReserveToday:
          inputs.surplusAllocation.targetCashReserveToday,
        reserveIndexingRate: inputs.surplusAllocation.reserveIndexingRate,
        excessMode: inputs.surplusAllocation.excess.mode,
        destinationAccountId: destinationAccount?.id ?? null,
      },
      throughRetirement: {
        nominal: nominalSurplusThroughRetirement,
        real: realSurplusThroughRetirement,
      },
      reserveTargetAtRetirement: {
        nominal: reserveTargetAtRetirementNominal,
        real: reserveTargetAtRetirementReal,
      },
      reserveAccountsBalanceAtRetirement: {
        nominal: reserveBalanceAtRetirementNominal,
        real: reserveBalanceAtRetirementReal,
      },
      destinationAccountBalanceAtRetirement: destinationAccount
        ? {
            nominal: destinationBalanceAtRetirementNominal,
            real: destinationBalanceAtRetirementReal,
          }
        : null,
    },
    registeredAccountRoom: {
      modelled: Boolean(inputs.registeredAccountRoom),
      denomination: "nominal_regulatory_dollars",
      policy: {
        tfsaStartingRoomSource:
          inputs.registeredAccountRoom?.tfsa.startingAvailableRoom ?? null,
        rrspStartingRoomSource:
          inputs.registeredAccountRoom?.rrsp
            .startingAvailableDeductionRoom ?? null,
        tfsaCarryForwardUnusedRoom:
          inputs.registeredAccountRoom?.tfsa.carryForwardUnusedRoom ?? null,
        rrspCarryForwardUnusedRoom:
          inputs.registeredAccountRoom?.rrsp.carryForwardUnusedRoom ?? null,
        waterfallMode: inputs.contributionWaterfall.mode,
        routes: inputs.contributionWaterfall.routes,
        surplusDestinationAccountIds:
          inputs.contributionWaterfall.surplusDestinationAccountIds,
      },
      references: {
        tfsaAnnualLimit: {
          calendarYear: 2026,
          amount: 7000,
          effectiveDate: "2026-01-01",
          sourceKind: "published_reference",
          referenceUrl: TFSA_ANNUAL_LIMITS[0]!.referenceUrl,
        },
        rrspAnnualCaps: RRSP_ANNUAL_LIMITS.map((reference) => ({
          calendarYear: reference.calendarYear,
          amount: reference.amount,
          effectiveDate: reference.effectiveDate,
          sourceKind: "published_reference" as const,
          referenceUrl: reference.referenceUrl,
        })),
        rrspEarnedIncomeRate: RRSP_EARNED_INCOME_RATE,
        rrspFormulaReferenceUrl: RRSP_FORMULA_REFERENCE_URL,
        tfsaWithdrawalReferenceUrl: TFSA_WITHDRAWAL_REFERENCE_URL,
      },
      annual: annual.map((point) => ({
        calendarYear: point.calendarYear,
        nominal: point.nominal.registeredAccountRoom,
        real: point.real.registeredAccountRoom,
      })),
    },
    savingsPolicy: {
      mode: inputs.savingsPolicy.mode,
      policy:
        inputs.savingsPolicy.mode === "advanced"
          ? { mode: "advanced" }
          : {
              mode: "simple",
              reserveAccountIds: inputs.savingsPolicy.reserveAccountIds,
              reserveRefillAccountId:
                inputs.savingsPolicy.reserveRefillAccountId,
              operatingCashAccountId:
                inputs.savingsPolicy.operatingCashAccountId,
              personalTfsaAccountId:
                inputs.savingsPolicy.personalTfsaAccountId,
              personalRrspAccountId:
                inputs.savingsPolicy.personalRrspAccountId,
              workplaceRrspAccountId:
                inputs.savingsPolicy.workplaceRrspAccountId,
              taxableAccountId: inputs.savingsPolicy.taxableAccountId,
              taxableAccountOrigin:
                inputs.savingsPolicy.taxableAccountOrigin,
              operatingCashTarget:
                inputs.savingsPolicy.operatingCashTarget,
              operatingCashIsReserveMember:
                inputs.savingsPolicy.reserveAccountIds.includes(
                  inputs.savingsPolicy.operatingCashAccountId,
                ),
              personalOrder: inputs.savingsPolicy.personalOrder,
              workplaceRoomPriority:
                inputs.savingsPolicy.workplaceRoomPriority,
              workplaceOverflow:
                inputs.savingsPolicy.workplaceOverflow,
              reserveAfterTarget:
                inputs.savingsPolicy.reserveAfterTarget,
              unplannedCash: inputs.savingsPolicy.unplannedCash,
            },
      throughRetirement: {
        nominal: nominalSavingsThroughRetirement,
        real: realSavingsThroughRetirement,
      },
    },
    taxation: {
      mode: inputs.tax.mode,
      province: inputs.tax.mode === "canadian_annual" ? "ON" : null,
      referenceYear:
        inputs.tax.mode === "canadian_annual"
          ? inputs.tax.referenceYear
          : null,
      forecastIndexingRate:
        inputs.tax.mode === "canadian_annual"
          ? inputs.tax.futureIndexingRate
          : null,
      provisional: !taxCoverage.supportedComplete,
      coverageStatus: taxCoverage.status,
      fullTaxReturnFidelity: false,
      annual: annual.map((point) => point.tax),
      limitations:
        inputs.tax.mode === "canadian_annual"
          ? [...inputs.tax.limitations]
          : ["flat_rate_compatibility_not_a_tax_return"],
    },
    rrif: rrifCalculationSummary({
      inputs,
      state: rrifState,
      annual: annual.map((point) => point.rrif),
      supportedTaxModelComplete: taxCoverage.supportedComplete,
    }),
    nonRegisteredTaxation: {
      mode: inputs.nonRegisteredTaxation.mode,
      source: inputs.nonRegisteredTaxation.source,
      provisional: !taxCoverage.supportedComplete,
      supportedAdjustedCostBaseModel:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? "pooled_account_portfolio"
          : "not_modelled",
      capitalGainsInclusionRate:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? 0.5
          : null,
      eligibleDividendGrossUp:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? 1.38
          : null,
      federalEligibleDividendCreditRate:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? 0.150198
          : null,
      ontarioEligibleDividendCreditRate:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? 0.1
          : null,
      references:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? {
              referenceYear: 2026,
              retrievedDate: "2026-07-31",
              effectiveDate: "2026-01-01",
              sourceKind: "published",
              forecastStatus: "fixed_2026_percentages",
              sourceUrls: Object.values(CANADIAN_TAX_REFERENCE_URLS),
            }
          : null,
      accounts: inputs.accounts
        .filter((account) => account.type === "non_registered")
        .map((account) => {
          const treatment = nonRegisteredTreatment(
            inputs.nonRegisteredTaxation,
            account.id,
          );
          return {
            accountId: account.id,
            openingAdjustedCostBase:
              treatment?.openingAdjustedCostBase.amount ?? null,
            annualDistributionYields:
              treatment?.annualDistributionYields ?? null,
          };
        }),
      annual: annual.map((point) => point.nonRegisteredTaxation),
      limitations:
        inputs.nonRegisteredTaxation.mode === "simplified_canadian"
          ? [...NON_REGISTERED_TAX_LIMITATIONS]
          : ["Non-registered investment income and dispositions are not modelled in compatibility mode."],
    },
    annual,
    observations,
  };
  return {
    result,
    retirementState: rawRetirementState,
    retirementContinuation,
    candidateEvaluation: null,
  };
}

export function calculateProjection(
  rawInputs: ProjectionInputs,
  comparisonOptions: ComparisonProjectionOptions = {},
  beforeSimulation: () => void = () => {},
): ProjectionResult {
  beforeSimulation();
  const ordinary = simulateProjection(rawInputs, comparisonOptions);
  if (!ordinary.result) {
    throw new Error("The ordinary projection result was not captured");
  }
  const result = ordinary.result;
  const inputs = result.inputs;
  const supportedTaxModelComplete = !result.taxation.provisional;
  const retirementAccounts = inputs.accounts.map((account) => ({
    accountId: account.id,
    accountType: account.type,
    projectedBalanceToday:
      (ordinary.retirementState.accountBalances.get(account.id) ?? 0) /
      ordinary.retirementState.inflationFactor,
  }));
  const initialUpperBoundToday = Math.max(
    0.01,
    ordinary.retirementState.financialAssetsToday,
    inputs.retirementRequirement.minimumEndingFinancialAssetsToday,
    (inputs.monthlyEssentialSpendingToday +
      inputs.monthlyDiscretionarySpendingToday) *
      12,
  );
  const retirementRequirement = solveRetirementRequirement({
    projectedFinancialAssetsToday:
      ordinary.retirementState.financialAssetsToday,
    ownerGoalToday: inputs.retirementGoalToday,
    terminalAge: inputs.endAge,
    minimumEndingFinancialAssetsToday:
      inputs.retirementRequirement.minimumEndingFinancialAssetsToday,
    minimumEndingBalanceBaselineSource:
      inputs.retirementRequirement.baselineSource,
    minimumEndingBalanceActiveValueSource:
      inputs.retirementRequirement.activeValueSource,
    taxModel:
      inputs.tax.mode === "canadian_annual"
        ? "canadian_annual_federal_ontario_forecast"
        : "flat_retirement_tax_compatibility",
    provisionalTax: !supportedTaxModelComplete,
    accounts: retirementAccounts,
    initialUpperBoundToday,
    hasRetirementLiabilityOverlap:
      ordinary.retirementState.totalLiabilitiesToday > 0.005,
    evaluate: (candidateBalancesToday) => {
      beforeSimulation();
      const candidate = simulateProjection(inputs, {
        candidateBalancesToday,
        continuation: ordinary.retirementContinuation,
      }).candidateEvaluation;
      if (!candidate) {
        throw new Error("Retirement candidate evaluation was not captured");
      }
      return candidate;
    },
  });
  result.observations.push(
    supportedTaxModelComplete
      ? {
          code: "supported_tax_model_complete",
          message:
            "The retirement funding requirement is complete for the supported deterministic tax model. It remains a planning estimate, not a tax return.",
          age: inputs.person.retirementAge,
        }
      : inputs.tax.mode === "canadian_annual"
        ? {
            code: "retirement_requirement_tax_provisional",
            message:
              inputs.rrifMinimumWithdrawals.mode === "statutory"
                ? "The retirement funding requirement uses annual federal and Ontario tax with statutory RRIF minimum withdrawals, but remains provisional because non-registered investment-income taxation is in compatibility mode."
                : "The retirement funding requirement uses annual federal and Ontario tax, but remains provisional because statutory RRIF minimum withdrawals are in compatibility mode.",
            age: inputs.person.retirementAge,
          }
        : {
            code: "retirement_requirement_tax_compatibility",
            message:
              "The retirement funding requirement is provisional under the current flat retirement-tax compatibility assumption.",
            age: inputs.person.retirementAge,
          },
  );
  if (
    inputs.retirementRequirement.activeValueSource ===
      "compatibility_default"
  ) {
    result.observations.push({
      code: "retirement_requirement_compatibility_default",
      message:
        "The minimum terminal financial-assets balance uses a backward-compatible zero-dollar default because retirementRequirement is not explicitly configured.",
      age: inputs.endAge,
    });
  } else if (
    inputs.retirementRequirement.activeValueSource === "scenario_override"
  ) {
    result.observations.push({
      code: "retirement_requirement_scenario_override",
      message:
        inputs.retirementRequirement.baselineSource ===
        "compatibility_default"
          ? "The active minimum terminal financial-assets balance is a temporary scenario override. The underlying YAML still omits retirementRequirement and normalizes to zero when the override is removed."
          : "The active minimum terminal financial-assets balance is a temporary scenario override of an explicitly configured baseline value.",
      age: inputs.endAge,
    });
  }
  if (inputs.retirementDrawdown?.annualSpendableCashTargetToday !== undefined) {
    const infeasible = result.annual.some((point) => point.real.spendableCash &&
      (point.real.spendableCash.shortfall > 0.005 || point.real.spendableCash.consumption > point.real.spendableCash.target + 0.01));
    if (infeasible || result.projectionCompletion.status !== "complete" || (result.annual.at(-1)?.real.balances.financialAssets ?? 0) + 0.005 < inputs.retirementRequirement.minimumEndingFinancialAssetsToday) result.observations.push({
      code: "spendable_cash_target_infeasible", age: inputs.person.retirementAge,
      message: "The spendable-cash target is infeasible: required essentials exceed it, cash is insufficient, the terminal floor is missed, or the projection stopped early. Unfunded amounts are not consumption.",
    });
  }
  if (inputs.retirementDrawdown?.strategy === "planned_registered_bridge") {
    beforeSimulation();
    const baseline = simulateProjection({ ...inputs, retirementDrawdown: {
      strategy: "static_priority",
      ...(inputs.retirementDrawdown.annualSpendableCashTargetToday !== undefined ? { annualSpendableCashTargetToday: inputs.retirementDrawdown.annualSpendableCashTargetToday } : {}),
    } }).result;
    if (!baseline) throw new Error("Static-priority comparison was not captured");
    const summarize = (projection: CoreProjectionResult) => {
      beforeSimulation();
      const liquidation = simulateProjection(projection.inputs, { liquidateAtTerminal: true }).result;
      if (!liquidation) throw new Error("Terminal liquidation comparison was not captured");
      const terminalAssetsToday = projection.annual.at(-1)?.real.balances.financialAssets ?? 0;
      return {
        terminalAssetsToday: projection.projectionCompletion.status === "complete" ? terminalAssetsToday : null,
        terminalLiquidationAssetsToday: liquidation.projectionCompletion.status === "complete" ? liquidation.annual.at(-1)?.real.balances.financialAssets ?? 0 : null,
        lifetimeTaxesToday: round(projection.annual.reduce((total, year) => total + year.real.outflows.tax, 0)),
        lifetimeOasRecoveryToday: round(projection.annual.reduce((total, year) => total + year.real.outflows.oasRecoveryTax, 0)),
        shortfallToday: round(projection.annual.reduce((total, year) => total + year.real.outflows.unmetSpending + year.real.outflows.unmetRequiredOutflow, 0)),
        terminalFloorMet: projection.projectionCompletion.status === "complete" && terminalAssetsToday + 0.005 >= inputs.retirementRequirement.minimumEndingFinancialAssetsToday,
      };
    };
    result.drawdownComparison = {
      baseline: summarize(baseline), planned: summarize(result),
      description: "Configured bridge withdrawal compared with static priority on the same spending, tax and return path. Terminal liquidation assets assume every remaining account is liquidated together in the terminal month using the existing annual tax and ACB ledger. The configured floor uses unliquidated financial assets. This deterministic comparison is not an optimizer or guarantee.",
    };
  }
  return {
    ...result,
    retirementRequirement,
  };
}

/** Optional inverse analysis; ordinary projections and exports never invoke it. */
export function calculateSpendingCapacity(rawInputs: ProjectionInputs, selection: unknown, beforeSimulation: () => void = () => {}) {
  const request = parseSpendingCapacityRequest(selection);
  beforeSimulation();
  const ordinary = simulateProjection(structuredClone(rawInputs));
  if (!ordinary.result) throw new Error("Ordinary projection was not captured");
  const inputs = validateReturnPathProjectionInputs(ordinary.result.inputs);
  const balancesToday = new Map(inputs.accounts.map((account) => [
    account.id,
    (ordinary.retirementState.accountBalances.get(account.id) ?? 0) /
      ordinary.retirementState.inflationFactor,
  ]));
  return solveSpendingCapacity(inputs, request, {
    effectiveDate: inputs.startDate,
    retirementAge: inputs.person.retirementAge,
    terminalAge: inputs.endAge,
    minimumEndingFinancialAssetsToday: inputs.retirementRequirement.minimumEndingFinancialAssetsToday,
    terminalFloorSource: inputs.retirementRequirement.activeValueSource,
    projectedRetirementAssetsToday: ordinary.retirementState.financialAssetsToday,
    taxMode: inputs.tax.mode,
    provisionalTax: ordinary.result.taxation.provisional,
    returnPath: inputs.returnScenario ? "Active explicit deterministic return/inflation path" : "Configured constant account returns and inflation",
    annualInflation: inputs.annualInflation,
    inflationPath: inputs.returnScenario?.inflationPath ?? null,
    accounts: inputs.accounts.map((account) => ({
      accountType: account.type, withdrawalPriority: account.withdrawalPriority,
      annualReturn: account.annualReturn, returnPath: account.returnPath ?? null,
    })),
    withdrawalStrategy: inputs.retirementDrawdown?.strategy ?? "configured_static_priority",
  }, (scale) => {
    beforeSimulation();
    const candidate = simulateProjection(scaleRetirementSpending(inputs, request.phaseIds, scale), {
      candidateBalancesToday: balancesToday,
      continuation: ordinary.retirementContinuation,
    }).candidateEvaluation;
    if (!candidate) throw new Error("Spending candidate evaluation was not captured");
    return candidate;
  });
}

/** Forward funding check without the unrelated inverse asset-requirement search. */
export function evaluateMilestoneFunding(inputs: ProjectionInputs, options: ComparisonProjectionOptions) {
  return simulateProjection(inputs, { ...options, fundingCheckOnly: true });
}
