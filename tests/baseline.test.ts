import { savedBaselineReconciliation } from "../src/mcp/analysis";
import { buildExplanation } from "../src/domain/explanations/build";
import { renewalTreatment } from "./fixtures/mortgage-renewals";
import type {
  Category,
  ChildCategory,
  ManualAccount,
  PlaidAccount,
  RecurringItem,
  Transaction,
} from "@lunch-money/lunch-money-js-v2";
import { describe, expect, it } from "vitest";
import type { PlannerConfig } from "@/src/config/types";
import { deriveCurrentBaseline } from "@/src/domain/baseline/derive";
import { createProjectionSnapshot } from "@/src/domain/projection/export";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildBalanceSheetReconciliation } from "@/src/domain/projection/presentation";
import type { LunchMoneyData } from "@/src/integrations/lunchmoney/read-service";
import { PlannerRuntimeError } from "@/src/runtime/errors";

const configFixture: PlannerConfig = {
  configurationMode: "advanced",
  currentAge: 40,
  retirementAge: 65,
  projectionEndAge: 95,
  cppStartAge: 65,
  oasStartAge: 65,
  cppMonthlyAmountAt65: 1200,
  oasMonthlyAmountAt65: 700,
  retirementGoal: 900000,
  retirementRequirement: {
    minimumEndingFinancialAssetsToday: 0,
    source: "explicit_configuration",
  },
    rrifMinimumWithdrawals: {
    mode: "not_modelled_compatibility",
    source: "compatibility_default",
  },
  tax: {
    mode: "flat_compatibility",
    source: "explicit_configuration",
  },
  transactionTrailingMonths: 12,
  accountMappings: {
    "manual:1": { include: true, type: "cash", withdrawalPriority: 1 },
    "plaid:2": { include: true, type: "tfsa", withdrawalPriority: 2 },
    "manual:3": { include: false, type: "exclude" },
  },
  surplusAllocation: {
    reserveAccountIds: ["manual:1"],
    reserveRefillAccountId: "manual:1",
    targetCashReserveToday: 1000,
    reserveIndexingRate: 0.02,
    excess: { mode: "retain_as_cash" },
  },
  registeredAccountRoom: {
    tfsa: {
      startingAvailableRoom: {
        source: "configured_amount",
        amount: 10000,
        sourceDescription: "Synthetic available TFSA room",
        effectiveDate: "2026-07-01",
      },
      annualNewRoom: {
        source: "canadian_reference",
        futureIndexingRate: 0.02,
        roundingIncrement: 500,
      },
      carryForwardUnusedRoom: true,
      withdrawalRoomRecredit: "next_calendar_year",
    },
    rrsp: {
      startingAvailableDeductionRoom: {
        source: "explicit_zero",
        amount: 0,
        sourceDescription: "Explicit zero starting room",
        effectiveDate: "1970-01-01",
      },
      carryForwardUnusedRoom: true,
      newRoom: {
        source: "earned_income",
        annualCap: {
          source: "canadian_reference",
          futureGrowthRate: 0.03,
          futureRoundingIncrement: 10,
        },
        startYearBeforeProjectionMonth: {
          calendarYear: 2026,
          eligibleEarnedIncome: 0,
          pensionAdjustment: 0,
          otherRoomReduction: 0,
        },
      },
    },
  },
  nonRegisteredTaxation: {
    mode: "not_modelled_compatibility",
    source: "compatibility_default",
  },
  contributionWaterfall: {
    routes: [
      {
        sourceAccountId: "plaid:2",
        destinationAccountIds: ["plaid:2"],
      },
    ],
    surplusDestinationAccountIds: ["plaid:2"],
  },
  categoryMappings: {
    "10": "essential",
    "11": "discretionary",
    "12": "income",
    "13": "transfer",
    "14": {
      classification: "investment_contribution",
      contributionAccountId: "plaid:2",
      contributionDirection: "debit",
    },
  },
  assumptions: {
    inflation: 0.02,
    cashReturn: 0.02,
    tfsaReturn: 0.05,
    rrspReturn: 0.05,
    nonRegisteredReturn: 0.05,
    debtReturn: 0,
    incomeGrowth: 0.02,
    contributionIndexing: 0.02,
    cppIndexing: 0.02,
    oasIndexing: 0.02,
    effectiveTaxRate: 0.2,
    oasRecoveryThreshold: 90000,
    oasRecoveryRate: 0.15,
    pensionAnnualIncome: 0,
    pensionStartAge: 65,
    pensionIndexing: 0.02,
    rrifConversionAge: 71,
    allocations: {
      cash: { cash: 1, fixedIncome: 0, equity: 0 },
      tfsa: { cash: 0, fixedIncome: 0.2, equity: 0.8 },
      rrsp: { cash: 0, fixedIncome: 0.3, equity: 0.7 },
      non_registered: { cash: 0.05, fixedIncome: 0.25, equity: 0.7 },
      debt: { cash: 0, fixedIncome: 0, equity: 0 },
    },
  },
  futureEvents: [],
};

function category(id: number, name: string, excludeFromTotals = false): Category {
  return {
    id,
    name,
    description: null,
    is_income: false,
    exclude_from_budget: false,
    exclude_from_totals: excludeFromTotals,
    updated_at: "2026-07-01T00:00:00Z",
    created_at: "2025-01-01T00:00:00Z",
    group_id: null,
    is_group: false,
    archived: false,
    archived_at: null,
    order: null,
    collapsed: false,
  };
}

function transaction(
  id: number,
  amount: number,
  categoryId: number,
  account: { manual?: number; plaid?: number } = { manual: 1 },
  extra: Partial<Transaction> = {},
): Transaction {
  return {
    id,
    date: `2026-07-${String(id).padStart(2, "0")}`,
    amount: String(amount),
    currency: "cad",
    to_base: amount,
    recurring_id: null,
    payee: `Payee ${id}`,
    category_id: categoryId,
    plaid_account_id: account.plaid ?? null,
    manual_account_id: account.manual ?? null,
    external_id: null,
    tag_ids: [],
    notes: null,
    status: "reviewed",
    is_pending: false,
    created_at: "2026-07-01T00:00:00Z",
    updated_at: "2026-07-01T00:00:00Z",
    split_parent_id: null,
    is_group_parent: false,
    group_parent_id: null,
    source: "manual",
    ...extra,
  };
}

function lunchMoneyData(): LunchMoneyData {
  const manualAccounts = [
    {
      id: 1,
      name: "Chequing",
      display_name: "Everyday cash",
      to_base: 1234.56,
      status: "active",
      balance_as_of: "2026-07-10T00:00:00Z",
    } as ManualAccount,
    {
      id: 3,
      name: "Excluded",
      display_name: null,
      to_base: 999,
      status: "active",
      balance_as_of: "2026-07-10T00:00:00Z",
    } as ManualAccount,
  ];
  const plaidAccounts = [
    {
      id: 2,
      name: "Investment",
      display_name: "TFSA",
      to_base: 5000.25,
      status: "active",
      balance_last_update: "2026-07-11T00:00:00Z",
    } as PlaidAccount,
  ];
  const categories = [
    category(10, "Needs"),
    category(11, "Wants"),
    category(12, "Pay"),
    category(13, "Transfers"),
    category(14, "Investing"),
    category(15, "Ignored", true),
  ];
  const recurringItems = [
    {
      id: 50,
      description: "Annual essential bill",
      status: "reviewed",
      transaction_criteria: {
        start_date: null,
        end_date: null,
        granularity: "year",
        quantity: 1,
        anchor_date: "2026-01-01",
        payee: "Annual bill",
        amount: "1200",
        to_base: 1200,
        currency: "cad",
        plaid_account_id: null,
        manual_account_id: 1,
      },
      overrides: { category_id: 10 },
      matches: null,
      created_by: 1,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      source: "manual",
    } as RecurringItem,
  ];
  const transactions = [
    transaction(1, 1200, 10),
    transaction(2, -200, 10),
    transaction(3, 600, 11),
    transaction(4, -3000, 12),
    transaction(5, 500, 13),
    transaction(6, 1000, 15),
    transaction(7, 240, 14),
    transaction(8, 999, 10, { manual: 3 }),
    transaction(9, 1200, 10, { manual: 1 }, { is_group_parent: true }),
  ];
  return { manualAccounts, plaidAccounts, categories, recurringItems, transactions };
}

const window = { startDate: "2025-07-14", endDate: "2026-07-14", trailingMonths: 12 };

