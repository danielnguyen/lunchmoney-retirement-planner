import { careerPhasesForInterval } from "../scenario/career";
import { evaluateFixedSalaryJob, fixedSalaryRetirementAges, materializeIncomeCandidate, parseJobEvaluationRequest, validateJobEvaluationAges, type JobEvaluationRequest, type JobTrial } from "./employment-income";
import { evaluateCareerFunding, evaluateFireCandidate, parseFireMilestoneRequest, type FireCandidate, type FireMilestoneRequest } from "./fire-milestones";
import { evaluateRisk, materializeRisk, parseRiskRequest, type RiskRequest, type RiskOutcome } from "./risk-resilience";
import type { ProjectionInputsWithReturnPaths } from "./return-path-model";

export type CareerFireRequest = {
  job: JobEvaluationRequest;
  salaries: number[];
  alternatives: FireMilestoneRequest;
  risks: Array<"market" | "employment" | "combined">;
  risk: RiskRequest;
};
export type CareerFireSearch<T> = { status: "found" | "not_found" | "unavailable" | "not_selected"; candidate: T | null; tested: T[]; reason: string };
export type CareerFireRetirement = JobTrial & { date: string; yearsWorked: number; risks: Array<{ kind: CareerFireRequest["risks"][number]; outcome: RiskOutcome }> };
export type CareerFireAlternative = FireCandidate & { unavailable?: boolean; retirementAge: number; retirementDate: string; yearsWorked: number };
export type CareerFireRow = {
  salary: number;
  preferred: JobTrial;
  expected: CareerFireSearch<CareerFireRetirement>;
  resilient: CareerFireSearch<CareerFireRetirement>;
  coast: { preferred: CareerFireSearch<CareerFireAlternative>; later: CareerFireSearch<CareerFireAlternative> | null };
  barista: { preferred: CareerFireSearch<CareerFireAlternative>; later: CareerFireSearch<CareerFireAlternative> | null };
};
export type CareerFireResult = { request: CareerFireRequest; rows: CareerFireRow[]; lastRetirementAge: number; work: { simulations: number; simulatedMonths: number } };

export function parseCareerFireRequest(raw: unknown): CareerFireRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Choose career comparison assumptions.");
  const r = raw as CareerFireRequest;
  if (Object.keys(r).some(k => !["job", "salaries", "alternatives", "risks", "risk"].includes(k))) throw new Error("Unknown career comparison assumption.");
  if (!Array.isArray(r.salaries) || r.salaries.length < 1 || r.salaries.length > 5 || r.salaries.some(s => typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 1000000)) throw new Error("Choose one to five salaries between zero and 1,000,000 CAD.");
  if (!Array.isArray(r.risks) || new Set(r.risks).size !== r.risks.length || r.risks.some(k => !["market", "employment", "combined"].includes(k))) throw new Error("Select supported risk scenarios.");
  const job = parseJobEvaluationRequest(r.job), alternatives = parseFireMilestoneRequest(r.alternatives), risk = parseRiskRequest(r.risk);
  if (job.extraMonthlySaving !== 0) throw new Error("Career comparison uses existing saving; select extra saving in Career first.");
  if (alternatives.retirementAge !== job.retirementAge) throw new Error("Alternative paths must share the preferred retirement age.");
  if (alternatives.solveCoastIncome) throw new Error("Choose explicit Coast pay for this bounded comparison.");
  if (r.risks.some(k => k !== "employment") && risk.shock === 0) throw new Error("Select a positive market shock or deselect the market scenario.");
  if (r.risks.some(k => k !== "market") && risk.unemploymentMonths === 0) throw new Error("Select a positive unemployment interval or deselect the employment scenario.");
  return { job, alternatives, risk, risks: [...r.risks], salaries: [...r.salaries] };
}

/** Never certify a later passing test after an unavailable earlier test. */
export function searchCareerFire<T>(ages: number[], evaluate: (age: number) => T, state: (trial: T) => "funded" | "shortfall" | "unavailable"): CareerFireSearch<T> {
  const tested: T[] = [];
  for (const age of ages) {
    const trial = evaluate(age); tested.push(trial);
    if (state(trial) === "unavailable") return { status: "unavailable", candidate: null, tested, reason: "An earlier required test could not be completed. No earliest date is established." };
    if (state(trial) === "funded") return { status: "found", candidate: trial, tested, reason: "First passing tested date." };
  }
  return { status: "not_found", candidate: null, tested, reason: ages.length ? "No passing date within the tested range." : "No eligible working interval before this retirement date." };
}

