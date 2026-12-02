import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { FireMilestoneRequest } from "@/src/domain/projection/fire-milestones";
import { careerPreset } from "@/src/domain/scenario/career";
import { ZERO_CANADIAN_TAX_INCOME } from "@/src/domain/projection/canadian-tax";
import { projectionFixture } from "./projection";

export function fireInputs(): ProjectionInputsWithReturnPaths {
  const p = structuredClone(projectionFixture);
  p.startDate = "2026-01-01";
  p.person.retirementAge = 42;
  p.endAge = 44;
  p.person.employmentIncomePhases[0].endAge = 42;
  p.person.employmentIncomePhases[0].annualGrowth = 0;
  p.spendingPhases[0].endAge = 44;
  p.accounts[1].contributionPhases[0].endAge = 42;
  p.accounts[1].contributionPhases[0].monthlyAmountToday = 0;
  p.accounts.forEach(a => { a.annualReturn = 0; });
  p.accounts[0].openingBalance = 20000;
  p.accounts[1].openingBalance = 100000;
  p.accounts[1].type = "tfsa";
  p.annualInflation = 0;
  p.monthlyEssentialSpendingToday = 1000;
  p.monthlyDiscretionarySpendingToday = 0;
  p.events = [];
  p.surplusAllocation.targetCashReserveToday = 0;
  return p;
}
export function fireRequest(p = fireInputs()): FireMilestoneRequest {
  return { retirementAge: 42, stepMonths: 12, fullCppBenefitMultiplier: 1,
    coast: careerPreset(p, "coast").careerTransition!, barista: careerPreset(p, "barista").careerTransition! };
}

// Synthetic acceptance cases from PR #51: ordinary flows must be preserved.
export function constrainedSavingInputs(mode: "room" | "cash" | "reserve") {
  const p = fireInputs();
  p.surplusAllocation.targetCashReserveToday = 10000;
  p.surplusAllocation.reserveIndexingRate = 0;
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 90000;
  p.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 0;
  p.registeredAccountRoom!.rrsp.startingAvailableDeductionRoom.amount = 0;
  p.accounts[1].contributionPhases[0].monthlyAmountToday = mode === "reserve" ? 0 : 1000;
  p.accounts[1].contributionPhases[0].indexingRate = 0;
  if (mode === "reserve") p.accounts[0].openingBalance = 0;
  if (mode === "cash") {
    p.accounts[0].openingBalance = 50000;
    p.accounts[1].contributionPhases[0].monthlyAmountToday = 8000;
    p.accounts.push(
      { ...structuredClone(p.accounts[1]), id: "synthetic:rrsp", type: "rrsp_rrif", openingBalance: 0, contributionPhases: [] },
      { ...structuredClone(p.accounts[1]), id: "synthetic:taxable", type: "non_registered", openingBalance: 0, contributionPhases: [] },
    );
    const destinations = [p.accounts[1].id, "synthetic:rrsp", "synthetic:taxable"];
    p.contributionWaterfall = { mode: "simple_policy", routes: [{ sourceAccountId: p.accounts[1].id, destinationAccountIds: destinations }], surplusDestinationAccountIds: destinations };
    p.savingsPolicy = {
      mode: "simple", operatingCashAccountId: p.accounts[0].id, reserveAccountIds: [p.accounts[0].id],
      reserveRefillAccountId: p.accounts[0].id, personalTfsaAccountId: p.accounts[1].id,
      personalRrspAccountId: "synthetic:rrsp", workplaceRrspAccountId: null,
      taxableAccountId: "synthetic:taxable", taxableAccountOrigin: "lunchmoney",
      reserveBuildingPhases: [], operatingCashTarget: null, unplannedCash: "retain_in_operating_cash",
      personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"], workplaceRoomPriority: "first",
      workplaceOverflow: "unallocated", reserveAfterTarget: "personal_investing",
    };
  }
  return p;
}

