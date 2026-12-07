import type { ProjectionInputsWithReturnPaths } from "../src/domain/projection/return-path-model";
import { mortgageRenewalInputs } from "./fixtures/mortgage-renewals";
import { describe, expect, it } from "vitest";
import {
  annualPeriodLabel,
  buildSpendingComparison,
  buildAnnualChartData,
  buildAnnualLedgerData,
  buildSavingsPolicyPreview,
  startingFinancialAssets,
} from "@/src/domain/projection/presentation";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { currentBaselineFixture, projectionFixture } from "./fixtures/projection";

describe("projection presentation metadata", () => {
  it("sums all included non-debt opening balances as starting financial assets", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.accounts.push(
      {
        ...inputs.accounts[1]!,
        id: "tfsa",
        type: "tfsa",
        openingBalance: 30000,
      },
      {
        ...inputs.accounts[1]!,
        id: "non-registered",
        type: "non_registered",
        openingBalance: 40000,
      },
    );

    expect(startingFinancialAssets(inputs.accounts)).toBe(270000);
  });

  it("keeps liabilities outside the starting-financial-assets input", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.liabilities.push({
      id: "liability:one",
      label: "Synthetic liability",
      origin: "lunchmoney",
      openingBalance: 75000,
      balanceAsOf: inputs.startDate,
      role: null,
      treatment: { mode: "payoff_at_projection_start" },
      historicalPaymentHandling: "already_excluded_or_transfer",
      historicalMonthlyAverage: 0,
    });

    expect(startingFinancialAssets(inputs.accounts)).toBe(200000);
  });

  it("labels a July-start first row with its partial calendar period", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.startDate = "2026-07-14";

    expect(annualPeriodLabel(inputs, 2026)).toBe("2026 (Jul–Dec)");
  });

  it("leaves a full January-start calendar year compact", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.startDate = "2026-01-14";

    expect(annualPeriodLabel(inputs, 2026)).toBe("2026");
  });

  it("labels the calculated partial final year", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.startDate = "2026-07-14";
    inputs.person.currentAge = 40;
    inputs.person.retirementAge = 42;
    inputs.endAge = 42;

    expect(annualPeriodLabel(inputs, 2028)).toBe("2028 (Jan–Jun)");
  });

  it("copies every annual projection age directly into chart rows, including partial and retirement years", () => {
    const projection = calculateProjection(projectionFixture);
    const chart = buildAnnualChartData(
      projectionFixture,
      projection,
      "real",
    );

    expect(chart.map((row) => row.age)).toEqual(
      projection.annual.map((point) => point.age),
    );
    expect(chart[0]!.age).toBe(projection.annual[0]!.age);
    expect(chart[0]!.age).toBe(40.5);
    expect(projection.annual[0]!.period).toEqual({
      startDate: projectionFixture.startDate,
      endDate: "2026-12-31",
      status: "partial_period",
    });
    expect(chart[0]!.periodLabel).toBe(
      "2026 (Jul–Dec) · partial period",
    );

    const retirementYear = Number(
      projection.retirementSnapshot.calendarDate.slice(0, 4),
    );
    const retirementRow = chart.find((row) => row.year === retirementYear);
    const retirementPoint = projection.annual.find(
      (point) => point.calendarYear === retirementYear,
    );
    expect(retirementRow?.age).toBe(retirementPoint?.age);
    expect(retirementRow?.age).toBe(65.5);
  });

  it("carries surplus flows, reserve target, and per-account allocations through shared presentation data", () => {
    const projection = calculateProjection(projectionFixture);
    const chart = buildAnnualChartData(
      projectionFixture,
      projection,
      "real",
    );
    const ledger = buildAnnualLedgerData(
      projectionFixture,
      projection,
      "real",
    );

    expect(chart[0]).toMatchObject({
      allowedContributions:
        projection.annual[0]!.real.contributions.allowed,
      surplusFundedContributions:
        projection.annual[0]!.real.contributions.surplusFunded,
      actualContributions:
        projection.annual[0]!.real.contributions.total,
      surplusGenerated: projection.annual[0]!.real.surplusAllocation
        .generated,
      surplusReserveRefill: projection.annual[0]!.real.surplusAllocation
        .reserveRefill,
      surplusRetainedAsCash: projection.annual[0]!.real.surplusAllocation
        .retainedAsCash,
      surplusRedirected: projection.annual[0]!.real.surplusAllocation
        .redirected,
      surplusReserveTarget: projection.annual[0]!.real.surplusAllocation
        .reserveTarget,
    });
    expect(chart[0]).toHaveProperty("surplusAllocation:manual:1");
    expect(ledger[0]).toMatchObject({
      actualContributions: chart[0]!.actualContributions,
      surplusFundedContributions:
        chart[0]!.surplusFundedContributions,
      surplusGenerated: chart[0]!.surplusGenerated,
      surplusReserveRefill: chart[0]!.surplusReserveRefill,
      surplusRetainedAsCash: chart[0]!.surplusRetainedAsCash,
      surplusRedirected: chart[0]!.surplusRedirected,
      surplusReserveTarget: chart[0]!.surplusReserveTarget,
    });
  });

  it("builds the owner-facing simple policy preview from resolved account references", () => {
    const inputs = structuredClone(projectionFixture);
    inputs.accounts = [
      { ...inputs.accounts[0]!, id: "cash:operating", label: "Operating" },
      { ...inputs.accounts[0]!, id: "cash:reserve", label: "Reserve refill" },
      {
        ...inputs.accounts[1]!,
        id: "tfsa:personal",
        label: "Personal TFSA",
        type: "tfsa",
      },
      {
        ...inputs.accounts[1]!,
        id: "rrsp:personal",
        label: "Personal RRSP",
      },
      {
        ...inputs.accounts[1]!,
        id: "rrsp:workplace",
        label: "Workplace RRSP",
      },
      {
        ...inputs.accounts[1]!,
        id: "projection:taxable",
        label: "Future taxable",
        origin: "projection_configuration",
        type: "non_registered",
      },
    ];
    inputs.surplusAllocation.reserveAccountIds = [
      "cash:operating",
      "cash:reserve",
    ];
    inputs.surplusAllocation.reserveRefillAccountId = "cash:reserve";
    inputs.savingsPolicy = {
      mode: "simple",
      operatingCashAccountId: "cash:operating",
      reserveAccountIds: ["cash:operating", "cash:reserve"],
      reserveRefillAccountId: "cash:reserve",
      personalTfsaAccountId: "tfsa:personal",
      personalRrspAccountId: "rrsp:personal",
      workplaceRrspAccountId: "rrsp:workplace",
      taxableAccountId: "projection:taxable",
      taxableAccountOrigin: "projection_configuration",
      reserveBuildingPhases: [],
      operatingCashTarget: null,
      unplannedCash: "retain_in_operating_cash",
      personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"],
      workplaceRoomPriority: "first",
      workplaceOverflow: "unallocated",
      reserveAfterTarget: "personal_investing",
    };

    expect(buildSavingsPolicyPreview(inputs)).toEqual({
      mode: "simple",
      reserveAccounts: ["Operating", "Reserve refill"],
      reserveRefillAccount: "Reserve refill",
      operatingCashAccount: "Operating",
      operatingTargetToday: null,
      operatingIndexingRate: null,
      operatingCashIsReserveMember: true,
      workplacePriority:
        "Workplace RRSP gets first claim on global RRSP room",
      workplaceOverflow: "Workplace RRSP overflow is unallocated",
      personalOrder: "Personal TFSA → personal RRSP → taxable",
      taxableDestination: "Future taxable",
      taxableDestinationKind: "projection-only",
      reserveTransition:
        "Reserve-building savings redirect through the personal order after the indexed target",
      unplannedCash:
        "Unplanned positive cash is retained in operating cash and is not swept into investments",
    });

    if (inputs.savingsPolicy.mode !== "simple") throw new Error("fixture");
    inputs.savingsPolicy.operatingCashTarget = {
      targetToday: 8000,
      indexingRate: 0.02,
    };
    inputs.savingsPolicy.unplannedCash = "sweep_above_targets";
    expect(buildSavingsPolicyPreview(inputs)).toMatchObject({
      operatingTargetToday: 8000,
      operatingIndexingRate: 0.02,
      operatingCashIsReserveMember: true,
      unplannedCash: expect.stringContaining("personal investment order"),
    });
  });
});


