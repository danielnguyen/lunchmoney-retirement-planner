import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { savedTaxableEvidence, taxableEvidenceInput } from "@/src/mcp/taxable-evidence";
import { taxableAmounts, taxableAmountFields, taxableExplainRows } from "@/src/domain/projection/taxable-evidence";
import { buildExplanation } from "@/src/domain/explanations/build";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { taxableBaseline } from "./fixtures/taxable";

describe("saved taxable evidence", () => {
  it("reproduces normal API snapshots, flows, account rows, nominal Explain and assumptions", async () => {
    const b = taxableBaseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json(), annual = api.nonRegisteredTaxation.annual;
    expect(annual[0].periodStatus).toBe("partial_period");
    expect(annual[0].totalDistributions).toBeGreaterThan(0);
    expect(annual.some(r => r.dispositionProceeds > 0)).toBe(true);
    expect(annual.some(r => r.realizedCapitalGains > 0)).toBe(true);
    expect(annual.some(r => r.realizedCapitalLosses > 0)).toBe(true);
    for (const mode of ["real", "nominal"] as const) {
      for (const view of ["annual", "accounts"] as const) {
        const first = savedTaxableEvidence(b, { view, mode }), rows = [...first.rows];
        let next = first.nextOffset;
        while (next !== null) {
          const page = savedTaxableEvidence(b, { view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
          expect(page.evidenceFingerprint).toBe(first.evidenceFingerprint);
          rows.push(...page.rows); next = page.nextOffset;
        }
        const raw = view === "annual" ? annual : annual.flatMap(r => r.accounts);
        expect(rows).toHaveLength(raw.length);
        rows.forEach((row, i) => {
          for (const field of taxableAmountFields) expect(row).toHaveProperty(field, raw[i][mode === "nominal" ? field : `${field}Today` as const]);
          const period = api.annual.find(p => p.calendarYear === raw[i].calendarYear)!.period;
          expect(row).toMatchObject({ year: raw[i].calendarYear, periodStatus: raw[i].periodStatus,
            startDate: period.startDate, endDate: period.endDate });
          if (view === "accounts") expect(row).toHaveProperty("account", i % 2 + 1);
        });
        expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
        for (const marker of ["manual:", "synthetic:", "Synthetic private", "sourceDescription", "projectionInputs", "accountId", "label"]) expect(JSON.stringify(rows)).not.toContain(marker);
      }
      expect(savedTaxableEvidence(b, { view: "summary", mode }).rows[0]).toMatchObject(taxableAmounts(annual.at(-1)!, mode));
      const selected = savedTaxableEvidence(b, { view: "accounts", mode, account: 2, fromYear: 2027, throughYear: 2027 });
      expect(selected.rows).toHaveLength(1);
      expect(selected.rows[0]).toMatchObject({ account: 2, ...taxableAmounts(annual[1].accounts[1], mode) });
      const explanation = buildExplanation("annual-tax", { baseline: b, inputs: api.inputs, projection: api, overrides: {}, displayMode: mode, selectedAllocationYear: 2026 });
      expect(explanation.dataSections.find(s => s.title === "Non-registered return and adjusted-cost-base evidence")!.rows).toEqual(taxableExplainRows(api));
    }
    const explain = savedTaxableEvidence(b, { view: "explain", fromYear: 2027, throughYear: 2027 });
    expect(explain.mode).toBe("nominal");
    expect(explain.rows[0]).toMatchObject(taxableExplainRows(api)[1]);
    const assumptions = savedTaxableEvidence(b, { view: "assumptions", account: 2 });
    expect(assumptions.rows).toEqual([{ account: 2, openingAdjustedCostBase: 500000, effectiveDate: "2026-07-01", annualDistributionYields: { interest: .005, eligibleCanadianDividends: .01, foreignIncome: .002, capitalGains: .003 } }]);
    expect(b).toEqual(before);
  }, 30000);

  it("preserves unavailable and absent evidence without zero rows", () => {
    const b = taxableBaseline();
    expect(savedTaxableEvidence(b, { view: "annual", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    expect(savedTaxableEvidence(b, { view: "accounts", account: 999 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    expect(savedTaxableEvidence(b, { view: "accounts", offset: 100000 }).rows).toEqual([]);
    b.projectionInputs.nonRegisteredTaxation = { mode: "not_modelled_compatibility", source: "explicit_configuration" };
    for (const view of ["summary", "annual", "accounts", "explain", "assumptions"]) expect(savedTaxableEvidence(b, { view })).toMatchObject({ status: "unavailable_compatibility", rows: [] });
  });

  it("binds continuation to saved input, source window, basis and selection", () => {
    const b = taxableBaseline(), a = { view: "accounts", mode: "real" }, first = savedTaxableEvidence(b, a);
    for (const change of [{ mode: "nominal" }, { account: 1 }, { fromYear: 2027 }, { view: "annual" }]) expect(() => savedTaxableEvidence(b, { ...a, ...change, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => b.projectionInputs.accounts.reverse(), () => { b.dataThrough = "2026-12-31"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }]) {
      mutate(); expect(() => savedTaxableEvidence(b, { ...a, offset: 8, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
  });
  it.each([{ view: "summary", fromYear: 2026 }, { view: "annual", account: 1 }, { view: "accounts", account: 0 }, { view: "explain", mode: "real" }, { view: "assumptions", mode: "real" }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "accounts", offset: -1 }, { view: "annual", inputs: {} }])("rejects unsupported selectors %j", args => {
    expect(taxableEvidenceInput.safeParse(args).success).toBe(false);
  });
});
