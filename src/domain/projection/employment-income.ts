import { buildInflationFactors } from "./return-path";
import { evaluateMilestoneFunding, fundOpeningReserve, type ComparisonProjectionOptions } from "./calculate";
import type { CareerTransitionConfig } from "@/src/config/types";
import { parseCareerTransition } from "@/src/config/scenario-comparison";
import { applyCareerTransition, careerPhasesForInterval } from "@/src/domain/scenario/career";
import { estimateOntarioEmployment } from "@/src/domain/scenario/payroll";
import { assertUnchangedCppBeforeTransition, evaluateCareerFunding } from "./fire-milestones";
import type { ProjectionInputsWithReturnPaths } from "./return-path-model";
import { validateProjectionInputs, type ProjectionInputs, type FundingFailure } from "./types";

export type EmploymentIncomeRequest = {
  transitionAge?: number;
  retirementAge: number;
  stepMonths: number;
  maxAnnualGrossToday: number;
  resolutionAnnualGrossToday: number;
  career: CareerTransitionConfig | null;
};
export type IncomeBoundary = {
  status: "available" | "not_found" | "unavailable";
  annualGrossToday: number | null;
  annualNetCashToday: number | null;
  adjacentLowerFails: boolean | null;
  reason: string;
  testedCount: number;
  tested: Array<{ annualGrossToday: number; passes: boolean; failure?: FundingFailure | null }>;
};
export type EmploymentIncomePoint = {
  age: number; date: string; path: "baseline" | "stress";
  required: IncomeBoundary; livingCosts: IncomeBoundary;
  terminalFinancialAssetsToday: number | null; provisionalTax: boolean;
};
export type EmploymentIncomeResult = {
  request: EmploymentIncomeRequest; effectiveDate: string; stressConfigured: boolean;
  job?: JobEvaluationResult;
  points: EmploymentIncomePoint[];
  work: { simulations: number; simulatedMonths: number };
};

export function parseEmploymentIncomeRequest(raw: unknown): EmploymentIncomeRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Employment income assumptions must be an object.");
  const r = raw as Record<string, unknown>;
  if (Object.keys(r).some(k => !["transitionAge", "retirementAge", "stepMonths", "maxAnnualGrossToday", "resolutionAnnualGrossToday", "career"].includes(k))) throw new Error("Unknown employment income assumption.");
  if (typeof r.retirementAge !== "number" || !Number.isFinite(r.retirementAge)) throw new Error("Choose a full retirement age.");
  if (![1, 3, 12].includes(r.stepMonths as number)) throw new Error("Transition spacing must be 1, 3 or 12 months.");
  if (typeof r.maxAnnualGrossToday !== "number" || !Number.isFinite(r.maxAnnualGrossToday) || r.maxAnnualGrossToday <= 0 || r.maxAnnualGrossToday > 1000000) throw new Error("Gross search cap must be positive and at most 1,000,000 today.");
  if (typeof r.resolutionAnnualGrossToday !== "number" || ![1, 10, 100, 1000].includes(r.resolutionAnnualGrossToday) || r.maxAnnualGrossToday % r.resolutionAnnualGrossToday !== 0) throw new Error("Resolution must be 1, 10, 100 or 1,000 annual gross dollars and divide the search cap.");
  const career = r.career === null ? null : parseCareerTransition(r.career);
  if (career && (career.phases.some(p => p.kind === "coast" || p.kind !== career.phases[0].kind))) throw new Error("Select accumulation or Barista employment intervals of the same kind; Coast is a separate no-saving objective.");
  if (r.transitionAge !== undefined && (typeof r.transitionAge !== "number" || !Number.isFinite(r.transitionAge))) throw new Error("Choose a finite transition age.");
  return { ...(r.transitionAge === undefined ? {} : { transitionAge: r.transitionAge as number }), retirementAge: r.retirementAge, stepMonths: r.stepMonths as number, maxAnnualGrossToday: r.maxAnnualGrossToday, resolutionAnnualGrossToday: r.resolutionAnnualGrossToday, career };
}

const unavailable = (reason: string): IncomeBoundary => ({ status: "unavailable", annualGrossToday: null, annualNetCashToday: null, adjacentLowerFails: null, reason, testedCount: 0, tested: [] });

/** Sample the full bounded range before binary refinement. Certify a tested
 * boundary only: arbitrary unsampled feasible islands are not ruled out. */
