import { buildInflationFactors } from "./return-path";
import type { ProjectionInputsWithReturnPaths } from "./return-path-model";
import type { CurrentBaseline } from "../baseline/types";
import type {
  AnnualProjection,
  FinancialAccountInput,
  ProjectionInputs,
  ProjectionResult,
  ProjectionView,
} from "./types";
import {
  centDifference,
  monetaryCents,
  monetaryValue,
  sumMonetaryCents,
} from "./monetary-reconciliation";

const FINANCIAL_ASSET_TYPES = new Set(["cash", "tfsa", "rrsp_rrif", "non_registered"]);
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function startingFinancialAssets(accounts: FinancialAccountInput[]): number {
  return roundCurrency(
    accounts.reduce(
      (total, account) =>
        FINANCIAL_ASSET_TYPES.has(account.type) ? total + account.openingBalance : total,
      0,
    ),
  );
}

export function monthlyEmploymentNetCash(inputs: ProjectionInputs): number {
  const phase = inputs.person.employmentIncomePhases.find(
    (item) =>
      inputs.person.currentAge >= item.startAge &&
      inputs.person.currentAge < item.endAge,
  );
  return roundCurrency((phase?.annualNetCashToday ?? 0) / 12);
}

export function monthlyInvestmentContributions(inputs: ProjectionInputs): number {
  return roundCurrency(
    inputs.accounts
      .filter((account) => ["tfsa", "rrsp_rrif", "non_registered"].includes(account.type))
      .reduce((total, account) => {
        const phase = account.contributionPhases.find(
          (item) =>
            inputs.person.currentAge >= item.startAge &&
            inputs.person.currentAge < item.endAge,
        );
        return total + (phase?.monthlyAmountToday ?? 0);
      }, 0),
  );
}

export function annualPeriodLabel(
  inputs: ProjectionInputs,
  calendarYear: number,
  period?: AnnualProjection["period"],
): string {
  if (period) {
    const periodStartMonth = Number(period.startDate.slice(5, 7));
    const periodEndMonth = Number(period.endDate.slice(5, 7));
    const monthRange =
      periodStartMonth === 1 && periodEndMonth === 12
        ? ""
        : periodStartMonth === periodEndMonth
          ? ` (${MONTH_LABELS[periodStartMonth - 1]})`
          : ` (${MONTH_LABELS[periodStartMonth - 1]}–${MONTH_LABELS[periodEndMonth - 1]})`;
    const partialLabel =
      period.status === "partial_period" ? " · partial period" : "";
    return `${calendarYear}${monthRange}${partialLabel}`;
  }
  const startYear = Number(inputs.startDate.slice(0, 4));
  const startMonth = Number(inputs.startDate.slice(5, 7));
  const totalMonths = Math.round((inputs.endAge - inputs.person.currentAge) * 12);
  const endingMonthIndex = startMonth - 1 + totalMonths - 1;
  const endYear = startYear + Math.floor(endingMonthIndex / 12);
  const endMonth = (endingMonthIndex % 12) + 1;

  if (calendarYear < startYear || calendarYear > endYear) return String(calendarYear);

  const periodStartMonth = calendarYear === startYear ? startMonth : 1;
  const periodEndMonth = calendarYear === endYear ? endMonth : 12;
  if (periodStartMonth === 1 && periodEndMonth === 12) return String(calendarYear);

  return `${calendarYear} (${MONTH_LABELS[periodStartMonth - 1]}–${MONTH_LABELS[periodEndMonth - 1]})`;
}

export type DisplayMode = "real" | "nominal";

export type MonetaryReconciliationEquation = {
  calculatedValue: number;
  displayedValue: number;
  maximumPeriodDifference: number;
  rawAggregateDifference: number;
  aggregateDifference: number;
  periodsMatched: boolean;
  matched: boolean;
};

export type ContributionReconciliationSummary = {
  totals: {
    planned: number;
    allowed: number;
    surplusFunded: number;
    actual: number;
    unallocated: number;
    cashFunded: number;
    incomeWithheld: number;
    accountDeposits: number;
  };
  equations: {
    planned: MonetaryReconciliationEquation;
    totalActual: MonetaryReconciliationEquation;
    fundingSplit: MonetaryReconciliationEquation;
    accountDeposits: MonetaryReconciliationEquation;
  };
  maximumAccountDifference: number;
  maximumRoomDifference: number;
  maximumSavingsPolicyDifference: number;
  maximumDifference: number;
  calculatedTotalActual: number;
  displayedAccountDeposits: number;
  matched: boolean;
};

type MonetaryEquationDefinition = {
  left: (view: ProjectionView) => number[];
  right: (view: ProjectionView) => number[];
};

function reconcileMonetaryEquation(
  views: ProjectionView[],
  definition: MonetaryEquationDefinition,
): MonetaryReconciliationEquation {
  let calculatedCents = 0;
  let rawDisplayedCents = 0;
  let centStableDisplayedCents = 0;
  let maximumPeriodDifferenceCents = 0;
  let periodsMatched = true;

  for (const view of views) {
    const leftCents = sumMonetaryCents(definition.left(view));
    const rightCents = sumMonetaryCents(definition.right(view));
    const differenceCents = Math.abs(leftCents - rightCents);
    const periodMatched = differenceCents <= 1;
    calculatedCents += leftCents;
    rawDisplayedCents += rightCents;
    centStableDisplayedCents += periodMatched ? leftCents : rightCents;
    maximumPeriodDifferenceCents = Math.max(
      maximumPeriodDifferenceCents,
      differenceCents,
    );
    periodsMatched &&= periodMatched;
  }

  const aggregateDifferenceCents = Math.abs(
    calculatedCents - centStableDisplayedCents,
  );
  return {
    calculatedValue: monetaryValue(calculatedCents),
    displayedValue: monetaryValue(centStableDisplayedCents),
    maximumPeriodDifference: monetaryValue(
      maximumPeriodDifferenceCents,
    ),
    rawAggregateDifference: monetaryValue(
      Math.abs(calculatedCents - rawDisplayedCents),
    ),
    aggregateDifference: monetaryValue(aggregateDifferenceCents),
    periodsMatched,
    matched: periodsMatched && aggregateDifferenceCents <= 1,
  };
}

