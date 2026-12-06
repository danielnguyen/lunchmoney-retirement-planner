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