export function solveIncomeBoundary(cap: number, resolution: number, evaluate: (gross: number, fresh: boolean) => boolean): IncomeBoundary {
  const samples = new Map<number, boolean>();
  const result = unavailable("");
  const check = (units: number, fresh = false) => {
    if (!fresh && samples.has(units)) return samples.get(units)!;
    const passes = evaluate(units * resolution, fresh);
    if (samples.has(units) && samples.get(units) !== passes) throw new Error("Candidate evaluation was not repeatable.");
    for (const [prior, passed] of samples) {
      if ((prior < units && passed && !passes) || (prior > units && !passed && passes)) throw new Error("Observed nonmonotonic feasibility; no minimum is reported.");
    }
    samples.set(units, passes);
    return passes;
  };
  try {
    const max = cap / resolution;
    for (let i = 0; i <= 16; i++) check(Math.floor(max * i / 16));
    if (!samples.get(max)) return { ...result, status: "not_found", reason: "No passing sampled income within the search cap; this does not prove impossibility or rule out unsampled feasible islands.", testedCount: samples.size, tested: [...samples].map(([n, passes]) => ({ annualGrossToday: n * resolution, passes })) };
    let high = Math.min(...[...samples].filter(([, passes]) => passes).map(([n]) => n));
    let low = Math.max(-1, ...[...samples].filter(([n, passes]) => !passes && n < high).map(([n]) => n));
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (check(mid)) high = mid; else low = mid;
    }
    if (!check(high, true) || (high > 0 && check(high - 1, true))) throw new Error("Adjacent lower income boundary was not verified.");
    return { ...result, status: "available", annualGrossToday: high * resolution, adjacentLowerFails: high > 0 ? true : null,
      reason: high === 0 ? "Zero income passes; no lower non-negative income exists." : "Tested passing boundary with adjacent lower income failing. Conditional on monotone feasibility; not a certified global minimum.",
      testedCount: samples.size, tested: [...samples].sort(([a], [b]) => a - b).map(([n, passes]) => ({ annualGrossToday: n * resolution, passes })) };
  } catch (error) {
    return { ...result, reason: error instanceof Error ? error.message : "Candidate evaluation failed.", testedCount: samples.size, tested: [...samples].map(([n, passes]) => ({ annualGrossToday: n * resolution, passes })) };
  }
}

export function materializeIncomeCandidate(baseline: ProjectionInputs, request: EmploymentIncomeRequest, age: number, gross: number): ProjectionInputs {
  const template = request.career;
  if (!template) throw new Error("Select explicit future employment assumptions.");
  if (template.phases.some(p => p.employment.mode !== "gross_estimate")) throw new Error("Unavailable: independent net/taxable/eligible overrides do not define a reliable salary relation. Explicitly select the supported gross estimate.");
  if (template.phases.some(p => p.contributions.some(c => c.employerMonthlyAmountToday > 0))) throw new Error("Unavailable: employer match taxation has no supported gross-to-net relation.");
  assertUnchangedCppBeforeTransition(baseline, template.cppBenefitMultiplier, age);
  const inputs = structuredClone(baseline);
  applyCareerTransition(inputs, { ...template, transitionAge: age, retirementAge: request.retirementAge,
    phases: careerPhasesForInterval(template, age, request.retirementAge).map(p => ({ ...p, employment: { mode: "gross_estimate", annualGrossToday: gross } })) });
  return validateProjectionInputs(inputs);
}

