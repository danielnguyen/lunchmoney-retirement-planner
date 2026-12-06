import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { buildExplanation } from "@/src/domain/explanations/build";
import { outflowEvidenceInput, savedOutflowEvidence } from "@/src/mcp/outflow-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { renewalTreatment } from "./fixtures/mortgage-renewals";

function baseline() {
  const b = structuredClone(currentBaselineFixture), p = b.projectionInputs;
  p.endAge = 46.25; p.spendingPhases[0].endAge = 46.25; p.person.retirementAge = 42;
  p.person.employmentIncomePhases[0].endAge = 42;
  p.accounts[1].contributionPhases[0].endAge = 42;
  p.accounts[1].label = "private account";
  p.accounts[1].contributionPhases[0].label = "private saving";
  p.accounts.push({ ...structuredClone(p.accounts[1]), id: "private-workplace", contributionPhases: [{ ...p.accounts[1].contributionPhases[0], funding: "income_withheld" }] });
  p.liabilities = [{ id: "private-debt", label: "private debt", origin: "lunchmoney", openingBalance: 20000,
    balanceAsOf: "2026-07-01", role: null, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 1150,
    treatment: { ...renewalTreatment(), lumpSumPayments: [{ date: "2027-02-01", amount: 1000 }] } }];
  p.events = [{ id: "private-event", label: "private event", direction: "outflow", calendarYear: 2027, month: 9, amountToday: 1234 },
    { id: "private-bill", label: "private bill", direction: "outflow", amountNominal: 100,
      schedule: { cadence: "monthly", firstDate: "2026-07-31", endDate: "2029-02-28" } }];
  return b;
}
const sections = { explain: "Data behind this chart", expense_rules: "Fixed expense rules", expense_payments: "Scheduled expense payments",
  contributions: "Contribution phase amounts by period", cash_contributions: "Cash-funded contributions by period",
  active_funding: "Active contribution funding", contribution_phases: "Resolved contribution path" } as const;

describe("saved cash outflow evidence", () => {
  it.each(["real", "nominal"] as const)("matches API/chart and every supported Explain cell in %s", async mode => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json(), chart = buildAnnualChartData(api.inputs, api, mode);
    const collect = (view: string) => {
      const first = savedOutflowEvidence(b, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) { const page = savedOutflowEvidence(b, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...page.rows); next = page.nextOffset; }
      expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
      expect(JSON.stringify(first)).not.toMatch(/private|manual:|plaid:|accountId|projectionInputs|sourceDescription/);
      return rows;
    };
    collect("annual").forEach((row, i) => {
      const flow = row.outflow as Record<string, number>;
      for (const key of ["essential", "discretionary", "liabilityCashPayment", "oneTime", "tax", "contributions", "totalCashOutflow"]) expect(flow[key]).toBe(chart[i][key]);
      expect(flow.totalCashOutflow).toBeCloseTo(Number(row.requiredOutflow) - Number(row.unmetRequiredOutflow) - Number(row.unmetSpending), 1);
      expect(row).toMatchObject({ startDate: api.annual[i].period.startDate, endDate: api.annual[i].period.endDate, periodStatus: api.annual[i].rrif.periodStatus,
        liabilityInterest: api.annual[i][mode].outflows.liabilityInterest, liabilityPrincipal: api.annual[i][mode].outflows.liabilityPrincipal,
        liabilityLumpSumPrincipal: api.annual[i][mode].outflows.liabilityLumpSumPrincipal, incomeWithheldContributions: api.annual[i][mode].contributions.incomeWithheld });
    });
    // Replace only presentation labels in the ordinary API result for cell parity.
    api.inputs.accounts.forEach((account, i) => { account.label = `Account ${i + 1}`; account.contributionPhases.forEach((phase, j) => { phase.label = `Account ${i + 1} contribution phase ${j + 1}`; }); });
    api.inputs.events.forEach((event, i) => { event.label = `Event ${i + 1}`; });
    api.annual.forEach(p => { for (const [id, labels] of Object.entries(p.contributionPhaseLabels)) {
      const account = api.inputs.accounts.find(a => a.id === id)!;
      p.contributionPhaseLabels[id] = labels.map(() => account.contributionPhases[0].label);
    } });
    const doc = buildExplanation("annual-outflows", { baseline: b, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
    for (const [view, title] of Object.entries(sections)) {
      const section = doc.dataSections.find(s => s.title === title)!;
      expect(collect(view).map(r => r.explain)).toEqual(section.rows.map(r => Object.fromEntries(section.columns.map(c => [c.key, r[c.key]]))));
    }
    expect(api.annual.some(p => p[mode].outflows.liabilityLumpSumPrincipal > 0)).toBe(true);
    expect(api.annual.some(p => p[mode].contributions.incomeWithheld > 0)).toBe(true);
    expect(api.annual.some(p => p[mode].contributions.cashFunded > 0)).toBe(true);
    expect(b).toEqual(before);
  }, 30000);

  it("binds sources and selectors, bounds continuation, and preserves unavailable/stopped periods", () => {
    const b = baseline(), first = savedOutflowEvidence(b, { view: "annual" });
    for (const change of [{ view: "expense_payments" }, { mode: "nominal" }, { fromYear: 2027 }, { throughYear: 2028 }])
      expect(() => savedOutflowEvidence(b, { view: "annual", ...change, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.trailingMonths = 6; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedOutflowEvidence(b, { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
    expect(savedOutflowEvidence(b, { view: "expense_payments", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    for (const args of [{ view: "annual", offset: 4 }, { view: "annual", inputs: {} }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "active_funding", fromYear: 2027 }]) expect(outflowEvidenceInput.safeParse(args).success).toBe(false);
    const stopped = baseline(); stopped.projectionInputs.person.retirementAge = 40; stopped.projectionInputs.person.employmentIncomePhases = [];
    stopped.projectionInputs.accounts.forEach(a => { a.openingBalance = a.type === "cash" ? 10000 : 0; a.contributionPhases = []; });
    const result = savedOutflowEvidence(stopped, { view: "annual" });
    expect(result.completion).toBe("stopped_unfunded_liability");
    expect(result.rows.at(-1)?.periodStatus).toBe("stopped_incomplete");
  });
});
