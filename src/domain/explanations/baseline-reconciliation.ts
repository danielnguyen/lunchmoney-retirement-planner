import type { CurrentBaseline } from "../baseline/types";
import type { ProjectionInputs, ProjectionResult, DatedProjectionEventInput } from "../projection/types";
import { buildAnnualChartData, type DisplayMode } from "../projection/presentation";
import type { ExplanationDataSection } from "./types";

export const reconciliationTopics = ["income_history", "spending_history", "income_path", "funding", "accounts", "registered_room"] as const;
export type ReconciliationTopic = typeof reconciliationTopics[number];
const round = (value: number) => (Math.round((value + Number.EPSILON) * 100) + 0) / 100;
const safeDate = (value: string | undefined) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "Unavailable";
const source = (value: string | undefined) => value && ["local_configuration", "lunchmoney_derived", "canadian_reference"].includes(value) ? value : "unavailable";
const section = (title: string, description: string, rows: ExplanationDataSection["rows"]): ExplanationDataSection => ({
  title, description, columns: Object.keys(rows[0] ?? {}).map(key => ({ key, label: key.replace(/([A-Z])/g, " $1") })), rows,
});

// Use the derived audit's signed amounts and adjusted monthly averages verbatim.
// Aliases describe category/account placement, never source-system identifiers.
export function spendingHistorySections(b: CurrentBaseline, selected?: "essential" | "discretionary"): ExplanationDataSection[] {
  const kinds = ["essential", "discretionary"] as const;
  const categories = new Map<string, number>(), accounts = new Map<string, number>();
  const alias = (map: Map<string, number>, id: string) => {
    if (!map.has(id)) map.set(id, map.size + 1);
    return map.get(id)!;
  };
  return kinds.flatMap(kind => {
    const audit = kind === "essential" ? b.cashFlowAudit.essentialSpending : b.cashFlowAudit.discretionarySpending;
    const rows = audit.breakdown.map(row => ({
      classification: kind, category: alias(categories, row.categoryId), account: alias(accounts, row.accountId),
      accountTreatment: row.accountTreatment === "Historical spending only" ? "historical_spending_only"
        : row.accountTreatment === "Balance included" ? "balance_included" : "unavailable",
      trailingTotal: row.trailingTotal, transactionCount: row.transactionCount, monthlyAverage: row.monthlyAverage,
    }));
    if (selected && selected !== kind) return [];
    return [section(`Observed ${kind} spending`, "Historically observed nominal CAD in either requested mode, not current-day or projected spending. Signed refunds reduce spending. Transfers, excluded categories, balances and other classifications are omitted. The full saved window and configured trailing-month denominator are unchanged by projection year filters.", [{
      classification: kind, startDate: safeDate(b.transactionWindow.startDate), endDate: safeDate(b.transactionWindow.endDate),
      trailingMonths: b.transactionWindow.trailingMonths, trailingTotal: audit.trailingTotal,
      transactionCount: audit.transactionCount, monthlyAverage: audit.monthlyAverage,
      groupRoundingAdjustment: round(audit.trailingTotal - rows.reduce((sum, row) => sum + row.trailingTotal, 0)),
    }]), section(`Observed ${kind} category and account groups`, "Aliases are shared across essential and discretionary evidence. Historical-spending-only sources contribute no opening assets or liabilities. Group totals plus the summary rounding adjustment equal the signed total; derived monthly averages include the final-row rounding remainder.", rows)];
  });
}