export function calculateCareerFire(inputs: ProjectionInputsWithReturnPaths, raw: unknown, externalBeforeSimulation?: () => void): CareerFireResult {
  const request = parseCareerFireRequest(raw);
  validateJobEvaluationAges(inputs, request.job);
  const start = inputs.person.currentAge, lastRetirementAge = Math.min(65, inputs.endAge);
  const deadline = Date.now() + 30000, work = { simulations: 0, simulatedMonths: 0 };
  const beforeSimulation = () => {
    externalBeforeSimulation?.();
    const months = Math.round((inputs.endAge - start) * 12);
    if (Date.now() > deadline || work.simulatedMonths + months > 2000000) throw new Error("Calculation limit reached. Some ages could not be checked.");
    work.simulations++; work.simulatedMonths += months;
  };
  const dateAt = (age: number) => new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + Math.round((age - start) * 12), 1)).toISOString().slice(0, 7);
  // Distinguish the second job's interval IDs from the new-job preset while
  // retaining every dated amount and boundary. Both use the same materializer.
  const alternativeTerms = structuredClone(request.alternatives);
  for (const kind of ["coast", "barista"] as const) alternativeTerms[kind]?.phases.forEach(p => { p.id = `fire-${kind}:${p.id}`; });
  const rows = request.salaries.map((salary): CareerFireRow => {
    const job = { ...request.job, annualSalary: salary, career: request.job.career ? {
      ...request.job.career, phases: request.job.career.phases.map(p => ({ ...p, id: `fire-job:${p.id}` })),
    } : null };
    const cache = new Map<number, JobTrial>();
    const expectedAt = (age: number) => {
      if (!cache.has(age)) cache.set(age, evaluateFixedSalaryJob(inputs, job, inputs, job.jobAge, age, beforeSimulation));
      return cache.get(age)!;
    };
    const dated = (trial: JobTrial): CareerFireRetirement => ({ ...trial, date: dateAt(trial.retirementAge), yearsWorked: trial.retirementAge - job.jobAge, risks: [] });
    const ages = fixedSalaryRetirementAges(job.jobAge, job.retirementAge, lastRetirementAge);
    const preferred = expectedAt(job.retirementAge);
    const expected = searchCareerFire(ages, age => dated(expectedAt(age)), t => t.status);
    const resilient: CareerFireSearch<CareerFireRetirement> = request.risks.length ? searchCareerFire(ages, age => {
      const trial = dated(expectedAt(age));
      // Expected failure already rules out a date; reuse its evidence. Risks
      // share the exact candidate career, never the original baseline salary.
      if (trial.status !== "funded") return trial;
      try {
        const career = materializeIncomeCandidate(inputs, { ...job, retirementAge: age }, job.jobAge, salary);
        for (const kind of request.risks) {
          const risk = { ...request.risk, ...(kind === "market" ? { unemploymentMonths: 0 } : {}), ...(kind === "employment" ? { shock: 0 } : {}) };
          const stressed = materializeRisk(career, risk);
          beforeSimulation();
          const flows: string[] = [];
          const funding = evaluateCareerFunding(stressed, job.jobAge, age, "active_plan",
            careerPhasesForInterval(job.career!, job.jobAge, age), m => flows.push(JSON.stringify(m.flow)));
          beforeSimulation();
          let index = 0, same = true;
          const outcome = evaluateRisk(stressed, risk.startMonth, m => { if (JSON.stringify(m.flow) !== flows[index++]) same = false; });
          if (!same || index !== flows.length) throw new Error("These job terms need cash-flow rules the ordinary risk scenario cannot reproduce. Resilience is unavailable.");
          trial.risks.push({ kind, outcome });
          // Risk's goal flag allows reserve use. Resilient retirement also
          // protects the reserve from job change, allowing recovered buildup.
          const jobDate = dateAt(job.jobAge);
          const previousDate = dateAt(job.jobAge - 1 / 12);
          const reserve = outcome.rows.find(r => r.date >= previousDate && r.reserveGapToday > .005);
          const openingGap = jobDate === inputs.startDate.slice(0, 7) && (outcome.openingReserve?.gapToday ?? 0) > .005;
          if (outcome.status !== "calculated" || !outcome.shockObserved) {
            trial.status = "unavailable"; trial.reason = outcome.reason || "Selected risk timing was not observed."; break;
          }
          if (!outcome.goalMet || !funding.passes || reserve || openingGap) {
            trial.status = "shortfall"; trial.reason = reserve || openingGap ? `${reserve?.date ?? jobDate}: protected reserve is not maintained under ${kind} risk.` : funding.reason ?? outcome.reason;
          }
        }
      } catch (error) { trial.status = "unavailable"; trial.reason = error instanceof Error ? error.message : "Risk unavailable."; }
      return trial;
    }, t => t.status) : { status: "not_selected", candidate: null, tested: [], reason: "Select risk scenarios to test resilience." };
    const alternative = (kind: "coast" | "barista", retirementAge: number): CareerFireSearch<CareerFireAlternative> => {
      const offsets: number[] = [];
      for (let month = 0; month < Math.round((retirementAge - job.jobAge) * 12); month += request.alternatives.stepMonths) offsets.push(month);
      return searchCareerFire(offsets.map(m => job.jobAge + m / 12), age => {
        try {
          const career = materializeIncomeCandidate(inputs, { ...job, retirementAge }, job.jobAge, salary);
          beforeSimulation();
          const precedingPhases = age > job.jobAge ? careerPhasesForInterval(job.career!, job.jobAge, age) : [];
          const result = evaluateFireCandidate(career, { ...alternativeTerms, retirementAge }, kind, age, precedingPhases);
          return { ...result, date: dateAt(age), retirementAge, retirementDate: dateAt(retirementAge), yearsWorked: age - job.jobAge };
        } catch (error) {
          return { age, date: dateAt(age), retirementAge, retirementDate: dateAt(retirementAge), yearsWorked: age - job.jobAge, unavailable: true, passes: false, terminalFinancialAssetsToday: null, provisionalTax: true,
            reason: error instanceof Error ? error.message : "Alternative could not be checked." };
        }
      }, t => t.unavailable ? "unavailable" : t.passes ? "funded" : "shortfall");
    };
    const alternatives = (kind: "coast" | "barista") => {
      const preferred = alternative(kind, job.retirementAge);
      // One disclosed later target, not a joint optimum over two dates.
      const later = preferred.status === "not_found" && lastRetirementAge > job.retirementAge ? alternative(kind, lastRetirementAge) : null;
      return { preferred, later };
    };
    return { salary, preferred, expected, resilient, coast: alternatives("coast"), barista: alternatives("barista") };
  });
  return { request, rows, lastRetirementAge, work };
}
