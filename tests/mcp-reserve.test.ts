import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { buildExplanation } from "@/src/domain/explanations/build";
import { reserveEvidenceInput, savedReserveEvidence } from "@/src/mcp/reserve-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { simpleSavingsFixture } from "./fixtures/surplus";

function baseline(months = 62) {
  const b = structuredClone(currentBaselineFixture);
  b.projectionInputs = simpleSavingsFixture(months);
  b.projectionInputs.annualInflation = .023;
  return b;
}

describe("saved reserve evidence", () => {
  it.each([true, false])("matches API, chart and annual Explain with overlapping roles=%s", async overlap => {
    const b = baseline(), p = b.projectionInputs;
    if (p.savingsPolicy.mode !== "simple") throw new Error("Expected simple fixture");
    p.savingsPolicy.operatingCashTarget = { targetToday: 2000, indexingRate: .02 };
    p.savingsPolicy.unplannedCash = "sweep_above_targets";
    p.surplusAllocation.targetCashReserveToday = 100000;
    if (!overlap) {
      p.savingsPolicy.reserveAccountIds = ["manual:reserve-refill"];
      p.surplusAllocation.reserveAccountIds = ["manual:reserve-refill"];
    }
    const before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    for (const mode of ["real", "nominal"] as const) {
      const chart = buildAnnualChartData(p, api, mode);
      const explanation = buildExplanation("surplus-allocation", { baseline: b, inputs: p, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
      const table = explanation.dataSections.find(s => s.title === "Annual explicit savings and retained cash")!;
      const first = savedReserveEvidence(b, { view: "annual", mode });
      expect(first.operatingCashIsReserveMember).toBe(overlap);
      const rows = [...first.rows]; let next = first.nextOffset;
      expect(next).toBe(4);
      while (next !== null) {
        const page = savedReserveEvidence(b, { view: "annual", mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        rows.push(...page.rows); next = page.nextOffset;
      }
      expect(rows).toHaveLength(api.annual.length);
      rows.forEach((r, i) => {
        expect(r).toMatchObject({ periodLabel: chart[i].periodLabel, startDate: api.annual[i].period.startDate, endDate: api.annual[i].period.endDate,
          snapshots: { reserveTarget: chart[i].surplusReserveTarget, operatingCashTarget: chart[i].operatingCashTarget,
            operatingCashBalance: chart[i].operatingCashBalance, combinedReserveTarget: chart[i].combinedReserveTarget,
            combinedReserveBalance: chart[i].combinedReserveBalance, operatingTargetUnfunded: chart[i].operatingTargetUnfunded, reserveTargetUnfunded: chart[i].reserveTargetUnfunded },
          flows: { generated: chart[i].surplusGenerated, reserveRefill: chart[i].surplusReserveRefill, retainedAsCash: chart[i].surplusRetainedAsCash, redirected: chart[i].surplusRedirected } });
        const year = api.annual[i].calendarYear;
        expect(savedReserveEvidence(b, { view: "explain", mode, fromYear: year, throughYear: year }).rows[0].explain).toEqual(table.rows[i]);
      });
      expect(chart.some(r => r.reserveTargetUnfunded > 0)).toBe(true);
      expect(chart.some(r => r.unplannedCashSwept > 0)).toBe(true);
      expect(rows.at(-1)?.periodStatus).toBe("partial_period");
      const accounts = savedReserveEvidence(b, { view: "accounts", mode, fromYear: 2026, throughYear: 2026 });
      expect(accounts.rows[0]).toMatchObject({ account: 1, operating: true, reserveMember: overlap });
      for (const page of [first, accounts]) {
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(16384);
        for (const marker of ["manual:", "plaid:", "projection:", "Operating cash", "accountId", "projectionInputs"]) expect(JSON.stringify(page)).not.toContain(marker);
      }
    }
    expect(b).toEqual(before);
  }, 30000);

  it("keeps advanced fields unavailable and preserves retained cash", () => {
    const b = baseline(14), p = b.projectionInputs;
    p.savingsPolicy = { mode: "advanced" };
    p.contributionWaterfall = { mode: "fixed_source_compatibility", routes: [], surplusDestinationAccountIds: [] };
    p.surplusAllocation.excess = { mode: "retain_as_cash" };
    const api = calculateProjection(p), page = savedReserveEvidence(b, { view: "annual" });
    expect(page).toMatchObject({ simpleEvidenceAvailable: false, operatingCashIsReserveMember: null });
    expect(page.rows[0]).toMatchObject({ snapshots: { operatingCashTarget: null, combinedReserveBalance: null, reserveTargetUnfunded: null }, flows: { simple: null, retainedAsCash: api.annual[0].real.surplusAllocation.retainedAsCash } });
    expect(Object.keys(savedReserveEvidence(b, { view: "explain" }).rows[0].explain as object)).toHaveLength(6);
    expect(savedReserveEvidence(b, { view: "annual", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
  });

  it("rejects changed saved inputs, source window and selectors, and requires continuation identity", () => {
    const b = baseline(), first = savedReserveEvidence(b, { view: "annual" });
    for (const selection of [{ mode: "nominal" }, { view: "explain" }, { fromYear: 2027 }, { throughYear: 2027 }])
      expect(() => savedReserveEvidence(b, { view: "annual", ...selection, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedReserveEvidence(b, { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
    for (const args of [{ view: "annual", offset: 4 }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "annual", inputs: {} }, { view: "annual", offset: -1 }]) expect(reserveEvidenceInput.safeParse(args).success).toBe(false);
  });
});
