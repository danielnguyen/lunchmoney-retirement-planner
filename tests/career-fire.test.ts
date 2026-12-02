import { describe, expect, it, vi } from "vitest";
import { calculateCareerFire, parseCareerFireRequest, searchCareerFire } from "@/src/domain/projection/career-fire";
import { calculateJobEvaluation, materializeIncomeCandidate } from "@/src/domain/projection/employment-income";
import { evaluateFireCandidate, materializeFireCandidate } from "@/src/domain/projection/fire-milestones";
import { evaluateMilestoneFunding, type ComparisonProjectionOptions } from "@/src/domain/projection/calculate";
import { materializeRisk, evaluateRisk } from "@/src/domain/projection/risk-resilience";
import { POST } from "@/app/api/v1/projections/route";
import { careerFireInputs, careerFireRequest, multiPhaseRiskInputs } from "./fixtures/fire-milestones";
import type { ProjectionInputs } from "@/src/domain/projection/types";

function ledger(p: ProjectionInputs) {
  const months: Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0][] = [];
  const result = evaluateMilestoneFunding(p, { onMonth: m => months.push(structuredClone(m)) });
  return { months, result };
}
function terms(r: ReturnType<typeof careerFireRequest>, retirementAge: number) {
  const alternatives = structuredClone(r.alternatives); alternatives.retirementAge = retirementAge;
  for (const kind of ["coast", "barista"] as const) alternatives[kind]!.phases.forEach(p => { p.id = `independent-${kind}:${p.id}`; });
  return alternatives;
}
describe("career-based FIRE", () => {
  it("finds earlier, later and no date with exact fixed-salary Career parity and adjacent failure", () => {
    const p = careerFireInputs(), r = careerFireRequest(p), before = structuredClone({ p, r });
    const o = calculateCareerFire(p, r);
    expect(o.rows.map(x => x.expected.candidate?.retirementAge ?? null)).toEqual([null, 45, 43]);
    expect(o.rows.map(x => x.preferred.status)).toEqual(["shortfall", "shortfall", "funded"]);
    expect(o.rows[0].expected.status).toBe("not_found");
    expect(o.rows[0].expected.tested.at(-1)!.retirementAge).toBe(50);
    for (const row of o.rows) {
      const old = calculateJobEvaluation(p, { ...r.job, annualSalary: row.salary }).job!.currentPlan;
      expect(row.expected.candidate?.retirementAge ?? null).toBe(old.earliestRetirementAge);
      expect(row.preferred).toEqual(old.target);
      for (const [i, trial] of old.tested.entries()) expect(row.expected.tested[i]).toMatchObject(trial);
      if (row.expected.candidate) {
        expect(row.expected.tested.at(-2)!.status).toBe("shortfall");
        const materialized = materializeIncomeCandidate(p, { ...r.job, retirementAge: row.expected.candidate.retirementAge }, r.job.jobAge, row.salary);
        const forward = ledger(materialized);
        expect(forward.result.complete && forward.result.terminalFloorMet).toBe(true);
        expect(forward.result.terminalFinancialAssetsToday).toBeCloseTo(row.expected.candidate.terminalFinancialAssetsToday!, 6);
      }
    }
    expect({ p, r }).toEqual(before);
  });
  it("preserves pre-job and pre-alternative ordinary ledgers, using the row salary until each switch", () => {
    const p = careerFireInputs(), r = careerFireRequest(p);
    r.job.jobAge = 41; r.salaries = [53700, 113900];
    p.accounts[1].contributionPhases[0].monthlyAmountToday = 700;
    const original = ledger(p), result = calculateCareerFire(p, r);
    for (const row of result.rows) for (const kind of ["coast", "barista"] as const) {
      for (const search of [row[kind].preferred, row[kind].later]) {
        for (const c of search?.tested ?? []) {
          const career = materializeIncomeCandidate(p, { ...r.job, retirementAge: c.retirementAge }, r.job.jobAge, row.salary);
          const baseline = ledger(career);
          const request = terms(r, c.retirementAge);
          const candidate = materializeFireCandidate(career, request, kind, c.age);
          const actual = ledger(candidate);
          expect(baseline.months.filter(m => m.age < r.job.jobAge).map(m => m.flow)).toEqual(original.months.filter(m => m.age < r.job.jobAge).map(m => m.flow));
          expect(actual.months.filter(m => m.age < c.age).map(m => m.flow)).toEqual(baseline.months.filter(m => m.age < c.age).map(m => m.flow));
          const check = evaluateFireCandidate(career, request, kind, c.age);
          expect(c.passes).toBe(check.passes);
          expect(c.terminalFinancialAssetsToday).toBe(check.terminalFinancialAssetsToday);
          if (c.passes) { expect(c.age).toBeLessThan(c.retirementAge); expect(c.monthlyFunding!.months).toBeGreaterThan(0); }
        }
      }
    }
  });
  it("shows independently verified later partial paths, withdrawals and Full before partial", () => {
    const p = careerFireInputs(), r = careerFireRequest(p), o = calculateCareerFire(p, r);
    expect(o.rows[1].coast.preferred.status).toBe("not_found");
    expect(o.rows[1].coast.later!.candidate!.age).toBe(43);
    expect(o.rows[1].barista.later!.candidate!.age).toBe(44);
    expect(o.rows[1].coast.later!.candidate!.retirementAge).toBe(50);
    expect(o.rows[1].coast.later!.candidate!.monthlyFunding!.withdrawals).toBe(0);
    expect(o.rows[1].barista.later!.candidate!.monthlyFunding!.withdrawals).toBeGreaterThan(0);
    // A deliberately costly partial job cannot be mistaken for full retirement.
    r.alternatives.barista!.phases.forEach(x => { x.employment = { mode: "gross_estimate", annualGrossToday: 0 }; x.essentialMultiplier = 6; });
    const changed = calculateCareerFire(p, r);
    expect(changed.rows.map(x => x.expected)).toEqual(o.rows.map(x => x.expected));
    const high = changed.rows[2];
    expect(high.barista.preferred.candidate).toBeNull();
    expect(high.barista.later!.candidate!.age).toBeGreaterThan(high.expected.candidate!.retirementAge);
  });
  it("retains fractional preferred/endpoints and never uses zero-work partial endpoints", () => {
    const p = careerFireInputs(); p.endAge = 49.75; p.spendingPhases[0].endAge = 49.75;
    const r = careerFireRequest(p); r.job.jobAge = 40.25; r.job.retirementAge = r.alternatives.retirementAge = 44.5; r.salaries = [17000];
    const o = calculateCareerFire(p, r);
    expect(o.rows[0].expected.tested.map(t => t.retirementAge)).toEqual([41.25, 42.25, 43.25, 44.25, 44.5, 45.25, 46.25, 47.25, 48.25, 49.25, 49.75]);
    for (const kind of ["coast", "barista"] as const) for (const search of [o.rows[0][kind].preferred, o.rows[0][kind].later]) expect(search!.tested.every(t => t.age < t.retirementAge)).toBe(true);
    expect(searchCareerFire([], () => true, () => "funded").status).toBe("not_found");
  });
  it.each(["market", "employment", "combined"] as const)("matches independently composed %s risk outcomes and later resilient dates", kind => {
    const p = careerFireInputs(), r = careerFireRequest(p); r.risks = [kind];
    const before = structuredClone(p), o = calculateCareerFire(p, r);
    expect(o.rows[1].resilient.candidate!.retirementAge).toBe(46);
    expect(o.rows[0].resilient.status).toBe("not_found");
    for (const row of o.rows) for (const t of row.resilient.tested) for (const risk of t.risks) {
      const candidate = materializeIncomeCandidate(p, { ...r.job, retirementAge: t.retirementAge }, r.job.jobAge, row.salary);
      const riskRequest = { ...r.risk, ...(kind === "market" ? { unemploymentMonths: 0 } : {}), ...(kind === "employment" ? { shock: 0 } : {}) };
      const stressed = materializeRisk(candidate, riskRequest);
      expect(risk.outcome).toEqual(evaluateRisk(stressed, riskRequest.startMonth));
      const ordinary = ledger(stressed).result;
      expect(risk.outcome.terminalBalanceToday).toBeCloseTo(ordinary.terminalFinancialAssetsToday, 6);
      if (t.status === "funded") expect(ordinary.complete && ordinary.terminalFloorMet).toBe(true);
    }
    expect(p).toEqual(before);
  });
  it("requires all risks, respects reserve failures, and does not invent a resilience result", () => {
    const p = careerFireInputs(), r = careerFireRequest(p);
    expect(calculateCareerFire(p, r).rows.every(x => x.resilient.status === "not_selected")).toBe(true);
    r.risks = ["market", "employment", "combined"];
    const result = calculateCareerFire(p, r);
    expect(result.rows[2].resilient.candidate!.retirementAge).toBe(44);
    expect(result.rows[2].resilient.candidate!.risks).toHaveLength(3);
    p.surplusAllocation.targetCashReserveToday = 20000; p.surplusAllocation.reserveIndexingRate = 0;
    r.risks = ["employment"];
    const reserve = calculateCareerFire(p, r).rows[2];
    expect(reserve.expected.status).toBe("found");
    expect(reserve.resilient.candidate).toBeNull();
    expect(reserve.resilient.tested.some(t => t.reason?.includes("reserve"))).toBe(true);
  });
  it("distinguishes inapplicable dates, configured-path overlap, unsupported terms and exhausted budget", () => {
    const p = careerFireInputs(), r = careerFireRequest(p); r.risks = ["employment"]; r.risk.startMonth = "2031-01";
    const result = calculateCareerFire(p, r).rows[2];
    expect(result.resilient.status).toBe("unavailable");
    expect(result.resilient.tested.at(-1)!.reason).toMatch(/end by/);
    p.accounts[1].returnPath = { mode: "monthly", source: "explicit_configuration", entries: [{ calendarMonth: "2026-01", monthlyReturn: -.1 }] };
    p.returnScenario = { label: "Synthetic configured path", source: "explicit_configuration" };
    r.risk.startMonth = "2026-01"; r.risks = ["market"];
    expect(calculateCareerFire(p, r).rows[2].resilient.tested.at(-1)!.reason).toMatch(/overlaps/);
    const clock = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(31000);
    try {
      const budget = calculateCareerFire(p, r);
      expect(budget.work.simulations).toBe(0);
      expect(budget.rows.every(x => x.expected.status === "unavailable" && x.expected.candidate === null)).toBe(true);
    } finally { clock.mockRestore(); }
    expect(searchCareerFire([1, 2, 3], age => age === 1 ? "shortfall" : age === 2 ? "unavailable" : "funded", s => s).candidate).toBeNull();
  });
  it("keeps phase-crossing risk indexing and explicit pay overrides on the selected career", () => {
    const p = multiPhaseRiskInputs(), r = careerFireRequest(p);
    r.job.jobAge = 54; r.job.retirementAge = r.alternatives.retirementAge = 60; r.salaries = [87321];
    r.risks = ["combined"]; p.retirementRequirement.minimumEndingFinancialAssetsToday = 4000000;
    r.risk.startMonth = "2035-01"; r.risk.unemploymentMonths = 24; r.risk.recoveryMonths = 12;
    r.risk.postEmployment = { mode: "gross_estimate", annualGrossToday: 41237 };
    const before = structuredClone(p), o = calculateCareerFire(p, r);
    expect(o.rows[0].resilient.tested.reduce((n, t) => n + t.risks.length, 0)).toBeGreaterThan(0);
    for (const t of o.rows[0].resilient.tested) for (const risk of t.risks) {
      const candidate = materializeIncomeCandidate(p, { ...r.job, retirementAge: t.retirementAge }, r.job.jobAge, r.salaries[0]);
      expect(candidate.person.employmentIncomePhases.some(p => p.startAge === 50)).toBe(true);
      expect(risk.outcome).toEqual(evaluateRisk(materializeRisk(candidate, r.risk), r.risk.startMonth));
    }
    expect(p).toEqual(before);
  });
  it("composes an explicit reemployment override without colliding with new-job interval IDs", () => {
    const p = careerFireInputs(), r = careerFireRequest(p); r.salaries = [113900]; r.risks = ["employment"];
    r.risk.postEmployment = { mode: "gross_estimate", annualGrossToday: 81237 };
    const row = calculateCareerFire(p, r).rows[0];
    expect(row.resilient.status).toBe("found");
    const candidate = row.resilient.candidate!;
    const independentlyNamed = { ...r.job, retirementAge: candidate.retirementAge, career: { ...r.job.career!, phases: r.job.career!.phases.map(p => ({ ...p, id: `independent:${p.id}` })) } };
    const job = materializeIncomeCandidate(p, independentlyNamed, r.job.jobAge, r.salaries[0]);
    expect(candidate.risks[0].outcome).toEqual(evaluateRisk(materializeRisk(job, { ...r.risk, shock: 0 }), r.risk.startMonth));
  });
  it("retains partial search evidence on budget exhaustion without certifying a later date", () => {
    const p = careerFireInputs(), r = careerFireRequest(p); r.salaries = [53700];
    let calls = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => calls++ < 3 ? 0 : 31000);
    try {
      const result = calculateCareerFire(p, r);
      expect(result.work.simulations).toBe(2);
      expect(result.rows[0].expected.tested.map(t => t.status)).toEqual(["shortfall", "unavailable"]);
      expect(result.rows[0].expected.candidate).toBeNull();
      expect(result.rows[0].coast.preferred.status).toBe("unavailable");
    } finally { clock.mockRestore(); }
  });
  it("rejects risk paths that fund the ending goal by financing required saving with withdrawals", () => {
    const p = careerFireInputs(), r = careerFireRequest(p);
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 0;
    r.salaries = [500000]; r.risks = ["employment"];
    r.risk.postEmployment = { mode: "gross_estimate", annualGrossToday: 10000 };
    r.job.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 1000,
      employerMonthlyAmountToday: 0, funding: "cash", requirement: "required", sourceDescription: "Synthetic mandatory saving" }];
    const row = calculateCareerFire(p, r).rows[0];
    expect(row.expected.status).toBe("found");
    expect(row.resilient.status).toBe("not_found");
    expect(row.resilient.tested[0].risks[0].outcome.goalMet).toBe(true);
    expect(row.resilient.tested[0].reason).toMatch(/Investing depends on asset withdrawals/);
  });
  it.each(["coast", "barista"] as const)("checks required new-job saving before %s against the composed ledger", kind => {
    const p = careerFireInputs(), r = careerFireRequest(p);
    p.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = 0;
    r.salaries = [113900];
    r.job.career!.phases[0].contributions = [{ accountId: p.accounts[1].id, monthlyAmountToday: 1000,
      employerMonthlyAmountToday: 0, funding: "cash", requirement: "required", sourceDescription: "Synthetic mandatory saving" }];
    const before = structuredClone({ p, r });
    const row = calculateCareerFire(p, r).rows[0];
    expect(row.preferred.failure).toMatchObject({ category: "required_savings", shortfallToday: 1000 });
    for (const search of [row[kind].preferred, row[kind].later]) {
      expect(search!.status).toBe("not_found");
      for (const trial of search!.tested.filter(t => t.age > r.job.jobAge)) {
        expect(trial.failure).toMatchObject({ date: "2026-01", category: "required_savings", shortfallToday: 1000 });
        const career = materializeIncomeCandidate(p, { ...r.job, retirementAge: trial.retirementAge }, r.job.jobAge, row.salary);
        const composed = materializeFireCandidate(career, terms(r, trial.retirementAge), kind, trial.age);
        const january = ledger(composed).months[0];
        expect(january.age).toBeLessThan(trial.age);
        expect(january.flow.accountContributionDetails[p.accounts[1].id].unallocatedFromAccount).toBe(1000);
      }
    }
    expect({ p, r }).toEqual(before);
    // Room-capped optional contributions may be missed without disqualifying
    // this independently funded partial path.
    r.job.career!.phases[0].contributions[0].requirement = "optional";
    const optional = calculateCareerFire(p, r).rows[0][kind].preferred.candidate!;
    expect(optional.age).toBe(43);
    expect(optional.retirementAge).toBe(44);
    const career = materializeIncomeCandidate(p, r.job, r.job.jobAge, r.salaries[0]);
    const composed = materializeFireCandidate(career, terms(r, 44), kind, optional.age);
    const actual = ledger(composed);
    expect(actual.months[0].flow.accountContributionDetails[p.accounts[1].id].unallocatedFromAccount).toBe(1000);
    expect(actual.result.complete && actual.result.terminalFloorMet).toBe(true);
    // A requirement starting at the partial transition is replaced by that
    // job's terms. Full-job failure must not veto a valid partial career.
    const phase = r.job.career!.phases[0];
    r.job.career!.phases = [
      { ...structuredClone(phase), endAge: 43 },
      { ...structuredClone(phase), id: "later-required-job", startAge: 43,
        contributions: [{ ...phase.contributions[0], monthlyAmountToday: 100000, requirement: "required" }] },
    ];
    const replaced = calculateCareerFire(p, r).rows[0];
    expect(replaced.preferred.status).toBe("shortfall");
    expect(replaced[kind].preferred.candidate).toMatchObject({ age: 43, retirementAge: 44, passes: true });
  });
  it("validates API requests without changing existing projection contracts", async () => {
    const p = careerFireInputs(), r = careerFireRequest(p);
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p, careerFire: r }) }));
    expect(response.status).toBe(200);
    expect((await response.json()).rows.map((x: { salary: number }) => x.salary)).toEqual(r.salaries);
    for (const invalid of [{ ...r, salaries: [] }, { ...r, salaries: [Infinity] }, { ...r, risks: ["unknown"] }, { ...r, job: { ...r.job, extraMonthlySaving: 1 } }]) expect(() => parseCareerFireRequest(invalid)).toThrow();
    const bad = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs: p, careerFire: { ...r, job: { ...r.job, jobAge: 39 } } }) }));
    expect(bad.status).toBe(400);
  });
});
