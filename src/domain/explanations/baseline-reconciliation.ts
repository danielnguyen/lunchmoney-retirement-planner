import type { CurrentBaseline } from "../baseline/types";
import type { ProjectionInputs, ProjectionResult } from "../projection/types";
import type { DisplayMode } from "../projection/presentation";
import type { ExplanationDataSection } from "./types";

export const reconciliationTopics = ["income_history", "income_path", "funding", "accounts"] as const;
export type ReconciliationTopic = typeof reconciliationTopics[number];
const round = (value: number) => (Math.round((value + Number.EPSILON) * 100) + 0) / 100;
const safeDate = (value: string | undefined) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "Unavailable";
const source = (value: string | undefined) => value && ["local_configuration", "lunchmoney_derived", "canadian_reference"].includes(value) ? value : "unavailable";
const section = (title: string, description: string, rows: ExplanationDataSection["rows"]): ExplanationDataSection => ({
  title, description, columns: Object.keys(rows[0] ?? {}).map(key => ({ key, label: key.replace(/([A-Z])/g, " $1") })), rows,
});

// One safe representation shared by Explain and MCP. Never copy labels, IDs,
// arbitrary provenance text, configuration, or raw transactions across this seam.
export function baselineReconciliationSections(b: CurrentBaseline, inputs: ProjectionInputs, result: ProjectionResult, mode: DisplayMode, topic: ReconciliationTopic): ExplanationDataSection[] {
  if (topic === "income_history") {
    const audit = b.cashFlowAudit.income, window = b.transactionWindow;
    const monthly: ExplanationDataSection["rows"] = [];
    if (audit.history) {
      let month = window.startDate.slice(0, 7);
      while (month <= window.endDate.slice(0, 7)) {
        const [year, number] = month.split("-").map(Number);
        const first = `${month}-01`, last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
        const rows = audit.history.filter(row => row.month === month && row.treatment === "included_income");
        monthly.push({ month, startDate: first < window.startDate ? window.startDate : first,
          endDate: last > window.endDate ? window.endDate : last,
          coverage: first < window.startDate || last > window.endDate ? "partial_month" : "whole_month_window",
          signedNetCash: round(rows.reduce((sum, row) => sum + row.signedNetCash, 0)),
          groupRoundingAdjustment: round(round(rows.reduce((sum, row) => sum + row.signedNetCash, 0)) - rows.reduce((sum, row) => sum + round(row.signedNetCash), 0)),
          transactionCount: rows.reduce((sum, row) => sum + row.transactionCount, 0) });
        month = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
      }
    }
    return [section("Income annualization", "Observed signed base-currency cash; rounded monthly average × 12 feeds live-baseline phases. Partial months do not change the configured denominator.", [{
      startDate: safeDate(window.startDate), endDate: safeDate(window.endDate), trailingMonths: window.trailingMonths,
      signedNetCash: audit.trailingTotal, transactionCount: audit.transactionCount, monthlyAverage: audit.monthlyAverage,
      annualizedNetCash: round(audit.monthlyAverage * 12),
      monthlyRoundingAdjustment: audit.history ? round(audit.trailingTotal - monthly.reduce((sum, row) => sum + Number(row.signedNetCash), 0)) : "Unavailable", skippedRecords: audit.skippedRecords ?? "Unavailable",
      datedHistory: audit.history ? "available" : "unavailable", recurrence: "unknown", taxability: "unknown",
    }]), section("Observed monthly income", "Zero means no included posted income in this window, not proof of a complete source feed. History is observed nominal CAD, independent of projection dollar mode. Group rounding adjustment plus displayed included groups equals the monthly total; monthly rounding adjustment plus displayed months equals the full-window total.", monthly),
    section("Observed mapped groups", "Generic group numbers identify account/category placement within this response only. Transfers and exclusions do not feed income. Pending, duplicate, group-parent and deletion-pending records are skipped before grouping. Recurrence, payroll versus one-off, and taxability remain unknown even within an income group.", (audit.history ?? []).map(row => ({ month: row.month, group: row.group, treatment: row.treatment, transactionCount: row.transactionCount, signedNetCash: round(row.signedNetCash), recurrence: "unknown", taxability: "unknown" })))];
  }
  if (topic === "income_path") return [section("Resolved employment phases", "Projected today-dollar net cash, separate from observed history. Starts inclusive, ends exclusive. No historical deposit is classified as recurring or taxable.", inputs.person.employmentIncomePhases.map((phase, index) => {
    const provenance = b.provenance[`person.employmentIncomePhases.${phase.id}.annualNetCashToday`];
    const saved = b.projectionInputs.person.employmentIncomePhases.find(p => p.id === phase.id);
    return { phase: index + 1, startAge: phase.startAge, endAge: phase.endAge,
      activeAtStart: inputs.person.currentAge >= phase.startAge && inputs.person.currentAge < phase.endAge ? "yes" : "no",
      annualNetCashToday: phase.annualNetCashToday, annualGrowth: phase.annualGrowth,
      source: saved?.annualNetCashToday !== phase.annualNetCashToday ? "temporary_override" : source(provenance?.sourceType),
      effectiveDate: safeDate(provenance?.effectiveDate), evidence: "projected" };
  })), section("Projected inflow events", "Resolved future assumptions in today dollars; not observed historical income and not included in history annualization.", inputs.events.filter(event => event.direction === "inflow").map((event, index) => ({
    event: index + 1, calendarYear: event.calendarYear, month: event.month, amountToday: event.amountToday,
    destination: event.targetAccountId ? `Account ${inputs.accounts.findIndex(a => a.id === event.targetAccountId) + 1}` : "budget",
    evidence: "projected", source: "resolved_configuration",
  })))];
  if (topic === "funding") return [section("Annual funding bridge", "Resolved annual output in the selected dollar basis. Actual contributions includes surplus funded; never add that subset again. Personal/workplace/reserve/sweep splits require simple policy; unavailable is distinct from zero. Cash-funded deposits are internal transfers, not new income.", result.annual.map(point => {
    const view = point[mode], s = view.savingsPolicy, simple = inputs.savingsPolicy.mode === "simple";
    return { year: point.calendarYear, startDate: point.period.startDate, endDate: point.period.endDate, status: point.period.status,
      employmentNetCash: view.income.employment, otherIncome: round(view.income.total - view.income.employment), withdrawals: view.withdrawals.total,
      actualContributions: view.contributions.total, surplusFundedContributions: view.contributions.surplusFunded,
      planned: view.contributions.planned, allowed: view.contributions.allowed, unallocated: view.contributions.unallocated,
      cashFunded: view.contributions.cashFunded, incomeWithheld: view.contributions.incomeWithheld,
      personalPlanned: simple ? s.personalPlanned : "Unavailable", personalDeposits: simple ? s.personalAllowed : "Unavailable",
      workplacePlanned: simple ? s.workplacePlanned : "Unavailable", workplaceDeposits: simple ? s.workplaceAllowed : "Unavailable",
      reserveFunded: simple ? s.reserveFunded : "Unavailable", reserveRetained: simple ? s.reserveRetainedAsCash : "Unavailable",
      reserveRedirected: simple ? s.reserveRedirected : "Unavailable", automaticSweep: simple ? s.unplannedCashSwept : "Unavailable",
      retainedUnplannedCash: simple ? s.unplannedCashRetained : "Unavailable", positiveCashAvailable: simple ? s.positiveCashAvailable : "Unavailable",
      essential: view.outflows.essential, discretionary: view.outflows.discretionary, liabilityCashPayment: view.outflows.liabilityCashPayment,
      oneTimeOutflows: view.outflows.oneTime, tax: view.outflows.tax, unmetSpending: view.outflows.unmetSpending,
    };
  }))];
  return [section("Annual account bridge", "Resolved movements in the selected dollar basis. Deposits include contribution deposits plus other cash/event receipts; contributions and their funding splits are subsets. Withdrawals include internal cash funding. Inflation adjustment restates opening balances in today dollars; rounding adjustment contains only component rounding to cents. Do not sum transfers as external income.", result.annual.flatMap(point => inputs.accounts.map((account, index) => {
    const view = point[mode], bridge = point.accountBalanceBridge?.[mode][account.id], detail = view.accountContributionDetails[account.id];
    const difference = bridge ? round(bridge.opening + bridge.deposits + bridge.returns - bridge.withdrawals + bridge.inflationAdjustment + bridge.roundingAdjustment - bridge.closing) : null;
    return { year: point.calendarYear, startDate: point.period.startDate, endDate: point.period.endDate, status: point.period.status,
      account: index + 1, type: account.type, opening: bridge?.opening ?? "Unavailable", closing: view.accountBalances[account.id],
      deposits: bridge?.deposits ?? "Unavailable", withdrawals: bridge?.withdrawals ?? "Unavailable", returns: bridge?.returns ?? "Unavailable",
      inflationAdjustment: bridge?.inflationAdjustment ?? "Unavailable", roundingAdjustment: bridge?.roundingAdjustment ?? "Unavailable", difference: difference ?? "Unavailable",
      reconciled: difference === null ? "unavailable" : Math.abs(difference) <= .01 ? "yes" : "no",
      contributionDeposits: detail?.depositedIntoAccount ?? 0, cashFunded: detail?.cashFunded ?? 0, incomeWithheld: detail?.incomeWithheld ?? 0,
      plannedSourceDeposits: detail?.sourceAccountDeposit ?? 0, redirectedIn: detail?.redirectedIn ?? 0, redirectedOut: detail?.redirectedOut ?? 0,
      surplusFundedDeposits: detail?.surplusFundedDeposit ?? 0, automaticSweep: inputs.savingsPolicy.mode === "simple" ? view.accountSweepAllocations[account.id] ?? 0 : "Unavailable",
      reserveRedirected: inputs.savingsPolicy.mode === "simple" ? round((detail?.surplusFundedDeposit ?? 0) - (view.accountSweepAllocations[account.id] ?? 0)) : "Unavailable",
    };
  })))];
}