export function calculateEmploymentIncome(inputs: ProjectionInputsWithReturnPaths, raw: unknown, externalBeforeSimulation?: () => void): EmploymentIncomeResult {
  const request = parseEmploymentIncomeRequest(raw);
  const start = inputs.person.currentAge;
  if (request.retirementAge <= start || request.retirementAge > inputs.endAge || Math.abs((request.retirementAge - start) * 12 - Math.round((request.retirementAge - start) * 12)) > 1e-7) throw new Error("Full retirement must align to a projection month after the starting age and within the horizon.");
  const lastMonth = Math.min(Math.round((inputs.person.retirementAge - start) * 12), Math.round((request.retirementAge - start) * 12) - 1);
  const selectedMonth = request.transitionAge === undefined ? undefined : (request.transitionAge - start) * 12;
  if (selectedMonth !== undefined && (Math.round(selectedMonth) < 0 || Math.round(selectedMonth) > lastMonth || Math.abs(selectedMonth - Math.round(selectedMonth)) > 1e-7)) throw new Error("Transition must align to a supported working month.");
  const offsets = selectedMonth === undefined ? Array.from({ length: Math.floor(lastMonth / request.stepMonths) + 1 }, (_, i) => i * request.stepMonths) : [Math.round(selectedMonth)];
  if (selectedMonth === undefined && offsets.at(-1) !== lastMonth) offsets.push(lastMonth);
  if (offsets.length > 61) throw new Error("Income curve exceeds 61 transition dates; choose coarser spacing.");
  const normal = structuredClone(inputs);
  const stressConfigured = !!inputs.returnScenario?.inflationPath || inputs.accounts.some(a => !!a.returnPath);
  delete normal.returnScenario;
  normal.accounts.forEach(a => { delete a.returnPath; });
  const paths = stressConfigured ? [{ path: "baseline" as const, inputs: normal }, { path: "stress" as const, inputs }] : [{ path: "baseline" as const, inputs }];
  // The simulation itself has a validated bounded horizon; also bound total work
  // across dates/paths. Remaining points are explicitly unavailable, never omitted.
  const deadline = Date.now() + 30000;
  let simulatedMonths = 0;
  let simulations = 0;
  const points = paths.flatMap(({ path, inputs: active }) => offsets.map(offset => {
    const age = start + offset / 12;
    const date = new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7);
    const phases = request.career ? careerPhasesForInterval(request.career, age, request.retirementAge) : [];
    const phase = phases[0];
    type Evaluation = ReturnType<typeof evaluateCareerFunding>;
    const cache = new Map<number, Evaluation>();
    const rechecked = new Set<number>();
    const evaluate = (gross: number, fresh = false): Evaluation => {
      if ((!fresh || rechecked.has(gross)) && cache.has(gross)) return cache.get(gross)!;
      if (Date.now() > deadline || simulatedMonths > 2000000) throw new Error("Bounded simulation budget reached; this point was not completed.");
      // Below required employee withholding is a known failing salary, not a
      // broken model. Probe a valid candidate first to validate all other terms.
      const net = estimateOntarioEmployment(gross).annualNetCashToday;
      const withholding = phases.map(p => ({ age: p.startAge, amount: p.contributions.filter(c => c.funding === "income_withheld").reduce((n, c) => n + c.monthlyAmountToday * 12, 0) })).find(p => p.amount > net);
      if (withholding) {
        const month = Math.round((withholding.age - start) * 12);
        const failedDate = new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + month, 1)).toISOString().slice(0, 7);
        const failure: FundingFailure = { date: failedDate, category: "required_savings",
          shortfallToday: (withholding.amount - net) / 12,
          message: "Employee withholding exceeds net cash.", action: "Increase gross salary or review mandatory withholding." };
        const result: Evaluation = { age, passes: false, livingCostsFunded: false, livingCostsFailure: failure, failure,
          reason: failure.message, terminalFinancialAssetsToday: null, provisionalTax: false };
        cache.set(gross, result);
        return result;
      }
      const candidate = materializeIncomeCandidate(active, request, age, gross);
      externalBeforeSimulation?.();
      simulations++;
      simulatedMonths += Math.ceil((candidate.endAge - start) * 12);
      const result = evaluateCareerFunding(candidate, age, request.retirementAge, phase!.kind, phases);
      cache.set(gross, result);
      if (fresh) rechecked.add(gross);
      return result;
    };
    try {
      materializeIncomeCandidate(active, request, age, request.maxAnnualGrossToday);
      const required = solveIncomeBoundary(request.maxAnnualGrossToday, request.resolutionAnnualGrossToday, (gross, fresh) => evaluate(gross, fresh).passes);
      const livingCosts = solveIncomeBoundary(request.maxAnnualGrossToday, request.resolutionAnnualGrossToday, (gross, fresh) => evaluate(gross, fresh).livingCostsFunded);
      // Retain the first dated cause for each displayed failure, including a
      // failed adjacent salary. Use the comparator's own cause, not a floor or
      // reserve constraint that the living-cost comparison does not enforce.
      for (const [boundary, field] of [[required, "failure"], [livingCosts, "livingCostsFailure"]] as const) {
        boundary.testedCount = boundary.tested.length;
        // Keep bounded evidence: range endpoints, passing boundary and its
        // adjacent failure. The search still checks every original sample.
        const keep = new Set([0, request.maxAnnualGrossToday, boundary.annualGrossToday,
          boundary.annualGrossToday === null ? null : boundary.annualGrossToday - request.resolutionAnnualGrossToday,
          ...boundary.tested.filter(t => t.passes).slice(0, 1).map(t => t.annualGrossToday),
          ...boundary.tested.filter(t => !t.passes).slice(-1).map(t => t.annualGrossToday)]);
        boundary.tested = boundary.tested.filter(trial => keep.has(trial.annualGrossToday)).map(trial => ({ ...trial,
          failure: trial.passes ? null : cache.get(trial.annualGrossToday)?.[field] ?? null }));
      }
      for (const boundary of [required, livingCosts]) if (boundary.annualGrossToday !== null) {
        boundary.annualNetCashToday = estimateOntarioEmployment(boundary.annualGrossToday).annualNetCashToday - phase!.contributions.filter(c => c.funding === "income_withheld").reduce((n, c) => n + c.monthlyAmountToday * 12, 0);
      }
      const accepted = required.annualGrossToday === null ? null : evaluate(required.annualGrossToday);
      return { age, date, path, required, livingCosts, terminalFinancialAssetsToday: accepted?.terminalFinancialAssetsToday ?? null, provisionalTax: accepted?.provisionalTax ?? false };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Income curve unavailable.";
      return { age, date, path, required: unavailable(reason), livingCosts: unavailable(reason), terminalFinancialAssetsToday: null, provisionalTax: false };
    }
  }));
  return { request, effectiveDate: inputs.startDate, stressConfigured, points, work: { simulations, simulatedMonths } };
}

