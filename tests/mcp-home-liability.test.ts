import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { buildExplanation } from "@/src/domain/explanations/build";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { homeLiabilityEvidenceInput, savedHomeLiabilityEvidence } from "@/src/mcp/home-liability-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { mortgageRenewalInputs } from "./fixtures/mortgage-renewals";

function baseline() {
  const b = structuredClone(currentBaselineFixture);
  b.projectionInputs = mortgageRenewalInputs();
  b.projectionInputs.endAge = 45.25;
  b.projectionInputs.annualInflation = .023;
  b.projectionInputs.liabilities.push({ ...structuredClone(b.projectionInputs.liabilities[0]), id: "synthetic-private-debt", label: "synthetic-private-label", role: null,
    openingBalance: 1000, treatment: { mode: "payoff_at_projection_start" } });
  return b;
}

describe("saved home and liability evidence", () => {
  it.each(["real", "nominal"] as const)("matches normal API, chart, retirement and every loan Explain row in %s", async mode => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    const chart = buildAnnualChartData(api.inputs, api, mode);
    const explain = buildExplanation("liability-schedule", { baseline: b, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
    const expected = explain.dataSections.find(s => s.title === "Annual liability schedule")!.rows;
    for (const view of ["annual", "loans"] as const) {
      const first = savedHomeLiabilityEvidence(b, { view, mode }), rows = [...first.rows];
      let next = first.nextOffset;
      expect(next).toBe(4);
      while (next !== null) {
        const page = savedHomeLiabilityEvidence(b, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        rows.push(...page.rows); next = page.nextOffset;
      }
      expect(first).toMatchObject({ residenceStatus: "configured", linkedMortgage: 1 });
      if (view === "annual") rows.forEach((row, i) => {
        for (const key of ["residenceValue", "mortgageBalance", "homeEquity", "otherLiabilities", "totalLiabilities", "liabilityCashPayment", "liabilityInterest", "liabilityPrincipal", "liabilityLumpSumPrincipal"] as const) expect(row[key]).toBe(chart[i][key]);
        expect(row.startDate).toBe(api.annual[i].period.startDate);
        expect(row.endDate).toBe(api.annual[i].period.endDate);
        expect(row.periodStatus).toBe(api.annual[i].rrif.periodStatus);
      });
      else rows.forEach((row, i) => {
        expect(row.explain).toEqual({ ...expected[i], liability: `Loan ${Number(row.loan)}` });
        expect(row.payoffDate).toBe(api.liabilityPayoffDates[api.inputs.liabilities[Number(row.loan) - 1].id] ?? null);
        const debt = row.explain as Record<string, number>;
        expect(Math.abs(debt.regularPayment - debt.interest - debt.principal)).toBeLessThanOrEqual(.011);
        expect(Math.abs(debt.openingPrincipal + debt.interest - debt.regularPayment - debt.lumpSums - debt.closingBalance)).toBeLessThanOrEqual(.011);
      });
      expect(savedHomeLiabilityEvidence(b, { view, mode, fromYear: 2027, throughYear: 2027 }).rows).toEqual(rows.filter(r => r.year === 2027));
      expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
      for (const marker of ["synthetic-private", "synthetic-mortgage", "projectionInputs", "sourceDescription", "accountId"]) expect(JSON.stringify(first)).not.toContain(marker);
    }
    const snapshot = savedHomeLiabilityEvidence(b, { view: "retirement", mode }).rows[0];
    expect(snapshot).toMatchObject({ calendarDate: api.retirementSnapshot.calendarDate, homeEquity: api.retirementSnapshot[mode].balances.homeEquity,
      totalLiabilities: api.retirementSnapshot[mode].balances.totalLiabilities, retirementFundingAssets: api.retirementSnapshot[mode].balances.retirementFundingAssets });
    const terms = savedHomeLiabilityEvidence(b, { view: "terms", loan: 1 });
    expect(terms.rows.map(r => r.kind)).toEqual(["contractual", "contractual", "assumed"]);
    expect(terms.rows.map(r => r.monthlyEquivalent)).toEqual([1150, 1350, 1300]);
    expect(b).toEqual(before);
  }, 30000);

  it("preserves no residence, no linked mortgage, zero debt, unavailable selection and stopped periods", () => {
    const b = baseline();
    b.projectionInputs.liabilities = [];
    expect(savedHomeLiabilityEvidence(b, { view: "annual" })).toMatchObject({ residenceStatus: "configured", linkedMortgage: null });
    b.projectionInputs.nonFinancialAssets = [];
    expect(savedHomeLiabilityEvidence(b, { view: "annual" })).toMatchObject({ residenceStatus: "no_residence", linkedMortgage: null });
    expect(savedHomeLiabilityEvidence(b, { view: "loans" })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    const stopped = baseline();
    stopped.projectionInputs.accounts[0].openingBalance = 3000;
    stopped.projectionInputs.person.retirementAge = 40;
    stopped.projectionInputs.person.employmentIncomePhases = [];
    expect(savedHomeLiabilityEvidence(stopped, { view: "annual" })).toMatchObject({ completion: "stopped_unfunded_liability" });
    const rows = savedHomeLiabilityEvidence(stopped, { view: "annual" }).rows;
    expect(rows.at(-1)?.periodStatus).toBe("stopped_incomplete");
    const zero = baseline(); zero.projectionInputs.liabilities[0].openingBalance = 0; zero.projectionInputs.liabilities[0].treatment = { mode: "zero_balance" };
    expect(savedHomeLiabilityEvidence(zero, { view: "loans", loan: 1 }).rows[0]).toMatchObject({ treatment: "zero_balance", explain: null, closingBalance: 0 });
    for (const args of [{ view: "annual", fromYear: 2300 }, { view: "loans", loan: 999 }, { view: "retirement", fromYear: 2300 }]) expect(savedHomeLiabilityEvidence(b, args)).toMatchObject({ status: "no_matching_evidence", rows: [] });
  });

  it("binds saved plan, source window and selectors and rejects unsupported inputs", () => {
    const b = baseline(), first = savedHomeLiabilityEvidence(b, { view: "loans" });
    for (const selection of [{ mode: "nominal" }, { view: "annual" }, { loan: 1 }, { fromYear: 2027 }, { throughYear: 2027 }]) expect(() => savedHomeLiabilityEvidence(b, { view: "loans", ...selection, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedHomeLiabilityEvidence(b, { view: "loans", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
    for (const args of [{ view: "annual", offset: 4 }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "annual", inputs: {} }, { view: "annual", loan: 1 }, { view: "terms", mode: "real" }, { view: "terms", fromYear: 2027 }]) expect(homeLiabilityEvidenceInput.safeParse(args).success).toBe(false);
  });
});
