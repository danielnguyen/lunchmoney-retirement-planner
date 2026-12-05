import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { buildExplanation } from "@/src/domain/explanations/build";
import { annualTaxAmounts, annualTaxExplainRows } from "@/src/domain/projection/annual-tax-evidence";
import { annualTaxEvidenceInput, savedAnnualTaxEvidence } from "@/src/mcp/annual-tax-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { taxableBaseline } from "./fixtures/taxable";

function baseline() {
  const b = taxableBaseline(), p = b.projectionInputs;
  p.person.currentAge = 66;
  p.person.retirementAge = 67;
  p.endAge = 72;
  p.spendingPhases[0].startAge = 66;
  p.spendingPhases[0].endAge = 72;
  p.person.employmentIncomePhases[0] = { ...p.person.employmentIncomePhases[0], startAge: 66, endAge: 67,
    annualNetCashToday: 98000, annualTaxableEmploymentIncomeToday: 160000 };
  p.person.oas.fullMonthlyAmountAt65Today = 750;
  p.accounts[1].openingBalance = 2000000;
  if (p.tax.mode === "canadian_annual") p.tax.openingTaxYearBeforeProjectionMonth.income.employment = 80000;
  return b;
}

describe("saved annual tax evidence", () => {
  it("matches API, Explain and latest Plan details with opening income, employment, distributions and OAS", async () => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    const annual = api.taxation.annual;
    const firstTax = annual[0];
    expect(firstTax.mode).toBe("canadian_annual");
    if (firstTax.mode !== "canadian_annual") throw new Error("Expected Canadian tax");
    expect(firstTax.periodStatus).toBe("partial_tax_year");
    expect(firstTax.openingIncome.employment).toBe(80000);
    expect(firstTax.embeddedIncome.employment).toBeGreaterThan(80000);
    expect(firstTax.fullAnnualTax.totals.oasRecoveryTax).toBeGreaterThan(0);
    expect(firstTax.fullAnnualTax.incomeAdjustments.taxableEligibleDividends).toBeGreaterThan(0);
    const first = savedAnnualTaxEvidence(b, { view: "annual" }), rows = [...first.rows];
    let next = first.nextOffset;
    expect(next).toBe(4);
    while (next !== null) {
      const page = savedAnnualTaxEvidence(b, { view: "annual", offset: next, evidenceFingerprint: first.evidenceFingerprint });
      rows.push(...page.rows); next = page.nextOffset;
    }
    expect(rows).toHaveLength(annual.length);
    rows.forEach((r, i) => expect(r).toMatchObject({ year: annual[i].taxYear, ...annualTaxAmounts(annual[i]) }));
    expect(first.openingContext).toMatchObject({ year: 2026, throughMonth: 6, source: "explicit_configuration" });
    expect(savedAnnualTaxEvidence(b, { view: "summary" }).rows[0]).toMatchObject(annualTaxAmounts(annual.at(-1)!));
    for (const displayMode of ["real", "nominal"] as const) {
      const doc = buildExplanation("annual-tax", { baseline: b, inputs: api.inputs, projection: api, overrides: {}, displayMode, selectedAllocationYear: 2026 });
      expect(doc.dataSections.find(s => s.title === "Annual tax evidence")!.rows).toEqual(annualTaxExplainRows(api));
      const page = savedAnnualTaxEvidence(b, { view: "explain", fromYear: 2026, throughYear: 2026 });
      expect(page.rows[0]).toHaveProperty("explain", annualTaxExplainRows(api)[0]);
    }
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(16384);
    for (const marker of ["manual:", "synthetic:", "Synthetic private", "sourceDescription", "projectionInputs", "accountId", "label"]) expect(JSON.stringify(first)).not.toContain(marker);
    expect(b).toEqual(before);
  }, 30000);

  it("keeps flat estimates and missing years explicit", () => {
    const b = baseline();
    b.projectionInputs.tax = { mode: "flat_compatibility", source: "compatibility_default", effectiveTaxRate: .19, oasRecoveryThresholdToday: 90000, oasRecoveryRate: .15 };
    b.projectionInputs.nonRegisteredTaxation = { mode: "not_modelled_compatibility", source: "compatibility_default" };
    const api = calculateProjection(b.projectionInputs);
    for (const view of ["annual", "explain", "summary"]) {
      const page = savedAnnualTaxEvidence(b, { view });
      const raw = view === "summary" ? api.taxation.annual.at(-1)! : api.taxation.annual[0];
      expect(page.rows[0]).toMatchObject({ projectionFundedTax: raw.projectionFundedTax, effectiveTaxRate: .19, progressive: null, recognizedProjectionFundedTax: null });
    }
    expect(savedAnnualTaxEvidence(b, { view: "annual", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    expect(savedAnnualTaxEvidence(b, { view: "annual", offset: 100000 }).rows).toEqual([]);
  });

  it("preserves stopped periods", () => {
    const b = taxableBaseline(), p = b.projectionInputs;
    p.person.retirementAge = p.person.currentAge;
    p.person.employmentIncomePhases = [];
    p.accounts.forEach(a => { a.openingBalance = 0; });
    p.accounts[0].openingBalance = 650;
    p.monthlyEssentialSpendingToday = 0;
    p.nonRegisteredTaxation = { mode: "not_modelled_compatibility", source: "compatibility_default" };
    p.liabilities = [{ id: "synthetic:debt", label: "Synthetic debt", origin: "lunchmoney",
      openingBalance: 1800, balanceAsOf: p.startDate, role: null,
      treatment: { mode: "amortizing", annualInterestRate: 0, interestRateConvention: "effective_annual",
        regularPayment: { amount: 100, frequency: "monthly", monthlyEquivalent: 100 },
        scheduleStartDate: p.startDate, lumpSumPayments: [] },
      historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 0 }];
    const result = calculateProjection(p);
    expect(result.projectionCompletion.status).not.toBe("complete");
    const page = savedAnnualTaxEvidence(b, { view: "annual" });
    expect(page.completion).toBe(result.projectionCompletion.status);
    expect(page.rows.at(-1)?.periodStatus).toBe("stopped_incomplete");
    expect(page.rows.at(-1)?.endDate).toBe(result.projectionCompletion.completedThroughDate);
    expect(page.rows.map(r => r.periodStatus)).toEqual(result.taxation.annual.map(r => r.periodStatus));
  });

  it("rejects stale inputs, sources and selection", () => {
    const b = baseline(), first = savedAnnualTaxEvidence(b, { view: "annual" });
    for (const args of [{ view: "summary" }, { view: "explain" }, { fromYear: 2027 }, { throughYear: 2027 }]) expect(() => savedAnnualTaxEvidence(b, { view: "annual", ...args, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedAnnualTaxEvidence(b, { view: "annual", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
  });
  it.each([{ view: "summary", fromYear: 2026 }, { view: "annual", mode: "real" }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "annual", offset: -1 }, { view: "annual", inputs: {} }])("rejects unsupported selectors %j", args => {
    expect(annualTaxEvidenceInput.safeParse(args).success).toBe(false);
  });
});