export function buildContributionReconciliation(
  projection: ProjectionResult,
  mode: DisplayMode,
): ContributionReconciliationSummary {
  const views = projection.annual.map((point) => point[mode]);
  const accountDepositValues = (view: ProjectionView) =>
    Object.values(view.accountContributionDetails).map(
      (detail) => detail.depositedIntoAccount,
    );
  const equations = {
    planned: reconcileMonetaryEquation(views, {
      left: (view) => [view.contributions.planned],
      right: (view) => [
        view.contributions.allowed,
        view.contributions.unallocated,
      ],
    }),
    totalActual: reconcileMonetaryEquation(views, {
      left: (view) => [view.contributions.total],
      right: (view) => [
        view.contributions.allowed,
        view.contributions.surplusFunded,
      ],
    }),
    fundingSplit: reconcileMonetaryEquation(views, {
      left: (view) => [
        view.contributions.cashFunded,
        view.contributions.incomeWithheld,
      ],
      right: (view) => [view.contributions.total],
    }),
    accountDeposits: reconcileMonetaryEquation(views, {
      left: (view) => [view.contributions.total],
      right: accountDepositValues,
    }),
  };

  let maximumAccountDifferenceCents = 0;
  let maximumRoomDifferenceCents = 0;
  let maximumSavingsPolicyDifferenceCents = 0;
  for (const view of views) {
    for (const detail of Object.values(
      view.accountContributionDetails,
    )) {
      maximumAccountDifferenceCents = Math.max(
        maximumAccountDifferenceCents,
        Math.abs(
          centDifference(
            [detail.depositedIntoAccount],
            [
              detail.sourceAccountDeposit,
              detail.redirectedIn,
              detail.surplusFundedDeposit,
            ],
          ),
        ),
      );
      if (detail.plannedFromAccount !== 0) {
        maximumAccountDifferenceCents = Math.max(
          maximumAccountDifferenceCents,
          Math.abs(
            centDifference(
              [detail.plannedFromAccount],
              [
                detail.sourceAccountDeposit,
                detail.redirectedOut,
                detail.unallocatedFromAccount,
              ],
            ),
          ),
        );
      }
    }

    const tfsa = view.registeredAccountRoom.tfsa;
    const rrsp = view.registeredAccountRoom.rrsp;
    maximumRoomDifferenceCents = Math.max(
      maximumRoomDifferenceCents,
      Math.abs(
        centDifference(
          [
            tfsa.openingRoom,
            tfsa.annualNewRoom,
            tfsa.withdrawalRoomRestored,
          ],
          [tfsa.allowedContributions, tfsa.closingRoom],
        ),
      ),
      Math.abs(
        centDifference(
          [rrsp.openingRoom, rrsp.annualNewRoom],
          [rrsp.allowedContributions, rrsp.closingRoom],
        ),
      ),
    );

    if (projection.savingsPolicy.mode === "simple") {
      const savings = view.savingsPolicy;
      const differences = [
        centDifference(
          [savings.reserveFunded],
          [
            savings.reserveRetainedAsCash,
            savings.reserveRedirected,
          ],
        ),
        centDifference(
          [savings.personalPlanned],
          [savings.personalAllowed, savings.personalUnallocated],
        ),
        centDifference(
          [savings.workplacePlanned],
          [savings.workplaceAllowed, savings.workplaceUnallocated],
        ),
        centDifference(
          [savings.totalInvestmentDeposits],
          [
            savings.personalAllowed,
            savings.workplaceAllowed,
            savings.reserveRedirected,
            savings.unplannedCashSwept,
          ],
        ),
        centDifference(
          [savings.positiveCashAvailable],
          [
            savings.personalAllowed,
            savings.personalRetainedAsCash,
            savings.reserveFunded,
            savings.unplannedCashRetained,
            savings.unplannedCashSwept,
          ],
        ),
        centDifference(
          [view.contributions.planned],
          [savings.personalPlanned, savings.workplacePlanned],
        ),
        centDifference(
          [view.contributions.allowed],
          [savings.personalAllowed, savings.workplaceAllowed],
        ),
        centDifference(
          [view.contributions.unallocated],
          [
            savings.personalUnallocated,
            savings.workplaceUnallocated,
          ],
        ),
        centDifference(
          [view.contributions.surplusFunded],
          [savings.reserveRedirected, savings.unplannedCashSwept],
        ),
        centDifference(
          [savings.unplannedCashSwept],
          Object.values(view.accountSweepAllocations),
        ),
        centDifference(
          [savings.targetFundingRetained],
          [
            savings.reserveRetainedAsCash,
            projection.savingsPolicy.policy.mode === "simple" &&
            projection.savingsPolicy.policy.unplannedCash ===
              "sweep_above_targets"
              ? savings.unplannedCashRetained
              : 0,
          ],
        ),
        centDifference(
          [savings.operatingTargetUnfunded],
          [
            Math.max(
              0,
              savings.operatingCashTarget - savings.operatingCashBalance,
            ),
          ],
        ),
        centDifference(
          [savings.reserveTargetUnfunded],
          [
            Math.max(
              0,
              savings.combinedReserveTarget -
                savings.combinedReserveBalance,
            ),
          ],
        ),
        centDifference(
          [view.contributions.total],
          [savings.totalInvestmentDeposits],
        ),
      ];
      maximumSavingsPolicyDifferenceCents = Math.max(
        maximumSavingsPolicyDifferenceCents,
        ...differences.map(Math.abs),
      );
    }
  }

  const maximumAccountDifference = monetaryValue(
    maximumAccountDifferenceCents,
  );
  const maximumRoomDifference = monetaryValue(
    maximumRoomDifferenceCents,
  );
  const maximumSavingsPolicyDifference = monetaryValue(
    maximumSavingsPolicyDifferenceCents,
  );
  const maximumDifference = Math.max(
    ...Object.values(equations).flatMap((equation) => [
      equation.maximumPeriodDifference,
      equation.aggregateDifference,
    ]),
    maximumAccountDifference,
    maximumRoomDifference,
    maximumSavingsPolicyDifference,
  );
  const matched =
    Object.values(equations).every((equation) => equation.matched) &&
    maximumAccountDifferenceCents <= 1 &&
    maximumRoomDifferenceCents <= 1 &&
    maximumSavingsPolicyDifferenceCents <= 1;
  const totalActualCents = monetaryCents(
    equations.totalActual.calculatedValue,
  );
  const plannedCents = monetaryCents(
    equations.planned.calculatedValue,
  );
  const allowedCents = views.reduce(
    (total, view) =>
      total + monetaryCents(view.contributions.allowed),
    0,
  );
  const cashFundedCents = views.reduce(
    (total, view) =>
      total + monetaryCents(view.contributions.cashFunded),
    0,
  );
  const rawSurplusFundedCents = views.reduce(
    (total, view) =>
      total + monetaryCents(view.contributions.surplusFunded),
    0,
  );
  const rawUnallocatedCents = views.reduce(
    (total, view) =>
      total + monetaryCents(view.contributions.unallocated),
    0,
  );
  const rawIncomeWithheldCents = views.reduce(
    (total, view) =>
      total + monetaryCents(view.contributions.incomeWithheld),
    0,
  );

  return {
    totals: {
      planned: monetaryValue(plannedCents),
      allowed: monetaryValue(allowedCents),
      surplusFunded: monetaryValue(
        equations.totalActual.periodsMatched
          ? totalActualCents - allowedCents
          : rawSurplusFundedCents,
      ),
      actual: monetaryValue(totalActualCents),
      unallocated: monetaryValue(
        equations.planned.periodsMatched
          ? plannedCents - allowedCents
          : rawUnallocatedCents,
      ),
      cashFunded: monetaryValue(cashFundedCents),
      incomeWithheld: monetaryValue(
        equations.fundingSplit.periodsMatched
          ? totalActualCents - cashFundedCents
          : rawIncomeWithheldCents,
      ),
      accountDeposits: equations.accountDeposits.displayedValue,
    },
    equations,
    maximumAccountDifference,
    maximumRoomDifference,
    maximumSavingsPolicyDifference,
    maximumDifference,
    calculatedTotalActual: equations.totalActual.calculatedValue,
    displayedAccountDeposits:
      equations.accountDeposits.displayedValue,
    matched,
  };
}

