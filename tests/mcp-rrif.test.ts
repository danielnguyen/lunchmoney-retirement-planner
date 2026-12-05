import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { rrifAmounts, rrifClosingValue, rrifExplainRows } from "@/src/domain/projection/rrif-evidence";
import { rrifEvidenceInput, savedRrifEvidence } from "@/src/mcp/rrif-evidence";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { statutoryRrifFixture } from "./fixtures/rrif";

function baseline() {
  const b = structuredClone(currentBaselineFixture), p = statutoryRrifFixture();
  b.projectionInputs = p;
  p.endAge = 76.25;
  p.spendingPhases[0].endAge = p.endAge;
  p.annualInflation = .023;
  p.accounts.push({ ...structuredClone(p.accounts[1]), id: "synthetic:second-rrsp", label: "Synthetic private label", openingBalance: 3000, withdrawalPriority: 3 });
  return b;
}

describe("saved RRIF evidence", () => {
  it("matches ordinary API and shared presentation in both bases with conversion, true-up and partial periods", async () => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const api: ProjectionResult = await response.json();
    expect(api.rrif.annual[0].accounts[0].status).toBe("establishment_year_no_minimum");
    expect(api.rrif.annual[1].forcedDecemberWithdrawal).toBeGreaterThan(0);
    expect(api.rrif.annual.at(-1)?.periodStatus).toBe("partial_period");
    for (const mode of ["real", "nominal"] as const) {
      const first = savedRrifEvidence(b, { view: "annual", mode }), rows = [...first.rows];
      expect(first.nextOffset).toBe(4);
      let next = first.nextOffset;
      while (next !== null) {
        const page = savedRrifEvidence(b, { view: "annual", mode, offset: next, evidenceFingerprint: first.evidenceFingerprint });
        rows.push(...page.rows); next = page.nextOffset;
      }
      expect(rows).toHaveLength(api.rrif.annual.length);
      rows.forEach((r, i) => expect(r).toMatchObject({ ...rrifAmounts(api.rrif.annual[i], mode), closingValue: rrifClosingValue(api, api.rrif.annual[i].calendarYear, mode) }));
      expect(savedRrifEvidence(b, { view: "summary", mode }).rows).toEqual(rows.slice(-1));
    }
    for (const p of api.rrif.annual) {
      const page = savedRrifEvidence(b, { view: "accounts", fromYear: p.calendarYear, throughYear: p.calendarYear });
      expect(page.rows).toHaveLength(2);
      p.accounts.forEach((r, i) => {
        expect(page.rows[i]).toMatchObject({ account: i + 1, year: p.calendarYear });
        for (const key of ["lifecycleState", "establishmentYear", "periodStatus", "openingFairMarketValue", "ownerAgeAtBeginningOfYear", "prescribedFactor", "prescribedFactorClass", "rawMinimum", "payableMinimum", "settlementDifference", "ordinaryWithdrawals", "forcedDecemberWithdrawal", "actualWithdrawals", "remainingMinimum", "status"] as const) expect(page.rows[i][key]).toEqual(r[key]);
      });
      expect(savedRrifEvidence(b, { view: "accounts", fromYear: p.calendarYear, throughYear: p.calendarYear, account: 2 }).rows).toEqual(page.rows.slice(1));
      expect(savedRrifEvidence(b, { view: "explain", fromYear: p.calendarYear, throughYear: p.calendarYear }).rows[0].explain).toEqual(rrifExplainRows(api).find(r => r.year === p.calendarYear));
      expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(16384);
      for (const marker of ["synthetic:", "manual:", "Synthetic private", "accountId", "sourceDescription", "projectionInputs"]) expect(JSON.stringify(page)).not.toContain(marker);
    }
    expect(rrifClosingValue(api, 2300, "real")).toBeNull();
    expect(b).toEqual(before);
  }, 30000);

  it("distinguishes RRSP years, establishment and first minimum across calendar boundaries", () => {
    const b = baseline(), p = b.projectionInputs;
    p.startDate = "2026-07-01";
    p.person.rrifConversionAge = 71;
    const first = savedRrifEvidence(b, { view: "accounts", account: 1, throughYear: 2028 });
    expect(first.rows.map(r => r.status)).toEqual(["not_yet_converted", "establishment_year_no_minimum", "satisfied_by_december_true_up"]);
    expect(first.rows[0]).toMatchObject({ lifecycleState: "rrsp", establishmentYear: null, prescribedFactor: null });
    expect(first.rows[1]).toMatchObject({ lifecycleState: "rrif", establishmentYear: 2027, prescribedFactor: null });
    expect(first.rows[2].prescribedFactor).toBeGreaterThan(0);
  });

  it("keeps ordinary withdrawals that partially satisfy the minimum and December settlement distinct", () => {
    const b = baseline(), p = b.projectionInputs;
    p.accounts[0].openingBalance = 0;
    p.monthlyEssentialSpendingToday = 1;
    const result = calculateProjection(p);
    const year = result.rrif.annual.find(r => r.ordinaryWithdrawals > 0 && r.forcedDecemberWithdrawal > 0)!;
    expect(year).toBeDefined();
    const page = savedRrifEvidence(b, { view: "annual", mode: "nominal", fromYear: year.calendarYear, throughYear: year.calendarYear });
    expect(page.rows[0]).toMatchObject(rrifAmounts(year, "nominal"));
    expect(year.ordinaryWithdrawals).toBeLessThan(year.minimumRequired);
    expect(year.remainingMinimum).toBe(0);
  });

  it("preserves stopped periods without inventing December", () => {
    const b = baseline(), p = b.projectionInputs;
    p.person.retirementAge = p.person.currentAge;
    p.person.employmentIncomePhases = [];
    p.accounts.forEach(a => { a.openingBalance = 0; });
    p.accounts[0].openingBalance = 650;
    p.liabilities = [{ id: "synthetic:debt", label: "Synthetic debt", origin: "lunchmoney", openingBalance: 1800, balanceAsOf: p.startDate, role: null,
      treatment: { mode: "amortizing", annualInterestRate: 0, interestRateConvention: "effective_annual", regularPayment: { amount: 100, frequency: "monthly", monthlyEquivalent: 100 }, scheduleStartDate: p.startDate, lumpSumPayments: [] }, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 0 }];
    const result = calculateProjection(p), page = savedRrifEvidence(b, { view: "annual" });
    expect(result.projectionCompletion.status).not.toBe("complete");
    expect(page.rows.at(-1)).toMatchObject({ periodStatus: "stopped_incomplete", forcedDecemberWithdrawal: 0, endDate: result.projectionCompletion.completedThroughDate });
  });

  it("makes compatibility, missing years and inapplicable factors explicit", () => {
    const b = baseline();
    expect(savedRrifEvidence(b, { view: "accounts", fromYear: 2026, throughYear: 2026 }).rows[0]).toMatchObject({ prescribedFactor: null, openingFairMarketValue: null, payableMinimum: 0, status: "establishment_year_no_minimum" });
    expect(savedRrifEvidence(b, { view: "annual", fromYear: 2300 })).toMatchObject({ status: "no_matching_evidence", rows: [] });
    expect(savedRrifEvidence(b, { view: "accounts", account: 999 }).rows).toEqual([]);
    expect(savedRrifEvidence(b, { view: "annual", offset: 100000 }).rows).toEqual([]);
    b.projectionInputs.rrifMinimumWithdrawals = { mode: "not_modelled_compatibility", source: "compatibility_default" };
    const compatibility = savedRrifEvidence(b, { view: "summary" });
    expect(compatibility).toMatchObject({ status: "unavailable_compatibility", statutoryMinimumAvailable: false, conversionAge: 70.5 });
    expect(compatibility.rows[0]).toMatchObject(rrifAmounts(calculateProjection(b.projectionInputs).rrif.annual.at(-1)!, "real"));
    expect(savedRrifEvidence(b, { view: "accounts" }).rows).toEqual([]);
  });

  it("rejects continuation after saved source or selectors change", () => {
    const b = baseline(), first = savedRrifEvidence(b, { view: "accounts" });
    for (const args of [{ view: "annual" }, { account: 2 }, { fromYear: 2027 }, { throughYear: 2027 }]) expect(() => savedRrifEvidence(b, { view: "accounts", ...args, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    const annual = savedRrifEvidence(b, { view: "annual" });
    expect(() => savedRrifEvidence(b, { view: "annual", mode: "nominal", evidenceFingerprint: annual.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.startDate = "2020-01-01"; }, () => { b.projectionInputs.annualInflation += .01; }]) {
      mutate(); expect(() => savedRrifEvidence(b, { view: "accounts", offset: 4, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    }
  });
  it.each([{ view: "summary", fromYear: 2026 }, { view: "explain", mode: "real" }, { view: "accounts", mode: "real" }, { view: "annual", account: 1 }, { view: "annual", fromYear: 2028, throughYear: 2027 }, { view: "annual", offset: -1 }, { view: "annual", inputs: {} }])("rejects unsupported selectors %j", args => {
    expect(rrifEvidenceInput.safeParse(args).success).toBe(false);
  });
});
