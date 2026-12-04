import { describe, expect, it } from "vitest";
import { calculateProjection } from "../src/domain/projection/calculate";
import { validateProjectionInputs, type ProjectionView } from "../src/domain/projection/types";
import { resolveLiabilityTerm } from "../src/domain/projection/liability-interest";
import { mortgageRenewalInputs, renewalTreatment } from "./fixtures/mortgage-renewals";
import { loadPlannerConfig, validatePlannerConfig } from "../src/config/loader";
import { buildControls, materializeInputs } from "../src/domain/scenario/controls";
import { savedAssumptions } from "../src/mcp/analysis";
import { buildExplanation } from "../src/domain/explanations/build";
import { createProjectionSnapshot, projectionSnapshotToCsv } from "../src/domain/projection/export";
import { currentBaselineFixture, baselineContextFixture } from "./fixtures/projection";

function run(p = mortgageRenewalInputs()) {
  const months: ProjectionView[] = [];
  const result = calculateProjection(p, { onMonth: m => months.push(m.flow) });
  return { result, months, schedules: months.map(m => m.liabilitySchedules["synthetic-mortgage"]!) };
}

describe("dated mortgage renewals", () => {
  it("reconciles both boundaries to the independent decimal reference and each cash ledger", () => {
    const { months, schedules: s } = run();
    expect(s[11].closingBalance).toBeCloseTo(172510.05, 2);
    expect(s[12].interest).toBeCloseTo(725.50, 2);
    expect(s[23].closingBalance).toBeCloseTo(164840.22, 2);
    expect(s[24].interest).toBeCloseTo(598.95, 2);
    expect(s[24].closingBalance).toBeCloseTo(164139.17, 2);
    let cash = 200000, debt = 180000;
    for (const [i, row] of s.entries()) {
      expect(row.openingBalance).toBeCloseTo(debt, 8);
      expect(row.openingBalance + row.interest - row.regularPayment - row.lumpSumPrincipal).toBeCloseTo(row.closingBalance, 8);
      expect(row.regularPayment - row.interest).toBeCloseTo(row.principal, 8);
      expect(row.regularPayment).toBe([1150, 1350, 1300][Math.floor(i / 12)]);
      cash -= row.regularPayment;
      debt = row.closingBalance;
      expect(months[i].balances.financialAssets).toBeCloseTo(cash, 2);
      expect(months[i].balances.homeEquity).toBeCloseTo(400000 - debt, 2);
      expect(months[i].outflows.liabilityCashPayment).toBe(row.regularPayment);
    }
  });
  it("preserves legacy projections exactly when the dated extension is absent", () => {
    const p = mortgageRenewalInputs();
    const t = renewalTreatment(); delete t.termEndDate; delete t.renewalTerms;
    p.liabilities[0].treatment = t;
    const before = run(p);
    t.renewalTerms = [];
    expect(run(p).months).toEqual(before.months);
  });
  it("starts after renewal from the imported balance without replaying prior payments", () => {
    const p = mortgageRenewalInputs(); p.startDate = "2027-04-20";
    delete p.registeredAccountRoom;
    p.liabilities[0].openingBalance = 90000;
    const { schedules: s } = run(p);
    expect(s[0].openingBalance).toBe(90000);
    expect(s[0].interest).toBeCloseTo(90000 * ((1 + .051 / 2) ** (1 / 6) - 1), 8);
    expect(s[0].regularPayment).toBe(1350);
  });
  it("uses effective annual and frequency conversion and explicit prepayment at renewal", () => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t;
    const term = t.renewalTerms![0]; term.interestRateConvention = "effective_annual";
    term.regularPayment = { amount: 675, frequency: "semimonthly", monthlyEquivalent: 1350 };
    t.lumpSumPayments = [{ date: "2027-01-20", amount: 5000 }];
    const s = run(p).schedules;
    const interest = s[11].closingBalance * ((1 + .051) ** (1 / 12) - 1);
    expect(s[12].interest).toBeCloseTo(interest, 8);
    expect(s[12].closingBalance).toBeCloseTo(s[11].closingBalance + interest - 1350 - 5000, 8);
    expect(s[12].lumpSumPrincipal).toBe(5000);
    expect(s[13].lumpSumPrincipal).toBe(0);
  });
  it("ends payments at early payoff without requiring later coverage", () => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t;
    p.liabilities[0].openingBalance = 1500; t.renewalTerms = [];
    const { result, schedules: s } = run(p);
    expect(s[1].closingBalance).toBe(0);
    expect(s[2].regularPayment).toBe(0);
    expect(result.liabilityPayoffDates["synthetic-mortgage"]).toBe("2026-02-28");
  });
  it("does not commit an unfunded renewal or invent proceeds", () => {
    const p = mortgageRenewalInputs(); p.accounts[0].openingBalance = 12 * 1150 + 100;
    p.person.retirementAge = 41; p.person.employmentIncomePhases[0].endAge = 41;
    const { result, schedules: s } = run(p);
    expect(result.projectionCompletion.status).toBe("stopped_unfunded_liability");
    expect(result.projectionCompletion.stoppedBeforeMonth).toBe("2027-01");
    expect(s).toHaveLength(12);
    expect(s.at(-1)!.closingBalance).toBeCloseTo(172510.05, 2);
  });
  it.each([
    ["duplicate", (t: ReturnType<typeof renewalTreatment>) => { t.renewalTerms![1].effectiveDate = "2027-01-01"; }],
    ["ambiguous mid-month", (t: ReturnType<typeof renewalTreatment>) => { t.renewalTerms![0].effectiveDate = "2027-01-15"; }],
    ["overlap", (t: ReturnType<typeof renewalTreatment>) => { t.termEndDate = "2027-02-01"; }],
    ["missing contract end", (t: ReturnType<typeof renewalTreatment>) => { delete t.renewalTerms![0].endDate; }],
    ["invalid rate", (t: ReturnType<typeof renewalTreatment>) => { t.renewalTerms![0].annualInterestRate = -1; }],
    ["invalid payment", (t: ReturnType<typeof renewalTreatment>) => { t.renewalTerms![0].regularPayment.amount = 0; }],
    ["invalid frequency", (t: ReturnType<typeof renewalTreatment>) => { Object.assign(t.renewalTerms![0].regularPayment, { frequency: "__proto__" }); }],
    ["missing monthly equivalent", (t: ReturnType<typeof renewalTreatment>) => { t.renewalTerms![0].regularPayment.monthlyEquivalent = NaN; }],
  ])("rejects %s", (_, mutate) => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t; mutate(t);
    expect(() => validateProjectionInputs(p)).toThrow();
  });
  it("rejects missing coverage and interest-only renewal on the actual carried balance", () => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t;
    t.renewalTerms = [];
    expect(() => run(p)).toThrow("Missing liability term coverage");
    t.renewalTerms = renewalTreatment().renewalTerms;
    t.renewalTerms![0].regularPayment = { amount: 1, frequency: "monthly", monthlyEquivalent: 1 };
    expect(() => run(p)).toThrow("must exceed monthly interest");
  });
  it("reports a coverage gap instead of silently extending the expired agreement", () => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t;
    t.renewalTerms![0].effectiveDate = "2027-02-01";
    expect(resolveLiabilityTerm(t, "2027-01")).toBeUndefined();
    expect(() => run(p)).toThrow("Missing liability term coverage");
    p.startDate = "2027-01-15"; delete p.registeredAccountRoom;
    expect(() => validateProjectionInputs(p)).toThrow("Missing liability term coverage");
  });
  it("parses dated configuration and rejects ambiguous dates before projection", async () => {
    const c = await loadPlannerConfig("config/planner.example.yaml");
    const t = renewalTreatment();
    c.accountMappings["manual:synthetic-primary-mortgage"].liability = { ...t, historicalPayment: { mode: "already_excluded_or_transfer" } };
    expect(validatePlannerConfig(c).accountMappings["manual:synthetic-primary-mortgage"].liability).toMatchObject({ renewalTerms: t.renewalTerms!.map(({ regularPayment, ...term }) => ({ ...term, regularPayment: { amount: regularPayment.amount, frequency: regularPayment.frequency } })) });
    t.renewalTerms![0].effectiveDate = "2027-01-15";
    expect(() => validatePlannerConfig(c)).toThrow("first day");
  });
  it("labels initial-term controls and leaves renewals unchanged on edit", () => {
    const p = mortgageRenewalInputs(), controls = buildControls(p);
    const key = "liability.synthetic-mortgage.annualInterestRate";
    expect(controls.find(c => c.key === key)!.label).toContain("initial term");
    const edited = materializeInputs(p, controls, { [key]: .04 });
    const t = edited.liabilities[0].treatment;
    expect(t.mode).toBe("amortizing");
    if (t.mode !== "amortizing") throw new Error("fixture");
    expect(resolveLiabilityTerm(t, "2026-12")!.annualInterestRate).toBe(.04);
    expect(resolveLiabilityTerm(t, "2027-01")!.annualInterestRate).toBe(.051);
  });
  it("exports dated inputs through the allowlist without raw identifiers or added private fields", () => {
    const p = mortgageRenewalInputs(), t = renewalTreatment(); p.liabilities[0].treatment = t;
    Object.assign(t.renewalTerms![0], { payee: "private-marker-payee", accountId: "private-marker-account", agreementDate: "1999-09-09", label: "private-marker-label" });
    const b = { ...structuredClone(baselineContextFixture), projectionInputs: p };
    b.derived.investmentContributions.accounts = [];
    b.derived.recurringExpenses.items = [];
    const snapshot = createProjectionSnapshot(run(p).result, b, {}, "2026-01-15T00:00:00.000Z");
    const json = JSON.stringify(snapshot), csv = projectionSnapshotToCsv(snapshot);
    for (const text of [json, csv]) {
      expect(text).not.toContain("private-marker");
      expect(text).not.toContain("1999-09-09");
      expect(text).not.toContain("synthetic-mortgage");
    }
    expect(json).toContain('"renewalTerms"');
    expect(json).toContain('"assumed"');
    expect(snapshot.schemaVersion).toBe("13.0");
    expect(csv.split("\n")[0]).toBe(projectionSnapshotToCsv(createProjectionSnapshot(run().result, b, {})).split("\n")[0]);
  });
  it("reports the same dated terms in Explain and MCP, with explicit post-contract assumptions", () => {
    const p = mortgageRenewalInputs(), b = structuredClone(currentBaselineFixture); b.projectionInputs = p;
    for (const [month, rate, payment, kind] of [["2026-12", .036, 1150, "contractual"], ["2027-01", .051, 1350, "contractual"], ["2028-01", .044, 1300, "assumed"]] as const) {
      expect(savedAssumptions(b, { topics: ["mortgages"], asOfMonth: month }).topics.mortgages).toMatchObject([{ selectedMonth: month, rate: { value: rate }, payment: { value: payment }, termKind: kind }]);
    }
    const d = buildExplanation("liability-schedule", { baseline: b, inputs: p, projection: run(p).result, overrides: {}, displayMode: "nominal", selectedAllocationYear: 2026 });
    const rows = d.dataSections!.find(s => s.title.startsWith("Dated mortgage"))!.rows;
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({ effectiveDate: "2028-01-01", kind: "Post-term assumption", monthlyEquivalent: 1300 });
  });
});
