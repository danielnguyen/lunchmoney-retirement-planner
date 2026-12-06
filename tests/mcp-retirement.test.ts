import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/projections/route";
import { retirementEvidenceInput, savedRetirementEvidence } from "@/src/mcp/retirement-evidence";
import * as planner from "@/src/mcp/planner";
import { calculateRetirementReadiness } from "@/src/domain/projection/fire-milestones";
import { readinessSpendingRows, readinessStatusLabel } from "@/src/domain/projection/readiness-presentation";
import { calculateProjection } from "@/src/domain/projection/calculate";
import type { ProjectionResult } from "@/src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { fireInputs } from "./fixtures/fire-milestones";
import { renewalTreatment } from "./fixtures/mortgage-renewals";

function baseline() {
  const b = structuredClone(currentBaselineFixture); b.projectionInputs = fireInputs();
  const p = b.projectionInputs; p.monthlyDiscretionarySpendingToday = 800;
  p.endAge = 47; p.person.retirementAge = 42; p.person.employmentIncomePhases[0].endAge = 42;
  p.accounts.forEach(a => { a.label = "private-marker"; a.contributionPhases.forEach(c => { c.endAge = 42; }); });
  const working = { ...p.spendingPhases[0], endAge: 42 };
  p.spendingPhases = Array.from({ length: 5 }, (_, i) => ({ ...p.spendingPhases[0], id: `private-marker-${i}`, label: "private-marker", startAge: 42 + i, endAge: 43 + i, source: "explicit_configuration" }));
  p.spendingPhases.unshift(working);
  return b;
}
function check(value: unknown) {
  const text = JSON.stringify(value);
  expect(Buffer.byteLength(text)).toBeLessThan(16384);
  expect(text).not.toMatch(/private-marker|manual:|plaid:|accountId|phaseId|projectionInputs|sourceDescription|credential/);
}