export type JobEvaluationRequest = EmploymentIncomeRequest & {
  annualSalary: number;
  jobAge: number;
  extraMonthlySaving: number;
  solveEarlySaving?: boolean;
};
type CareerMonth = Parameters<NonNullable<ComparisonProjectionOptions["onMonth"]>>[0];
export type JobTrial = {
  retirementAge: number;
  status: "funded" | "shortfall" | "unavailable";
  failure: FundingFailure | null;
  reason: string | null;
  annualTakeHome: number | null;
  monthlyInvested: number | null;
  monthlyCashSaved: number | null;
  terminalFinancialAssetsToday: number | null;
};
export type JobPlanResult = {
  target: JobTrial;
  earliestRetirementAge: number | null;
  tested: JobTrial[];
  lastRetirementAge: number;
  waitYears: number | null;
  waiting: Array<{ jobAge: number; trial: JobTrial }>;
};
export type JobEvaluationResult = {
  request: JobEvaluationRequest;
  currentPlan: JobPlanResult;
  reserveFunding?: { amountToday: number; deposits: Array<{ accountId: string; amount: number }>; comparison: JobPlanResult };
  salaryAlternative?: IncomeBoundary;
  sharedInputs?: ProjectionInputs;
  sharedInputsReason?: string;
  savingNeeded?: { status: IncomeBoundary["status"]; monthlyToday: number | null; adjacentLowerFails: boolean | null; reason: string };
  earlySaving: null | {
    status: "funded" | "not_funded" | "unavailable";
    reason: string;
    monthlyAdded: number;
    monthlyMissing: number;
    comparison: JobPlanResult | null;
  };
};

export function parseJobEvaluationRequest(raw: unknown): JobEvaluationRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Enter the job salary and ages.");
  const { annualSalary, jobAge, extraMonthlySaving, solveEarlySaving, ...rest } = raw as Record<string, unknown>;
  const request = parseEmploymentIncomeRequest(rest);
  if (typeof annualSalary !== "number" || !Number.isFinite(annualSalary) || annualSalary < 0 || annualSalary > 1000000) throw new Error("Annual salary must be between 0 and 1,000,000 CAD.");
  if (typeof jobAge !== "number" || !Number.isFinite(jobAge)) throw new Error("Enter the age when you change jobs.");
  if (typeof extraMonthlySaving !== "number" || !Number.isFinite(extraMonthlySaving) || extraMonthlySaving < 0 || extraMonthlySaving > 100000) throw new Error("Extra monthly saving must be between 0 and 100,000 CAD.");
  if (solveEarlySaving !== undefined && typeof solveEarlySaving !== "boolean") throw new Error("Saving search must be true or false.");
  return { ...request, annualSalary, jobAge, extraMonthlySaving, ...(solveEarlySaving === undefined ? {} : { solveEarlySaving }) };
}

/** Deposits into investments, including direct surplus but never counting a
 * waterfall deposit twice. This is saving actually routed by the monthly engine. */
