import { createProjectionSnapshot, projectionSnapshotToCsv } from "../src/domain/projection/export";
import { savedSeries } from "../src/mcp/analysis";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { describe, expect, it } from "vitest";
import { calculateProjection } from "../src/domain/projection/calculate";
import { baselineReconciliationSections } from "../src/domain/explanations/baseline-reconciliation";
import { buildExplanation } from "../src/domain/explanations/build";
import { savedBaselineReconciliation, reconciliationInput } from "../src/mcp/analysis";
import { currentBaselineFixture } from "./fixtures/projection";
import { simpleSavingsFixture } from "./fixtures/surplus";
import { fireInputs } from "./fixtures/fire-milestones";

const fixture = () => {
  const b = structuredClone(currentBaselineFixture);
  b.projectionInputs = simpleSavingsFixture(24);
  b.projectionInputs.startDate = "2026-07-15";
  b.projectionInputs.annualInflation = .025;
  return b;
};
describe("saved baseline reconciliation", () => {
  it.each(["nominal", "real"] as const)("reconciles account movements and identical Explain/MCP rows in %s", mode => {
    const b = fixture(), p = b.projectionInputs;
    const result = calculateProjection(p);
    expect(result.annual[0].period.status).toBe("partial_period");
    expect(result.annual[1].period.status).toBe("complete_calendar_year");
    for (const point of result.annual) for (const [id, bridge] of Object.entries(point.accountBalanceBridge![mode])) {
      expect(Math.abs(bridge.opening + bridge.deposits + bridge.returns - bridge.withdrawals + bridge.inflationAdjustment + bridge.roundingAdjustment - bridge.closing)).toBeLessThanOrEqual(.010001);
      expect(bridge.closing).toBe(point[mode].accountBalances[id]);
    }
    for (const topic of ["funding", "accounts"] as const) {
      const sections = baselineReconciliationSections(b, p, result, mode, topic);
      const explanation = buildExplanation("surplus-allocation", { baseline: b, inputs: p, projection: result, displayMode: mode, overrides: {}, selectedAllocationYear: 2027 });
      expect(explanation.dataSections).toEqual(expect.arrayContaining(sections));
      const all: unknown[] = []; let offset = 0;
      do {
        const page = savedBaselineReconciliation(b, { topic, mode, offset });
        expect(JSON.stringify(page).length).toBeLessThan(16384);
        all.push(...page.rows);
        if (page.nextOffset === null) break;
        offset = page.nextOffset;
      } while (offset < 1000);
      expect(all).toEqual(sections.flatMap(s => s.rows.map(row => ({ section: s.title, ...row }))));
    }
    const snapshot = createProjectionSnapshot(result, b, {}, "2026-12-04T00:00:00.000Z");
    expect(snapshot.projection.annual[0]).not.toHaveProperty("accountBalanceBridge");
    const csv = projectionSnapshotToCsv(snapshot, mode).trimEnd().split("\n").map(line => line.split(","));
    const column = csv[0].indexOf("surplusFundedContributions");
    expect(column).toBeGreaterThan(-1);
    const chart = buildAnnualChartData(p, result, mode);
    const series = savedSeries(b, { mode, measures: ["surplusFundedContributions"] });
    for (const [i, point] of series.points.entries()) {
      expect(Number(csv[i + 1][column])).toBe(point.values.surplusFundedContributions);
      expect(chart[i].surplusFundedContributions).toBe(point.values.surplusFundedContributions);
    }
    const year = result.annual[1][mode], savings = year.savingsPolicy;
    expect(year.contributions.total).toBeCloseTo(savings.personalAllowed + savings.workplaceAllowed + savings.reserveRedirected + savings.unplannedCashSwept, 2);
    expect(year.contributions.surplusFunded).toBeCloseTo(savings.reserveRedirected + savings.unplannedCashSwept, 2);
  });
  it("proves the first full year jump to a cent without counting the surplus subset twice", () => {
    const b = fixture(), p = b.projectionInputs; p.annualInflation = 0;
    const r = calculateProjection(p), year = r.annual[1], s = year.nominal.savingsPolicy;
    expect(year.nominal.income.employment).toBe(60000);
    expect(s.personalAllowed).toBe(12000);
    expect(s.reserveRedirected + s.reserveRetainedAsCash + s.unplannedCashRetained + s.unplannedCashSwept).toBe(48000);
    for (const [id, m] of Object.entries(year.accountBalanceBridge!.nominal)) {
      expect(m.returns).toBe(0);
      expect(m.opening + m.deposits - m.withdrawals).toBe(m.closing);
      expect(m.closing).toBe(year.nominal.accountBalances[id]);
    }
  });
  it("tracks returns, retirement withdrawals and real revaluation without changing balances", () => {
    const p = fireInputs(); p.annualInflation = .025;
    p.accounts.forEach(a => { a.annualReturn = .035; });
    const r = calculateProjection(p);
    for (const point of r.annual) for (const mode of ["real", "nominal"] as const) for (const m of Object.values(point.accountBalanceBridge![mode])) {
      expect(Math.abs(m.opening + m.deposits + m.returns - m.withdrawals + m.inflationAdjustment + m.roundingAdjustment - m.closing)).toBeLessThanOrEqual(.010001);
    }
    expect(r.annual.some(a => Object.values(a.accountBalanceBridge!.nominal).some(m => m.withdrawals > 0))).toBe(true);
  });
  it("keeps unavailable history/advanced-policy splits distinct from zero and omits private text", () => {
    const b = fixture(); delete b.cashFlowAudit.income.history;
    b.projectionInputs.accounts.forEach(a => { a.label = "private-marker"; });
    const history = savedBaselineReconciliation(b, { topic: "income_history" });
    expect(history.rows[0]).toMatchObject({ datedHistory: "unavailable", recurrence: "unknown", taxability: "unknown" });
    b.projectionInputs = fireInputs();
    const funding = savedBaselineReconciliation(b, { topic: "funding" });
    expect(funding.rows[0].personalDeposits).toBe("Unavailable");
    for (const topic of ["income_history", "income_path", "funding", "accounts"] as const) {
      const text = JSON.stringify(savedBaselineReconciliation(b, { topic }));
      for (const marker of ["private-marker", "accountId", "payee", "sourceDescription", ...b.projectionInputs.accounts.map(a => a.id)]) expect(text).not.toContain(marker);
    }
    expect(reconciliationInput.safeParse({ topic: "accounts", offset: -1 }).success).toBe(false);
    expect(reconciliationInput.safeParse({ topic: "accounts", fromYear: 2028, throughYear: 2027 }).success).toBe(false);
    expect(reconciliationInput.safeParse({ topic: "accounts", config: {} }).success).toBe(false);
  });
});

