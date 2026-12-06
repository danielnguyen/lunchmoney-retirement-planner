import type { ComparisonScenarioConfig } from "@/src/config/types";
import type { BaselineValue } from "@/src/domain/defaults/types";
import type {
  ContributionFunding,
  ProjectionInputs,
} from "@/src/domain/projection/types";

export type ConnectionStatus = {
  status: "connected";
  checkedAt: string;
  message: string;
};

export const baselineWarningCodes = [
  "transactions_skipped",
  "no_transactions",
  "unused_account_mapping",
  "contribution_target_required",
  "suggested_recurring_ignored",
  "negative_derived_total",
  "cash_account_required",
  "invalid_manual_contribution",
  "withdrawal_priority_required",
  "negative_asset_balance",
  "liability_credit_balance",
  "long_live_baseline_income",
  "cpp_canadian_reference_in_use",
  "oas_canadian_reference_in_use",
  "legacy_zero_cpp_amount",
  "legacy_zero_oas_amount",
  "contribution_waterfall_compatibility",
  "liability_payment_mismatch",
  "flat_tax_compatibility_active",
  "canadian_tax_provisional",
  "opening_tax_year_context_active",
  "suspicious_employment_income_bases",
  "inactive_flat_tax_fields",
  "oas_recovery_threshold_estimate",
  "rrif_minimums_not_modelled",
  "rrif_statutory_minimums_active",
  "non_registered_tax_not_modelled",
  "non_registered_tax_simplified_active",
  "non_registered_zero_acb",
  "non_registered_distribution_yield_review",
  "non_registered_foreign_tax_credit_not_modelled",
  "supported_tax_model_complete",
] as const;

export type BaselineWarningCode = (typeof baselineWarningCodes)[number];

export type BaselineWarning = {
  code: BaselineWarningCode;
  severity: "warning" | "error";
  message: string;
  identifier?: string;
  name?: string;
};

export type UnmappedAccount = {
  id: string;
  lunchMoneyId: number | null;
  source: "manual" | "plaid" | "cash";
  name: string;
  status: string;
};

export type UnmappedCategory = {
  id: string;
  lunchMoneyId: number | null;
  name: string;
  transactionCount: number;
};

export type AccountBaseline = {
  id: string;
  lunchMoneyId: number | null;
  source: "manual" | "plaid" | "cash";
  name: string;
  plannerType: ProjectionInputs["accounts"][number]["type"] | "debt";
  balance: number;
  balanceAsOf: string;
  monthlyContribution: number;
  contributionSource: "lunchmoney_derived" | "local_configuration";
  contributionFunding: ContributionFunding | undefined;
};

export type NonFinancialAssetBaseline = {
  id: string;
  lunchMoneyId: number | null;
  source: "manual" | "plaid";
  name: string;
  plannerType: "real_estate";
  value: number;
  valueAsOf: string;
};

export type DerivedMetric = {
  trailingTotal: number;
  monthlyAverage: number;
  transactionCount: number;
};

export type TransactionAuditBreakdown = {
  accountTreatment?: string;
  categoryId: string;
  categoryName: string;
  accountId: string;
  accountName: string;
  transactionCount: number;
  trailingTotal: number;
  monthlyAverage: number;
};

export type TransactionMetricAudit = DerivedMetric & {
  breakdown: TransactionAuditBreakdown[];
};

export type ContributionAccountAudit = {
  accountId: string;
  accountName: string;
  monthlyAverage: number;
  funding: "cash" | "income_withheld";
  source: "lunchmoney_derived" | "local_configuration";
};

export type IncomeHistoryRow = {
  month: string;
  group: number;
  treatment: "included_income" | "excluded_account" | "excluded_category" | "transfer" | "unclassified" | "other_mapping" | "liability_payment";
  transactionCount: number;
  signedNetCash: number;
};

export type ObservedSpendingMonth = {
  month: string;
  startDate: string;
  endDate: string;
  essential: number;
  discretionary: number;
  transactionCount: number;
};

export type CashFlowAudit = {
  spendingHistory?: ObservedSpendingMonth[];
  income: TransactionMetricAudit & { history?: IncomeHistoryRow[]; skippedRecords?: number };
  essentialSpending: TransactionMetricAudit;
  discretionarySpending: TransactionMetricAudit;
  investmentContributions: DerivedMetric & {
    accounts: ContributionAccountAudit[];
  };
  debtPayments: TransactionMetricAudit & {
    liabilities: Array<{
      liabilityId: string;
      liabilityRole: "primary_mortgage" | null;
      monthlyAverage: number;
      scheduleReplaced: boolean;
    }>;
  };
  recurringExpenses: {
    monthlyTotal: number;
    count: number;
    items: Array<{
      description: string;
      classification: "essential" | "discretionary";
      monthlyAmount: number;
      accountName: string;
      categoryName: string;
    }>;
  };
};

export type RecurringExpense = {
  id: number;
  description: string;
  classification: "essential" | "discretionary";
  monthlyAmount: number;
  accountId: string;
  categoryId: string;
};

export type DerivedBaseline = {
  accountBalances: AccountBaseline[];
  nonFinancialAssetBalances: NonFinancialAssetBaseline[];
  monthlyIncome: DerivedMetric & { basis: "net_deposited_cash" };
  essentialSpending: DerivedMetric;
  discretionarySpending: DerivedMetric;
  investmentContributions: DerivedMetric & {
    accounts: Array<{
      accountId: string;
      monthlyAverage: number;
      source: "lunchmoney_derived" | "local_configuration";
      funding: ContributionFunding;
    }>;
  };
  debtPayments: DerivedMetric;
  recurringExpenses: {
    monthlyTotal: number;
    count: number;
    items: RecurringExpense[];
  };
};

export type LunchMoneyMappings = {
  accounts: Array<{
    mappingId: string;
    lunchMoneyId: number | null;
    source: "manual" | "plaid" | "cash";
    label: string;
    description: string | null;
  }>;
  categories: Array<{
    mappingId: string;
    lunchMoneyId: number;
    name: string;
    description: string | null;
  }>;
};

export type CurrentBaseline = {
  scenarioComparison?: ComparisonScenarioConfig[];
  schemaVersion: "5.0";
  connection: ConnectionStatus;
  projectionInputs: ProjectionInputs;
  provenance: Record<string, BaselineValue<unknown>>;
  derived: DerivedBaseline;
  cashFlowAudit: CashFlowAudit;
  lunchMoneyMappings: LunchMoneyMappings;
  dataThrough: string;
  transactionWindow: {
    startDate: string;
    endDate: string;
    trailingMonths: number;
    transactionCount: number;
  };
  recordsAnalyzed: {
    accounts: number;
    categories: number;
    recurringItems: number;
    transactions: number;
  };
  warnings: BaselineWarning[];
  unmappedAccounts: UnmappedAccount[];
  unmappedCategories: UnmappedCategory[];
};

export type BaselineExportContext = Pick<
  CurrentBaseline,
  | "connection"
  | "projectionInputs"
  | "provenance"
  | "derived"
  | "cashFlowAudit"
  | "dataThrough"
  | "transactionWindow"
  | "recordsAnalyzed"
  | "warnings"
  | "unmappedAccounts"
  | "unmappedCategories"
>;