export function careerInvestmentDeposits(inputs: ProjectionInputs, month: CareerMonth): number {
  const direct = inputs.savingsPolicy.mode === "advanced" && inputs.surplusAllocation.excess.mode === "allocate_to_account"
    && inputs.accounts.find(a => inputs.surplusAllocation.excess.mode === "allocate_to_account" && a.id === inputs.surplusAllocation.excess.destinationAccountId)?.type !== "cash"
    ? month.flow.surplusAllocation.redirected : 0;
  return (inputs.accounts.filter(a => a.type !== "cash").reduce((sum, a) => sum + (month.flow.accountContributions[a.id] ?? 0), direct)) / month.inflationFactor;
}

/** Temporary addition to an existing personal contribution route. Monthly
 * intervals preserve the exact original deposits, gaps and indexing. */
export function materializeEarlySaving(inputs: ProjectionInputs, endAge: number, monthly: number): ProjectionInputs {
  const modified = structuredClone(inputs);
  const account = modified.savingsPolicy.mode === "simple"
    ? modified.accounts.find(a => modified.savingsPolicy.mode === "simple" && a.id === modified.savingsPolicy.personalTfsaAccountId)
    : modified.accounts.find(a => a.type !== "cash" && a.contributionPhases.some(p => p.funding === "cash") && modified.contributionWaterfall.routes.some(r => r.sourceAccountId === a.id));
  if (!account || !modified.contributionWaterfall.routes.some(r => r.sourceAccountId === account.id)) throw new Error("No personal saving route is configured for extra deposits.");
  if (account.contributionPhases.some(p => p.startAge < endAge && p.funding !== "cash")) throw new Error("Extra saving needs a personal cash-funded contribution route.");
  const start = inputs.person.currentAge;
  const original = account.contributionPhases;
  const inflation = buildInflationFactors({ fallbackAnnualInflation: inputs.annualInflation,
    path: (inputs as ProjectionInputsWithReturnPaths).returnScenario?.inflationPath,
    startYear: Number(inputs.startDate.slice(0, 4)), startMonth: Number(inputs.startDate.slice(5, 7)),
    totalMonths: Math.round((inputs.endAge - start) * 12) });
  const phases = [] as typeof original;
  // A single monthly phase represents the sum without changing either term's
  // indexing. Preserve original nominal deposits exactly, including gaps.
  for (let i = 0; i < Math.round((inputs.person.retirementAge - start) * 12); i++) {
    const age = start + i / 12;
    const phase = original.find(p => p.startAge <= age + 1e-8 && p.endAge > age + 1e-8);
    const extra = age < endAge - 1e-8 ? monthly * inflation[i + 1] : 0;
    if (!phase && !extra) continue;
    const originalStart = phase ? Math.round((phase.startAge - start) * 12) : 0;
    const nominal = phase ? phase.monthlyAmountToday * (phase.phaseLocalIndexing ? inflation[originalStart] : 1)
      * Math.pow(1 + phase.indexingRate, (i + 1 - originalStart) / 12) : 0;
    phases.push({ id: `early-saving:${i}`, label: "Temporary saving comparison", startAge: age, endAge: start + (i + 1) / 12,
      monthlyAmountToday: nominal + extra, funding: phase?.funding ?? "cash", indexingRate: 0 });
  }
  account.contributionPhases = phases;
  return validateProjectionInputs(modified);
}

