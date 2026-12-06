import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { buildExplanation } from "@/src/domain/explanations/build";
import { fundingExplainRow } from "@/src/domain/projection/funding-evidence";
import { fundingEvidenceInput, savedFundingEvidence } from "@/src/mcp/funding-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";

function baseline() {
  const b = structuredClone(currentBaselineFixture), p = b.projectionInputs;
  p.endAge = 46;
  p.spendingPhases[0].endAge = 46;
  p.accounts.forEach(a => { a.contributionPhases = []; });
  p.person.retirementAge = 42;
  const phase = p.person.employmentIncomePhases[0];
  p.person.employmentIncomePhases = [{ ...phase, label: "private employer", endAge: 41 },
    { ...phase, id: "private-second", label: "private employer", startAge: 41, endAge: 42, annualNetCashToday: 50000 }];
  p.events = [{ id: "private-receipt", label: "private receipt", calendarYear: 2027, month: 9, amountToday: 1234, direction: "inflow" }];
  return b;
}

describe("saved annual funding", () => {
  it("matches normal API, chart and Explain in both bases with safe distinct phase identities", async () => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    for (const mode of ["real", "nominal"] as const) {
      const chart = buildAnnualChartData(api.inputs, api, mode);
      const table = buildExplanation("annual-funding", { baseline: b, inputs: structuredClone(api.inputs), projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 }).dataSections.find(s => s.title === "Data behind this chart")!;
      expect(table.rows).toEqual(chart.map(fundingExplainRow));
      const first = savedFundingEvidence(b, { view: "annual", mode }), rows = [...first.rows];
      let next = first.nextOffset;
      while (next !== null) {
        const page = savedFundingEvidence(b, { view: "annual", mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        rows.push(...page.rows); next = page.nextOffset;
      }
      expect(rows).toHaveLength(api.annual.length);
      rows.forEach((r, i) => {
        const { employmentPhase: _phase, ...expected } = fundingExplainRow(chart[i]); void _phase;
        expect(r.funding).toMatchObject(expected);
        expect(r).toMatchObject({ externalIncome: api.annual[i][mode].income.total, assetWithdrawals: api.annual[i][mode].withdrawals.total,
          startDate: api.annual[i].period.startDate, endDate: api.annual[i].period.endDate, periodStatus: api.annual[i].rrif.periodStatus });
        expect(r.funding!.grossCashInflow).toBeCloseTo(r.externalIncome! + r.assetWithdrawals!, 2);
        expect(r.funding!.netCashAvailable).toBeCloseTo(r.funding!.grossCashInflow - r.funding!.tax, 2);
        expect(savedFundingEvidence(b, { view: "explain", mode, fromYear: r.year, throughYear: r.year }).rows[0].explain).toEqual(r.funding);
      });
      expect(rows[1].funding!.employmentPhase).toBe("Employment phase 1 → Employment phase 2");
      expect(rows.some(r => r.funding!.otherIncome > 0)).toBe(true);
      expect(rows.some(r => r.assetWithdrawals! > 0)).toBe(true);
      expect(rows.some(r => r.periodStatus === "partial_period")).toBe(true);
      expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
      expect(JSON.stringify(first)).not.toMatch(/private|manual:|plaid:|accountId|projectionInputs/);
    }
    expect(b).toEqual(before);
  });
  it("requires stable source and selector identity and returns unavailable ranges", () => {
    const b = baseline(), first = savedFundingEvidence(b, { view: "annual" });
    for (const change of [{ view: "explain" }, { mode: "nominal" }, { fromYear: 2027 }, { throughYear: 2028 }])
      expect(() => savedFundingEvidence(b, { view: "annual", ...change, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    b.dataThrough = "2027-01-01";
    expect(() => savedFundingEvidence(b, { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    expect(savedFundingEvidence(b, { view: "annual", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    for (const args of [{ view: "annual", offset: 4 }, { view: "annual", inputs: {} }, { view: "annual", fromYear: 2028, throughYear: 2027 }]) expect(fundingEvidenceInput.safeParse(args).success).toBe(false);
  });
});
