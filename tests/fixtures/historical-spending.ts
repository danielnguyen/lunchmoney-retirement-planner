import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import type { LunchMoneyData } from "../../src/integrations/lunchmoney/read-service";

// All labels, balances and source identifiers in this fixture are synthetic.
export async function historicalSpendingFixture() {
  const config = parse(await readFile("config/planner.example.yaml", "utf8"));
  config.accountMappings["manual:96"] = { include: false, type: "exclude" };
  config.accountMappings["plaid:96"] = { include: false, type: "exclude" };
  Object.assign(config.categoryMappings, {
    "960": "essential", "961": "discretionary", "962": "transfer",
    "963": "exclude", "964": "essential", "965": "income",
    "966": { classification: "investment_contribution" },
    "967": { classification: "debt_payment", liabilityRole: "primary_mortgage" },
  });
  delete config.accountMappings["manual:synthetic-primary-mortgage"].liability.historicalPayment;
  const accounts = Object.keys(config.accountMappings).map(key => ({
    source: key.split(":")[0], id: key.split(":")[1],
    name: "Synthetic account", display_name: null, to_base: 1000,
    status: "active", balance_as_of: "2026-07-01T00:00:00Z",
    balance_last_update: "2026-07-01T00:00:00Z",
  }));
  const card = accounts.find(a => a.source === "manual" && a.id === "96")!;
  card.name = "Synthetic excluded card";
  card.to_base = 987654;
  const transaction = (id: number, to_base: number, category_id: number, extra = {}) => ({
    id, to_base, category_id, date: "2026-07-01", manual_account_id: 96,
    plaid_account_id: null, is_group_parent: false, is_pending: false,
    status: "reviewed", payee: "Synthetic private payee marker", ...extra,
  });
  const purchase = transaction(1, 1200, 960, { group_parent_id: 500 });
  const data = {
    manualAccounts: accounts.filter(a => a.source === "manual"),
    plaidAccounts: accounts.filter(a => a.source === "plaid"),
    categories: Array.from({ length: 8 }, (_, i) => ({
      id: 960 + i, name: `Synthetic category ${i}`, is_group: false,
      exclude_from_totals: i === 4,
    })),
    recurringItems: [],
    transactions: [
      purchase, purchase, // repeated ID is counted once
      transaction(2, -240, 960, { date: "2025-07-01" }), // signed refund
      transaction(3, 600, 961),
      transaction(4, -120, 961),
      transaction(5, 1200, 962), // repayment debit
      transaction(6, -1200, 962), // repayment credit
      transaction(7, 900, 963), // excluded mapping
      transaction(8, 900, 964), // excluded upstream category
      transaction(9, -12000, 965), // never activates income
      transaction(10, 1200, 966), // never activates saving
      transaction(11, 1200, 967), // never activates liability matching
      transaction(12, 900, 960, { is_pending: true }),
      transaction(13, 900, 960, { is_group_parent: true }),
      transaction(14, 900, 960, { status: "delete_pending" }),
      transaction(15, 900, 960, { date: "2025-06-30" }),
      transaction(16, 900, 960, { date: "2026-07-02" }),
      transaction(17, 120, 960, { manual_account_id: null, plaid_account_id: 96 }),
      transaction(18, 240, 960, { manual_account_id: "synthetic-operating-cash" }),
    ],
  } as unknown as LunchMoneyData;
  return { config, data };
}