export function evaluateFixedSalaryJob(inputs: ProjectionInputs, request: JobEvaluationRequest, plan: ProjectionInputs, jobAge: number, retirementAge: number, beforeSimulation: () => void, observe?: (month: CareerMonth) => void, salary = request.annualSalary): JobTrial {
  const start = inputs.person.currentAge;
  try {
    const terms = { ...request, retirementAge };
    const candidate = materializeIncomeCandidate(plan, terms, jobAge, salary);
    const phases = careerPhasesForInterval(request.career!, jobAge, retirementAge);
    let invested = 0, cashSaved = 0, months = 0;
    beforeSimulation();
    const result = evaluateCareerFunding(candidate, jobAge, retirementAge, phases[0].kind, phases, month => {
      observe?.(month);
      if (month.age >= jobAge - 1e-8 && month.age < retirementAge - 1e-8) { invested += careerInvestmentDeposits(candidate, month); cashSaved += candidate.accounts.filter(a => a.type === "cash").reduce((sum, a) => sum + (month.flow.accountSurplusAllocations[a.id] ?? 0), 0) / month.inflationFactor; months++; }
    });
    const employment = candidate.person.employmentIncomePhases.find(p => Math.abs(p.startAge - jobAge) < 1e-8)!;
    return { retirementAge, status: result.passes ? "funded" : "shortfall", failure: result.failure ?? null, reason: result.reason,
      annualTakeHome: employment.annualNetCashToday, monthlyInvested: months === Math.round((retirementAge - jobAge) * 12) ? invested / months : null, monthlyCashSaved: months === Math.round((retirementAge - jobAge) * 12) ? cashSaved / months : null, terminalFinancialAssetsToday: result.terminalFinancialAssetsToday };
  } catch (error) {
    if (error instanceof Error && error.message === "Employee withholding exceeds estimated net cash.") {
      const net = estimateOntarioEmployment(salary).annualNetCashToday;
      const phase = careerPhasesForInterval(request.career!, jobAge, retirementAge).find(p => p.contributions.filter(c => c.funding === "income_withheld").reduce((n, c) => n + c.monthlyAmountToday * 12, 0) > net)!;
      const offset = Math.round((phase.startAge - start) * 12);
      const date = new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7);
      const shortfallToday = (phase.contributions.filter(c => c.funding === "income_withheld").reduce((n, c) => n + c.monthlyAmountToday * 12, 0) - net) / 12;
      return { retirementAge, status: "shortfall", failure: { date, category: "required_savings", shortfallToday, message: "Salary cannot cover required workplace saving.", action: "Increase salary or review workplace saving." }, reason: error.message, annualTakeHome: null, monthlyInvested: null, monthlyCashSaved: null, terminalFinancialAssetsToday: null };
    }
    return { retirementAge, status: "unavailable", failure: null, reason: error instanceof Error ? error.message : "Job calculation unavailable.", annualTakeHome: null, monthlyInvested: null, monthlyCashSaved: null, terminalFinancialAssetsToday: null };
  }
}

/** Annual fixed-salary grid, including the preferred date and fractional endpoint. */
export function fixedSalaryRetirementAges(jobAge: number, preferredAge: number, lastAge: number) {
  const ages = [preferredAge, lastAge];
  for (let age = jobAge + 1; age <= lastAge + 1e-8; age++) ages.push(age);
  return [...new Set(ages)].sort((a, b) => a - b);
}

export function validateJobEvaluationAges(inputs: ProjectionInputs, request: JobEvaluationRequest) {
  const start = inputs.person.currentAge;
  if (request.jobAge < start || request.jobAge > inputs.person.retirementAge || request.jobAge < 18 || request.jobAge >= 65 || Math.abs((request.jobAge - start) * 12 - Math.round((request.jobAge - start) * 12)) > 1e-7) throw new Error("Job-change age must fall within your current working plan and supported payroll ages 18–64.");
  if (request.retirementAge < request.jobAge + 1 || request.retirementAge > Math.min(65, inputs.endAge) || Math.abs((request.retirementAge - start) * 12 - Math.round((request.retirementAge - start) * 12)) > 1e-7) throw new Error("Choose retirement at least one year after changing jobs, no later than age 65 or the end of your plan.");
}

/** Fixed salary and chronological annual searches share the existing forward
 * evaluator. A search ceiling is never substituted for the entered salary. */