/** Synthetic long-horizon acceptance plan; no private configuration. */
export function annualTaxCareerInputs(): ProjectionInputsWithReturnPaths {
  const p = structuredClone(projectionFixture);
  p.startDate = "2026-01-01";
  p.events = [];
  p.person.employmentIncomePhases[0].annualTaxableEmploymentIncomeToday = 110000;
  p.tax = { ...p.tax, mode: "canadian_annual", source: "explicit_configuration", province: "ON", referenceYear: 2026,
    futureIndexingRate: .02, limitations: ["full_tax_return_deductions_and_refundable_credits_not_modelled"],
    openingTaxYearBeforeProjectionMonth: { source: "explicit_configuration", calendarYear: 2026, throughMonth: 0,
      income: { ...ZERO_CANADIAN_TAX_INCOME } } };
  p.rrifMinimumWithdrawals = { mode: "statutory", source: "explicit_configuration", ageBasis: "owner_age", settlementTiming: "december_true_up", supportedRrifClass: "all_other_rrifs" };
  p.accounts.push(
    { ...structuredClone(p.accounts[1]), id: "synthetic-tfsa", type: "tfsa", contributionPhases: [], openingBalance: 100000, withdrawalPriority: 3 },
    { ...structuredClone(p.accounts[1]), id: "synthetic-taxable", type: "non_registered", contributionPhases: [], openingBalance: 50000, withdrawalPriority: 4 },
  );
  p.nonRegisteredTaxation = { mode: "simplified_canadian", source: "explicit_configuration", limitations: [], accounts: [{
    accountId: "synthetic-taxable", openingAdjustedCostBase: { amount: 40000, effectiveDate: p.startDate, sourceDescription: "Synthetic ACB", source: "explicit_configuration" },
    annualDistributionYields: { interest: .005, eligibleCanadianDividends: .01, foreignIncome: .005, capitalGains: 0 },
  }] };
  p.surplusAllocation.excess = { mode: "allocate_to_account", destinationAccountId: "synthetic-taxable" };
  p.spendingPhases = [
    { ...p.spendingPhases[0], id: "early", endAge: 50 },
    { ...p.spendingPhases[0], id: "later", startAge: 50, endAge: 65, discretionaryMultiplier: 1.3 },
    { ...p.spendingPhases[0], id: "retirement", startAge: 65, essentialMultiplier: .9 },
  ];
  p.nonFinancialAssets = [{ id: "synthetic-home", label: "Synthetic home", origin: "lunchmoney", type: "primary_residence", valueAsOf: p.startDate, openingValue: 400000, annualAppreciation: .02, availableForWithdrawals: false }];
  p.liabilities = [{ id: "synthetic-mortgage", label: "Synthetic mortgage", origin: "lunchmoney", openingBalance: 100000,
    balanceAsOf: p.startDate, role: "primary_mortgage", historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 0,
    treatment: { mode: "amortizing", annualInterestRate: .04, interestRateConvention: "canadian_mortgage",
      regularPayment: { amount: 1000, frequency: "monthly", monthlyEquivalent: 1000 }, scheduleStartDate: p.startDate, lumpSumPayments: [] } }];
  return p;
}

/** Synthetic 33-year retirement, $5,000 below its configured ending balance. */
export function nearFundedAnnualTaxInputs(): ProjectionInputsWithReturnPaths {
  const p = annualTaxCareerInputs();
  p.person.retirementAge = 42; p.endAge = 75;
  p.person.employmentIncomePhases.forEach(x => { x.endAge = 42; });
  p.accounts.forEach(a => { a.openingBalance *= 3; a.contributionPhases.forEach(x => { x.endAge = 42; }); });
  p.spendingPhases = [{ ...p.spendingPhases[0], endAge: 42, source: "explicit_configuration" },
    { ...p.spendingPhases[0], id: "retirement", startAge: 42, endAge: 75, source: "explicit_configuration" }];
  p.liabilities = [];
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 424243.03;
  return p;
}