describe("saved retirement evidence", () => {
  it.each(["real", "nominal"] as const)("matches ordinary outlook API in %s without converting fixed today-dollar fields", async mode => {
    const b = baseline(), before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs }) }));
    expect(response.status).toBe(200);
    const p: ProjectionResult = await response.json(), result = savedRetirementEvidence(b, { view: "outlook", mode });
    expect(result).toMatchObject({ expectedRetirementSavingsToday: p.summary.financialAssetsAtRetirementToday,
      personalTargetToday: p.summary.retirementGoalToday, personalTargetDifferenceToday: p.retirementRequirement.ownerGoalDifferenceToday,
      importedStartingFinancialAssetsToday: b.projectionInputs.accounts.reduce((sum, a) => sum + a.openingBalance, 0),
      supportingSnapshot: { homeEquity: p.retirementSnapshot[mode].balances.homeEquity, liabilities: p.retirementSnapshot[mode].balances.totalLiabilities, totalNetWorth: p.retirementSnapshot[mode].balances.totalNetWorth },
      mortgagePayoffDate: p.summary.mortgagePayoffDate,
      minimum: { status: p.retirementRequirement.status, requiredAssetsToday: p.retirementRequirement.requiredFinancialAssetsToday, fundingMarginToday: p.retirementRequirement.fundingMarginToday, terminalAge: p.retirementRequirement.terminalAge, endingBalanceToday: p.retirementRequirement.minimumEndingFinancialAssetsToday },
      completion: p.projectionCompletion.status, depletionAge: p.summary.financialAssetsDepletionAge });
    check(result); expect(b).toEqual(before);
  });

  it.each([false, true])("matches readiness API cards and every spending cell, paths=%s", async configured => {
    const b = baseline();
    if (configured) Object.assign(b.projectionInputs, { returnScenario: { label: "private-marker", source: "explicit_configuration" } });
    if (configured) Object.assign(b.projectionInputs.accounts[0], { returnPath: { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2027, annualReturn: -.02 }] } });
    const before = structuredClone(b);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: b.projectionInputs, retirementReadiness: true }) }));
    expect(response.status).toBe(200);
    const api: ReturnType<typeof calculateRetirementReadiness> = await response.json();
    for (const path of ["active", "constant_returns"] as const) {
      const first = savedRetirementEvidence(b, { view: "readiness", path });
      if (!("rows" in first)) throw new Error("readiness expected");
      check(first);
      const expected = path === "active" ? api.active : api.constantReturns;
      expect(first.status).toBe(expected?.status ?? "unavailable");
      if (path === "active") { expect(first.status, expected?.reason ?? "").toBe("funded"); expect(first.totalRows).toBe(5); }
      const rows = [...first.rows]; let next = first.nextOffset;
      while (next !== null) { const page = savedRetirementEvidence(b, { view: "readiness", path, offset: next, evidenceFingerprint: first.evidenceFingerprint }); if (!("rows" in page)) throw new Error("readiness expected"); check(page); rows.push(...page.rows); next = page.nextOffset; }
      expect(rows).toEqual(expected ? readinessSpendingRows(expected) : []);
      if (expected) expect(first.statusLabel).toBe(readinessStatusLabel(expected));
    }
    expect(b).toEqual(before);
  });

  it("preserves depleted/stopped projections, unavailable requirements and blocked readiness", () => {
    const b = baseline(), p = b.projectionInputs;
    p.person.retirementAge = 40; p.person.employmentIncomePhases = [];
    p.accounts.forEach(a => { a.openingBalance = 0; a.contributionPhases = []; });
    let api = calculateProjection(p), result = savedRetirementEvidence(b, { view: "outlook" });
    expect(result).toMatchObject({ completion: api.projectionCompletion.status, depletionAge: api.summary.financialAssetsDepletionAge }); check(result);
    p.accounts[0].openingBalance = 10000;
    p.liabilities = [{ id: "private-marker-debt", label: "private-marker", origin: "lunchmoney", openingBalance: 200000,
      balanceAsOf: "2026-07-01", role: null, historicalPaymentHandling: "already_excluded_or_transfer", historicalMonthlyAverage: 1150, treatment: renewalTreatment() }];
    api = calculateProjection(p); result = savedRetirementEvidence(b, { view: "outlook" });
    expect(result).toMatchObject({ completion: "stopped_unfunded_liability", minimum: { status: api.retirementRequirement.status } }); check(result);
    p.person.retirementAge = 42; p.liabilities = []; p.monthlyEssentialSpendingToday = 1000000; p.person.employmentIncomePhases = baseline().projectionInputs.person.employmentIncomePhases;
    const ready = savedRetirementEvidence(b, { view: "readiness" }); expect(ready.status, calculateRetirementReadiness(p).active.reason ?? "").toBe("blocked"); check(ready);
  });

  it("reports an unavailable retirement budget without leaking solver text", () => {
    const b = baseline();
    b.projectionInputs.retirementDrawdown = { strategy: "static_priority", annualSpendableCashTargetToday: 1e15 };
    const expected = calculateRetirementReadiness(b.projectionInputs).active;
    expect(expected.status).toBe("unavailable");
    const result = savedRetirementEvidence(b, { view: "readiness" });
    expect(result).toMatchObject({ status: "unavailable", spendingStatus: "unavailable", rows: [] });
    check(result);
  });

  it("binds source and selectors, excludes temporary inputs, and sanitizes caught budget errors", () => {
    const b = baseline(), first = savedRetirementEvidence(b, { view: "readiness" });
    const outlook = savedRetirementEvidence(b, { view: "outlook" });
    expect(() => savedRetirementEvidence(b, { view: "outlook", mode: "nominal", evidenceFingerprint: outlook.evidenceFingerprint })).toThrow("selection changed");
    for (const change of [{ view: "outlook" }, { path: "constant_returns" }]) expect(() => savedRetirementEvidence(b, { view: "readiness", ...change, evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed");
    for (const mutate of [() => { b.dataThrough = "2027-01-01"; }, () => { b.transactionWindow.trailingMonths = 6; }, () => { b.projectionInputs.annualInflation += .01; }]) { mutate(); expect(() => savedRetirementEvidence(b, { view: "readiness", evidenceFingerprint: first.evidenceFingerprint })).toThrow("selection changed"); }
    for (const args of [{ view: "readiness", inputs: {} }, { view: "readiness", mode: "nominal" }, { view: "readiness", offset: 4 }, { view: "outlook", path: "active" }, { view: "outlook", offset: 0 }]) expect(retirementEvidenceInput.safeParse(args).success).toBe(false);
    expect(first.temporaryActiveView.status).toBe("unavailable");
    let calls = 0;
    const spy = vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { if (++calls === 2) throw new Error("private-marker"); });
    try { expect(() => savedRetirementEvidence(b, { view: "readiness" })).toThrow("Calculation limit reached"); } finally { spy.mockRestore(); }
  });
});