// One safe representation shared by Explain and MCP. Never copy labels, IDs,
// arbitrary provenance text, configuration, or raw transactions across this seam.
export function baselineReconciliationSections(b: CurrentBaseline, inputs: ProjectionInputs, result: ProjectionResult, mode: DisplayMode, topic: ReconciliationTopic): ExplanationDataSection[] {
  if (topic === "spending_history") return spendingHistorySections(b);
  if (topic === "registered_room") return registeredRoomSections(inputs, result, mode);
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
  })), section("Projected inflow events", "Resolved future assumptions in today dollars; not observed historical income and not included in history annualization.", inputs.events.filter((event): event is DatedProjectionEventInput => event.direction === "inflow").map((event, index) => ({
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
      personalRetainedAsCash: simple ? s.personalRetainedAsCash : "Unavailable",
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
      planned: detail?.plannedFromAccount ?? 0, unallocated: detail?.unallocatedFromAccount ?? 0,
      sourceDifference: detail ? round(detail.plannedFromAccount - detail.sourceAccountDeposit - detail.redirectedOut - detail.unallocatedFromAccount) : 0,
      destinationDifference: detail ? round(detail.depositedIntoAccount - detail.sourceAccountDeposit - detail.redirectedIn - detail.surplusFundedDeposit) : 0,
      contributionDeposits: detail?.depositedIntoAccount ?? 0, cashFunded: detail?.cashFunded ?? 0, incomeWithheld: detail?.incomeWithheld ?? 0,
      plannedSourceDeposits: detail?.sourceAccountDeposit ?? 0, redirectedIn: detail?.redirectedIn ?? 0, redirectedOut: detail?.redirectedOut ?? 0,
      surplusFundedDeposits: detail?.surplusFundedDeposit ?? 0, automaticSweep: inputs.savingsPolicy.mode === "simple" ? view.accountSweepAllocations[account.id] ?? 0 : "Unavailable",
      reserveRedirected: inputs.savingsPolicy.mode === "simple" ? round((detail?.surplusFundedDeposit ?? 0) - (view.accountSweepAllocations[account.id] ?? 0)) : "Unavailable",
    };
  })))];
}