/** Synthetic low-pay job: working withdrawals breach the protected cash reserve. */
export function zeroWorkBoundaryInputs(): ProjectionInputsWithReturnPaths {
  const p = fireInputs();
  p.surplusAllocation.targetCashReserveToday = 20000;
  p.surplusAllocation.reserveIndexingRate = 0;
  p.spendingPhases = [
    { ...p.spendingPhases[0], endAge: 42, essentialMultiplier: 7 },
    { ...p.spendingPhases[0], id: "synthetic-retirement", startAge: 42, essentialMultiplier: 1 },
  ];
  return p;
}

/** Synthetic 55-year horizon with a deliberately lower later career phase. */
export function multiPhaseRiskInputs(): ProjectionInputsWithReturnPaths {
  const p = annualTaxCareerInputs();
  p.accounts[0].openingBalance = 150000;
  p.monthlyEssentialSpendingToday = 1200;
  p.monthlyDiscretionarySpendingToday = 300;
  p.returnScenario = { label: "Synthetic inflation variation", source: "explicit_configuration", inflationPath: {
    mode: "monthly", source: "explicit_configuration", entries: [{ calendarMonth: "2035-12", monthlyInflation: .006 }, { calendarMonth: "2036-01", monthlyInflation: .004 }],
  } };
  const employment = p.person.employmentIncomePhases[0];
  p.person.employmentIncomePhases = [
    { ...employment, endAge: 50, annualGrowth: .03, phaseLocalIndexing: true },
    { ...employment, id: "synthetic-lower-pay", label: "Synthetic lower-pay work", startAge: 50, endAge: 65, phaseLocalIndexing: true,
      annualNetCashToday: 32000, annualTaxableEmploymentIncomeToday: 40000, annualGrowth: .01,
      rrspRoomGeneration: { annualEligibleEarnedIncomeToday: 40000, annualPensionAdjustmentToday: 1200, annualOtherRoomReductionToday: 300, annualGrowth: .015 } },
  ];
  const saving = p.accounts[1].contributionPhases[0];
  p.accounts[1].contributionPhases = [
    { ...saving, endAge: 50, monthlyAmountToday: 600, indexingRate: .025, funding: "income_withheld" },
    { ...saving, id: "synthetic-later-saving", startAge: 50, endAge: 65, monthlyAmountToday: 100, indexingRate: .01, phaseLocalIndexing: true },
  ];
  return p;
}

// Unfamiliar synthetic salaries and a lower later baseline phase for #75.
export function careerFireInputs() {
  const p = fireInputs();
  p.endAge = 50; p.person.retirementAge = 44;
  p.person.employmentIncomePhases[0].endAge = 42;
  p.person.employmentIncomePhases.push({ ...structuredClone(p.person.employmentIncomePhases[0]), id: "synthetic-later-job", startAge: 42, endAge: 44, annualNetCashToday: 26000 });
  p.spendingPhases[0].endAge = 50;
  p.accounts[1].contributionPhases[0].endAge = 44;
  p.retirementRequirement.minimumEndingFinancialAssetsToday = 200000;
  return p;
}
export function careerFireRequest(p = careerFireInputs()): import("@/src/domain/projection/career-fire").CareerFireRequest {
  const career = careerPreset(p, "reduced_income").careerTransition!;
  const coast = careerPreset(p, "coast").careerTransition!;
  const barista = careerPreset(p, "barista").careerTransition!;
  for (const [terms, salary] of [[career, 0], [coast, 18000], [barista, 10000]] as const) terms.phases.forEach(x => { x.employment = { mode: "gross_estimate", annualGrossToday: salary }; });
  return { job: { annualSalary: 60000, jobAge: 40, extraMonthlySaving: 0, solveEarlySaving: false, retirementAge: 44, stepMonths: 12, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career },
    salaries: [17000, 53700, 113900], alternatives: { retirementAge: 44, stepMonths: 12, fullCppBenefitMultiplier: 1, coast, barista }, risks: [],
    risk: { startMonth: "2026-01", shock: .3, unemploymentMonths: 6, recoveryMonths: 0, spendingReduction: 0, postEmployment: { mode: "configured_path" }, durations: [0, 6], shocks: [0, .3] } };
}