export function calculateJobEvaluation(inputs: ProjectionInputsWithReturnPaths, raw: unknown, externalBeforeSimulation?: () => void): EmploymentIncomeResult {
  const request = parseJobEvaluationRequest(raw);
  const start = inputs.person.currentAge;
  validateJobEvaluationAges(inputs, request);
  const deadline = Date.now() + 30000;
  let simulations = 0, simulatedMonths = 0;
  const evaluate = (plan: ProjectionInputs, jobAge: number, retirementAge: number, observe?: (month: CareerMonth) => void, salary = request.annualSalary) =>
    evaluateFixedSalaryJob(inputs, request, plan, jobAge, retirementAge, () => {
      if (Date.now() > deadline || simulatedMonths + Math.round((plan.endAge - start) * 12) > 2000000) throw new Error("Calculation limit reached. Some ages could not be checked.");
      externalBeforeSimulation?.();
      simulations++;
      simulatedMonths += Math.round((plan.endAge - start) * 12);
    }, observe, salary);
  const search = (plan: ProjectionInputs, checkWaiting = true): JobPlanResult => {
    const target = evaluate(plan, request.jobAge, request.retirementAge);
    const tested: JobTrial[] = [];
    const lastRetirementAge = Math.min(65, inputs.endAge);
    let earliestRetirementAge: number | null = null;
    // Include the supported endpoint even when annual steps start at a fractional age.
    for (const age of fixedSalaryRetirementAges(request.jobAge, request.retirementAge, lastRetirementAge)) {
      const trial = age === request.retirementAge ? target : evaluate(plan, request.jobAge, age);
      tested.push(trial);
      if (trial.status === "unavailable") break;
      if (trial.status === "funded") { earliestRetirementAge = age; break; }
    }
    const waiting: JobPlanResult["waiting"] = [];
    let waitYears: number | null = target.status === "funded" ? 0 : null;
    if (checkWaiting && target.status !== "unavailable" && waitYears === null) for (let age = request.jobAge + 1; age <= Math.min(inputs.person.retirementAge, request.retirementAge - 1) + 1e-8; age++) {
      const trial = evaluate(plan, age, request.retirementAge);
      waiting.push({ jobAge: age, trial });
      if (trial.status === "unavailable") break;
      if (trial.status === "funded") { waitYears = age - request.jobAge; break; }
    }
    return { target, tested, earliestRetirementAge, lastRetirementAge, waitYears, waiting };
  };
  const currentPlan = search(inputs);
  let reserveFunding: JobEvaluationResult["reserveFunding"];
  if (Math.abs(request.jobAge - start) < 1e-8 && currentPlan.target.failure?.category === "reserve") {
    const funded = fundOpeningReserve(inputs);
    if (funded.amount > .005) reserveFunding = { amountToday: funded.amount, deposits: funded.deposits, comparison: search(funded.inputs, false) };
  }
  let savingPrefix: CareerMonth[] | null = null;
  const savingCashFlow = (monthly: number) => {
    const modified = materializeEarlySaving(inputs, request.jobAge, monthly);
    if (!savingPrefix) {
      const prefix: CareerMonth[] = [];
      const original = evaluate(inputs, request.jobAge, request.retirementAge, m => { if (m.age < request.jobAge - 1e-8) prefix.push(structuredClone(m)); });
      if (original.status === "unavailable") throw new Error(original.reason!);
      savingPrefix = prefix;
    }
    const before = savingPrefix, after: CareerMonth[] = [];
    const newTrial = evaluate(modified, request.jobAge, request.retirementAge, m => { if (m.age < request.jobAge - 1e-8) after.push(structuredClone(m)); });
    if (newTrial.status === "unavailable") throw new Error(newTrial.reason!);
    const months = Math.round((request.jobAge - start) * 12);
    if (before.length !== months || after.length !== months) return { funded: false, missing: monthly, added: 0, modified };
    let minimumAdded = monthly, totalAdded = 0;
    for (let i = 0; i < months; i++) {
      const added = careerInvestmentDeposits(modified, after[i]) - careerInvestmentDeposits(inputs, before[i]);
      const out = after[i].flow.outflows;
      const available = (after[i].flow.income.total - after[i].targetedEventDeposits - out.essential - out.discretionary - out.liabilityCashPayment - out.oneTime - out.tax) / after[i].inflationFactor;
      const overspent = Math.max(0, after[i].flow.contributions.cashFunded / after[i].inflationFactor - available, after[i].flow.withdrawals.total / after[i].inflationFactor,
        (after[i].reserveShortfall - before[i].reserveShortfall) / after[i].inflationFactor);
      minimumAdded = Math.min(minimumAdded, added - overspent);
      totalAdded += added;
    }
    const missing = Math.max(0, monthly - Math.max(0, minimumAdded));
    return { funded: missing <= .005, missing, added: Math.max(0, totalAdded / months), modified };
  };
  let savingNeeded: JobEvaluationResult["savingNeeded"];
  let monthlySaving = request.extraMonthlySaving;
  if (request.solveEarlySaving) {
    if (currentPlan.target.status === "funded") {
      savingNeeded = { status: "available", monthlyToday: 0, adjacentLowerFails: null, reason: "Your chosen job and retirement goal already work with current saving." };
      monthlySaving = 0;
    } else if (request.jobAge <= start) {
      savingNeeded = { status: "unavailable", monthlyToday: null, adjacentLowerFails: null, reason: "There is no time to save before an immediate job change. Use the reserve check or a verified later job-change date below." };
    } else {
      // First bound saving by actual additional deposits, cash and room. Testing
      // an unaffordable upper salary-style bound would otherwise hide a useful
      // funded interval below it.
      const cashBoundary = solveIncomeBoundary(100000, 1, monthly => monthly > 0 && !savingCashFlow(monthly).funded);
      const affordableCap = cashBoundary.status === "not_found" ? 100000 : Math.max(0, (cashBoundary.annualGrossToday ?? 0) - 1);
      const boundary = cashBoundary.status === "unavailable" ? cashBoundary : solveIncomeBoundary(affordableCap, 1, monthly => {
        const trial = evaluate(materializeEarlySaving(inputs, request.jobAge, monthly), request.jobAge, request.retirementAge);
        if (trial.status === "unavailable") throw new Error(trial.reason ?? "Saving could not be checked.");
        return trial.status === "funded";
      });
      savingNeeded = { status: boundary.status, monthlyToday: boundary.annualGrossToday,
        adjacentLowerFails: boundary.adjacentLowerFails,
        reason: boundary.status === "available" ? "Tested monthly contribution increase; one dollar less fails the retirement goal. Cash flow and actual additional deposits are checked separately below."
          : boundary.status === "not_found" ? "No verified affordable saving increase met the goal using your current income and contribution routes (search limit $100,000/month). See the tested job and retirement alternatives."
          : boundary.reason };
      monthlySaving = boundary.annualGrossToday ?? 0;
    }
  }
  let earlySaving: JobEvaluationResult["earlySaving"] = null;
  if (monthlySaving > 0) {
    earlySaving = { status: "unavailable", reason: "Choose a later job-change age to save more beforehand.", monthlyAdded: 0, monthlyMissing: monthlySaving, comparison: null };
    if (request.jobAge > start) try {
      const { modified, funded, missing, added } = savingCashFlow(monthlySaving);
      earlySaving = { status: funded ? "funded" : "not_funded", monthlyAdded: added, monthlyMissing: missing,
        reason: funded ? "Extra deposits are covered by your current cash flow." : "Your current cash flow and saving routes cannot add the full amount. Existing automatic investments count as saving already; contribution room may also limit extra deposits.",
        comparison: funded ? search(modified) : null };
    } catch (error) {
      earlySaving.reason = error instanceof Error ? error.message : "Extra saving could not be checked.";
    }
  }
  const salaryAlternative = request.solveEarlySaving && savingNeeded?.status !== "available" && currentPlan.waitYears === null
    ? solveIncomeBoundary(request.maxAnnualGrossToday, request.resolutionAnnualGrossToday, salary => {
      const trial = evaluate(inputs, request.jobAge, request.retirementAge, undefined, salary);
      if (trial.status === "unavailable") throw new Error(trial.reason ?? "Salary alternative unavailable.");
      return trial.status === "funded";
    }) : undefined;
  // Only offer a cross-page scenario when the ordinary projection reproduces
  // every monthly flow of the constrained career evaluator. Different optional
  // saving/retention policies must not silently change the displayed answer.
  let sharedInputs: ProjectionInputs | undefined;
  let sharedInputsReason: string | undefined;
  const chosen = earlySaving?.status === "funded" && earlySaving.comparison?.target.status === "funded" ? materializeEarlySaving(inputs, request.jobAge, monthlySaving) : inputs;
  if (currentPlan.target.status === "funded" || chosen !== inputs) try {
    const candidate = materializeIncomeCandidate(chosen, request, request.jobAge, request.annualSalary);
    const expected: string[] = [];
    const trial = evaluate(chosen, request.jobAge, request.retirementAge, m => expected.push(JSON.stringify(m.flow)));
    if (trial.status !== "funded") throw new Error(trial.reason ?? "This scenario could not be verified.");
    if (Date.now() > deadline || simulatedMonths + Math.round((candidate.endAge - start) * 12) > 2000000) throw new Error("Calculation limit reached before shared-plan verification.");
    externalBeforeSimulation?.();
    simulations++; simulatedMonths += Math.round((candidate.endAge - start) * 12);
    let index = 0, same = true;
    const ordinary = evaluateMilestoneFunding(candidate, { onMonth: m => { if (JSON.stringify(m.flow) !== expected[index++]) same = false; } });
    if (!ordinary.complete || !ordinary.terminalFloorMet || index !== expected.length || !same) throw new Error("This job needs special cash-flow rules that the ordinary report cannot reproduce. Its result stays on this page.");
    sharedInputs = candidate;
  } catch (error) { sharedInputsReason = error instanceof Error ? error.message : "Shared scenario unavailable."; }
  return { request, effectiveDate: inputs.startDate, stressConfigured: false, points: [], work: { simulations, simulatedMonths }, job: { request, currentPlan, reserveFunding, earlySaving, savingNeeded, sharedInputs, sharedInputsReason, salaryAlternative } };
}