export type BalanceSheetReconciliationSummary = {
  maximumBalanceSheetDifference: number;
  maximumLiabilityScheduleDifference: number;
  financialAssetsBridgeDifference: number;
  netWorthBridgeDifference: number;
  matched: boolean;
};

export function buildBalanceSheetReconciliation(
  projection: ProjectionResult,
  mode: DisplayMode,
): BalanceSheetReconciliationSummary {
  let maximumBalanceSheetDifferenceCents = 0;
  let maximumLiabilityScheduleDifferenceCents = 0;
  for (const point of projection.annual) {
    const view = point[mode];
    const balances = view.balances;
    const balanceDifferences = [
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
    maximumBalanceSheetDifferenceCents = Math.max(
      maximumBalanceSheetDifferenceCents,
      ...balanceDifferences.map(Math.abs),
    );
    for (const schedule of Object.values(view.liabilitySchedules)) {
      maximumLiabilityScheduleDifferenceCents = Math.max(
        maximumLiabilityScheduleDifferenceCents,
        Math.abs(
          centDifference(
            [schedule.openingBalance, schedule.interest],
            [
              schedule.regularPayment,
              schedule.lumpSumPrincipal,
              schedule.closingBalance,
            ],
          ),
        ),
        Math.abs(
          centDifference(
            [schedule.regularPayment],
            [schedule.interest, schedule.principal],
          ),
        ),
      );
    }
  }
  const financial = projection.financialAssetsBridge[mode];
  const financialAssetsBridgeDifference = monetaryValue(
    Math.abs(
      centDifference(
        [
          financial.startingFinancialAssets,
          financial.employmentNetCash,
          financial.publicBenefitsAndPension,
          financial.otherInflows,
          financial.incomeWithheldContributions,
          financial.investmentReturns,
        ],
        [
          financial.essentialSpending,
          financial.discretionarySpending,
          financial.liabilityCashPayments,
          financial.oneTimeOutflows,
          financial.taxes,
          financial.endingFinancialAssets,
        ],
      ),
    ),
  );
  const netWorth = projection.netWorthBridge[mode];
  const netWorthBridgeDifference = monetaryValue(
    Math.abs(
      centDifference(
        [
          netWorth.startingFinancialAssets,
          netWorth.startingNonFinancialAssets,
          netWorth.externalNetCashInflows,
          netWorth.incomeWithheldContributions,
          netWorth.investmentReturns,
          netWorth.nonFinancialAssetAppreciation,
          netWorth.liabilityPrincipalReduction,
        ],
        [
          netWorth.startingLiabilities,
          netWorth.nonDebtEssentialSpending,
          netWorth.discretionarySpending,
          netWorth.liabilityInterest,
          netWorth.liabilityPrincipalPayments,
          netWorth.taxes,
          netWorth.oneTimeConsumptionOutflows,
          netWorth.endingNetWorth,
        ],
      ),
    ),
  );
  return {
    maximumBalanceSheetDifference: monetaryValue(
      maximumBalanceSheetDifferenceCents,
    ),
    maximumLiabilityScheduleDifference: monetaryValue(
      maximumLiabilityScheduleDifferenceCents,
    ),
    financialAssetsBridgeDifference,
    netWorthBridgeDifference,
    matched:
      maximumBalanceSheetDifferenceCents <= 1 &&
      maximumLiabilityScheduleDifferenceCents <= 1 &&
      financialAssetsBridgeDifference <= 0.01 &&
      netWorthBridgeDifference <= 0.01,
  };
}

export type AnnualChartRow = {
  totalCashOutflow: number;
  grossCashInflow: number;
  netCashAvailable: number;
  [key: string]: string | number;
  year: number;
  periodLabel: string;
  age: number;
  essential: number;
  discretionary: number;
  oneTime: number;
  tax: number;
  requiredMortgagePayment: number | string;
  requiredMortgageInterest: number | string;
  requiredMortgagePrincipal: number | string;
  mortgageLumpSumPrincipal: number | string;
  otherLiabilityCashPayment: number | string;
  essentialCashNeeds: number | string;
  liabilityCashPayment: number;
  liabilityInterest: number;
  liabilityPrincipal: number;
  liabilityLumpSumPrincipal: number;
  contributions: number;
  cashFundedContributions: number;
  incomeWithheldContributions: number;
  plannedContributions: number;
  allowedContributions: number;
  surplusFundedContributions: number;
  actualContributions: number;
  redirectedContributions: number;
  unallocatedContributions: number;
  tfsaRoomOpening: number;
  tfsaRoomNew: number;
  tfsaRoomWithdrawalRestored: number;
  tfsaRoomClosing: number;
  tfsaPlannedContributions: number;
  tfsaAllowedContributions: number;
  tfsaSurplusContributions: number;
  tfsaUnallocatedContributions: number;
  rrspRoomOpening: number;
  rrspRoomNew: number;
  rrspRoomClosing: number;
  rrspPreviousYearEligibleEarnedIncome: number;
  rrspEarnedIncomeRate: number;
  rrspAnnualCap: number;
  rrspPensionAdjustment: number;
  rrspOtherRoomReduction: number;
  rrspGrossGeneratedRoom: number;
  rrspPlannedContributions: number;
  rrspAllowedContributions: number;
  rrspSurplusContributions: number;
  rrspUnallocatedContributions: number;
  registeredRoomDenomination: "nominal_regulatory_dollars";
  employmentNetCash: number;
  employmentPhase: string;
  contributionPhases: string;
  cpp: number;
  oas: number;
  pension: number;
  otherIncome: number;
  cashWithdrawal: number;
  tfsaWithdrawal: number;
  rrspWithdrawal: number;
  nonRegisteredWithdrawal: number;
  surplusGenerated: number;
  surplusReserveRefill: number;
  surplusRetainedAsCash: number;
  surplusRedirected: number;
  surplusReserveTarget: number;
  positiveCashAvailable: number;
  personalPlanAmount: number;
  personalPlanAllowed: number;
  personalPlanUnallocated: number;
  personalRetainedAsCash: number;
  reserveBuildingPlanAmount: number;
  reserveBuildingFunded: number;
  reserveCashRetained: number;
  reservePlanRedirected: number;
  reservePlanUnfunded: number;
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
  financialAssets: number;
  nonFinancialAssets: number;
  totalAssets: number;
  mortgageBalance: number;
  otherLiabilities: number;
  totalLiabilities: number;
  residenceValue: number;
  homeEquity: number;
  totalNetWorth: number;
  goal: number;
  milestones: string;
};

export type AnnualLedgerRow = {
  periodLabel: string;
  year: number;
  age: number;
  income: number;
  withdrawals: number;
  tax: number;
  spending: number;
  liabilityCashPayment: number;
  liabilityInterest: number;
  liabilityPrincipal: number;
  liabilityLumpSumPrincipal: number;
  actualContributions: number;
  surplusFundedContributions: number;
  surplusGenerated: number;
  surplusReserveRefill: number;
  surplusRetainedAsCash: number;
  surplusRedirected: number;
  surplusReserveTarget: number;
  positiveCashAvailable: number;
  personalPlanAmount: number;
  personalPlanAllowed: number;
  personalPlanUnallocated: number;
  personalRetainedAsCash: number;
  reserveBuildingPlanAmount: number;
  reserveBuildingFunded: number;
  reserveCashRetained: number;
  reservePlanRedirected: number;
  reservePlanUnfunded: number;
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
  financialAssets: number;
  nonFinancialAssets: number;
  totalAssets: number;
  totalLiabilities: number;
  homeEquity: number;
  totalNetWorth: number;
  milestones: string;
};

export function buildAnnualChartData(
  inputs: ProjectionInputs,
  projection: ProjectionResult,
  mode: DisplayMode,
): AnnualChartRow[] {
  const startYear = Number(inputs.startDate.slice(0, 4));
  const startMonth = Number(inputs.startDate.slice(5, 7));
  const inflationFactors = buildInflationFactors({
    fallbackAnnualInflation: inputs.annualInflation,
    path: (inputs as ProjectionInputsWithReturnPaths).returnScenario?.inflationPath,
    startYear,
    startMonth,
    totalMonths: Math.round((inputs.endAge - inputs.person.currentAge) * 12),
  });
  const projectionMonth = (date: string) =>
    (Number(date.slice(0, 4)) - startYear) * 12 + Number(date.slice(5, 7)) - startMonth + 1;
  return projection.annual.map((point) => {
    const view = point[mode];
    const mortgage = inputs.liabilities.find((liability) => liability.role === "primary_mortgage");
    const mortgageSchedule = mortgage ? view.liabilitySchedules[mortgage.id] : undefined;
    // Annual per-loan real schedules are period-end conversions, whereas real
    // cash flows are converted monthly. Do not allocate that difference to another loan.
    const mortgageHasNoPayment = !mortgage || (mortgageSchedule !== undefined &&
      mortgageSchedule.regularPayment === 0 && mortgageSchedule.lumpSumPrincipal === 0);
    const firstMonth = projectionMonth(point.period.startDate);
    const lastMonth = projectionMonth(point.period.endDate);
    const periodFactors = inflationFactors.slice(firstMonth, lastMonth + 1);
    const compatibleRealCash = periodFactors.length === lastMonth - firstMonth + 1 &&
      periodFactors.every(factor => factor === inflationFactors[lastMonth]);
    const mortgageCashAvailable = mortgageHasNoPayment || (mortgageSchedule !== undefined &&
      (mode === "nominal" || compatibleRealCash));
    const unavailable = "Unavailable — use nominal dollars";
    const requiredMortgagePayment = mortgageSchedule?.regularPayment ?? 0;
    const mortgageLumpSumPrincipal = mortgageSchedule?.lumpSumPrincipal ?? 0;
    return {
      requiredMortgagePayment: mortgageCashAvailable ? requiredMortgagePayment : unavailable,
      requiredMortgageInterest: mortgageCashAvailable ? (mortgageSchedule?.interest ?? 0) : unavailable,
      requiredMortgagePrincipal: mortgageCashAvailable ? (mortgageSchedule?.principal ?? 0) : unavailable,
      mortgageLumpSumPrincipal: mortgageCashAvailable ? mortgageLumpSumPrincipal : unavailable,
      otherLiabilityCashPayment: mortgageCashAvailable ? roundCurrency(view.outflows.liabilityCashPayment - requiredMortgagePayment - mortgageLumpSumPrincipal) : unavailable,
      essentialCashNeeds: mortgageCashAvailable ? roundCurrency(view.outflows.essential + requiredMortgagePayment) : unavailable,
      grossCashInflow: roundCurrency(view.income.total + view.withdrawals.total),
      netCashAvailable: roundCurrency(view.income.total + view.withdrawals.total - view.outflows.tax),
      year: point.calendarYear,
      periodLabel: annualPeriodLabel(
        inputs,
        point.calendarYear,
        point.period,
      ),
      age: point.age,
      totalCashOutflow: roundCurrency(view.outflows.essential + view.outflows.discretionary + view.outflows.liabilityCashPayment + view.outflows.oneTime + view.outflows.tax + view.outflows.contributions),
      essential: view.outflows.essential,
      discretionary: view.outflows.discretionary,
      oneTime: view.outflows.oneTime,
      tax: view.outflows.tax,
      liabilityCashPayment: view.outflows.liabilityCashPayment,
      liabilityInterest: view.outflows.liabilityInterest,
      liabilityPrincipal: view.outflows.liabilityPrincipal,
      liabilityLumpSumPrincipal:
        view.outflows.liabilityLumpSumPrincipal,
      contributions: view.outflows.contributions,
      cashFundedContributions: view.contributions.cashFunded,
      incomeWithheldContributions: view.contributions.incomeWithheld,
      plannedContributions: view.contributions.planned,
      allowedContributions: view.contributions.allowed,
      surplusFundedContributions: view.contributions.surplusFunded,
      actualContributions: view.contributions.total,
      redirectedContributions: view.contributions.redirected,
      unallocatedContributions: view.contributions.unallocated,
      tfsaRoomOpening: view.registeredAccountRoom.tfsa.openingRoom,
      tfsaRoomNew: view.registeredAccountRoom.tfsa.annualNewRoom,
      tfsaRoomWithdrawalRestored:
        view.registeredAccountRoom.tfsa.withdrawalRoomRestored,
      tfsaRoomClosing: view.registeredAccountRoom.tfsa.closingRoom,
      tfsaPlannedContributions:
        view.registeredAccountRoom.tfsa.plannedContributions,
      tfsaAllowedContributions:
        view.registeredAccountRoom.tfsa.allowedContributions,
      tfsaSurplusContributions:
        view.registeredAccountRoom.tfsa.surplusFundedContributions,
      tfsaUnallocatedContributions:
        view.registeredAccountRoom.tfsa.unallocatedContributions,
      rrspRoomOpening: view.registeredAccountRoom.rrsp.openingRoom,
      rrspRoomNew: view.registeredAccountRoom.rrsp.annualNewRoom,
      rrspRoomClosing: view.registeredAccountRoom.rrsp.closingRoom,
      rrspPreviousYearEligibleEarnedIncome:
        view.registeredAccountRoom.rrsp.previousYearEligibleEarnedIncome,
      rrspEarnedIncomeRate:
        view.registeredAccountRoom.rrsp.earnedIncomeRate,
      rrspAnnualCap: view.registeredAccountRoom.rrsp.annualCap,
      rrspPensionAdjustment:
        view.registeredAccountRoom.rrsp.pensionAdjustment,
      rrspOtherRoomReduction:
        view.registeredAccountRoom.rrsp.otherRoomReduction,
      rrspGrossGeneratedRoom:
        view.registeredAccountRoom.rrsp.grossGeneratedRoom,
      rrspPlannedContributions:
        view.registeredAccountRoom.rrsp.plannedContributions,
      rrspAllowedContributions:
        view.registeredAccountRoom.rrsp.allowedContributions,
      rrspSurplusContributions:
        view.registeredAccountRoom.rrsp.surplusFundedContributions,
      rrspUnallocatedContributions:
        view.registeredAccountRoom.rrsp.unallocatedContributions,
      registeredRoomDenomination:
        projection.registeredAccountRoom.denomination,
      employmentNetCash: view.income.employment,
      employmentPhase: point.employmentPhaseLabels.join(" → "),
      contributionPhases: Object.values(point.contributionPhaseLabels)
        .flat()
        .join(" · "),
      cpp: view.income.cpp,
      oas: view.income.oas,
      pension: view.income.pension,
      otherIncome: view.income.other,
      cashWithdrawal: view.withdrawals.cash,
      tfsaWithdrawal: view.withdrawals.tfsa,
      rrspWithdrawal: view.withdrawals.rrspRrif,
      nonRegisteredWithdrawal: view.withdrawals.nonRegistered,
      surplusGenerated: view.surplusAllocation.generated,
      surplusReserveRefill: view.surplusAllocation.reserveRefill,
      surplusRetainedAsCash: view.surplusAllocation.retainedAsCash,
      surplusRedirected: view.surplusAllocation.redirected,
      surplusReserveTarget: view.surplusAllocation.reserveTarget,
      positiveCashAvailable:
        view.savingsPolicy.positiveCashAvailable,
      personalPlanAmount: view.savingsPolicy.personalPlanned,
      personalPlanAllowed: view.savingsPolicy.personalAllowed,
      personalRetainedAsCash: view.savingsPolicy.personalRetainedAsCash,
      personalPlanUnallocated:
        view.savingsPolicy.personalUnallocated,
      reserveBuildingPlanAmount:
        view.savingsPolicy.reservePlanned,
      reserveBuildingFunded: view.savingsPolicy.reserveFunded,
      reserveCashRetained:
        view.savingsPolicy.reserveRetainedAsCash,
      reservePlanRedirected:
        view.savingsPolicy.reserveRedirected,
      reservePlanUnfunded: view.savingsPolicy.reserveUnfunded,
      workplacePlanned: view.savingsPolicy.workplacePlanned,
      workplaceAllowed: view.savingsPolicy.workplaceAllowed,
      workplaceUnallocated:
        view.savingsPolicy.workplaceUnallocated,
      operatingCashTarget: view.savingsPolicy.operatingCashTarget,
      operatingCashBalance: view.savingsPolicy.operatingCashBalance,
      combinedReserveTarget: view.savingsPolicy.combinedReserveTarget,
      combinedReserveBalance: view.savingsPolicy.combinedReserveBalance,
      targetFundingRetained: view.savingsPolicy.targetFundingRetained,
      unplannedCashRetained:
        view.savingsPolicy.unplannedCashRetained,
      unplannedCashSwept: view.savingsPolicy.unplannedCashSwept,
      operatingTargetUnfunded:
        view.savingsPolicy.operatingTargetUnfunded,
      reserveTargetUnfunded:
        view.savingsPolicy.reserveTargetUnfunded,
      totalInvestmentDeposits:
        view.savingsPolicy.totalInvestmentDeposits,
      financialAssets: view.balances.financialAssets,
      nonFinancialAssets:
        view.balances.totalNonFinancialAssets,
      totalAssets: view.balances.totalAssets,
      residenceValue: view.balances.residenceValue,
      mortgageBalance: view.balances.mortgageBalance,
      otherLiabilities: view.balances.otherLiabilities,
      totalLiabilities: view.balances.totalLiabilities,
      homeEquity: view.balances.homeEquity,
      totalNetWorth: view.balances.totalNetWorth,
      goal:
        mode === "real"
          ? inputs.retirementGoalToday
          : inputs.retirementGoalToday *
            Math.pow(1 + inputs.annualInflation, point.age - inputs.person.currentAge),
      milestones: point.milestones.join(" · "),
      ...Object.fromEntries(
        Object.entries(view.accountBalances).map(([id, value]) => [`account:${id}`, value]),
      ),
      ...Object.fromEntries(
        Object.entries(view.nonFinancialAssetValues).map(
          ([id, value]) => [`nonFinancialAsset:${id}`, value],
        ),
      ),
      ...Object.fromEntries(
        Object.entries(view.liabilityBalances).map(
          ([id, value]) => [`liability:${id}`, value],
        ),
      ),
      ...Object.fromEntries(
        Object.entries(view.accountContributions).map(([id, value]) => [
          `contribution:${id}`,
          value,
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(view.accountSurplusAllocations).map(([id, value]) => [
          `surplusAllocation:${id}`,
          value,
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(view.accountSweepAllocations).map(([id, value]) => [
          `sweepAllocation:${id}`,
          value,
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(view.accountContributionDetails).flatMap(
          ([id, detail]) => [
            [`plannedContribution:${id}`, detail.plannedFromAccount],
            [`actualContribution:${id}`, detail.depositedIntoAccount],
            [`redirectedIn:${id}`, detail.redirectedIn],
            [`redirectedOut:${id}`, detail.redirectedOut],
            [`surplusContribution:${id}`, detail.surplusFundedDeposit],
          ],
        ),
      ),
    };
  });
}

export function buildAnnualLedgerData(
  inputs: ProjectionInputs,
  projection: ProjectionResult,
  mode: DisplayMode,
): AnnualLedgerRow[] {
  return projection.annual.map((point) => {
    const view = point[mode];
    return {
      periodLabel: annualPeriodLabel(
        inputs,
        point.calendarYear,
        point.period,
      ),
      year: point.calendarYear,
      age: point.age,
      income: view.income.total,
      withdrawals: view.withdrawals.total,
      tax: view.outflows.tax,
      spending: roundCurrency(
        view.outflows.essential + view.outflows.discretionary + view.outflows.oneTime,
      ),
      liabilityCashPayment: view.outflows.liabilityCashPayment,
      liabilityInterest: view.outflows.liabilityInterest,
      liabilityPrincipal: view.outflows.liabilityPrincipal,
      liabilityLumpSumPrincipal:
        view.outflows.liabilityLumpSumPrincipal,
      actualContributions: view.contributions.total,
      surplusFundedContributions: view.contributions.surplusFunded,
      surplusGenerated: view.surplusAllocation.generated,
      surplusReserveRefill: view.surplusAllocation.reserveRefill,
      surplusRetainedAsCash: view.surplusAllocation.retainedAsCash,
      surplusRedirected: view.surplusAllocation.redirected,
      surplusReserveTarget: view.surplusAllocation.reserveTarget,
      positiveCashAvailable:
        view.savingsPolicy.positiveCashAvailable,
      personalPlanAmount: view.savingsPolicy.personalPlanned,
      personalPlanAllowed: view.savingsPolicy.personalAllowed,
      personalRetainedAsCash: view.savingsPolicy.personalRetainedAsCash,
      personalPlanUnallocated:
        view.savingsPolicy.personalUnallocated,
      reserveBuildingPlanAmount:
        view.savingsPolicy.reservePlanned,
      reserveBuildingFunded: view.savingsPolicy.reserveFunded,
      reserveCashRetained:
        view.savingsPolicy.reserveRetainedAsCash,
      reservePlanRedirected:
        view.savingsPolicy.reserveRedirected,
      reservePlanUnfunded: view.savingsPolicy.reserveUnfunded,
      workplacePlanned: view.savingsPolicy.workplacePlanned,
      workplaceAllowed: view.savingsPolicy.workplaceAllowed,
      workplaceUnallocated:
        view.savingsPolicy.workplaceUnallocated,
      operatingCashTarget: view.savingsPolicy.operatingCashTarget,
      operatingCashBalance: view.savingsPolicy.operatingCashBalance,
      combinedReserveTarget: view.savingsPolicy.combinedReserveTarget,
      combinedReserveBalance: view.savingsPolicy.combinedReserveBalance,
      targetFundingRetained: view.savingsPolicy.targetFundingRetained,
      unplannedCashRetained:
        view.savingsPolicy.unplannedCashRetained,
      unplannedCashSwept: view.savingsPolicy.unplannedCashSwept,
      operatingTargetUnfunded:
        view.savingsPolicy.operatingTargetUnfunded,
      reserveTargetUnfunded:
        view.savingsPolicy.reserveTargetUnfunded,
      totalInvestmentDeposits:
        view.savingsPolicy.totalInvestmentDeposits,
      financialAssets: view.balances.financialAssets,
      nonFinancialAssets:
        view.balances.totalNonFinancialAssets,
      totalAssets: view.balances.totalAssets,
      totalLiabilities: view.balances.totalLiabilities,
      homeEquity: view.balances.homeEquity,
      totalNetWorth: view.balances.totalNetWorth,
      milestones: point.milestones.join(" · ") || "—",
    };
  });
}

export type SavingsPolicyPreview = {
  mode: "simple" | "advanced";
  reserveAccounts: string[];
  reserveRefillAccount: string;
  operatingCashAccount: string | null;
  operatingTargetToday: number | null;
  operatingIndexingRate: number | null;
  operatingCashIsReserveMember: boolean | null;
  workplacePriority: string;
  workplaceOverflow: string;
  personalOrder: string;
  taxableDestination: string | null;
  taxableDestinationKind: "imported" | "projection-only" | null;
  reserveTransition: string;
  unplannedCash: string;
};

export function buildSavingsPolicyPreview(
  inputs: ProjectionInputs,
): SavingsPolicyPreview {
  const accountLabel = (accountId: string) =>
    inputs.accounts.find((account) => account.id === accountId)?.label ??
    "Unavailable account";
  const reserveAccounts = inputs.surplusAllocation.reserveAccountIds.map(
    accountLabel,
  );
  const reserveRefillAccount = accountLabel(
    inputs.surplusAllocation.reserveRefillAccountId,
  );
  if (inputs.savingsPolicy.mode === "advanced") {
    return {
      mode: "advanced",
      reserveAccounts,
      reserveRefillAccount,
      operatingCashAccount: null,
      operatingTargetToday: null,
      operatingIndexingRate: null,
      operatingCashIsReserveMember: null,
      workplacePriority: "Advanced route order",
      workplaceOverflow: "Advanced route policy",
      personalOrder: "Advanced configured routes",
      taxableDestination:
        inputs.surplusAllocation.excess.mode === "allocate_to_account"
          ? accountLabel(
              inputs.surplusAllocation.excess.destinationAccountId,
            )
          : null,
      taxableDestinationKind: null,
      reserveTransition: "Advanced surplus policy",
      unplannedCash: "Advanced surplus policy",
    };
  }
  return {
    mode: "simple",
    reserveAccounts,
    reserveRefillAccount,
    operatingCashAccount: accountLabel(
      inputs.savingsPolicy.operatingCashAccountId,
    ),
    operatingTargetToday:
      inputs.savingsPolicy.operatingCashTarget?.targetToday ?? null,
    operatingIndexingRate:
      inputs.savingsPolicy.operatingCashTarget?.indexingRate ?? null,
    operatingCashIsReserveMember:
      inputs.savingsPolicy.reserveAccountIds.includes(
        inputs.savingsPolicy.operatingCashAccountId,
      ),
    workplacePriority:
      "Workplace RRSP gets first claim on global RRSP room",
    workplaceOverflow: "Workplace RRSP overflow is unallocated",
    personalOrder: "Personal TFSA → personal RRSP → taxable",
    taxableDestination: accountLabel(
      inputs.savingsPolicy.taxableAccountId,
    ),
    taxableDestinationKind:
      inputs.savingsPolicy.taxableAccountOrigin === "lunchmoney"
        ? "imported"
        : "projection-only",
    reserveTransition:
      "Reserve-building savings redirect through the personal order after the indexed target",
    unplannedCash:
      inputs.savingsPolicy.unplannedCash === "retain_in_operating_cash"
        ? "Unplanned positive cash is retained in operating cash and is not swept into investments"
        : "Unplanned positive cash first fills any operating or combined reserve shortfall, then follows the personal investment order",
  };
}

export function closestAnnualPoint(
  annual: AnnualProjection[],
  selectedYear: number,
): AnnualProjection | undefined {
  return annual.reduce<AnnualProjection | undefined>(
    (closest, point) =>
      !closest ||
      Math.abs(point.calendarYear - selectedYear) <
        Math.abs(closest.calendarYear - selectedYear)
        ? point
        : closest,
    undefined,
  );
}

/** Observed totals retain their nominal basis; projected values are period monthly averages. */
export function buildSpendingComparison(baseline: CurrentBaseline, projection: ProjectionResult, mode: DisplayMode) {
  const window = baseline.transactionWindow;
  const history = baseline.cashFlowAudit.spendingHistory ?? [];
  // Match the table/CSV currency formatter, including negative half-cent refunds.
  const displayed = new Intl.NumberFormat("en-CA", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const adjustment = (kind: "essential" | "discretionary") => monetaryValue(
    monetaryCents(baseline.derived[`${kind}Spending`].trailingTotal)
      - history.reduce((sum, row) => sum + monetaryCents(Number(displayed.format(row[kind]))), 0),
  );
  const essentialAdjustment = adjustment("essential"), discretionaryAdjustment = adjustment("discretionary");
  return [
    ...history.map(row => ({
      label: `Observed ${row.month}`, startDate: row.startDate, endDate: row.endDate,
      months: 1, basis: "Observed nominal CAD", measure: "Included monthly total",
      essential: row.essential, discretionary: row.discretionary,
      activity: `${row.transactionCount} included transactions`,
    })),
    ...(history.length && (essentialAdjustment !== 0 || discretionaryAdjustment !== 0) ? [{
      label: "Observed rounding adjustment", startDate: window.startDate, endDate: window.endDate,
      months: "—", basis: "Observed nominal CAD", measure: "Window rounding adjustment",
      essential: essentialAdjustment, discretionary: discretionaryAdjustment,
      activity: "Reconciles displayed cents to window totals",
    }] : []),
    {
      label: "Baseline monthly average", startDate: window.startDate, endDate: window.endDate,
      months: window.trailingMonths, basis: "Observed nominal CAD", measure: "Window total / trailing months",
      essential: baseline.derived.essentialSpending.monthlyAverage,
      discretionary: baseline.derived.discretionarySpending.monthlyAverage, activity: "Existing planner baseline",
    },
    ...projection.annual.map(point => {
      const months = (Number(point.period.endDate.slice(0, 4)) - Number(point.period.startDate.slice(0, 4))) * 12
        + Number(point.period.endDate.slice(5, 7)) - Number(point.period.startDate.slice(5, 7)) + 1;
      return {
        label: `Projected ${point.calendarYear}${point.period.status === "partial_period" ? " · partial period" : ""}`,
        startDate: point.period.startDate, endDate: point.period.endDate, months,
        basis: mode === "real" ? `Today's CAD (${baseline.projectionInputs.startDate})` : "Projected nominal CAD",
        measure: "Period monthly average", essential: point[mode].outflows.essential / months,
        discretionary: point[mode].outflows.discretionary / months, activity: "Active projection consumption",
      };
    }),
  ];
}
