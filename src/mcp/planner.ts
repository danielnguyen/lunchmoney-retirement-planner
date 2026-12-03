import { z } from "zod";
import { loadCurrentBaseline } from "@/src/domain/baseline/load";
import { createLunchMoneyReadService } from "@/src/integrations/lunchmoney/read-service";
import { baselineWarningCodes, type CurrentBaseline } from "@/src/domain/baseline/types";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { evaluateFixedSalaryJob, fixedSalaryRetirementAges, validateJobEvaluationAges, type JobEvaluationRequest, type JobTrial } from "@/src/domain/projection/employment-income";
import { searchCareerFire } from "@/src/domain/projection/career-fire";
import { careerPreset } from "@/src/domain/scenario/career";

export const summaryInput = z.strictObject({});
export const comparisonInput = z.strictObject({
  jobChangeAge: z.number().finite().min(18).lt(65),
  annualGrossSalaries: z.array(z.number().finite().min(0).max(1000000)).min(1).max(5),
  preferredRetirementAge: z.number().finite().min(19).max(65).optional(),
});
export class McpPlannerError extends Error {}
export const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
export function context(b: CurrentBaseline) {
  return {
    source: "saved_configuration_and_fresh_lunch_money",
    dataThrough: date(b.dataThrough), analysisDate: new Date().toISOString().slice(0, 10),
    transactionWindow: { startDate: date(b.transactionWindow.startDate), endDate: date(b.transactionWindow.endDate) },
    projectionStartDate: date(b.projectionInputs.startDate), currency: "CAD", amounts: "today_dollars",
    warnings: [...new Set(b.warnings.map(w => w.code).filter(c => baselineWarningCodes.includes(c)))],
    caveats: ["Model estimates, not a guarantee. Review saved assumptions and data coverage in the planner."],
  };
}
export async function savedBaseline() {
  try {
    // All pagination requests share this deadline, rather than resetting per page.
    const reader = createLunchMoneyReadService(process.env.LUNCHMONEY_API_TOKEN, AbortSignal.timeout(15000));
    return await loadCurrentBaseline({ reader });
  } catch { throw new McpPlannerError("Saved plan unavailable. Check the saved configuration and Lunch Money connection in the planner, then retry."); }
}
export function calculationBudget(b: CurrentBaseline) {
  const deadline = Date.now() + 30000;
  let months = 0;
  return () => {
    months += Math.round((b.projectionInputs.endAge - b.projectionInputs.person.currentAge) * 12);
    if (Date.now() > deadline || months > 2000000) throw new Error("Calculation limit reached");
  };
}
export function savedPlanSummary(b: CurrentBaseline) {
  const p = structuredClone(b.projectionInputs);
  const result = calculateProjection(p, {}, calculationBudget(b)), s = result.summary;
  return {
    ...context(b), currentAge: p.person.currentAge, retirementAge: p.person.retirementAge,
    endAge: p.endAge, annualInflation: p.annualInflation,
    assumptions: { taxMode: p.tax.mode, minimumEndingFinancialAssetsToday: p.retirementRequirement.minimumEndingFinancialAssetsToday,
      returns: "Saved account returns and configured return paths", spending: "Saved spending schedule", benefits: "Saved CPP, OAS and pension assumptions" },
    completion: result.projectionCompletion.status,
    retirementDate: date(s.retirementDate), financialAssetsAtRetirementToday: s.financialAssetsAtRetirementToday,
    retirementGoalToday: s.retirementGoalToday, goalGapToday: s.goalGapToday,
    financialAssetsDepletionAge: s.financialAssetsDepletionAge, endingFinancialAssetsToday: s.endingFinancialAssetsToday,
  };
}
// Explicit scalar allowlist: domain reasons/failures can contain private labels.
function trial(t: JobTrial, b: CurrentBaseline) {
  const p = b.projectionInputs;
  const retirementDate = new Date(Date.UTC(Number(p.startDate.slice(0, 4)), Number(p.startDate.slice(5, 7)) - 1 + Math.round((t.retirementAge - p.person.currentAge) * 12), 1)).toISOString().slice(0, 10);
  return { retirementAge: t.retirementAge, retirementDate, status: t.status,
    annualTakeHomeToday: t.annualTakeHome, monthlyInvestedToday: t.monthlyInvested,
    monthlyCashSavedToday: t.monthlyCashSaved, terminalFinancialAssetsToday: t.terminalFinancialAssetsToday };
}
export function compareCareers(b: CurrentBaseline, raw: unknown) {
  const args = comparisonInput.parse(raw), p = structuredClone(b.projectionInputs);
  const retirementAge = args.preferredRetirementAge ?? p.person.retirementAge;
  const career = careerPreset(p, "reduced_income").careerTransition!;
  career.phases.forEach(phase => { phase.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  const job: JobEvaluationRequest = { annualSalary: 0, jobAge: args.jobChangeAge, retirementAge,
    extraMonthlySaving: 0, stepMonths: 12, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career };
  try { validateJobEvaluationAges(p, job); }
  catch { throw new McpPlannerError("Choose a job age within the saved working plan and retirement at least one year later, on a supported month, through age 65 or the plan end."); }
  const beforeSimulation = calculationBudget(b);
  const lastAge = Math.min(65, p.endAge);
  const rows = args.annualGrossSalaries.map(salary => {
    const request = { ...job, annualSalary: salary }, cache = new Map<number, JobTrial>();
    const evaluate = (age: number) => {
      if (!cache.has(age)) cache.set(age, evaluateFixedSalaryJob(p, request, p, job.jobAge, age, beforeSimulation));
      return cache.get(age)!;
    };
    const preferred = evaluate(retirementAge);
    const earliest = searchCareerFire(fixedSalaryRetirementAges(job.jobAge, retirementAge, lastAge), evaluate, t => t.status);
    return { annualGrossSalaryToday: salary, preferred: trial(preferred, b), earliest: {
      status: earliest.status, result: earliest.candidate ? trial(earliest.candidate, b) : null,
      testedDates: earliest.tested.length,
    } };
  });
  return { ...context(b), jobChangeAge: job.jobAge, preferredRetirementAge: retirementAge,
    search: { firstAge: job.jobAge + 1, lastAge, stepMonths: 12, includesPreferredAndEndpoint: true },
    assumptions: ["Illustrative Ontario 2026 gross-to-net payroll; no employer match or new workplace withholding.",
      "Saved plan before job change; configured personal saving, spending, returns, reserve and contribution-room rules afterwards.",
      "Salary indexed with saved inflation; selected job continues to each tested retirement date. CPP multiplier is unchanged.",
      "No extra saving, stress or resilience analysis. First passing tested date only; unavailable checks prevent an earliest-date claim."],
    rows };
}