describe("live baseline derivation", () => {
  it("reconciles signed monthly spending across partial boundaries without changing the trailing divisor", () => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.accountMappings["manual:3"].includeHistoricalSpending = true;
    config.contributionWaterfall!.routes = [];
    data.transactions = [
      transaction(101, 1200, 10, { manual: 3 }, { date: window.startDate }),
      transaction(102, 1200, 13, { manual: 1 }, { date: window.startDate }),
      transaction(103, -50.01, 10, { manual: 3 }, { date: "2025-09-01" }),
      transaction(104, 300.12, 11, { manual: 1 }, { date: window.endDate }),
      transaction(105, 999, 15, { manual: 1 }, { date: window.endDate }),
    ];
    const b = deriveCurrentBaseline(config, data, window, window.endDate);
    const rows = b.cashFlowAudit.spendingHistory!;
    expect(rows).toHaveLength(13);
    expect(rows[0]).toMatchObject({ startDate: window.startDate, endDate: "2025-07-31", essential: 1200, transactionCount: 1 });
    expect(rows[1]).toMatchObject({ essential: 0, discretionary: 0, transactionCount: 0 });
    expect(rows[2].essential).toBe(-50.01);
    expect(rows.at(-1)).toMatchObject({ endDate: window.endDate, discretionary: 300.12 });
    expect(rows.reduce((sum, row) => sum + row.essential, 0)).toBeCloseTo(b.derived.essentialSpending.trailingTotal, 2);
    expect(rows.reduce((sum, row) => sum + row.discretionary, 0)).toBeCloseTo(b.derived.discretionarySpending.trailingTotal, 2);
    expect(b.derived.essentialSpending.monthlyAverage).toBe(95.83);
    const projection = calculateProjection(b.projectionInputs);
    const withoutHistory = structuredClone(b);
    delete withoutHistory.cashFlowAudit.spendingHistory;
    const generatedAt = "2026-07-14T00:00:00.000Z";
    expect(createProjectionSnapshot(projection, b, {}, generatedAt))
      .toEqual(createProjectionSnapshot(projection, withoutHistory, {}, generatedAt));
  });

  it.each(["manual:3", "3"])("supports historical spending with advanced canonical and legacy mapping %s", (key) => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    delete config.accountMappings["manual:3"];
    config.accountMappings[key] = { include: false, type: "exclude", includeHistoricalSpending: true };
    const baseline = deriveCurrentBaseline(config, data, window, window.endDate);
    expect(baseline.derived.essentialSpending.trailingTotal).toBe(1999);
    expect(baseline.projectionInputs.accounts.map(a => a.id)).toEqual(["manual:1", "plaid:2"]);
    expect(baseline.projectionInputs.liabilities).toEqual([]);
    expect(baseline.derived.recurringExpenses.count).toBe(1);
    data.transactions.push(transaction(20, 10, 999, { manual: 3 }));
    expect(() => deriveCurrentBaseline(config, data, window, window.endDate)).toThrow("additional mappings");
  });

  it.each(["real", "nominal"] as const)("shares signed spending audit through Explain and bounded MCP in %s", mode => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.accountMappings["manual:3"].includeHistoricalSpending = true;
    data.transactions.push(transaction(21, -99.01, 10, { manual: 3 }),
      transaction(22, 123.45, 11, { manual: 3 }), transaction(23, -23.44, 11, { manual: 3 }),
      transaction(24, 888, 13, { manual: 3 }), transaction(25, 777, 15, { manual: 3 }));
    const b = deriveCurrentBaseline(config, data, window, window.endDate);
    const result = calculateProjection(b.projectionInputs);
    const page = savedBaselineReconciliation(b, { topic: "spending_history", mode });
    expect(page.amounts).toBe("observed_nominal_CAD");
    expect(page.rows[0]).toMatchObject({ trailingTotal: 1899.99, monthlyAverage: 158.33, transactionCount: 4 });
    expect(page.rows.find(row => row.section === "Observed discretionary spending")).toMatchObject({ trailingTotal: 700.01, monthlyAverage: 58.33, transactionCount: 3 });
    for (const kind of ["essential", "discretionary"] as const) {
      const explanation = buildExplanation(`baseline-${kind}`, { baseline: b, inputs: b.projectionInputs, projection: result, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
      const shared = explanation.dataSections.filter(section => section.title.startsWith(`Observed ${kind}`));
      expect(page.rows.filter(row => row.classification === kind)).toEqual(shared.flatMap(section => section.rows.map(row => ({ section: section.title, ...row }))));
      const rows = shared[1].rows;
      expect(rows.reduce((sum, row) => sum + Number(row.monthlyAverage), 0)).toBeCloseTo(Number(shared[0].rows[0].monthlyAverage), 2);
      expect(rows.some(row => row.accountTreatment === "historical_spending_only")).toBe(true);
    }
    for (const marker of ["Chequing", "Needs", "Wants", "manual:", "categoryId", "payee"]) expect(JSON.stringify(page)).not.toContain(marker);
    expect(savedBaselineReconciliation(b, { topic: "spending_history", mode }).evidenceFingerprint).toBe(page.evidenceFingerprint);
    const changed = structuredClone(b); changed.transactionWindow.startDate = "2025-08-14";
    expect(savedBaselineReconciliation(changed, { topic: "spending_history" }).evidenceFingerprint).not.toBe(page.evidenceFingerprint);
    config.categoryMappings["11"] = "essential";
    const reclassified = deriveCurrentBaseline(config, data, window, window.endDate);
    expect(savedBaselineReconciliation(reclassified, { topic: "spending_history" }).evidenceFingerprint).not.toBe(page.evidenceFingerprint);
  });

  it("uses the same signed-total guard for opted-in historical expenses", () => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.accountMappings["manual:3"].includeHistoricalSpending = true;
    data.transactions = [transaction(1, -100, 10, { manual: 3 })];
    expect(() => deriveCurrentBaseline(config, data, window, window.endDate)).toThrow("additional mappings");
  });

  it.each(["manual", "plaid"] as const)("honours v2 credit/loan signs for %s balances", (source) => {
    for (const sourceType of ["credit", "loan", "other liability"] as const) {
      for (const signed of [-120, 0, 3000]) {
        const config = structuredClone(configFixture);
        const data = lunchMoneyData();
        config.contributionWaterfall!.routes = [];
        const id = `${source}:3`;
        const record = { ...data.manualAccounts[1], type: sourceType, balance: String(signed / 1.5),
          currency: "usd", to_base: signed, limit: 25000, status: "active" as const,
          balance_last_update: "2026-07-10T00:00:00Z" };
        if (source === "manual") data.manualAccounts[1] = record;
        else {
          data.manualAccounts.pop();
          data.plaidAccounts.push(record as unknown as PlaidAccount);
        }
        config.accountMappings[id] = { include: true, type: "debt", liability: {
          mode: "payoff_at_projection_start", historicalPayment: { mode: "already_excluded_or_transfer" },
        } };
        data.transactions = [];
        data.recurringItems = [];
        const baseline = deriveCurrentBaseline(config, data, window, window.endDate);
        const debt = baseline.projectionInputs.liabilities[0];
        expect(debt.openingBalance).toBe(Math.max(0, signed));
        expect(debt.balanceAsOf).toBe("2026-07-10");
        expect(baseline.projectionInputs.accounts.some(a => a.id === id)).toBe(false);
        expect(baseline.provenance[`liabilities.${id}.importedBalance`].value).toEqual({
          signedToBase: signed, balance: String(signed / 1.5), currency: "usd",
          type: sourceType, status: "active",
        });
        expect(baseline.warnings.some(w => w.code === "liability_credit_balance")).toBe(signed < 0);
        const result = calculateProjection(baseline.projectionInputs);
        expect(result.annual[0].nominal.outflows.liabilityCashPayment).toBe(Math.max(0, signed));
        const exported = JSON.stringify(createProjectionSnapshot(result, baseline, {}));
        expect(exported).not.toContain("signedToBase");
        expect(exported).not.toContain("importedBalance");
        expect(exported).not.toContain(id);
        if (signed < 0) expect(exported).toContain("liability_credit_balance");
      }
    }
  });

  it.each(["cash", "depository", "unknown"])("handles negative %s mapped debt without guessing a credit balance", (sourceType) => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    const id = sourceType === "depository" ? "plaid:3" : "manual:3";
    config.accountMappings[id] = { include: true, type: "debt", liability: {
      mode: "payoff_at_projection_start", historicalPayment: { mode: "already_excluded_or_transfer" },
    } };
    if (sourceType === "depository") {
      data.manualAccounts.pop();
      data.plaidAccounts.push({ ...data.plaidAccounts[0], id: 3, type: sourceType, to_base: -120 });
    } else {
      data.manualAccounts[1] = { ...data.manualAccounts[1], type: sourceType as ManualAccount["type"], to_base: -120 };
    }
    data.transactions = []; data.recurringItems = [];
    config.contributionWaterfall!.routes = [];
    if (sourceType === "unknown") {
      expect(() => deriveCurrentBaseline(config, data, window, window.endDate)).toThrow("unsupported source account type");
    } else {
      expect(deriveCurrentBaseline(config, data, window, window.endDate).projectionInputs.liabilities[0].openingBalance).toBe(120);
    }
  });

  it("preserves explicit inventory exclusions, stale state and separate mortgage ownership", () => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.primaryResidence = { currentValue: 10000, asOf: "2026-07-01", annualAppreciation: 0 };
    config.contributionWaterfall = { routes: [], surplusDestinationAccountIds: [] };
    config.accountMappings["manual:3"] = { include: true, type: "debt", roles: ["primary_mortgage"], liability: {
      mode: "amortizing", annualInterestRate: .04, interestRateConvention: "canadian_mortgage",
      regularPayment: { amount: 100, frequency: "monthly" }, scheduleStartDate: "2026-01-01", lumpSumPayments: [],
    } };
    config.accountMappings["plaid:2"] = { include: true, type: "debt", liability: {
      mode: "payoff_at_projection_start",
    } };
    config.categoryMappings["16"] = { classification: "debt_payment", liabilityRole: "primary_mortgage" };
    config.categoryMappings["17"] = { classification: "debt_payment", liabilityId: "plaid:2" };
    data.manualAccounts[1].type = "loan";
    data.plaidAccounts[0] = { ...data.plaidAccounts[0], name: data.manualAccounts[1].name,
      type: "credit", to_base: 3000, status: "relink", balance_last_update: "2025-01-01" };
    data.transactions = [transaction(1, 100, 16), transaction(2, 300, 17), transaction(3, -300, 17, { plaid: 2 })];
    data.recurringItems = [];
    const baseline = deriveCurrentBaseline(config, data, window, window.endDate);
    expect(baseline.projectionInputs.liabilities.map(l => [l.id, l.openingBalance, l.role])).toEqual([
      ["manual:3", 999, "primary_mortgage"], ["plaid:2", 3000, null],
    ]);
    expect(baseline.provenance["liabilities.plaid:2.importedBalance"].value).toMatchObject({ status: "relink" });
    expect(baseline.projectionInputs.liabilities[1].balanceAsOf).toBe("2025-01-01");
    expect(baseline.cashFlowAudit.debtPayments.liabilities.map(l => l.monthlyAverage)).toEqual([8.33, 25]);
    config.accountMappings["plaid:2"] = { include: false, type: "exclude" };
    config.categoryMappings["17"] = "exclude";
    const excluded = deriveCurrentBaseline(config, data, window, window.endDate);
    expect(excluded.projectionInputs.liabilities.map(l => l.id)).toEqual(["manual:3"]);
    expect(excluded.provenance["liabilities.plaid:2.importedBalance"]).toBeUndefined();
  });

  it("projects a paid-off primary mortgage with no payments and full home equity", () => {
    const config = structuredClone(configFixture);
    const data = lunchMoneyData();
    config.primaryResidence = { currentValue: 10000, asOf: "2026-07-01", annualAppreciation: 0 };
    config.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
      roles: ["primary_mortgage"],
      liability: {
        mode: "amortizing",
        annualInterestRate: 0.04,
        interestRateConvention: "canadian_mortgage",
        regularPayment: { amount: 300, frequency: "monthly" },
        scheduleStartDate: "2026-01-01",
        lumpSumPayments: [],
        historicalPayment: { mode: "already_excluded_or_transfer" },
      },
    };
    data.manualAccounts[1] = { ...data.manualAccounts[1], type: "loan", balance: "0", to_base: 0 };

    const baseline = deriveCurrentBaseline(config, data, window, window.endDate);

    expect(baseline.projectionInputs.liabilities[0]).toMatchObject({
      role: "primary_mortgage",
      openingBalance: 0,
      treatment: { mode: "zero_balance" },
    });
    const result = calculateProjection(baseline.projectionInputs);
    expect(result.annual[0].nominal.outflows.liabilityCashPayment).toBe(0);
    expect(result.annual[0].nominal.balances.homeEquity).toBe(10000);
  });

  it("resolves an undrawn configured facility to zero without silently dropping prepayments", () => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.accountMappings["manual:3"] = { include: true, type: "debt", liability: {
      mode: "amortizing", annualInterestRate: .12, interestRateConvention: "effective_annual",
      regularPayment: { amount: 300, frequency: "monthly" }, scheduleStartDate: "2026-01-01", lumpSumPayments: [],
      historicalPayment: { mode: "already_excluded_or_transfer" },
    } };
    data.manualAccounts[1] = { ...data.manualAccounts[1], type: "credit", to_base: 0 };
    const baseline = deriveCurrentBaseline(config, data, window, window.endDate);
    expect(baseline.projectionInputs.liabilities[0].treatment).toEqual({ mode: "zero_balance" });
    const treatment = config.accountMappings["manual:3"].liability!;
    if (treatment.mode !== "amortizing") throw new Error("fixture");
    treatment.lumpSumPayments = [{ date: "2026-08-01", amount: 100 }];
    expect(() => deriveCurrentBaseline(config, data, window, window.endDate)).toThrow("cannot consume configured lump-sum payments");
  });

  it("reconciles a carried revolving balance, purchases, mirrored payments and separately posted interest", () => {
    const config = structuredClone(configFixture), data = lunchMoneyData();
    config.projectionEndAge = 42; config.retirementAge = 41;
    config.assumptions.inflation = 0; config.assumptions.cashReturn = 0;
    config.contributionWaterfall = { routes: [], surplusDestinationAccountIds: [] };
    delete config.registeredAccountRoom;
    config.accountMappings["plaid:2"] = { include: false, type: "exclude" };
    config.accountMappings["manual:3"] = { include: true, type: "debt", liability: {
      mode: "amortizing", annualInterestRate: 1.01 ** 12 - 1,
      interestRateConvention: "effective_annual", regularPayment: { amount: 300, frequency: "monthly" },
      scheduleStartDate: "2026-01-01", lumpSumPayments: [],
    } };
    config.categoryMappings["16"] = { classification: "debt_payment", liabilityId: "manual:3" };
    // This category is exclusively interest already represented by the explicit schedule.
    // It must not also become a recurring lifestyle cost.
    config.categoryMappings["17"] = "exclude";
    data.categories.push(category(16, "Synthetic repayment"), category(17, "Synthetic scheduled interest"));
    data.manualAccounts[0].to_base = 10000;
    data.manualAccounts[1] = { ...data.manualAccounts[1], type: "credit", to_base: 3000,
      balance: "3000", currency: "cad", balance_as_of: "2026-01-01" };
    const posted = { date: "2026-01-01" };
    data.transactions = [
      transaction(1, 100, 10, { manual: 3 }, posted),
      transaction(2, 300, 16, { manual: 1 }, posted),
      transaction(3, -300, 16, { manual: 3 }, posted),
      transaction(4, 30, 17, { manual: 3 }, posted),
      transaction(5, 500, 13, { manual: 1 }, posted),
      transaction(6, -500, 13, { manual: 3 }, posted),
      transaction(7, 800, 10, { plaid: 2 }, posted),
      transaction(8, 800, 10, { manual: 3 }, { ...posted, is_pending: true }),
    ];
    data.transactions.push(structuredClone(data.transactions[1]));
    const recurring = data.recurringItems[0];
    data.recurringItems = [16, 17].map((categoryId, i) => ({ ...structuredClone(recurring), id: 60 + i,
      overrides: { category_id: categoryId }, transaction_criteria: { ...recurring.transaction_criteria,
        granularity: "month", amount: String(i ? 30 : 300), to_base: i ? 30 : 300 } }));
    const auditWindow = { startDate: "2025-12-01", endDate: "2026-01-01", trailingMonths: 1 };
    const baseline = deriveCurrentBaseline(config, data, auditWindow, auditWindow.endDate);
    expect(baseline.derived.essentialSpending.monthlyAverage).toBe(100);
    expect(baseline.derived.recurringExpenses.monthlyTotal).toBe(0);
    expect(baseline.derived.debtPayments).toMatchObject({ monthlyAverage: 300, transactionCount: 1 });
    expect(baseline.cashFlowAudit.debtPayments.breakdown).toEqual([expect.objectContaining({ accountId: "manual:1", trailingTotal: 300 })]);
    expect(baseline.cashFlowAudit.debtPayments.liabilities).toEqual([expect.objectContaining({ liabilityId: "manual:3", monthlyAverage: 300 })]);
    let debt = 3000, cash = 10000, monthCount = 0;
    const result = calculateProjection(baseline.projectionInputs, { onMonth: ({ flow }) => {
      const row = flow.liabilitySchedules["manual:3"];
      const interest = debt * .01, payment = Math.min(300, debt + interest);
      debt += interest - payment; cash -= payment + 100;
      expect(row.interest).toBeCloseTo(interest, 2);
      expect(row.principal).toBeCloseTo(payment - interest, 2);
      expect(row.closingBalance).toBeCloseTo(debt, 2);
      expect(flow.balances.financialAssets).toBeCloseTo(cash, 2);
      expect(flow.balances.totalNetWorth).toBeCloseTo(cash - debt, 2);
      if (monthCount++ === 0) {
        expect(row.interest).toBeCloseTo(30, 2);
        expect(row.principal).toBeCloseTo(270, 2);
        expect(row.closingBalance).toBeCloseTo(2730, 2);
        expect(flow.balances.financialAssets).toBeCloseTo(9600, 2);
        expect(flow.balances.totalNetWorth).toBeCloseTo(6870, 2);
      }
    } });
    const year = result.annual[0].nominal;
    // Independent Decimal reference, no intermediate rounding: payoff in month 11.
    expect(year.liabilitySchedules["manual:3"].interest).toBeCloseTo(176.954640036453, 2);
    expect(year.outflows.liabilityCashPayment).toBeCloseTo(3176.954640036453, 2);
    expect(year.outflows.essential).toBe(1200);
    expect(year.balances.totalNetWorth).toBeCloseTo(5623.045359963547, 2);
    expect(year.balances.financialAssets).toBeCloseTo(5623.045359963547, 2);
  });

  it("resolves complete per-account simplified non-registered ACB evidence", () => {
    const config = structuredClone(configFixture);
    config.accountMappings["manual:3"] = {
      include: true,
      type: "non_registered",
      withdrawalPriority: 3,
    };
    config.employmentIncomePhases = [
      {
        id: "synthetic-employment",
        label: "Synthetic employment",
        startAge: 40,
        endAge: 65,
        annualNetCashToday: "live_baseline",
        annualTaxableEmploymentIncomeToday: 100_000,
        annualGrowth: 0.02,
      },
    ];
    config.tax = {
      mode: "canadian_annual",
      source: "explicit_configuration",
      province: "ON",
      referenceYear: 2026,
      futureIndexingRate: 0.02,
      pensionIncomeCreditEligible: false,
      openingTaxYearBeforeProjectionMonth: {
        calendarYear: 2026,
        throughMonth: 6,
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
      },
    };
    config.rrifMinimumWithdrawals = {
      mode: "statutory",
      source: "explicit_configuration",
      ageBasis: "owner_age",
      settlementTiming: "december_true_up",
    };
    config.nonRegisteredTaxation = {
      mode: "simplified_canadian",
      source: "explicit_configuration",
      accounts: [
        {
          accountId: "manual:3",
          openingAdjustedCostBase: {
            amount: 1_200,
            effectiveDate: "2026-07-08",
            sourceDescription: "Synthetic opening tax book value",
          },
          annualDistributionYields: {
            interest: 0.01,
            eligibleCanadianDividends: 0.02,
            foreignIncome: 0.01,
            capitalGains: 0,
          },
        },
      ],
    };

    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.projectionInputs.nonRegisteredTaxation).toMatchObject({
      mode: "simplified_canadian",
      accounts: [
        {
          accountId: "manual:3",
          openingAdjustedCostBase: {
            amount: 1_200,
            effectiveDate: "2026-07-08",
            source: "explicit_configuration",
          },
        },
      ],
    });
    expect(baseline.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "non_registered_tax_simplified_active",
        "non_registered_foreign_tax_credit_not_modelled",
        "supported_tax_model_complete",
      ]),
    );
    expect(
      baseline.provenance[
        "nonRegisteredTaxation.accounts.manual:3.openingAdjustedCostBase"
      ],
    ).toMatchObject({
      value: 1_200,
      sourceType: "local_configuration",
      effectiveDate: "2026-07-08",
    });

    const missing = structuredClone(config);
    if (missing.nonRegisteredTaxation.mode !== "simplified_canadian") {
      throw new Error("expected simplified mode");
    }
    delete missing.nonRegisteredTaxation.accounts[0]!
      .openingAdjustedCostBase;
    expect(() =>
      deriveCurrentBaseline(
        missing,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow(/requires an explicit opening adjusted cost base/i);

    const zeroAcb = structuredClone(config);
    if (zeroAcb.nonRegisteredTaxation.mode !== "simplified_canadian") {
      throw new Error("expected simplified mode");
    }
    zeroAcb.nonRegisteredTaxation.accounts[0]!.openingAdjustedCostBase!.amount =
      0;
    expect(
      deriveCurrentBaseline(
        zeroAcb,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ).warnings.map((warning) => warning.code),
    ).toContain("non_registered_zero_acb");
  });

  it("resolves Canadian annual tax context, provenance, and review warnings", () => {
    const config = structuredClone(configFixture);
    config.employmentIncomePhases = [
      {
        id: "synthetic-employment",
        label: "Synthetic employment",
        startAge: 40,
        endAge: 65,
        annualNetCashToday: "live_baseline",
        annualTaxableEmploymentIncomeToday: 100_000,
        annualGrowth: 0.02,
      },
    ];
    config.tax = {
      mode: "canadian_annual",
      source: "explicit_configuration",
      province: "ON",
      referenceYear: 2026,
      futureIndexingRate: 0.02,
      pensionIncomeCreditEligible: false,
      openingTaxYearBeforeProjectionMonth: {
        calendarYear: 2026,
        throughMonth: 6,
        income: {
          employment: 50_000,
          cpp: 0,
          oas: 0,
          pension: 0,
          rrspWithdrawals: 0,
          rrifWithdrawals: 0,
          otherTaxableIncome: 0,
        },
      },
    };

    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.projectionInputs.tax).toMatchObject({
      mode: "canadian_annual",
      province: "ON",
      referenceYear: 2026,
      openingTaxYearBeforeProjectionMonth: {
        calendarYear: 2026,
        throughMonth: 6,
        source: "explicit_configuration",
      },
    });
    expect(baseline.provenance["tax.referenceYear"]).toMatchObject({
      value: 2026,
      sourceType: "canadian_reference",
      effectiveDate: "2026-01-01",
    });
    expect(baseline.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "canadian_tax_provisional",
        "opening_tax_year_context_active",
        "inactive_flat_tax_fields",
        "oas_recovery_threshold_estimate",
        "rrif_minimums_not_modelled",
        "non_registered_tax_not_modelled",
      ]),
    );

    delete config.tax.openingTaxYearBeforeProjectionMonth;
    expect(() =>
      deriveCurrentBaseline(
        config,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow(/requires openingTaxYearBeforeProjectionMonth/i);

    const januaryData = lunchMoneyData();
    januaryData.transactions = januaryData.transactions.map((item) => ({
      ...item,
      date: item.date.replace("2026-07-", "2026-01-"),
    }));
    const january = deriveCurrentBaseline(
      config,
      januaryData,
      {
        startDate: "2025-01-14",
        endDate: "2026-01-14",
        trailingMonths: 12,
      },
      "2026-01-14T12:00:00.000Z",
    );
    expect(january.projectionInputs.tax).toMatchObject({
      mode: "canadian_annual",
      openingTaxYearBeforeProjectionMonth: {
        calendarYear: 2026,
        throughMonth: 0,
        source: "january_zero",
      },
    });
  });

  it("uses exact mapped balances and derives cash flow from posted transactions", () => {
    const baseline = deriveCurrentBaseline(
      configFixture,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.derived.accountBalances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "manual:1", balance: 1234.56 }),
        expect.objectContaining({ id: "plaid:2", balance: 5000.25 }),
      ]),
    );
    expect(baseline.derived.essentialSpending).toMatchObject({
      trailingTotal: 1000,
      monthlyAverage: 83.33,
      transactionCount: 2,
    });
    expect(baseline.derived.discretionarySpending.trailingTotal).toBe(600);
    expect(baseline.derived.monthlyIncome.trailingTotal).toBe(3000);
    expect(baseline.derived.monthlyIncome.basis).toBe("net_deposited_cash");
    expect(baseline.derived.investmentContributions.monthlyAverage).toBe(20);
    expect(baseline.derived.investmentContributions.accounts[0]?.funding).toBe("cash");
    expect(baseline.derived.recurringExpenses.monthlyTotal).toBe(100);
    expect(baseline.dataThrough).toBe("2026-07-08");
    expect(baseline.projectionInputs.startDate).toBe("2026-07-08");
    expect(
      baseline.projectionInputs.person.employmentIncomePhases[0]!.annualNetCashToday,
    ).toBe(3000);
    expect(baseline.projectionInputs.person.employmentIncomePhases).toEqual([
      expect.objectContaining({
        id: "legacy-current-income",
        startAge: 40,
        endAge: 65,
        annualGrowth: 0.02,
      }),
    ]);
    expect(baseline.projectionInputs.spendingPhases).toEqual([
      {
        id: "compatibility-full-projection",
        label: "Historical full-projection spending",
        startAge: 40,
        endAge: 95,
        essentialMultiplier: 1,
        discretionaryMultiplier: 1,
        source: "compatibility_default",
      },
    ]);
    expect(baseline.projectionInputs.retirementRequirement).toEqual({
      minimumEndingFinancialAssetsToday: 0,
      baselineSource: "explicit_configuration",
      activeValueSource: "explicit_configuration",
    });
    expect(baseline.projectionInputs.rrifMinimumWithdrawals).toEqual({
      mode: "not_modelled_compatibility",
      source: "compatibility_default",
    });
    expect(
      baseline.provenance["rrifMinimumWithdrawals.mode"],
    ).toMatchObject({
      value: "not_modelled_compatibility",
      sourceType: "local_configuration",
    });
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({ code: "rrif_minimums_not_modelled" }),
    );
    expect(
      baseline.provenance[
        "retirementRequirement.minimumEndingFinancialAssetsToday"
      ],
    ).toMatchObject({
      value: 0,
      sourceDescription: expect.stringContaining("Explicit configured"),
    });
    expect(
      baseline.provenance[
        "spendingPhases.compatibility-full-projection.source"
      ],
    ).toMatchObject({
      value: "compatibility_default",
      sourceType: "local_configuration",
      sourceDescription: expect.stringContaining("Backward-compatible"),
    });
    expect(baseline.projectionInputs.accounts[1]!.contributionPhases).toEqual([
      expect.objectContaining({
        id: "legacy-current-contribution",
        monthlyAmountToday: 20,
        funding: "cash",
        indexingRate: 0.02,
      }),
    ]);
    expect(baseline.recordsAnalyzed.transactions).toBe(8);
    expect(baseline.schemaVersion).toBe("5.0");
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({ code: "long_live_baseline_income" }),
    );
  });

  it("carries visible terminal-balance compatibility provenance into resolved inputs", () => {
    const config = structuredClone(configFixture);
    config.retirementRequirement = {
      minimumEndingFinancialAssetsToday: 0,
      source: "compatibility_default",
    };

    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(
      baseline.projectionInputs.retirementRequirement.baselineSource,
    ).toBe(
      "compatibility_default",
    );
    expect(
      baseline.projectionInputs.retirementRequirement.activeValueSource,
    ).toBe(
      "compatibility_default",
    );
    expect(
      baseline.provenance[
        "retirementRequirement.minimumEndingFinancialAssetsToday"
      ]?.sourceDescription,
    ).toContain("Backward-compatible");
    expect(
      calculateProjection(baseline.projectionInputs).observations,
    ).toContainEqual(
      expect.objectContaining({
        code: "retirement_requirement_compatibility_default",
        message: expect.stringContaining("backward-compatible"),
      }),
    );
  });

  it("resolves explicit statutory RRIF provenance and removes the compatibility warning", () => {
    const config = structuredClone(configFixture);
    config.rrifMinimumWithdrawals = {
      mode: "statutory",
      source: "explicit_configuration",
      ageBasis: "owner_age",
      settlementTiming: "december_true_up",
    };
    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.projectionInputs.rrifMinimumWithdrawals).toEqual({
      ...config.rrifMinimumWithdrawals,
      supportedRrifClass: "all_other_rrifs",
    });
    expect(
      baseline.provenance["rrifMinimumWithdrawals.mode"],
    ).toMatchObject({
      value: "statutory",
      sourceType: "local_configuration",
    });
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({ code: "rrif_statutory_minimums_active" }),
    );
    expect(baseline.warnings).not.toContainEqual(
      expect.objectContaining({ code: "rrif_minimums_not_modelled" }),
    );
  });

  it("keeps live spending evidence separate from configured lifestyle multipliers", () => {
    const config = structuredClone(configFixture);
    config.spendingPhases = [
      {
        id: "synthetic-current-lifestyle",
        label: "Synthetic current lifestyle",
        startAge: 40,
        endAge: 65,
        essentialMultiplier: 1,
        discretionaryMultiplier: 1,
      },
      {
        id: "synthetic-retirement-lifestyle",
        label: "Synthetic retirement lifestyle",
        startAge: 65,
        endAge: 95,
        essentialMultiplier: 1,
        discretionaryMultiplier: 0.6,
      },
    ];
    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.spendingPhases[1]).toMatchObject({
      discretionaryMultiplier: 0.6,
      source: "explicit_configuration",
    });
    expect(
      baseline.provenance[
        "spendingPhases.synthetic-retirement-lifestyle.discretionaryMultiplier"
      ],
    ).toMatchObject({
      value: 0.6,
      sourceType: "local_configuration",
    });
    expect(
      baseline.provenance.monthlyDiscretionarySpendingToday,
    ).toMatchObject({
      sourceType: "lunchmoney_derived",
    });
  });

  it("emits deterministic UI-safe Lunch Money account and category mapping references", () => {
    const config = structuredClone(configFixture);
    config.accountMappings.cash = { include: false, type: "exclude" };
    const data = lunchMoneyData();
    data.manualAccounts[0] = {
      ...data.manualAccounts[0]!,
      name: "Synthetic manual fallback",
      display_name: "Synthetic manual display",
      institution_name: "Synthetic manual institution",
    } as ManualAccount;
    data.manualAccounts[1] = {
      ...data.manualAccounts[1]!,
      institution_name: data.manualAccounts[1]!.name,
    } as ManualAccount;
    data.plaidAccounts[0] = {
      ...data.plaidAccounts[0]!,
      name: "Synthetic Plaid fallback",
      display_name: null,
      institution_name: "Synthetic Plaid institution",
    } as PlaidAccount;
    const child = {
      ...category(21, "Synthetic child category", true),
      description: "Synthetic child description",
      group_id: 20,
    } as ChildCategory;
    data.categories.push({
      ...category(20, "Synthetic parent category", true),
      description: "Synthetic parent description",
      is_group: true,
      children: [child],
    });
    data.transactions.push(transaction(10, 0, 13, {}));

    const baseline = deriveCurrentBaseline(
      config,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.schemaVersion).toBe("5.0");
    expect(baseline.lunchMoneyMappings.accounts).toEqual([
      {
        mappingId: "manual:1",
        lunchMoneyId: 1,
        source: "manual",
        label: "Synthetic manual display",
        description: "Synthetic manual institution",
      },
      {
        mappingId: "manual:3",
        lunchMoneyId: 3,
        source: "manual",
        label: "Excluded",
        description: null,
      },
      {
        mappingId: "plaid:2",
        lunchMoneyId: 2,
        source: "plaid",
        label: "Synthetic Plaid fallback",
        description: "Synthetic Plaid institution",
      },
      {
        mappingId: "cash",
        lunchMoneyId: null,
        source: "cash",
        label: "Cash transactions",
        description: null,
      },
    ]);
    expect(baseline.lunchMoneyMappings.categories).toEqual(
      expect.arrayContaining([
        {
          mappingId: "20",
          lunchMoneyId: 20,
          name: "Synthetic parent category",
          description: "Synthetic parent description",
        },
        {
          mappingId: "21",
          lunchMoneyId: 21,
          name: "Synthetic child category",
          description: "Synthetic child description",
        },
      ]),
    );
    expect(
      baseline.lunchMoneyMappings.categories.map(({ lunchMoneyId }) => lunchMoneyId),
    ).toEqual([10, 11, 12, 13, 14, 15, 20, 21]);
  });

  it("resolves registered room, waterfall routes, and material provenance", () => {
    const baseline = deriveCurrentBaseline(
      configFixture,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.schemaVersion).toBe("5.0");
    expect(
      baseline.projectionInputs.registeredAccountRoom?.tfsa
        .startingAvailableRoom.amount,
    ).toBe(10000);
    expect(baseline.projectionInputs.contributionWaterfall).toMatchObject({
      mode: "canonical",
      routes: [
        {
          sourceAccountId: "plaid:2",
          destinationAccountIds: ["plaid:2"],
        },
      ],
    });
    expect(
      baseline.provenance[
        "registeredAccountRoom.tfsa.startingAvailableRoom.amount"
      ],
    ).toMatchObject({
      sourceType: "local_configuration",
      value: 10000,
    });
    expect(
      baseline.provenance[
        "registeredAccountRoom.rrsp.newRoom.earnedIncomeRate"
      ],
    ).toMatchObject({
      sourceType: "canadian_reference",
      value: 0.18,
    });
    expect(
      baseline.provenance[
        "contributionWaterfall.routes.0.destinationAccountIds"
      ]?.value,
    ).toEqual(["plaid:2"]);
  });

  it("separates liabilities from financial accounts and replaces mapped historical debt payments once", () => {
    const config = structuredClone(configFixture);
    config.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
      roles: ["primary_mortgage"],
      liability: {
        mode: "amortizing",
        annualInterestRate: 0.04,
        interestRateConvention: "canadian_mortgage",
        regularPayment: { amount: 100, frequency: "monthly" },
        scheduleStartDate: "2026-01-01",
        lumpSumPayments: [],
      },
    };
    config.primaryResidence = {
      currentValue: 500000,
      asOf: "2026-07-01",
      annualAppreciation: 0.02,
    };
    config.categoryMappings["16"] = {
      classification: "debt_payment",
      liabilityId: "manual:3",
    };
    const data = lunchMoneyData();
    data.categories.push(category(16, "Synthetic debt payment"));
    const debtTransaction = data.transactions.find(
      (item) => item.id === 8,
    )!;
    debtTransaction.category_id = 16;
    data.transactions.push(
      transaction(10, -999, 16, { manual: 3 }),
    );

    const baseline = deriveCurrentBaseline(
      config,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(
      baseline.projectionInputs.accounts.some(
        (account) => account.id === "manual:3",
      ),
    ).toBe(false);
    expect(baseline.projectionInputs.liabilities).toEqual([
      expect.objectContaining({
        id: "manual:3",
        openingBalance: 999,
        role: "primary_mortgage",
        historicalPaymentHandling: "category_mapped",
        treatment: expect.objectContaining({
          mode: "amortizing",
          interestRateConvention: "canadian_mortgage",
        }),
      }),
    ]);
    expect(baseline.projectionInputs.nonFinancialAssets).toEqual([
      expect.objectContaining({
        type: "primary_residence",
        openingValue: 500000,
        availableForWithdrawals: false,
      }),
    ]);
    expect(baseline.derived.essentialSpending.trailingTotal).toBe(1000);
    expect(baseline.derived.debtPayments).toMatchObject({
      trailingTotal: 999,
      transactionCount: 1,
    });
    expect(
      baseline.cashFlowAudit.debtPayments.liabilities[0],
    ).toMatchObject({
      liabilityId: "manual:3",
      liabilityRole: "primary_mortgage",
      scheduleReplaced: true,
    });
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({ code: "liability_payment_mismatch" }),
    );
    expect(
      baseline.provenance["liabilities.manual:3.openingBalance"],
    ).toMatchObject({
      value: 999,
      sourceType: "lunchmoney_derived",
    });
    expect(
      baseline.provenance[
        "liabilities.manual:3.treatment.interestRateConvention"
      ],
    ).toMatchObject({
      value: "canadian_mortgage",
      sourceType: "local_configuration",
    });
    expect(
      baseline.provenance[
        "nonFinancialAssets.primaryResidence.annualAppreciation"
      ],
    ).toMatchObject({
      value: 0.02,
      sourceType: "local_configuration",
    });
  });

  it.each([false, true])("imports the residence and replaces exact-source payments once (renewed=%s)", (renewed) => {
    const config = structuredClone(configFixture);
    config.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
      roles: ["primary_mortgage"],
      liability: {
        mode: "amortizing",
        annualInterestRate: 0.04,
        interestRateConvention: "canadian_mortgage",
        regularPayment: { amount: 1000, frequency: "monthly" },
        scheduleStartDate: "2026-01-01",
        lumpSumPayments: [],
        historicalPayment: {
          mode: "payee_and_source_account",
          sourceAccountId: "manual:1",
          payee: "Synthetic Mortgage Payment",
        },
      },
    };
    config.accountMappings["manual:4"] = {
      include: true,
      type: "real_estate",
      roles: ["primary_residence"],
      annualAppreciation: 0.02,
    };
    const data = lunchMoneyData();
    data.manualAccounts.push({
      id: 4,
      name: "Synthetic residence",
      display_name: "Synthetic primary residence",
      to_base: 500000,
      status: "active",
      balance_as_of: "2026-07-09T00:00:00Z",
    } as ManualAccount);
    data.transactions = data.transactions.filter(
      (item) => item.id !== 8,
    );
    data.transactions.push(
      transaction(20, 900, 10, { manual: 1 }, {
        date: "2026-05-28",
        payee: "synthetic mortgage payment",
      }),
      transaction(21, 1100, 10, { manual: 1 }, {
        date: "2026-06-30",
        payee: "  Synthetic   Mortgage Payment  ",
      }),
      transaction(22, 250, 10, { manual: 1 }, {
        payee: "Synthetic home repair",
      }),
      transaction(23, 75, 10, { plaid: 2 }, {
        payee: "Synthetic Mortgage Payment",
      }),
      transaction(24, 50, 10, { manual: 1 }, {
        payee: "Mortgage Payment",
      }),
      transaction(25, -1100, 13, { manual: 1 }, {
        payee: "Synthetic Mortgage Payment",
      }),
    );
    data.recurringItems.push({
      ...data.recurringItems[0]!,
      id: 51,
      description: "Synthetic mortgage recurring item",
      transaction_criteria: {
        ...data.recurringItems[0]!.transaction_criteria,
        payee: "SYNTHETIC MORTGAGE PAYMENT",
        to_base: 1000,
      },
      overrides: { category_id: 10 },
    } as RecurringItem);

    if (renewed) {
      const existing = config.accountMappings["manual:3"].liability!;
      const dated = renewalTreatment();
      dated.termEndDate = "2026-07-01";
      dated.renewalTerms = [{ effectiveDate: "2026-07-01", kind: "assumed", annualInterestRate: .051,
        interestRateConvention: "canadian_mortgage", regularPayment: { amount: 200, frequency: "monthly", monthlyEquivalent: 200 } }];
      config.accountMappings["manual:3"].liability = { ...dated, historicalPayment: existing.historicalPayment };
    }
    const baseline = deriveCurrentBaseline(
      config,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.schemaVersion).toBe("5.0");
    expect(baseline.projectionInputs.nonFinancialAssets).toEqual([
      expect.objectContaining({
        id: "manual:4",
        origin: "lunchmoney",
        openingValue: 500000,
        valueAsOf: "2026-07-09",
        annualAppreciation: 0.02,
        availableForWithdrawals: false,
      }),
    ]);
    expect(
      baseline.projectionInputs.accounts.some(
        (account) => account.id === "manual:4",
      ),
    ).toBe(false);
    expect(baseline.derived.nonFinancialAssetBalances).toEqual([
      expect.objectContaining({
        id: "manual:4",
        plannerType: "real_estate",
        value: 500000,
      }),
    ]);
    expect(baseline.projectionInputs.liabilities[0]).toMatchObject({
      id: "manual:3",
      historicalPaymentHandling: "payee_and_source_account",
      historicalMonthlyAverage: 166.67,
    });
    expect(baseline.derived.debtPayments).toMatchObject({
      trailingTotal: 2000,
      transactionCount: 2,
    });
    expect(baseline.derived.essentialSpending).toMatchObject({
      // Existing broad-category spending is 1,000. The exact-source/payee
      // mortgage records are removed, while unrelated same-category records
      // remain 250 + 75 + 50.
      trailingTotal: 1375,
      transactionCount: 5,
    });
    expect(baseline.derived.recurringExpenses.count).toBe(1);
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({
        code: "liability_payment_mismatch",
      }),
    );
    expect(
      baseline.provenance[
        "nonFinancialAssets.manual:4.openingValue"
      ],
    ).toMatchObject({
      sourceType: "lunchmoney_derived",
      value: 500000,
    });

    const projection = calculateProjection(
      baseline.projectionInputs,
    );
    expect(
      projection.annual[0]!.nominal.liabilitySchedules["manual:3"]!
        .regularPayment,
    ).toBeGreaterThan(0);
    if (renewed) {
      const schedule = projection.annual[0].nominal.liabilitySchedules["manual:3"]!;
      expect(baseline.projectionInputs.liabilities[0].openingBalance).toBe(999);
      // Independent five-payment calculation; historical 2,000 is audit only.
      let debt = 999, cashPaid = 0;
      const monthlyRate = (1 + .051 / 2) ** (1 / 6) - 1;
      while (debt > .005) { const payment = Math.min(200, debt * (1 + monthlyRate)); cashPaid += payment; debt = debt * (1 + monthlyRate) - payment; }
      expect(schedule.closingBalance).toBe(0);
      expect(schedule.regularPayment).toBeCloseTo(cashPaid, 2);
      expect(projection.annual[0].nominal.outflows.liabilityCashPayment).toBeCloseTo(cashPaid, 2);
      expect(baseline.provenance["liabilities.manual:3.treatment.renewalTerms"]).toMatchObject({ sourceType: "local_configuration" });
    }
    for (const mode of ["nominal", "real"] as const) {
      expect(
        buildBalanceSheetReconciliation(projection, mode).matched,
      ).toBe(true);
    }
  });

  it("rejects ambiguous mortgage-history handling and unresolved matcher sources", () => {
    const configured = structuredClone(configFixture);
    configured.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
      roles: ["primary_mortgage"],
      liability: {
        mode: "amortizing",
        annualInterestRate: 0.04,
        interestRateConvention: "canadian_mortgage",
        regularPayment: { amount: 100, frequency: "monthly" },
        scheduleStartDate: "2026-01-01",
        lumpSumPayments: [],
        historicalPayment: {
          mode: "payee_and_source_account",
          sourceAccountId: "manual:1",
          payee: "Synthetic mortgage payment",
        },
      },
    };
    configured.primaryResidence = {
      currentValue: 500000,
      asOf: "2026-07-01",
      annualAppreciation: 0,
    };
    configured.categoryMappings["16"] = {
      classification: "debt_payment",
      liabilityId: "manual:3",
    };
    const data = lunchMoneyData();
    data.categories.push(category(16, "Synthetic debt"));
    expect(() =>
      deriveCurrentBaseline(
        configured,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("exactly one historical-payment handling source");

    delete configured.categoryMappings["16"];
    const liability =
      configured.accountMappings["manual:3"]!.liability;
    if (!liability || liability.mode !== "amortizing") {
      throw new Error("Synthetic liability must amortize");
    }
    liability.historicalPayment = {
      mode: "payee_and_source_account",
      sourceAccountId: "manual:synthetic-missing",
      payee: "Synthetic mortgage payment",
    };
    expect(() =>
      deriveCurrentBaseline(
        configured,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("must resolve to exactly one included financial account");

    liability.historicalPayment = {
      mode: "payee_and_source_account",
      sourceAccountId: "1",
      payee: "Synthetic mortgage payment",
    };
    configured.accountMappings["plaid:1"] = {
      include: true,
      type: "cash",
      withdrawalPriority: 9,
    };
    data.plaidAccounts.push({
      id: 1,
      name: "Synthetic second source",
      display_name: null,
      to_base: 100,
      status: "active",
      balance_last_update: "2026-07-11T00:00:00Z",
    } as PlaidAccount);
    expect(() =>
      deriveCurrentBaseline(
        configured,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("must resolve to exactly one included financial account");
  });

  it("rejects a negative imported real-estate balance", () => {
    const config = structuredClone(configFixture);
    config.accountMappings["manual:3"] = {
      include: true,
      type: "real_estate",
      roles: ["primary_residence"],
      annualAppreciation: 0,
    };
    const data = lunchMoneyData();
    data.manualAccounts.find((account) => account.id === 3)!.to_base =
      -1;

    expect(() =>
      deriveCurrentBaseline(
        config,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("must have a non-negative imported balance");
  });

  it.each([
    ["monthly", 12],
    ["semimonthly", 24],
    ["biweekly", 26],
    ["weekly", 52],
  ] as const)(
    "converts a %s liability payment to the resolved monthly equivalent",
    (frequency, paymentsPerYear) => {
      const config = structuredClone(configFixture);
      config.accountMappings["manual:3"] = {
        include: true,
        type: "debt",
        liability: {
          mode: "amortizing",
          annualInterestRate: 0,
          interestRateConvention: "effective_annual",
          regularPayment: { amount: 100, frequency },
          scheduleStartDate: "2026-01-01",
          lumpSumPayments: [],
          historicalPaymentHandling: "already_excluded_or_transfer",
        },
      };

      const baseline = deriveCurrentBaseline(
        config,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      );
      const treatment =
        baseline.projectionInputs.liabilities[0]!.treatment;
      if (treatment.mode !== "amortizing") {
        throw new Error("Synthetic liability must amortize");
      }

      expect(treatment.regularPayment.amount).toBe(100);
      expect(treatment.regularPayment.frequency).toBe(frequency);
      expect(treatment.regularPayment.monthlyEquivalent).toBeCloseTo(
        (100 * paymentsPerYear) / 12,
        8,
      );
    },
  );

  it("uses the selected convention when validating first-month liability interest", () => {
    const data = lunchMoneyData();
    data.manualAccounts.find((account) => account.id === 3)!.to_base =
      100000;
    const effective = structuredClone(configFixture);
    effective.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
      liability: {
        mode: "amortizing",
        annualInterestRate: 0.12,
        interestRateConvention: "effective_annual",
        regularPayment: { amount: 960, frequency: "monthly" },
        scheduleStartDate: "2026-01-01",
        lumpSumPayments: [],
        historicalPaymentHandling: "already_excluded_or_transfer",
      },
    };
    const effectiveBaseline = deriveCurrentBaseline(
      effective,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(
      effectiveBaseline.projectionInputs.liabilities[0]!.treatment,
    ).toMatchObject({
      mode: "amortizing",
      interestRateConvention: "effective_annual",
    });

    const canadian = structuredClone(effective);
    const treatment =
      canadian.accountMappings["manual:3"]!.liability;
    if (!treatment || treatment.mode !== "amortizing") {
      throw new Error("Synthetic liability must amortize");
    }
    treatment.interestRateConvention = "canadian_mortgage";
    expect(() =>
      deriveCurrentBaseline(
        canadian,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("cannot cover the first projected month's interest");
  });

  it("blocks untreated positive debt and missing historical-payment handling, while zero debt remains zero", () => {
    const data = lunchMoneyData();
    const untreated = structuredClone(configFixture);
    untreated.accountMappings["manual:3"] = {
      include: true,
      type: "debt",
    };
    expect(() =>
      deriveCurrentBaseline(
        untreated,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("requires an explicit liability treatment");

    const noHistory = structuredClone(untreated);
    noHistory.accountMappings["manual:3"]!.liability = {
      mode: "payoff_at_projection_start",
    };
    expect(() =>
      deriveCurrentBaseline(
        noHistory,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("needs exactly one historical-payment handling source");

    const zeroData = lunchMoneyData();
    zeroData.manualAccounts.find((account) => account.id === 3)!.to_base =
      0;
    const zero = deriveCurrentBaseline(
      untreated,
      zeroData,
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(zero.projectionInputs.liabilities[0]).toMatchObject({
      id: "manual:3",
      openingBalance: 0,
      treatment: { mode: "zero_balance" },
      historicalPaymentHandling: "not_applicable",
    });
  });

  it("compiles the simple owner policy into one authoritative resolved model and creates a future taxable account", () => {
    const config = structuredClone(configFixture);
    config.configurationMode = "simple";
    delete config.surplusAllocation;
    delete config.registeredAccountRoom;
    delete config.contributionWaterfall;
    config.accountMappings = {
      "manual:1": {
        include: true,
        type: "cash",
        roles: ["operating_cash", "reserve_member"],
        withdrawalPriority: 1,
      },
      "manual:4": {
        include: true,
        type: "cash",
        roles: ["reserve_member", "reserve_refill"],
        withdrawalPriority: 2,
      },
      "plaid:2": {
        include: true,
        type: "tfsa",
        roles: ["personal_tfsa"],
        withdrawalPriority: 3,
      },
      "plaid:5": {
        include: true,
        type: "rrsp",
        roles: ["personal_rrsp"],
        withdrawalPriority: 4,
      },
      "plaid:6": {
        include: true,
        type: "rrsp",
        roles: ["workplace_rrsp"],
        withdrawalPriority: 5,
      },
      "manual:3": {
        include: true,
        type: "debt",
        liability: {
          mode: "payoff_at_projection_start",
          historicalPaymentHandling: "already_excluded_or_transfer",
        },
      },
    };
    config.categoryMappings["14"] = "transfer";
    config.employmentIncomePhases = [
      {
        id: "working",
        label: "Working",
        startAge: 40,
        endAge: 65,
        annualNetCashToday: "live_baseline",
        annualGrowth: 0.02,
        rrspRoom: {
          eligibleEarnedIncomeToday: 80000,
          pensionAdjustmentToday: 4000,
          otherReductionToday: 0,
          annualGrowth: 0.02,
        },
      },
    ];
    config.registeredRoom = {
      tfsa: { availableAtStart: 12000, asOf: "2026-07-01" },
      rrsp: {
        availableAtStart: 18000,
        asOf: "2026-07-01",
        currentYearBeforePlanStart: {
          eligibleEarnedIncome: 50000,
          pensionAdjustment: 4000,
          otherReduction: 0,
        },
      },
    };
    config.savingsPolicy = {
      unplannedCash: "retain_in_operating_cash",
      personalInvesting: {
        order: ["personal_tfsa", "personal_rrsp", "taxable"],
        phases: [
          {
            id: "personal",
            label: "Personal saving",
            startAge: 40,
            endAge: 65,
            monthlyAmountToday: 500,
            indexingRate: 0,
          },
        ],
      },
      reserveBuilding: {
        targetToday: 10000,
        indexingRate: 0.02,
        phases: [
          {
            id: "reserve",
            label: "Reserve saving",
            startAge: 40,
            endAge: 45,
            monthlyAmountToday: 300,
            indexingRate: 0,
          },
        ],
        afterTarget: "personal_investing",
      },
      workplaceRrsp: {
        roomPriority: "first",
        overflow: "unallocated",
        phases: [
          {
            id: "workplace",
            label: "Workplace saving",
            startAge: 40,
            endAge: 65,
            monthlyAmountToday: 800,
            indexingRate: 0,
          },
        ],
      },
    };

    const data = lunchMoneyData();
    data.manualAccounts.push({
      id: 4,
      name: "Reserve",
      display_name: "Reserve",
      to_base: 2500,
      status: "active",
      balance_as_of: "2026-07-10T00:00:00Z",
    } as ManualAccount);
    data.plaidAccounts.push(
      {
        id: 5,
        name: "Personal retirement",
        display_name: "Personal RRSP",
        to_base: 4000,
        status: "active",
        balance_last_update: "2026-07-11T00:00:00Z",
      } as PlaidAccount,
      {
        id: 6,
        name: "Workplace retirement",
        display_name: "Workplace RRSP",
        to_base: 6000,
        status: "active",
        balance_last_update: "2026-07-11T00:00:00Z",
      } as PlaidAccount,
    );

    const baseline = deriveCurrentBaseline(
      config,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );
    const inputs = baseline.projectionInputs;
    const taxable = inputs.accounts.find(
      (account) => account.id === "projection:future-taxable",
    )!;

    expect(inputs.savingsPolicy).toMatchObject({
      mode: "simple",
      operatingCashAccountId: "manual:1",
      reserveAccountIds: ["manual:1", "manual:4"],
      reserveRefillAccountId: "manual:4",
      personalTfsaAccountId: "plaid:2",
      personalRrspAccountId: "plaid:5",
      workplaceRrspAccountId: "plaid:6",
      taxableAccountId: "projection:future-taxable",
      taxableAccountOrigin: "projection_configuration",
      personalOrder: ["personal_tfsa", "personal_rrsp", "taxable"],
    });
    expect(taxable).toMatchObject({
      origin: "projection_configuration",
      openingBalance: 0,
      type: "non_registered",
      annualReturn: config.assumptions.nonRegisteredReturn,
      allocation: config.assumptions.allocations.non_registered,
      contributionPhases: [],
      withdrawalPriority: 6,
    });
    expect(
      baseline.derived.accountBalances.some(
        (account) => account.id === taxable.id,
      ),
    ).toBe(false);
    expect(inputs.contributionWaterfall).toEqual({
      mode: "simple_policy",
      routes: [
        {
          sourceAccountId: "plaid:6",
          destinationAccountIds: ["plaid:6"],
        },
        {
          sourceAccountId: "plaid:2",
          destinationAccountIds: [
            "plaid:2",
            "plaid:5",
            "projection:future-taxable",
          ],
        },
      ],
      surplusDestinationAccountIds: [
        "plaid:2",
        "plaid:5",
        "projection:future-taxable",
      ],
    });
    expect(inputs.registeredAccountRoom).toMatchObject({
      tfsa: {
        startingAvailableRoom: {
          amount: 12000,
          source: "configured_amount",
        },
        carryForwardUnusedRoom: true,
        withdrawalRoomRecredit: "next_calendar_year",
      },
      rrsp: {
        startingAvailableDeductionRoom: {
          amount: 18000,
          source: "configured_amount",
        },
        carryForwardUnusedRoom: true,
      },
    });
    expect(
      baseline.provenance["accounts.projection:future-taxable.openingBalance"],
    ).toMatchObject({
      value: 0,
      sourceDescription: expect.stringContaining("not an imported balance"),
    });
    expect(
      baseline.provenance["accounts.manual:1.roles"]?.value,
    ).toEqual(["operating_cash", "reserve_member"]);

    const sweepConfig = structuredClone(config);
    sweepConfig.savingsPolicy!.operatingCash = {
      targetToday: 6000,
      indexingRate: 0.02,
    };
    sweepConfig.savingsPolicy!.unplannedCash = "sweep_above_targets";
    const sweepBaseline = deriveCurrentBaseline(
      sweepConfig,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(sweepBaseline.projectionInputs.savingsPolicy).toMatchObject({
      mode: "simple",
      operatingCashTarget: { targetToday: 6000, indexingRate: 0.02 },
      unplannedCash: "sweep_above_targets",
    });
    expect(
      sweepBaseline.provenance["savingsPolicy.operatingCash.targetToday"],
    ).toMatchObject({ value: 6000, sourceType: "local_configuration" });

    const independentTargets = structuredClone(sweepConfig);
    independentTargets.accountMappings["manual:1"]!.roles = [
      "operating_cash",
    ];
    const independentBaseline = deriveCurrentBaseline(
      independentTargets,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(
      independentBaseline.projectionInputs.savingsPolicy,
    ).toMatchObject({
      operatingCashAccountId: "manual:1",
      reserveAccountIds: ["manual:4"],
      reserveRefillAccountId: "manual:4",
    });

    const missingSweepTarget = structuredClone(sweepConfig);
    delete missingSweepTarget.savingsPolicy!.operatingCash;
    expect(() =>
      deriveCurrentBaseline(
        missingSweepTarget,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("requires an explicit operating cash target");

    delete config.registeredRoom!.rrsp.currentYearBeforePlanStart;
    expect(() =>
      deriveCurrentBaseline(
        config,
        data,
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow(
      "currentYearBeforePlanStart is required when the live projection starts from February through December",
    );

    const januaryData = structuredClone(data);
    januaryData.transactions = januaryData.transactions.map(
      (transactionValue) => ({
        ...transactionValue,
        date: transactionValue.date.replace("2026-07-", "2026-01-"),
      }),
    );
    const january = deriveCurrentBaseline(
      config,
      januaryData,
      {
        startDate: "2025-01-14",
        endDate: "2026-01-14",
        trailingMonths: 12,
      },
      "2026-01-14T12:00:00.000Z",
    );
    expect(
      january.projectionInputs.registeredAccountRoom?.rrsp.newRoom
        .startYearBeforeProjectionMonth,
    ).toEqual({
      calendarYear: 2026,
      eligibleEarnedIncome: 0,
      pensionAdjustment: 0,
      otherRoomReduction: 0,
    });
  });

  it("uses a real personal-taxable role without creating the projected replacement", () => {
    const config = structuredClone(configFixture);
    config.configurationMode = "simple";
    delete config.surplusAllocation;
    delete config.registeredAccountRoom;
    delete config.contributionWaterfall;
    config.accountMappings["manual:1"]!.roles = [
      "operating_cash",
      "reserve_member",
      "reserve_refill",
    ];
    config.accountMappings["plaid:2"]!.roles = ["personal_tfsa"];
    config.accountMappings["plaid:5"] = {
      include: true,
      type: "rrsp",
      roles: ["personal_rrsp"],
      withdrawalPriority: 3,
    };
    config.accountMappings["plaid:6"] = {
      include: true,
      type: "rrsp",
      roles: ["workplace_rrsp"],
      withdrawalPriority: 4,
    };
    config.accountMappings["plaid:7"] = {
      include: true,
      type: "non_registered",
      roles: ["personal_taxable"],
      withdrawalPriority: 5,
    };
    config.categoryMappings["14"] = "transfer";
    config.employmentIncomePhases = [
      {
        id: "working",
        label: "Working",
        startAge: 40,
        endAge: 65,
        annualNetCashToday: 60000,
        annualGrowth: 0,
        rrspRoom: {
          eligibleEarnedIncomeToday: 80000,
          pensionAdjustmentToday: 0,
          otherReductionToday: 0,
          annualGrowth: 0,
        },
      },
    ];
    config.registeredRoom = {
      tfsa: { availableAtStart: 0, asOf: "2026-07-01" },
      rrsp: {
        availableAtStart: 0,
        asOf: "2026-07-01",
        currentYearBeforePlanStart: {
          eligibleEarnedIncome: 0,
          pensionAdjustment: 0,
          otherReduction: 0,
        },
      },
    };
    config.savingsPolicy = {
      unplannedCash: "retain_in_operating_cash",
      personalInvesting: {
        order: ["personal_tfsa", "personal_rrsp", "taxable"],
        phases: [],
      },
      reserveBuilding: {
        targetToday: 0,
        indexingRate: 0,
        phases: [],
        afterTarget: "personal_investing",
      },
      workplaceRrsp: {
        roomPriority: "first",
        overflow: "unallocated",
        phases: [],
      },
    };
    const data = lunchMoneyData();
    data.plaidAccounts.push(
      { id: 5, name: "P", to_base: 0, status: "active" } as PlaidAccount,
      { id: 6, name: "W", to_base: 0, status: "active" } as PlaidAccount,
      { id: 7, name: "T", to_base: 0, status: "active" } as PlaidAccount,
    );

    const inputs = deriveCurrentBaseline(
      config,
      data,
      window,
      "2026-07-14T12:00:00.000Z",
    ).projectionInputs;
    expect(inputs.accounts.some(({ id }) => id === "projection:future-taxable")).toBe(false);
    expect(inputs.savingsPolicy).toMatchObject({
      mode: "simple",
      taxableAccountId: "plaid:7",
      taxableAccountOrigin: "lunchmoney",
    });
  });

  it("blocks positive registered contributions when room is omitted", () => {
    const config = structuredClone(configFixture);
    delete config.registeredAccountRoom;
    expect(() =>
      deriveCurrentBaseline(
        config,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow("registeredAccountRoom is required");
  });

  it("blocks missing RRSP generation when RRSP is reachable only by overflow or surplus", () => {
    const projectionRrsp = {
      label: "Synthetic future RRSP",
      type: "rrsp" as const,
      annualReturn: 0.05,
      withdrawalPriority: 3,
      allocation: { cash: 0, fixedIncome: 0.2, equity: 0.8 },
      contributionPhases: [],
    };

    const overflow = structuredClone(configFixture);
    overflow.projectionAccounts = {
      "projection:future-rrsp": projectionRrsp,
    };
    overflow.contributionWaterfall!.routes[0]!.destinationAccountIds.push(
      "projection:future-rrsp",
    );
    expect(() =>
      deriveCurrentBaseline(
        overflow,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow(
      "rrspRoomGeneration is required whenever RRSP/RRIF can receive contributions",
    );

    const surplusOnly = structuredClone(configFixture);
    surplusOnly.projectionAccounts = {
      "projection:future-rrsp": projectionRrsp,
    };
    surplusOnly.contributionWaterfall!.surplusDestinationAccountIds = [
      "projection:future-rrsp",
    ];
    surplusOnly.surplusAllocation!.excess = {
      mode: "allocate_through_contribution_waterfall",
    };
    expect(() =>
      deriveCurrentBaseline(
        surplusOnly,
        lunchMoneyData(),
        window,
        "2026-07-14T12:00:00.000Z",
      ),
    ).toThrow(
      "rrspRoomGeneration is required whenever RRSP/RRIF can receive contributions",
    );
  });

  it("normalizes omitted waterfall configuration visibly without inventing overflow", () => {
    const config = structuredClone(configFixture);
    delete config.contributionWaterfall;
    const baseline = deriveCurrentBaseline(
      config,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.contributionWaterfall).toEqual({
      mode: "fixed_source_compatibility",
      routes: [
        {
          sourceAccountId: "plaid:2",
          destinationAccountIds: ["plaid:2"],
        },
      ],
      surplusDestinationAccountIds: [],
    });
    expect(baseline.warnings).toContainEqual(
      expect.objectContaining({
        code: "contribution_waterfall_compatibility",
      }),
    );
  });

  it("retains reconciled category and account audit evidence without raw transactions", () => {
    const baseline = deriveCurrentBaseline(
      configFixture,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    const { income, essentialSpending, discretionarySpending } = baseline.cashFlowAudit;

    expect(income.breakdown).toEqual([
      expect.objectContaining({
        categoryName: "Pay",
        accountName: "Everyday cash",
        trailingTotal: 3000,
        monthlyAverage: 250,
        transactionCount: 1,
      }),
    ]);
    expect(
      essentialSpending.breakdown.reduce((total, row) => total + row.trailingTotal, 0),
    ).toBe(baseline.derived.essentialSpending.trailingTotal);
    expect(
      essentialSpending.breakdown.reduce((total, row) => total + row.monthlyAverage, 0),
    ).toBe(baseline.derived.essentialSpending.monthlyAverage);
    expect(
      discretionarySpending.breakdown.reduce((total, row) => total + row.trailingTotal, 0),
    ).toBe(baseline.derived.discretionarySpending.trailingTotal);
    expect(baseline.cashFlowAudit.investmentContributions.accounts).toEqual([
      expect.objectContaining({
        accountName: "TFSA",
        funding: "cash",
        source: "lunchmoney_derived",
        monthlyAverage: 20,
      }),
    ]);
    expect(baseline.cashFlowAudit.recurringExpenses.items).toEqual([
      expect.objectContaining({
        accountName: "Everyday cash",
        categoryName: "Needs",
        monthlyAmount: 100,
      }),
    ]);
    expect(income.breakdown[0]).not.toHaveProperty("transactionId");
  });

  it("excludes transfers, ignored categories, grouped parents, and excluded accounts", () => {
    const baseline = deriveCurrentBaseline(
      configFixture,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.derived.essentialSpending.trailingTotal).not.toBeGreaterThan(1000);
    expect(baseline.derived.monthlyIncome.trailingTotal).toBe(3000);
  });

  it("returns visible blocking details for unmapped accounts and required categories", () => {
    const incomplete = structuredClone(configFixture);
    delete incomplete.accountMappings["manual:3"];
    delete incomplete.categoryMappings["11"];
    try {
      deriveCurrentBaseline(incomplete, lunchMoneyData(), window, "2026-07-14T12:00:00.000Z");
      throw new Error("Expected configuration_required");
    } catch (error) {
      expect(error).toBeInstanceOf(PlannerRuntimeError);
      const runtimeError = error as PlannerRuntimeError;
      expect(runtimeError.code).toBe("configuration_required");
      expect(runtimeError.details.unmappedAccounts).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "manual:3", name: "Excluded" })]),
      );
      expect(runtimeError.details.unmappedCategories).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "11", name: "Wants" })]),
      );
    }
  });

  it("resolves explicit live-baseline employment and contribution phases to numbers", () => {
    const phased = structuredClone(configFixture);
    phased.employmentIncomePhases = [
      {
        id: "current",
        label: "Current",
        startAge: 40,
        endAge: 42,
        annualNetCashToday: "live_baseline",
        annualGrowth: 0,
      },
      {
        id: "future",
        label: "Future",
        startAge: 42,
        endAge: 65,
        annualNetCashToday: 60000,
        annualGrowth: 0.01,
      },
    ];
    phased.accountMappings["plaid:2"]!.contributionPhases = [
      {
        id: "current",
        label: "Current",
        startAge: 40,
        endAge: 42,
        monthlyAmountToday: "live_baseline",
        funding: "income_withheld",
        indexingRate: 0,
      },
      {
        id: "future",
        label: "Future",
        startAge: 42,
        endAge: 65,
        monthlyAmountToday: 500,
        funding: "cash",
        indexingRate: 0.02,
      },
    ];

    const baseline = deriveCurrentBaseline(
      phased,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.person.employmentIncomePhases).toEqual([
      expect.objectContaining({ id: "current", annualNetCashToday: 3000 }),
      expect.objectContaining({ id: "future", annualNetCashToday: 60000 }),
    ]);
    expect(baseline.projectionInputs.accounts[1]!.contributionPhases).toEqual([
      expect.objectContaining({
        id: "current",
        monthlyAmountToday: 20,
        funding: "income_withheld",
      }),
      expect.objectContaining({
        id: "future",
        monthlyAmountToday: 500,
        funding: "cash",
      }),
    ]);
    expect(
      baseline.provenance[
        "person.employmentIncomePhases.current.annualNetCashToday"
      ]?.sourceType,
    ).toBe("lunchmoney_derived");
  });

  it("resolves dated Canadian references and explicit partial OAS eligibility", () => {
    const canonical = structuredClone(configFixture);
    delete canonical.cppStartAge;
    delete canonical.oasStartAge;
    delete canonical.cppMonthlyAmountAt65;
    delete canonical.oasMonthlyAmountAt65;
    delete canonical.assumptions.cppIndexing;
    delete canonical.assumptions.oasIndexing;
    canonical.governmentBenefits = {
      cpp: {
        startAge: 60,
        indexingRate: 0.02,
        amountAt65: { source: "canadian_reference" },
      },
      oas: {
        startAge: 70,
        indexingRate: 0.02,
        fullAmountAt65: { source: "canadian_reference" },
        eligibility: {
          mode: "partial",
          qualifyingResidenceYearsAfter18: 20,
        },
      },
    };

    const baseline = deriveCurrentBaseline(
      canonical,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.person.cpp).toMatchObject({
      startAge: 60,
      monthlyAmountAt65Today: 877.01,
    });
    expect(baseline.projectionInputs.person.oas).toMatchObject({
      startAge: 70,
      fullMonthlyAmountAt65Today: 751.97,
      eligibility: {
        mode: "partial",
        qualifyingResidenceYearsAfter18: 20,
        fraction: 0.5,
      },
      age75IncreaseRate: 0.1,
    });
    expect(
      baseline.provenance["person.cpp.monthlyAmountAt65Today"],
    ).toMatchObject({
      sourceType: "canadian_reference",
      effectiveDate: "2026-04-01",
      referenceKind: "population_average",
      referenceUrl: expect.stringContaining("canada.ca"),
    });
    expect(baseline.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "cpp_canadian_reference_in_use",
        "oas_canadian_reference_in_use",
      ]),
    );
  });

  it("keeps official CPP estimates distinct from configured OAS planning amounts", () => {
    const canonical = structuredClone(configFixture);
    delete canonical.cppStartAge;
    delete canonical.oasStartAge;
    delete canonical.cppMonthlyAmountAt65;
    delete canonical.oasMonthlyAmountAt65;
    delete canonical.assumptions.cppIndexing;
    delete canonical.assumptions.oasIndexing;
    canonical.governmentBenefits = {
      cpp: {
        startAge: 65,
        indexingRate: 0.02,
        amountAt65: {
          source: "official_estimate",
          monthlyAmountToday: 1111,
          effectiveDate: "2026-06-01",
        },
      },
      oas: {
        startAge: 65,
        indexingRate: 0.02,
        fullAmountAt65: {
          source: "configured_amount",
          monthlyAmountToday: 700,
          effectiveDate: "2026-06-01",
        },
        eligibility: { mode: "none" },
      },
    };

    const baseline = deriveCurrentBaseline(
      canonical,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.provenance["person.cpp.amountSourceMode"]?.value).toBe(
      "official_estimate",
    );
    expect(
      baseline.provenance["person.cpp.monthlyAmountAt65Today"]
        ?.sourceDescription,
    ).toContain("official CPP estimate");
    expect(
      baseline.provenance["person.oas.fullMonthlyAmountAt65Today"]
        ?.sourceDescription,
    ).toContain("not a personal entitlement");
    expect(baseline.projectionInputs.person.oas.eligibility).toEqual({
      mode: "none",
      qualifyingResidenceYearsAfter18: null,
      fraction: 0,
    });
    expect(
      baseline.warnings.some((warning) =>
        warning.code.includes("canadian_reference"),
      ),
    ).toBe(false);
  });

  it("keeps legacy zero benefit amounts at zero and emits migration warnings", () => {
    const legacyZero = structuredClone(configFixture);
    legacyZero.cppMonthlyAmountAt65 = 0;
    legacyZero.oasMonthlyAmountAt65 = 0;

    const baseline = deriveCurrentBaseline(
      legacyZero,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.person.cpp.monthlyAmountAt65Today).toBe(0);
    expect(
      baseline.projectionInputs.person.oas.fullMonthlyAmountAt65Today,
    ).toBe(0);
    expect(baseline.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "legacy_zero_cpp_amount",
        "legacy_zero_oas_amount",
      ]),
    );
    expect(
      baseline.provenance["person.cpp.monthlyAmountAt65Today"]
        ?.sourceDescription,
    ).toContain("compatibility");
  });

  it("appends projection-only accounts at fixed zero with complete provenance and no imported baseline balance", () => {
    const configured = structuredClone(configFixture);
    configured.projectionAccounts = {
      "projection:future-taxable": {
        label: "Synthetic future taxable",
        type: "non_registered",
        annualReturn: 0.06,
        withdrawalPriority: 4,
        allocation: { cash: 0, fixedIncome: 0.2, equity: 0.8 },
        contributionPhases: [],
      },
    };
    configured.surplusAllocation = {
      reserveAccountIds: ["manual:1"],
      reserveRefillAccountId: "manual:1",
      targetCashReserveToday: 5000,
      reserveIndexingRate: 0.02,
      excess: {
        mode: "allocate_to_account",
        destinationAccountId: "projection:future-taxable",
      },
    };

    const baseline = deriveCurrentBaseline(
      configured,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    const projectionAccount = baseline.projectionInputs.accounts.at(-1)!;

    expect(projectionAccount).toMatchObject({
      id: "projection:future-taxable",
      origin: "projection_configuration",
      openingBalance: 0,
      type: "non_registered",
      annualReturn: 0.06,
      contributionPhases: [],
    });
    expect(
      baseline.derived.accountBalances.some(
        (account) => account.id === projectionAccount.id,
      ),
    ).toBe(false);
    expect(
      baseline.provenance[
        "accounts.projection:future-taxable.openingBalance"
      ],
    ).toMatchObject({
      value: 0,
      sourceType: "local_configuration",
      sourceDescription: expect.stringContaining("not an imported balance"),
    });
    expect(
      baseline.provenance["accounts.projection:future-taxable.origin"]?.value,
    ).toBe("projection_configuration");
    expect(
      baseline.provenance[
        "surplusAllocation.excess.destinationAccountId"
      ]?.value,
    ).toBe("projection:future-taxable");
    expect(
      baseline.projectionInputs.accounts.slice(0, 2).map(({ origin }) => origin),
    ).toEqual(["lunchmoney", "lunchmoney"]);
  });

  it("resolves a valid imported non-registered excess destination", () => {
    const configured = structuredClone(configFixture);
    configured.accountMappings["plaid:2"]!.type = "non_registered";
    configured.surplusAllocation = {
      reserveAccountIds: ["manual:1"],
      reserveRefillAccountId: "manual:1",
      targetCashReserveToday: 5000,
      reserveIndexingRate: 0,
      excess: {
        mode: "allocate_to_account",
        destinationAccountId: "plaid:2",
      },
    };

    const baseline = deriveCurrentBaseline(
      configured,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );
    expect(baseline.projectionInputs.surplusAllocation.excess).toEqual({
      mode: "allocate_to_account",
      destinationAccountId: "plaid:2",
    });
  });

  it("resolves every reserve account, the refill account, and their provenance", () => {
    const configured = structuredClone(configFixture);
    configured.accountMappings["manual:3"] = {
      include: true,
      type: "cash",
      withdrawalPriority: 3,
    };
    configured.surplusAllocation = {
      reserveAccountIds: ["manual:1", "manual:3"],
      reserveRefillAccountId: "manual:1",
      targetCashReserveToday: 5000,
      reserveIndexingRate: 0.02,
      excess: { mode: "retain_as_cash" },
    };

    const baseline = deriveCurrentBaseline(
      configured,
      lunchMoneyData(),
      window,
      "2026-07-14T12:00:00.000Z",
    );

    expect(baseline.projectionInputs.surplusAllocation).toMatchObject({
      reserveAccountIds: ["manual:1", "manual:3"],
      reserveRefillAccountId: "manual:1",
    });
    expect(
      baseline.provenance["surplusAllocation.reserveAccountIds"]?.value,
    ).toEqual(["manual:1", "manual:3"]);
    expect(
      baseline.provenance["surplusAllocation.reserveRefillAccountId"]?.value,
    ).toBe("manual:1");
  });

  it("blocks missing, non-cash reserve, and missing or registered excess destinations", () => {
    const cases: Array<[string, (config: PlannerConfig) => void, string]> = [
      [
        "missing reserve",
        (config) => {
          config.surplusAllocation!.reserveAccountIds = ["manual:missing"];
          config.surplusAllocation!.reserveRefillAccountId =
            "manual:missing";
        },
        "Unknown surplusAllocation reserve account",
      ],
      [
        "non-cash reserve",
        (config) => {
          config.surplusAllocation!.reserveAccountIds = ["plaid:2"];
          config.surplusAllocation!.reserveRefillAccountId = "plaid:2";
        },
        "must be a cash account",
      ],
      [
        "missing destination",
        (config) => {
          config.surplusAllocation = {
            reserveAccountIds: ["manual:1"],
            reserveRefillAccountId: "manual:1",
            targetCashReserveToday: 0,
            reserveIndexingRate: 0,
            excess: {
              mode: "allocate_to_account",
              destinationAccountId: "manual:missing",
            },
          };
        },
        "Unknown surplusAllocation excess destination",
      ],
      [
        "TFSA destination",
        (config) => {
          config.surplusAllocation = {
            reserveAccountIds: ["manual:1"],
            reserveRefillAccountId: "manual:1",
            targetCashReserveToday: 0,
            reserveIndexingRate: 0,
            excess: {
              mode: "allocate_to_account",
              destinationAccountId: "plaid:2",
            },
          };
        },
        "must be a non-registered account",
      ],
      [
        "RRSP destination",
        (config) => {
          config.accountMappings["plaid:2"]!.type = "rrsp";
          config.surplusAllocation = {
            reserveAccountIds: ["manual:1"],
            reserveRefillAccountId: "manual:1",
            targetCashReserveToday: 0,
            reserveIndexingRate: 0,
            excess: {
              mode: "allocate_to_account",
              destinationAccountId: "plaid:2",
            },
          };
        },
        "must be a non-registered account",
      ],
      [
        "debt destination",
        (config) => {
          config.accountMappings["plaid:2"]!.type = "debt";
          config.accountMappings["plaid:2"]!.liability = {
            mode: "payoff_at_projection_start",
            historicalPaymentHandling: "already_excluded_or_transfer",
          };
          config.surplusAllocation = {
            reserveAccountIds: ["manual:1"],
            reserveRefillAccountId: "manual:1",
            targetCashReserveToday: 0,
            reserveIndexingRate: 0,
            excess: {
              mode: "allocate_to_account",
              destinationAccountId: "plaid:2",
            },
          };
        },
        "must be a non-registered account",
      ],
    ];

    for (const [, mutate, message] of cases) {
      const configured = structuredClone(configFixture);
      mutate(configured);
      expect(() =>
        deriveCurrentBaseline(
          configured,
          lunchMoneyData(),
          window,
          "2026-07-14T12:00:00.000Z",
        ),
      ).toThrow(message);
    }
  });
});


describe("synthetic income annualization audit", () => {
  it.each([
    { name: "payroll", extra: [], total: 24000, annual: 48000 },
    { name: "bonus", extra: [transaction(20, -6000, 12)], total: 30000, annual: 60000 },
    { name: "reimbursement mapped as income", extra: [transaction(21, -1200, 12)], total: 25200, annual: 50400 },
    { name: "signed reversal", extra: [transaction(22, 1000, 12)], total: 23000, annual: 45999.96 },
    { name: "mirrored transfer", extra: [transaction(23, 2000, 13), transaction(24, -2000, 13, { plaid: 2 })], total: 24000, annual: 48000 },
    { name: "group child", extra: [transaction(25, -1000, 12, undefined, { group_parent_id: 30 })], total: 25000, annual: 50000.04 },
    { name: "excluded and skipped", extra: [
      transaction(26, -9000, 12, { manual: 3 }),
      transaction(27, -9000, 15),
      transaction(28, -9000, 12, undefined, { is_pending: true }),
      transaction(29, -9000, 12, undefined, { status: "delete_pending" }),
      transaction(30, -9000, 12, undefined, { is_group_parent: true }),
      transaction(1, -4000, 12, undefined, { date: "2026-02-01" }),
    ], total: 24000, annual: 48000 },
  ])("annualizes $name according to the explicit mapping", ({ extra, total, annual }) => {
    const config = structuredClone(configFixture);
    config.transactionTrailingMonths = 6;
    config.contributionWaterfall!.routes = [];
    config.categoryMappings["15"] = "income";
    const data = lunchMoneyData();
    data.categories.push(category(15, "Synthetic excluded income", true));
    data.recurringItems = [];
    data.transactions = Array.from({ length: 6 }, (_, index) =>
      transaction(index + 1, -4000, 12, undefined, {
        date: `2026-${String(index + 2).padStart(2, "0")}-01`,
      }),
    ).concat(extra);
    const window = { startDate: "2026-01-15", endDate: "2026-07-15", trailingMonths: 6 };
    const baseline = deriveCurrentBaseline(config, data, window, "2026-07-15T00:00:00Z");
    expect(baseline.derived.monthlyIncome.trailingTotal).toBe(total);
    expect(baseline.projectionInputs.person.employmentIncomePhases[0]!.annualNetCashToday).toBe(annual);
    // Sparse data does not change the configured denominator or prove recurrence.
    config.transactionTrailingMonths = 12;
    const sparse = deriveCurrentBaseline(config, data, {
      ...window, startDate: "2025-07-15", trailingMonths: 12,
    }, "2026-07-15T00:00:00Z");
    expect(sparse.derived.monthlyIncome.monthlyAverage).toBeCloseTo(total / 12, 2);
  });
});


describe("dated income reconciliation", () => {
  it("keeps payroll, indistinguishable one-off credit, reversal and excluded transfer separate from projected events", () => {
    const config = structuredClone(configFixture);
    config.transactionTrailingMonths = 2;
    config.contributionWaterfall!.routes = [];
    const data = lunchMoneyData(); data.recurringItems = [];
    data.transactions = [
      transaction(100, -4000, 12, undefined, { date: "2026-01-20", payee: "private-payroll-marker" }),
      transaction(101, -4000, 12, undefined, { date: "2026-02-20", payee: "private-payroll-marker" }),
      transaction(102, -1200, 12, undefined, { date: "2026-02-21", payee: "private-credit-marker" }),
      transaction(103, 200, 12, undefined, { date: "2026-02-22" }),
      transaction(104, -5000, 13, undefined, { date: "2026-02-23" }),
      transaction(105, -9000, 12, { manual: 3 }, { date: "2026-02-24" }),
      transaction(106, -9000, 12, undefined, { date: "2026-02-25", is_pending: true }),
    ];
    const b = deriveCurrentBaseline(config, data, { startDate: "2026-01-15", endDate: "2026-03-15", trailingMonths: 2 }, "2026-03-15T00:00:00Z");
    b.projectionInputs.events.push({ id: "private-event-marker", label: "private-event-marker", direction: "inflow", calendarYear: 2027, month: 2, amountToday: 777 });
    expect(b.cashFlowAudit.income).toMatchObject({ trailingTotal: 9000, monthlyAverage: 4500, transactionCount: 4, skippedRecords: 1 });
    expect(b.projectionInputs.person.employmentIncomePhases[0].annualNetCashToday).toBe(54000);
    const page = savedBaselineReconciliation(b, { topic: "income_history" });
    expect(page.rows.filter(row => row.section === "Observed monthly income")).toMatchObject([
      { month: "2026-01", signedNetCash: 4000, transactionCount: 1, coverage: "partial_month" },
      { month: "2026-02", signedNetCash: 5000, transactionCount: 3, coverage: "whole_month_window" },
      { month: "2026-03", signedNetCash: 0, transactionCount: 0, coverage: "partial_month" },
    ]);
    expect(page.rows.filter(row => row.section === "Observed mapped groups" && row.treatment === "included_income")).toMatchObject([
      { signedNetCash: 4000, recurrence: "unknown", taxability: "unknown" },
      { signedNetCash: 5000, transactionCount: 3, recurrence: "unknown", taxability: "unknown" },
    ]);
    expect(page.rows.some(row => row.treatment === "transfer" && row.signedNetCash === 5000)).toBe(true);
    expect(page.rows.some(row => row.treatment === "excluded_account" && row.signedNetCash === 9000)).toBe(true);
    const r = calculateProjection(b.projectionInputs);
    const explanation = buildExplanation("baseline-income", { baseline: b, inputs: b.projectionInputs, projection: r, displayMode: "real", overrides: {}, selectedAllocationYear: 2026 });
    expect(page.rows).toEqual(explanation.dataSections.slice(0, 3).flatMap(s => s.rows.map(row => ({ section: s.title, ...row }))));
    const path = savedBaselineReconciliation(b, { topic: "income_path" });
    expect(path.rows.some(row => row.amountToday === 777 && row.evidence === "projected")).toBe(true);
    expect(JSON.stringify([page, path])).not.toContain("private-");
  });
});

describe("review income evidence regressions", () => {
  it("preserves fractional converted groups and explains display rounding", () => {
    const config = structuredClone(configFixture);
    config.transactionTrailingMonths = 1;
    config.contributionWaterfall!.routes = [];
    config.employmentIncomePhases = [{ id: "synthetic-employment", label: "Synthetic", startAge: 40, endAge: 65, annualNetCashToday: "live_baseline", annualGrowth: 0 }];
    const data = lunchMoneyData(); data.recurringItems = [];
    data.transactions = Array.from({ length: 6 }, (_, i) => {
      config.categoryMappings[String(100 + i)] = "income";
      data.categories.push(category(100 + i, `Synthetic income ${i}`));
      return transaction(100 + i, -100.004, 100 + i, undefined, { date: "2026-11-10", currency: "usd" });
    });
    const b = deriveCurrentBaseline(config, data, { startDate: "2026-11-01", endDate: "2026-11-30", trailingMonths: 1 }, "2026-11-30T00:00:00Z");
    const page = savedBaselineReconciliation(b, { topic: "income_history" });
    expect(page.rows[0]).toMatchObject({ signedNetCash: 600.02, monthlyAverage: 600.02, annualizedNetCash: 7200.24 });
    expect(page.rows.find(row => row.section === "Observed monthly income")).toMatchObject({ signedNetCash: 600.02, groupRoundingAdjustment: .02, transactionCount: 6 });
    expect(page.rows.filter(row => row.section === "Observed mapped groups").map(row => row.signedNetCash)).toEqual([100, 100, 100, 100, 100, 100]);
    const explicit = structuredClone(config);
    explicit.employmentIncomePhases![0].annualNetCashToday = b.projectionInputs.person.employmentIncomePhases[0].annualNetCashToday;
    const configured = deriveCurrentBaseline(explicit, data, b.transactionWindow, "2026-11-30T00:00:00Z");
    expect(configured.projectionInputs).toEqual(b.projectionInputs);
    const before = savedBaselineReconciliation(b, { topic: "income_path" });
    const after = savedBaselineReconciliation(configured, { topic: "income_path" });
    expect(before.rows[0].source).toBe("lunchmoney_derived");
    expect(after.rows[0].source).toBe("local_configuration");
    expect(after.evidenceFingerprint).not.toBe(before.evidenceFingerprint);
    data.transactions = data.transactions.slice(0, 2);
    data.transactions[1].date = "2026-12-10";
    const twoMonths = deriveCurrentBaseline(config, data, { startDate: "2026-11-01", endDate: "2026-12-31", trailingMonths: 2 }, "2026-12-31T00:00:00Z");
    const history = savedBaselineReconciliation(twoMonths, { topic: "income_history" });
    expect(history.rows[0]).toMatchObject({ signedNetCash: 200.01, monthlyRoundingAdjustment: .01 });
    expect(history.rows.filter(row => row.section === "Observed monthly income").map(row => row.signedNetCash)).toEqual([100, 100]);
  });
});


it("carries a fixed expense rule through baseline resolution without changing imported spending, debt or contributions", () => {
  const config = structuredClone(configFixture);
  const data = lunchMoneyData();
  const before = deriveCurrentBaseline(config, data, window, window.endDate);
  config.futureEvents = [{ id: "synthetic-fixed-expense", label: "Synthetic fixed expense", direction: "outflow", amountNominal: 125,
    schedule: { cadence: "biweekly", firstDate: "2026-07-15", endDate: "2027-04-30" } }];
  const after = deriveCurrentBaseline(config, data, window, window.endDate);
  expect(after.projectionInputs.events).toEqual(config.futureEvents);
  expect(after.provenance.events.value).toEqual(config.futureEvents);
  expect(after.projectionInputs.monthlyEssentialSpendingToday).toBe(before.projectionInputs.monthlyEssentialSpendingToday);
  expect(after.projectionInputs.monthlyDiscretionarySpendingToday).toBe(before.projectionInputs.monthlyDiscretionarySpendingToday);
  expect(after.projectionInputs.liabilities).toEqual(before.projectionInputs.liabilities);
  expect(after.projectionInputs.accounts).toEqual(before.projectionInputs.accounts);
  expect(after.derived).toEqual(before.derived);
});