// Shared annual Explain table: regulatory room and its drivers remain nominal CAD.
export function registeredRoomSections(inputs: ProjectionInputs, result: ProjectionResult, mode: DisplayMode): ExplanationDataSection[] {
  const room = inputs.registeredAccountRoom;
  const opening = section("Registered room at projection start", "Opening room is the resolved as-of amount, not account market value or certified CRA room. Dates describe the supplied opening evidence. Regulatory amounts remain nominal CAD in either display basis.", [
    { pool: "tfsa", asOfDate: room ? safeDate(room.tfsa.startingAvailableRoom.effectiveDate) : "Unavailable", projectionStart: safeDate(inputs.startDate), openingRoom: room?.tfsa.startingAvailableRoom.amount ?? "Unavailable" },
    { pool: "rrsp", asOfDate: room ? safeDate(room.rrsp.startingAvailableDeductionRoom.effectiveDate) : "Unavailable", projectionStart: safeDate(inputs.startDate), openingRoom: room?.rrsp.startingAvailableDeductionRoom.amount ?? "Unavailable" },
  ]);
  if (!room) return [opening];
  const simple = inputs.savingsPolicy.mode === "simple";
  const rows = buildAnnualChartData(inputs, result, mode);
  const displayedViews = result.annual.map(point => point[mode]);
  return [opening, {
        title: "Annual registered room and routing",
        description:
          "Regulatory room, room-consuming deposits (TFSA/RRSP allowed) and RRSP generation drivers are nominal CAD; the earned-income rate is a fraction. Other contribution flows use the selected dollar basis. Simple-only fields are omitted in advanced mode; funding/accounts report those unavailable splits explicitly. Join accounts and funding by year on identical resolved inputs, basis and evidence fingerprint.",
        columns: [
          { key: "period", label: "Period" },
          { key: "year", label: "Year" },
          { key: "startDate", label: "Start date" },
          { key: "endDate", label: "End date" },
          { key: "status", label: "Status" },
          { key: "planned", label: "Planned" },
          { key: "allowed", label: "Allowed from planned routes" },
          {
            key: "surplusFunded",
            label: "Surplus funded",
          },
          { key: "actual", label: "Total actual" },
          { key: "cashFunded", label: "Cash funded" },
          { key: "incomeWithheld", label: "Income withheld" },
          { key: "accountDeposits", label: "Account deposits" },
          { key: "redirected", label: "Redirected" },
          { key: "unallocated", label: "Unallocated" },
          { key: "tfsaOpening", label: "TFSA opening" },
          { key: "tfsaNew", label: "TFSA new" },
          { key: "tfsaRestored", label: "TFSA withdrawal restored" },
          { key: "tfsaClosing", label: "TFSA closing" },
          { key: "tfsaAllowed", label: "TFSA allowed" },
          { key: "rrspOpening", label: "RRSP opening" },
          { key: "rrspPriorIncome", label: "RRSP prior eligible income" },
          { key: "rrspRate", label: "RRSP earned-income rate" },
          { key: "rrspCap", label: "RRSP annual cap" },
          { key: "rrspPensionAdjustment", label: "Pension adjustment" },
          { key: "rrspOtherReduction", label: "Other reduction" },
          { key: "rrspGross", label: "Gross generated" },
          { key: "rrspNew", label: "RRSP new" },
          { key: "rrspAllowed", label: "RRSP allowed" },
          { key: "rrspClosing", label: "RRSP closing" },
          { key: "tfsaRoomDifference", label: "TFSA room difference" },
          { key: "rrspRoomDifference", label: "RRSP room difference" },
          ...(simple
            ? [
                { key: "positiveCashAvailable", label: "Positive cash available" },
                { key: "personalPlanned", label: "Personal planned" },
                { key: "personalAllowed", label: "Personal invested" },
                { key: "personalUnallocated", label: "Personal unallocated" },
                { key: "personalRetainedAsCash", label: "Personal retained cash" },
                { key: "reservePlanned", label: "Reserve planned" },
                { key: "reserveFunded", label: "Reserve funded" },
                { key: "reserveRetained", label: "Reserve cash retained" },
                { key: "reserveRedirected", label: "Reserve invested" },
                { key: "reserveUnfunded", label: "Reserve unfunded" },
                { key: "workplacePlanned", label: "Workplace planned" },
                { key: "workplaceAllowed", label: "Workplace invested" },
                { key: "workplaceUnallocated", label: "Workplace unallocated" },
                { key: "unplannedCashRetained", label: "Unplanned cash retained" },
                { key: "totalInvestmentDeposits", label: "Investment deposits" },
              ]
            : []),
        ],
        rows: rows.map((row, index) => {
          const view = displayedViews[index]!;
          const tfsa = view.registeredAccountRoom.tfsa;
          const rrsp = view.registeredAccountRoom.rrsp;
          return {
            period: row.periodLabel,
            year: result.annual[index].calendarYear,
            startDate: result.annual[index].period.startDate,
            endDate: result.annual[index].period.endDate,
            status: result.annual[index].period.status,
            planned: row.plannedContributions,
            allowed: row.allowedContributions,
            surplusFunded: row.surplusFundedContributions,
            actual: row.actualContributions,
            cashFunded: row.cashFundedContributions,
            incomeWithheld: row.incomeWithheldContributions,
            accountDeposits: Object.values(
              view.accountContributionDetails,
            ).reduce(
              (total, detail) => total + detail.depositedIntoAccount,
              0,
            ),
            redirected: row.redirectedContributions,
            unallocated: row.unallocatedContributions,
            tfsaOpening: row.tfsaRoomOpening,
            tfsaNew: row.tfsaRoomNew,
            tfsaRestored: row.tfsaRoomWithdrawalRestored,
            tfsaClosing: row.tfsaRoomClosing,
            tfsaAllowed: row.tfsaAllowedContributions,
            rrspOpening: row.rrspRoomOpening,
            rrspPriorIncome: row.rrspPreviousYearEligibleEarnedIncome,
            rrspRate: row.rrspEarnedIncomeRate,
            rrspCap: row.rrspAnnualCap,
            rrspPensionAdjustment: row.rrspPensionAdjustment,
            rrspOtherReduction: row.rrspOtherRoomReduction,
            rrspGross: row.rrspGrossGeneratedRoom,
            rrspNew: row.rrspRoomNew,
            rrspAllowed: row.rrspAllowedContributions,
            rrspClosing: row.rrspRoomClosing,
            tfsaRoomDifference:
              tfsa.openingRoom +
              tfsa.annualNewRoom +
              tfsa.withdrawalRoomRestored -
              tfsa.allowedContributions -
              tfsa.closingRoom,
            rrspRoomDifference:
              rrsp.openingRoom +
              rrsp.annualNewRoom -
              rrsp.allowedContributions -
              rrsp.closingRoom,
            ...(simple
              ? {
                  positiveCashAvailable: row.positiveCashAvailable,
                  personalPlanned: row.personalPlanAmount,
                  personalAllowed: row.personalPlanAllowed,
                  personalUnallocated: row.personalPlanUnallocated,
                  personalRetainedAsCash: row.personalRetainedAsCash,
                  reservePlanned: row.reserveBuildingPlanAmount,
                  reserveFunded: row.reserveBuildingFunded,
                  reserveRetained: row.reserveCashRetained,
                  reserveRedirected: row.reservePlanRedirected,
                  reserveUnfunded: row.reservePlanUnfunded,
                  workplacePlanned: row.workplacePlanned,
                  workplaceAllowed: row.workplaceAllowed,
                  workplaceUnallocated: row.workplaceUnallocated,
                  unplannedCashRetained: row.unplannedCashRetained,
                  totalInvestmentDeposits: row.totalInvestmentDeposits,
                }
              : {}),
          };
        }),
      }];
}