it("filters projected events by year while retaining undated phases and window summary", () => {
  const b = fixture();
  b.projectionInputs.events = [2027, 2028].map(calendarYear => ({ id: `event-${calendarYear}`, label: "Synthetic", calendarYear, month: 2, amountToday: 123, direction: "inflow" }));
  const page = savedBaselineReconciliation(b, { topic: "income_path", fromYear: 2027, throughYear: 2027 });
  expect(page.rows.filter(row => row.section === "Projected inflow events").map(row => row.calendarYear)).toEqual([2027]);
  expect(page.rows.filter(row => row.section === "Resolved employment phases")).toHaveLength(b.projectionInputs.person.employmentIncomePhases.length);
  const summary = savedBaselineReconciliation(b, { topic: "income_history", fromYear: 2027, throughYear: 2027 });
  expect(summary.rows[0].signedNetCash).toBe(b.cashFlowAudit.income.trailingTotal);
});

it("fingerprints displayed effective dates but not arbitrary provenance descriptions", () => {
  const b = fixture(), key = `person.employmentIncomePhases.${b.projectionInputs.person.employmentIncomePhases[0].id}.annualNetCashToday`;
  b.provenance[key] = { value: 60000, sourceType: "local_configuration", effectiveDate: "2026-01-01", sourceDescription: "private-marker" };
  const first = savedBaselineReconciliation(b, { topic: "income_path" });
  b.provenance[key].effectiveDate = "2026-02-01";
  const second = savedBaselineReconciliation(b, { topic: "income_path" });
  expect(second.evidenceFingerprint).not.toBe(first.evidenceFingerprint);
  b.provenance[key].sourceDescription = "other-private-marker";
  expect(savedBaselineReconciliation(b, { topic: "income_path" }).evidenceFingerprint).toBe(second.evidenceFingerprint);
  expect(JSON.stringify(second)).not.toContain("private-marker");
});
