import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { buildAnnualChartData, buildAnnualLedgerData } from "@/src/domain/projection/presentation";
import { visibleLedgerColumns } from "@/src/domain/projection/asset-evidence";
import { buildExplanation } from "@/src/domain/explanations/build";
import { assetEvidenceInput, savedAssetEvidence } from "@/src/mcp/asset-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { simpleSavingsFixture } from "./fixtures/surplus";
import { renewalTreatment } from "./fixtures/mortgage-renewals";

function baseline() {
  const b = structuredClone(currentBaselineFixture), p = b.projectionInputs;
  p.endAge = 47.25; p.spendingPhases[0].endAge = 47.25;
  p.person.retirementAge = 42; p.person.employmentIncomePhases[0].endAge = 42;
  p.accounts.forEach(a => { a.label = "private duplicate"; });
  p.accounts[1].contributionPhases[0].endAge = 42;
  return b;
}

describe("saved asset presentation evidence", () => {
  it.each(["real", "nominal"] as const)("matches ordinary API and all shared visible cells in %s", async mode => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    const chart = buildAnnualChartData(api.inputs, api, mode), ledger = buildAnnualLedgerData(api.inputs, api, mode);
    const collect = (view: string, extra = {}) => {
      const first = savedAssetEvidence(b, { view, mode, ...extra });
      const rows = [...first.rows]; let next = first.nextOffset;
      const check = (page: typeof first) => {
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(16384);
        expect(JSON.stringify(page)).not.toMatch(/private|manual:|plaid:|accountId|projectionInputs|sourceDescription/);
        expect(page.fireMarkers.status).toBe("unavailable");
      };
      check(first);
      while (next !== null) { const page = savedAssetEvidence(b, { view, mode, ...extra, offset: next, evidenceFingerprint: first.evidenceFingerprint }); check(page); rows.push(...page.rows); next = page.nextOffset; }
      return { ...first, rows };
    };
    const accounts = collect("accounts");
    expect(accounts.rows.length).toBe(api.annual.length);
    accounts.rows.forEach((row, i) => {
      expect(row.cells).toEqual({ periodLabel: chart[i].periodLabel, ...Object.fromEntries(api.inputs.accounts.map((a, j) => [`account${j}`, chart[i][`account:${a.id}`]])), financialAssets: chart[i].financialAssets, goal: chart[i].goal });
      expect(row).toMatchObject({ startDate: api.annual[i].period.startDate, endDate: api.annual[i].period.endDate, periodStatus: api.annual[i].rrif.periodStatus, milestones: api.annual[i].milestones });
    });
    expect(accounts.columns.slice(1, 1 + api.inputs.accounts.length).map(c => c.label)).toEqual(api.inputs.accounts.map((_, i) => `Account ${i + 1}`));
    expect(collect("ledger").rows.map(r => r.cells)).toEqual(ledger.map(r => Object.fromEntries(visibleLedgerColumns(api.inputs).map(c => [c.key, r[c.key]]))));
    const doc = buildExplanation("annual-ledger", { baseline: b, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
    const section = doc.dataSections.find(s => s.title === "Displayed ledger data")!;
    expect(collect("ledger_explain").rows.map(r => r.cells)).toEqual(section.rows.map(r => Object.fromEntries(section.columns.map(c => [c.key, r[c.key] ?? null]))));
    for (const year of [2026, 2028, 2300]) {
      const allocation = collect("allocation", { selectedYear: year });
      const explain = buildExplanation("asset-allocation", { baseline: b, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: year });
      expect(allocation.rows.map(r => r.cells)).toEqual(explain.dataSections[0].rows);
      expect(allocation.resolvedYear).toBe(year === 2300 ? api.annual.at(-1)!.calendarYear : year);
    }
    expect(b).toEqual(before);
  });

  it("preserves conditional columns, zero assets, partial and stopped periods", () => {
    const b = baseline();
    expect(savedAssetEvidence(b, { view: "ledger" }).columns.some(c => c.key === "personalPlanAmount")).toBe(false);
    const simple = baseline(); simple.projectionInputs = simpleSavingsFixture(24);
    simple.projectionInputs.accounts.find(a => a.id === "plaid:personal-tfsa")!.contributionPhases[0].contributionRule = "tfsa_only";
    expect(savedAssetEvidence(simple, { view: "ledger" }).columns.some(c => c.key === "personalPlanAmount")).toBe(true);
    b.projectionInputs.person.retirementAge = 40;
    b.projectionInputs.person.employmentIncomePhases = [];
    b.projectionInputs.accounts.forEach(a => { a.openingBalance = 0; a.contributionPhases = []; });
    expect(savedAssetEvidence(b, { view: "allocation", selectedYear: 2026 })).toMatchObject({ status: "zero_financial_assets", financialAssets: 0, rows: [
      { cells: { value: 0, percentage: 0 }, chartVisible: false, chartPercentage: 0 },
      { cells: { value: 0, percentage: 0 }, chartVisible: false, chartPercentage: 0 },
      { cells: { value: 0, percentage: 0 }, chartVisible: false, chartPercentage: 0 },
    ] });
    b.projectionInputs.accounts[0].openingBalance = 10000;
    b.projectionInputs.liabilities = [{ id: "private-debt", label: "private debt", origin: "lunchmoney", openingBalance: 200000,
      balanceAsOf: "2026-07-01", role: null, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 1150,
      treatment: renewalTreatment() }];
    const stopped = savedAssetEvidence(b, { view: "ledger" });
    expect(stopped.completion).toBe("stopped_unfunded_liability");
    expect(stopped.rows.at(-1)?.periodStatus).toBe("stopped_incomplete");
  });

  it("binds continuation to sources and every selector, rejects overrides and returns missing evidence", () => {
    const b = baseline(), first = savedAssetEvidence(b, { view: "accounts" });
    for (const change of [{ view: "ledger" }, { mode: "nominal" }, { fromYear: 2027 }, { throughYear: 2028 }])
      expect(() => savedAssetEvidence(b, { view: "accounts", ...change, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    const allocation = savedAssetEvidence(b, { view: "allocation", selectedYear: 2027 });
    expect(() => savedAssetEvidence(b, { view: "allocation", selectedYear: 2028, evidenceFingerprint: allocation.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.trailingMonths = 6; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedAssetEvidence(b, { view: "accounts", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
    expect(savedAssetEvidence(b, { view: "ledger", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    for (const args of [{ view: "accounts", offset: 4 }, { view: "ledger", inputs: {} }, { view: "ledger", fromYear: 2028, throughYear: 2027 }, { view: "allocation" }, { view: "allocation", selectedYear: 2027, fromYear: 2027 }, { view: "ledger", selectedYear: 2027 }]) expect(assetEvidenceInput.safeParse(args).success).toBe(false);
  });
});