describe("monthly spending comparison", () => {
  it.each([false, true])("reconciles displayed converted cents with an explicit adjustment (refund: %s)", refund => {
    const baseline = structuredClone(currentBaselineFixture);
    const amounts = Array.from({ length: 6 }, () => ({ essential: 1.004, discretionary: 2.004 }));
    if (refund) amounts.push({ essential: -0.005, discretionary: -1.005 });
    baseline.cashFlowAudit.spendingHistory = amounts.map((amount, index) => ({
      month: `2026-0${index + 1}`, startDate: `2026-0${index + 1}-01`, endDate: `2026-0${index + 1}-28`,
      ...amount, transactionCount: 2,
    }));
    for (const kind of ["essential", "discretionary"] as const) {
      const total = Math.round((amounts.reduce((sum, row) => sum + row[kind], 0) + Number.EPSILON) * 100) / 100;
      baseline.derived[`${kind}Spending`].trailingTotal = total;
    }
    const original = structuredClone(baseline);
    const format = new Intl.NumberFormat("en-CA", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const rows = buildSpendingComparison(baseline, calculateProjection(baseline.projectionInputs), "real");
    const adjustment = rows.find(row => row.label === "Observed rounding adjustment");
    expect(adjustment).toMatchObject({ essential: refund ? 0.03 : 0.02, discretionary: refund ? 0.03 : 0.02 });
    for (const kind of ["essential", "discretionary"] as const) {
      const cents = rows.filter(row => row.label.startsWith("Observed")).reduce((sum, row) => sum + Math.round(Number(format.format(row[kind])) * 100), 0);
      expect(cents).toBe(Math.round(baseline.derived[`${kind}Spending`].trailingTotal * 100));
    }
    expect(baseline).toEqual(original);
  });

  it.each(["real", "nominal"] as const)("uses actual period months and active consumption in %s", mode => {
    const baseline = structuredClone(currentBaselineFixture);
    baseline.cashFlowAudit.spendingHistory = [{ month: "2026-07", startDate: "2026-07-01", endDate: "2026-07-14", essential: -25.01, discretionary: 90, transactionCount: 2 }];
    baseline.derived.essentialSpending.trailingTotal = -25.01;
    baseline.derived.discretionarySpending.trailingTotal = 90;
    const inputs = structuredClone(baseline.projectionInputs);
    inputs.startDate = "2026-07-14";
    const result = calculateProjection(inputs);
    const rows = buildSpendingComparison(baseline, result, mode);
    expect(rows[0].essential).toBe(-25.01);
    expect(rows[0].basis).toBe("Observed nominal CAD");
    expect(rows[1].essential).toBe(baseline.derived.essentialSpending.monthlyAverage);
    expect(rows[2]).toMatchObject({ months: 6, startDate: inputs.startDate, endDate: "2026-12-31", measure: "Period monthly average" });
    expect(rows[2].essential).toBe(result.annual[0][mode].outflows.essential / 6);
    expect(rows[3].months).toBe(12);
    expect(rows[3].discretionary).toBe(result.annual[1][mode].outflows.discretionary / 12);
    inputs.monthlyEssentialSpendingToday *= 1.5;
    const changed = buildSpendingComparison(baseline, calculateProjection(inputs), mode);
    expect(changed.slice(0, 2)).toEqual(rows.slice(0, 2));
    expect(changed[2].essential).toBeCloseTo(rows[2].essential * 1.5, 2);
    expect(rows[0].label).not.toBe(rows[2].label);
  });
});

describe("annual cash sources and essential needs", () => {
  it.each(["real", "nominal"] as const)("uses resolved schedules and cash identities in %s dollars", (mode) => {
    const inputs = mortgageRenewalInputs();
    inputs.startDate = "2026-07-15";
    inputs.annualInflation = 0.02;
    inputs.monthlyEssentialSpendingToday = 400;
    inputs.monthlyDiscretionarySpendingToday = 100;
    inputs.person.employmentIncomePhases[0].annualNetCashToday = 24000;
    const mortgage = inputs.liabilities[0];
    if (mortgage.treatment.mode !== "amortizing") throw new Error("Expected mortgage");
    mortgage.treatment.lumpSumPayments = [{ date: "2027-02-01", amount: 1000 }];
    inputs.liabilities.push({ ...structuredClone(mortgage), id: "other-debt", role: null,
      openingBalance: 2000, treatment: { mode: "payoff_at_projection_start" } });
    const projection = calculateProjection(inputs);
    const before = JSON.stringify(projection);
    const rows = buildAnnualChartData(inputs, projection, mode);
    expect(rows[0].periodLabel).toContain("partial period");
    expect(rows.some(row => row.employmentNetCash > 0)).toBe(true);
    expect(rows.some(row => row.employmentNetCash === 0 && row.cashWithdrawal > 0)).toBe(true);
    if (mode === "nominal") expect(rows.some(row => Number(row.mortgageLumpSumPrincipal) > 0)).toBe(true);
    for (const [index, row] of rows.entries()) {
      const view = projection.annual[index][mode];
      const schedule = view.liabilitySchedules[mortgage.id];
      const other = view.liabilitySchedules["other-debt"];
      if (mode === "nominal") {
        expect(row.requiredMortgagePayment).toBe(schedule.regularPayment);
        expect(row.requiredMortgageInterest).toBe(schedule.interest);
        expect(row.requiredMortgagePrincipal).toBe(schedule.principal);
        expect(row.mortgageLumpSumPrincipal).toBe(schedule.lumpSumPrincipal);
        expect(row.otherLiabilityCashPayment).toBeCloseTo(other.regularPayment + other.lumpSumPrincipal, 2);
        expect(row.essentialCashNeeds).toBeCloseTo(view.outflows.essential + schedule.regularPayment, 2);
        expect(row.totalCashOutflow).toBeCloseTo(Number(row.essentialCashNeeds) + Number(row.mortgageLumpSumPrincipal) + Number(row.otherLiabilityCashPayment) + row.discretionary + row.oneTime + row.tax + row.contributions, 2);
      } else {
        expect(row.essentialCashNeeds).toBe("Unavailable — use nominal dollars");
        expect(row.otherLiabilityCashPayment).toBe("Unavailable — use nominal dollars");
      }
      expect(row.grossCashInflow).toBeCloseTo(view.income.total + view.withdrawals.total, 2);
      expect(row.netCashAvailable).toBeCloseTo(row.grossCashInflow - row.tax, 2);
      expect(row.totalCashOutflow).toBeCloseTo(view.outflows.total - view.outflows.unmetRequiredOutflow - view.outflows.unmetSpending, 2);
    }
    expect(JSON.stringify(projection)).toBe(before);
    const edited = structuredClone(inputs);
    if (edited.liabilities[0].treatment.mode !== "amortizing") throw new Error("Expected mortgage");
    edited.liabilities[0].treatment.regularPayment = { amount: 1200, frequency: "monthly", monthlyEquivalent: 1200 };
    const changed = buildAnnualChartData(edited, calculateProjection(edited), mode);
    if (mode === "nominal") expect(changed[0].essentialCashNeeds).toBeGreaterThan(Number(rows[0].essentialCashNeeds));
    expect(changed[0].liabilityCashPayment).toBeGreaterThan(rows[0].liabilityCashPayment);
  });

  it.each(["annual", "monthly"] as const)("does not invent debt with a %s inflation path and zero fallback", mode => {
    const inputs: ProjectionInputsWithReturnPaths = mortgageRenewalInputs();
    inputs.returnScenario = { label: "Synthetic inflation", source: "explicit_configuration", inflationPath: mode === "annual"
      ? { mode, source: "explicit_configuration", entries: [{ calendarYear: 2026, annualInflation: .05 }] }
      : { mode, source: "explicit_configuration", entries: [{ calendarMonth: "2026-06", monthlyInflation: .05 }] } };
    const projection = calculateProjection(inputs);
    const real = buildAnnualChartData(inputs, projection, "real")[0];
    if (mode === "annual") {
      expect(real.liabilityCashPayment).toBe(13441.39);
      expect(projection.annual[0].real.liabilitySchedules[inputs.liabilities[0].id].regularPayment).toBe(13142.86);
    }
    for (const key of ["requiredMortgagePayment", "requiredMortgageInterest", "requiredMortgagePrincipal", "mortgageLumpSumPrincipal", "essentialCashNeeds", "otherLiabilityCashPayment"])
      expect(real[key]).toBe("Unavailable — use nominal dollars");
    const nominal = buildAnnualChartData(inputs, projection, "nominal")[0];
    expect(nominal.requiredMortgagePayment).toBe(13800);
    expect(nominal.essentialCashNeeds).toBe(13800);
    expect(nominal.otherLiabilityCashPayment).toBe(0);
    // A later period with constant effective factors remains compatible.
    expect(typeof buildAnnualChartData(inputs, projection, "real")[1].essentialCashNeeds).toBe("number");
    for (const state of ["absent", "paid off"]) {
      const noMortgage = structuredClone(inputs);
      if (state === "absent") noMortgage.liabilities = [];
      else { noMortgage.liabilities[0].openingBalance = 0; noMortgage.liabilities[0].treatment = { mode: "zero_balance" }; }
      const row = buildAnnualChartData(noMortgage, calculateProjection(noMortgage), "real")[0];
      expect(row.essentialCashNeeds).toBe(row.essential);
      expect(row.otherLiabilityCashPayment).toBe(0);
    }
  });

  it("uses effective zero inflation even when the fallback is nonzero", () => {
    const inputs: ProjectionInputsWithReturnPaths = mortgageRenewalInputs();
    inputs.annualInflation = .05;
    inputs.returnScenario = { label: "Synthetic zero inflation", source: "explicit_configuration", inflationPath: {
      mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2026, annualInflation: 0 }],
    } };
    const row = buildAnnualChartData(inputs, calculateProjection(inputs), "real")[0];
    expect(row.essentialCashNeeds).toBe(13800);
    expect(row.otherLiabilityCashPayment).toBe(0);
  });

  it("supports real mortgage cash details when inflation is zero", () => {
    const inputs = mortgageRenewalInputs();
    const projection = calculateProjection(inputs);
    const real = buildAnnualChartData(inputs, projection, "real");
    const nominal = buildAnnualChartData(inputs, projection, "nominal");
    for (const [index, row] of real.entries()) {
      expect(row.requiredMortgagePayment).toBe(nominal[index].requiredMortgagePayment);
      expect(row.essentialCashNeeds).toBe(nominal[index].essentialCashNeeds);
      expect(typeof row.essentialCashNeeds).toBe("number");
    }
  });

  it.each(["absent", "paid off"])("shows consumption alone with an %s mortgage", (state) => {
    const inputs = mortgageRenewalInputs();
    inputs.monthlyEssentialSpendingToday = 100;
    if (state === "absent") inputs.liabilities = [];
    else { inputs.liabilities[0].openingBalance = 0; inputs.liabilities[0].treatment = { mode: "zero_balance" }; }
    const projection = calculateProjection(inputs);
    for (const mode of ["real", "nominal"] as const) {
      for (const row of buildAnnualChartData(inputs, projection, mode)) {
        expect(row.requiredMortgagePayment).toBe(0);
        expect(row.essentialCashNeeds).toBe(row.essential);
      }
    }
  });
});
