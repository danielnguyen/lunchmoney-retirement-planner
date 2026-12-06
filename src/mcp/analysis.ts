import { decisionContext, decisionFields, decisionPage, decisionMonth, decisionEmployment, careerSelection, resolveCareer } from "./decision-context";
import { readinessSpendingRows, readinessStatusLabel } from "../domain/projection/readiness-presentation";
import { createHash } from "node:crypto";
import { baselineReconciliationSections, spendingHistorySections, reconciliationTopics } from "../domain/explanations/baseline-reconciliation";
import { resolveLiabilityTerm } from "../domain/projection/liability-interest";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import type { ProjectionInputs, FundingFailure } from "@/src/domain/projection/types";
import { calculateProjection, calculateSpendingCapacity } from "@/src/domain/projection/calculate";
import { buildAnnualChartData } from "@/src/domain/projection/presentation";
import { calculateJobEvaluation, calculateEmploymentIncome, type JobTrial, type JobPlanResult, type IncomeBoundary } from "@/src/domain/projection/employment-income";
import { calculateFireMilestones, type FireCandidate } from "@/src/domain/projection/fire-milestones";
import { calculateCareerFire, type CareerFireSearch, type CareerFireAlternative, type CareerFireRetirement } from "@/src/domain/projection/career-fire";
import { calculateRiskResilience, type RiskOutcome, type RiskEvent } from "@/src/domain/projection/risk-resilience";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import { resolveMonthlyReturn } from "@/src/domain/projection/return-path";
import { careerPreset } from "@/src/domain/scenario/career";
import { context, date, calculationBudget, McpPlannerError } from "./planner";

const age = z.number().finite().min(18).max(120);
const money = z.number().finite().min(0).max(1000000);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const unique = <T>(items: T[]) => new Set(items).size === items.length;
const employment = decisionEmployment;
const postEmployment = z.union([z.strictObject({ mode: z.literal("configured_path") }), employment]);
const riskFields = {
  startMonth: month, shock: z.number().finite().min(0).max(.9),
  unemploymentMonths: z.number().int().min(0).max(60), recoveryMonths: z.number().int().min(0).max(120),
  postEmployment: postEmployment.optional(), spendingReduction: z.number().finite().min(0).max(1).optional(),
  durations: z.array(z.number().int().min(0).max(60)).min(1).max(5).refine(unique).optional(),
  shocks: z.array(z.number().finite().min(0).max(.9)).min(1).max(5).refine(unique).optional(),
};
const riskSchema = z.strictObject(riskFields);
const riskDefaults = (r: z.infer<typeof riskSchema>) => ({ ...r, postEmployment: r.postEmployment ?? { mode: "configured_path" as const }, spendingReduction: r.spendingReduction ?? 0, durations: r.durations ?? [r.unemploymentMonths], shocks: r.shocks ?? [r.shock] });
export const assumptionsInput = z.strictObject({ offset: decisionFields.offset, evidenceFingerprint: decisionFields.evidenceFingerprint, topics: z.array(z.enum(["mortgages", "spending", "returns", "benefits", "inflation", "targets", "decisions"])).min(1).max(7).refine(unique), asOfMonth: month.optional() }).refine(a => a.offset === undefined && a.evidenceFingerprint === undefined || a.topics.length === 1 && a.topics[0] === "decisions");
const measures = ["financialAssets", "totalNetWorth", "grossCashInflow", "netCashAvailable", "essential", "discretionary", "tax", "liabilityCashPayment", "actualContributions", "surplusFundedContributions", "totalOutflows"] as const;
export const seriesInput = z.strictObject({ measures: z.array(z.enum(measures)).min(1).max(measures.length).refine(unique), mode: z.enum(["real", "nominal"]).optional(), fromYear: z.number().int().min(1900).max(2300).optional(), throughYear: z.number().int().min(1900).max(2300).optional() }).refine(a => a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear);
export const incomeInput = z.strictObject({ ...decisionFields, career: careerSelection.nullable().optional(), view: z.enum(["boundary", "curve", "job"]).optional(), stepMonths: z.union([z.literal(1), z.literal(3), z.literal(12)]).optional(), annualSalary: money.optional(), extraMonthlySaving: z.number().finite().min(0).max(100000).optional(), solveEarlySaving: z.boolean().optional(), jobChangeAge: age, retirementAge: age, strategy: z.enum(["accumulation", "barista"]).optional(), maxAnnualGrossToday: money.positive().optional(), resolutionAnnualGrossToday: z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000)]).optional() }).refine(a => (a.maxAnnualGrossToday ?? 500000) % (a.resolutionAnnualGrossToday ?? 100) === 0);
export const spendingInput = z.strictObject({ ...decisionFields, periods: z.array(z.number().int().min(1).max(100)).min(1).max(12).refine(unique) });
export const fireInput = z.strictObject({ ...decisionFields, spendingOffset: z.number().int().min(0).max(100000).optional().describe("For goal progress/funding, repeat the same outer offset and set spendingOffset to spending.nextOffset. Requires evidenceFingerprint for continuation."), career: careerSelection.nullable().optional(), coastTerms: careerSelection.optional(), baristaTerms: careerSelection.optional(), view: z.enum(["summary", "tested", "progress", "funding"]).optional(), kind: z.enum(["coast", "barista", "full"]).optional(), path: z.enum(["baseline", "stress"]).optional(), salary: z.number().int().min(1).max(5).optional(), search: z.enum(["full", "resilient", "coast", "barista"]).optional(), mode: z.enum(["goal", "career"]), retirementAge: age.optional(), stepMonths: z.union([z.literal(1), z.literal(3), z.literal(12)]).optional(), coast: employment.nullable().optional(), barista: employment.nullable().optional(), fullCppBenefitMultiplier: z.number().finite().min(0).max(1).optional(), solveCoastIncome: z.boolean().optional(), jobChangeAge: age.optional(), annualGrossSalaries: z.array(money).min(1).max(5).optional(), risks: z.array(z.enum(["market", "employment", "combined"])).max(3).refine(unique).optional(), risk: riskSchema.optional() }).refine(a => a.mode === "goal" ? a.jobChangeAge === undefined && a.annualGrossSalaries === undefined && a.risk === undefined && a.risks === undefined : a.jobChangeAge !== undefined && a.annualGrossSalaries !== undefined && !a.solveCoastIncome && (!a.risks?.length || a.risk !== undefined)).refine(a => a.spendingOffset === undefined || (a.mode === "goal" && (a.view === "progress" || a.view === "funding")), { message: "spendingOffset requires goal progress or funding view" });
export const riskInput = z.strictObject({ ...decisionFields, ...riskFields, view: z.enum(["summary", "matrix", "mitigations", "boundaries", "detail"]).optional(), selection: z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("scenario"), name: z.enum(["baseline", "market", "employment", "combined"]) }), z.strictObject({ kind: z.literal("matrix"), item: z.number().int().min(1).max(25) }), z.strictObject({ kind: z.literal("mitigation"), item: z.number().int().min(1).max(30) })]).optional(), includeMatrix: z.boolean().optional(), includeMitigations: z.boolean().optional(), detail: z.strictObject({ scenario: z.enum(["baseline", "market", "employment", "combined"]), fromMonth: month.optional(), months: z.number().int().min(1).max(24).optional() }).optional() });

function provenance(b: CurrentBaseline, key: string) {
  const p = b.provenance[key];
  return { source: p && ["local_configuration", "lunchmoney_derived", "canadian_reference"].includes(p.sourceType) ? p.sourceType : "unavailable", effectiveDate: p ? date(p.effectiveDate) : null };
}
export function savedAssumptions(b: CurrentBaseline, raw: unknown) {
  const args = assumptionsInput.parse(raw), { topics, asOfMonth } = args, p = b.projectionInputs as ProjectionInputsWithReturnPaths;
  const discovery = topics.includes("decisions") ? decisionContext(b, args) : null;
  const selectedMonth = asOfMonth ?? p.startDate.slice(0, 7);
  const value = (key: string, resolved: number | string | null, unit: string) => ({ value: resolved, unit, ...provenance(b, key) });
  const selected: Record<string, unknown> = {};
  for (const topic of topics) {
    if (topic === "decisions") selected.decisions = {
      scenarios: decisionPage((b.scenarioComparison ?? []).slice(0, 20).map((x, i) => ({ item: i + 1, careerAvailable: !!x.careerTransition })), args.offset),
      contributions: decisionPage(p.accounts.flatMap((x, i) => x.contributionPhases.map((c, n) => ({ account: i + 1, type: x.type, phase: n + 1, startAge: c.startAge, endAge: c.endAge, funding: c.funding }))), args.offset),
      semantics: "Response-local selectors for explicit temporary comparison controls. Discover spending periods with topic spending. Fingerprints bind the selected scenario to the fresh source inputs.",
    };
    if (topic === "mortgages") selected.mortgages = p.liabilities.filter(l => l.role === "primary_mortgage").map((l, i) => {
      const treatment = l.treatment;
      const term = treatment.mode === "amortizing" ? resolveLiabilityTerm(treatment, selectedMonth) : undefined;
      const t = term ? { ...treatment, ...term } : treatment, prefix = `liabilities.${l.id}.treatment.`;
      const termValue = (key: string, resolved: number | string, unit: string) => ({
        ...value(prefix + key, resolved, unit),
        ...(term && term.kind !== "legacy" ? { effectiveDate: date(term.effectiveDate) } : {}),
      });
      return { item: i + 1, role: l.role ?? "other_liability", treatment: t.mode, ...(t.mode === "amortizing" && term ? {
        rate: termValue("annualInterestRate", t.annualInterestRate, "annual_fraction"), convention: termValue("interestRateConvention", t.interestRateConvention, "convention"),
        payment: termValue("regularPaymentAmount", t.regularPayment.amount, "CAD_nominal"), frequency: t.regularPayment.frequency,
        monthlyEquivalent: termValue("monthlyEquivalent", t.regularPayment.monthlyEquivalent, "CAD_nominal_per_month"), scheduleStartDate: date(term.effectiveDate),
        selectedMonth, termKind: term.kind, termEndDate: term.endDate ? date(term.endDate) : null,
        projectionBoundary: "whole_calendar_month_before_interest_and_payment",
      } : { selectedMonth, termStatus: "no_coverage" }) };
    });
    if (topic === "spending") selected.spending = { essential: value("monthlyEssentialSpendingToday", p.monthlyEssentialSpendingToday, "CAD_today_per_month"), discretionary: value("monthlyDiscretionarySpendingToday", p.monthlyDiscretionarySpendingToday, "CAD_today_per_month"), periods: p.spendingPhases.map((s, i) => ({ period: i + 1, startAge: s.startAge, endAge: s.endAge, source: s.source, essentialMultiplier: value(`spendingPhases.${s.id}.essentialMultiplier`, s.essentialMultiplier, "multiplier"), discretionaryMultiplier: value(`spendingPhases.${s.id}.discretionaryMultiplier`, s.discretionaryMultiplier, "multiplier") })) };
    if (topic === "returns") selected.returns = p.accounts.map((a, i) => {
      const resolved = resolveMonthlyReturn({ fallbackAnnualReturn: a.annualReturn, path: a.returnPath, calendarYear: Number(selectedMonth.slice(0, 4)), calendarMonth: Number(selectedMonth.slice(5, 7)) });
      return { item: i + 1, type: a.type, annualReturn: value(`accounts.${a.id}.annualReturn`, a.annualReturn, "annual_fraction"), configuredPath: !!a.returnPath,
        selectedMonth, selectedRate: resolved.configuredRate, rateUnit: resolved.source === "monthly_path" ? "monthly_fraction" : "annual_fraction", rateSource: resolved.source };
    });
    if (topic === "inflation") {
      const path = p.returnScenario?.inflationPath;
      const annual = path?.mode === "annual" ? path.entries.find(e => e.calendarYear === Number(selectedMonth.slice(0, 4))) : undefined;
      const monthly = path?.mode === "monthly" ? path.entries.find(e => e.calendarMonth === selectedMonth) : undefined;
      selected.inflation = { fallback: value("annualInflation", p.annualInflation, "annual_fraction"), configuredPath: !!path, selectedMonth,
        selectedRate: monthly?.monthlyInflation ?? annual?.annualInflation ?? p.annualInflation,
        rateUnit: monthly ? "monthly_fraction" : "annual_fraction", rateSource: monthly ? "monthly_path" : annual ? "annual_path" : "constant_annual_fallback" };
    }
    if (topic === "benefits") selected.benefits = {
      cpp: { amountAt65: value("person.cpp.monthlyAmountAt65Today", p.person.cpp.monthlyAmountAt65Today, "CAD_today_per_month"), startAge: value("person.cpp.startAge", p.person.cpp.startAge, "age_years"), indexing: value("person.cpp.indexingRate", p.person.cpp.indexingRate, "annual_fraction") },
      oas: { fullAmountAt65: value("person.oas.fullMonthlyAmountAt65Today", p.person.oas.fullMonthlyAmountAt65Today, "CAD_today_per_month"), eligibilityFraction: value("person.oas.eligibility.fraction", p.person.oas.eligibility.fraction, "fraction"), startAge: value("person.oas.startAge", p.person.oas.startAge, "age_years"), indexing: value("person.oas.indexingRate", p.person.oas.indexingRate, "annual_fraction") },
      pension: { amount: value("person.annualPensionToday", p.person.annualPensionToday, "CAD_today_per_year"), startAge: value("person.pensionStartAge", p.person.pensionStartAge, "age_years"), indexing: value("person.pensionIndexingRate", p.person.pensionIndexingRate, "annual_fraction") },
    };
    if (topic === "targets") selected.targets = { retirementAge: value("person.retirementAge", p.person.retirementAge, "age_years"), terminalAge: value("endAge", p.endAge, "age_years"), retirementGoal: value("retirementGoalToday", p.retirementGoalToday, "CAD_today"), terminalFloor: value("retirementRequirement.minimumEndingFinancialAssetsToday", p.retirementRequirement.minimumEndingFinancialAssetsToday, "CAD_today") };
  }
  return { ...context(b), ...(discovery ? discovery.metadata : {}), topics: selected };
}
export function savedSeries(b: CurrentBaseline, raw: unknown) {
  const a = seriesInput.parse(raw), p = structuredClone(b.projectionInputs), mode = a.mode ?? "real";
  const r = calculateProjection(p, {}, calculationBudget(b));
  const rows = buildAnnualChartData(p, r, mode).map((row, i) => ({ year: row.year, age: row.age, startDate: date(r.annual[i].period.startDate), endDate: date(r.annual[i].period.endDate), status: r.annual[i].period.status, values: Object.fromEntries(a.measures.map(m => [m, m === "totalOutflows" ? r.annual[i][mode].outflows.total : row[m]])) })).filter(row => (a.fromYear === undefined || row.year >= a.fromYear) && (a.throughYear === undefined || row.year <= a.throughYear));
  return { ...context(b), amounts: mode === "real" ? "today_dollars" : "nominal_dollars", mode, completion: r.projectionCompletion.status, completedThroughDate: date(r.projectionCompletion.completedThroughDate), completedThroughAge: r.projectionCompletion.completedThroughAge, stoppedBeforeMonth: r.projectionCompletion.stoppedBeforeMonth, measures: a.measures, fromYear: a.fromYear ?? null, throughYear: a.throughYear ?? null, points: rows.slice(0, 20), nextYear: rows[20]?.year ?? null, availablePeriodsInRange: rows.length, semantics: "Annual flows cover only the reported period; balances are period-end. No missing months are filled. Request nextYear as fromYear to continue." };
}
function terms(p: ProjectionInputs, kind: "reduced_income" | "barista" | "coast", e: z.infer<typeof employment>) {
  const t = careerPreset(p, kind).careerTransition!;
  t.phases.forEach(phase => { phase.employment = e; });
  return t;
}
const failure = (f?: FundingFailure | null) => f ? { date: f.date, category: f.category, shortfallToday: f.shortfallToday } : null;
const boundary = (r: IncomeBoundary) => ({ status: r.status, annualGrossToday: r.annualGrossToday, annualNetCashToday: r.annualNetCashToday, adjacentLowerFails: r.adjacentLowerFails, testedCount: r.testedCount, evidence: r.tested.map(t => ({ annualGrossToday: t.annualGrossToday, passes: t.passes, failure: failure(t.failure) })) });
const careerAssumptions = ["Illustrative Ontario gross-to-net estimate; no new employer match or workplace withholding. Selected career terms apply; default presets retain saved personal saving and spending except Coast.", "Salary indexed with saved inflation; CPP unchanged unless explicitly selected. Results are conditional tested boundaries, not global optima."];
export function careerIndependence(b: CurrentBaseline, raw: unknown) {
  const a = incomeInput.parse(raw), resolved = decisionContext(b, a), p = resolved.inputs;
  const request = { ...(a.view === "curve" ? {} : { transitionAge: a.jobChangeAge }), retirementAge: a.retirementAge, stepMonths: a.stepMonths ?? 12, maxAnnualGrossToday: a.maxAnnualGrossToday ?? 500000, resolutionAnnualGrossToday: a.resolutionAnnualGrossToday ?? 100, career: a.career === null ? null : a.career ? resolveCareer(b, p, a.career) : terms(p, a.strategy === "barista" ? "barista" : "reduced_income", { mode: "gross_estimate", annualGrossToday: 0 }) };
  const r = a.view === "job" ? calculateJobEvaluation(p, { ...request, transitionAge: undefined, jobAge: a.jobChangeAge, annualSalary: a.annualSalary ?? 60000, extraMonthlySaving: a.extraMonthlySaving ?? 0, solveEarlySaving: a.solveEarlySaving ?? true }, resolved.beforeSimulation) : calculateEmploymentIncome(p, request, resolved.beforeSimulation);
  resolved.checkBudget();
  const trial = (t: JobTrial) => ({ retirementDate: decisionMonth(p, t.retirementAge), retirementAge: t.retirementAge, status: t.status, failure: failure(t.failure), annualTakeHomeToday: t.annualTakeHome, monthlyInvestedToday: t.monthlyInvested, monthlyCashSavedToday: t.monthlyCashSaved, terminalFinancialAssetsToday: t.terminalFinancialAssetsToday });
  const plan = (plan: JobPlanResult) => ({ target: trial(plan.target), earliestRetirementAge: plan.earliestRetirementAge, lastRetirementAge: plan.lastRetirementAge, waitYears: plan.waitYears, tested: decisionPage(plan.tested.map(trial), a.offset), waiting: decisionPage(plan.waiting.map(x => ({ jobAge: x.jobAge, jobDate: decisionMonth(p, x.jobAge), trial: trial(x.trial) })), a.offset) });
  const job = r.job ? { currentPlan: plan(r.job.currentPlan), reserveFunding: r.job.reserveFunding ? { amountToday: r.job.reserveFunding.amountToday, comparison: plan(r.job.reserveFunding.comparison) } : null, salaryAlternative: r.job.salaryAlternative ? boundary(r.job.salaryAlternative) : null, savingNeeded: r.job.savingNeeded ? { status: r.job.savingNeeded.status, monthlyToday: r.job.savingNeeded.monthlyToday, adjacentLowerFails: r.job.savingNeeded.adjacentLowerFails } : null, earlySaving: r.job.earlySaving ? { status: r.job.earlySaving.status, monthlyAdded: r.job.earlySaving.monthlyAdded, monthlyMissing: r.job.earlySaving.monthlyMissing, comparison: r.job.earlySaving.comparison ? plan(r.job.earlySaving.comparison) : null } : null, temporarySelectionAvailable: !!r.job.sharedInputs } : null;
  const page = decisionPage(r.points, a.offset);
  return { ...resolved.metadata, view: a.view ?? "boundary", effectiveDate: r.effectiveDate, jobChangeDate: decisionMonth(p, a.jobChangeAge), retirementDate: decisionMonth(p, a.retirementAge), stepMonths: request.stepMonths, job, controls: { annualSalary: a.annualSalary ?? 60000, extraMonthlySaving: a.extraMonthlySaving ?? 0, solveEarlySaving: a.solveEarlySaving ?? true }, offset: page.offset, totalRows: page.totalRows, nextOffset: page.nextOffset, jobChangeAge: a.jobChangeAge, retirementAge: a.retirementAge, strategy: a.strategy ?? "accumulation", maxAnnualGrossToday: request.maxAnnualGrossToday, resolutionAnnualGrossToday: request.resolutionAnnualGrossToday, stressConfigured: r.stressConfigured, assumptions: careerAssumptions, points: page.rows.map(x => ({ age: x.age, date: x.date, path: x.path, wholePlan: boundary(x.required), livingCosts: boundary(x.livingCosts), terminalFinancialAssetsToday: x.terminalFinancialAssetsToday, provisionalTax: x.provisionalTax })), work: r.work };
}
export function spendingCapacity(b: CurrentBaseline, raw: unknown) {
  const a = spendingInput.parse(raw), resolved = decisionContext(b, a), p = resolved.inputs;
  if (a.periods.some(n => !p.spendingPhases[n - 1])) throw new McpPlannerError("Unknown spending period. Discover saved period selectors with saved_plan_assumptions topic spending.");
  const r = calculateSpendingCapacity(p, { phaseIds: a.periods.map(n => p.spendingPhases[n - 1].id) }, resolved.beforeSimulation);
  resolved.checkBudget();
  return { ...resolved.metadata, selectedPeriods: a.periods, eligiblePeriods: p.spendingPhases.flatMap((x, i) => x.source === "explicit_configuration" && x.startAge >= p.person.retirementAge && x.endAge <= p.endAge ? [{ period: i + 1, startAge: x.startAge, endAge: x.endAge }] : []), effectiveDate: r.effectiveInputs.effectiveDate, projectedRetirementAssetsToday: r.effectiveInputs.projectedRetirementAssetsToday, minimumEndingFinancialAssetsToday: r.effectiveInputs.minimumEndingFinancialAssetsToday, taxMode: r.effectiveInputs.taxMode, withdrawalStrategy: r.effectiveInputs.withdrawalStrategy, referenceMonthlyDiscretionaryToday: r.referenceMonthlyDiscretionaryToday, status: r.status, scale: r.scale, precisionMonthlyToday: r.precisionMonthlyToday, terminalFinancialAssetsToday: r.terminalFinancialAssetsToday, firstShortfallAge: r.firstShortfallAge, depletionAge: r.depletionAge, nextCentFails: r.nextCentFails, retirementAge: r.effectiveInputs.retirementAge, terminalAge: r.effectiveInputs.terminalAge, provisionalTax: r.effectiveInputs.provisionalTax, offset: a.offset ?? 0, totalRows: r.phases.length, nextOffset: (a.offset ?? 0) + 4 < r.phases.length ? (a.offset ?? 0) + 4 : null, periods: r.phases.slice(a.offset ?? 0, (a.offset ?? 0) + 4).map(s => ({ period: p.spendingPhases.findIndex(x => x.id === s.phaseId) + 1, startAge: s.startAge, endAge: s.endAge, startMonth: decisionMonth(p, s.startAge), endMonthExclusive: decisionMonth(p, s.endAge), configuredMonthlyLifestyleToday: s.monthlyEssentialToday + s.configuredMonthlyDiscretionaryToday, monthlyEssentialToday: s.monthlyEssentialToday, configuredMonthlyDiscretionaryToday: s.configuredMonthlyDiscretionaryToday, monthlyDiscretionaryCapacityToday: s.monthlyDiscretionaryCapacityToday, monthlyLifestyleCapacityToday: s.monthlyLifestyleCapacityToday, monthlyDifferenceToday: s.monthlyDifferenceToday })), assumptions: ["Only selected explicit retirement periods scale discretionary spending together; essential and unselected spending stay fixed. A fixed consumption target or unsupported constraint can make capacity unavailable.", "Verified cent boundary under sampled monotonicity, not a guaranteed safe withdrawal rate."] };
}
const event = (e: RiskEvent | null) => e ? { date: e.date, amountToday: e.amountToday } : null;
function outcome(o: RiskOutcome) {
  return { status: o.status, goalMet: o.goalMet, reserveBreach: event(o.reserveBreach), reserveRecovered: o.reserveRecovered, shockReserveBreach: event(o.shockReserveBreach), shockObserved: o.shockObserved, firstInvestmentDraw: event(o.forcedDraw), fundingFailure: event(o.fundingFailure), policyFailure: event(o.policyFailure), reserveRunwayMonths: o.reserveRunwayMonths, openingReserve: o.openingReserve ? { availableToday: o.openingReserve.availableToday, targetToday: o.openingReserve.targetToday, gapToday: o.openingReserve.gapToday, shortfallPercent: o.openingReserve.shortfallPercent } : null, liquidityEvent: event(o.liquidityEvent), monthsBeforeLiquidityEvent: o.monthsBeforeLiquidityEvent, observedShockMonths: o.observedShockMonths, terminalBalanceToday: o.terminalBalanceToday, terminalMarginToday: o.terminalMarginToday, retirementFundingMarginToday: o.retirementFundingMarginToday, provisionalTax: o.provisionalTax };
}
// Labels are currently engine constants, but never forward arbitrary domain text.
function mitigationKind(label: string) {
  if (label === "Discretionary spending reduction from shock month onward") return "discretionary_reduction";
  if (label === "Hypothetical external cash added at projection start; not existing assets") return "external_cash_at_start";
  if (label === "Post-unemployment annual gross; Ontario estimate, no withholding or employer match") return "reemployment_gross_salary";
  if (label === "Combined control: 20% discretionary reduction plus hypothetical external cash at projection start") return "twenty_percent_discretionary_reduction_and_external_cash";
  if (label === "Years of retirement delay with continued selected employment terms; no extra saving invented") return "retirement_delay_years";
  return "unavailable";
}
export function riskResilience(b: CurrentBaseline, raw: unknown) {
  const a = riskInput.parse(raw), resolved = decisionContext(b, a);
  const { includeMatrix, includeMitigations, detail } = a;
  const request = riskDefaults({ startMonth: a.startMonth, shock: a.shock, unemploymentMonths: a.unemploymentMonths, recoveryMonths: a.recoveryMonths, postEmployment: a.postEmployment, spendingReduction: a.spendingReduction, durations: a.durations, shocks: a.shocks });
  const r = calculateRiskResilience(resolved.inputs, request, resolved.beforeSimulation);
  resolved.checkBudget();
  const effect = (e: typeof r.register.market) => ({ available: e.available, incomeChangeToday: e.incomeChangeToday, shockMonthInvestmentChangeToday: e.shockMonthInvestmentChangeToday, cashBeforeShockToday: e.cashBeforeShockToday, unfundedChangeToday: e.unfundedChangeToday, investmentDrawChangeToday: e.investmentDrawChangeToday, endingMarginChangeToday: e.endingMarginChangeToday, forcedDrawDelayMonths: e.forcedDrawDelayMonths, avoidsForcedDraw: e.avoidsForcedDraw });
  const selection = a.selection ?? { kind: "scenario" as const, name: detail?.scenario ?? "combined" as const };
  const selectedMatrix = selection.kind === "matrix" ? r.matrix[selection.item - 1] : undefined;
  const selectedMitigation = selection.kind === "mitigation" ? r.mitigations[selection.item - 1] : undefined;
  const selected = selection.kind === "scenario" ? r[selection.name] : selectedMatrix?.outcome ?? selectedMitigation?.outcome;
  if (!selected) throw new McpPlannerError("Unknown risk selection. Discover numbered options in the matrix or mitigations view.");
  const metadata = { ...resolved.metadata, view: a.view ?? "summary", selection, request: selectedMitigation?.request ?? (selectedMatrix ? { ...request, shock: selectedMatrix.shock, unemploymentMonths: selectedMatrix.months } : request), retirementAge: selectedMitigation?.retirementAge ?? r.retirementAge, retirementDate: selectedMitigation?.retirementDate ?? r.retirementDate, endAge: r.endAge, endDate: r.endDate, terminalFloorToday: r.terminalFloorToday, selected: { ...outcome(selected), observedThroughMonth: selected.rows.at(-1)?.date ?? null } };
  if (a.view === "detail") return { ...metadata, ...decisionPage(selected.rows.map(x => ({ date: x.date, cashToday: x.cashToday, investmentsToday: x.investmentsToday, employmentToday: x.employmentToday, withdrawalsToday: x.withdrawalsToday, investmentDrawToday: x.investmentDrawToday, reserveGapToday: x.reserveGapToday, unfundedToday: x.unfundedToday })), a.offset, 12) };
  if (a.view === "matrix") return { ...metadata, ...decisionPage(r.matrix.map((x, i) => ({ item: i + 1, months: x.months, shock: x.shock, outcome: outcome(x.outcome) })), a.offset) };
  if (a.view === "mitigations") return { ...metadata, ...decisionPage(r.mitigations.map((x, i) => ({ item: i + 1, intervention: mitigationKind(x.label), unit: mitigationKind(x.label) === "discretionary_reduction" ? "fraction" : mitigationKind(x.label) === "retirement_delay_years" ? "years" : mitigationKind(x.label) === "reemployment_gross_salary" ? "CAD_today_per_year" : "CAD_today", value: x.value, retirementAge: x.retirementAge ?? r.retirementAge, retirementDate: x.retirementDate ?? r.retirementDate, controls: x.request ?? null, outcome: outcome(x.outcome), effect: x.effect ? effect(x.effect) : null })), a.offset) };
  if (a.view === "boundaries") return { ...metadata, ...decisionPage(r.boundaries.map((x, i) => ({ item: i + 1, objective: ["unemployment_without_reserve_breach", "unemployment_without_investment_draw", "unemployment_with_expenses_funded", "shock_maintaining_goal", "cash_avoiding_investment_draw", "reemployment_salary_maintaining_goal", "retirement_delay_maintaining_goal"][i], unit: ["months", "months", "months", "fraction", "CAD_today", "CAD_today_per_year", "years"][i], resolution: x.resolution, nonmonotonic: x.nonmonotonic, samples: x.samples.map(v => ({ value: v.value, passes: v.passes, event: event(v.event) })), brackets: x.brackets.map(v => ({ passing: v.passing, failing: v.failing, event: event(v.event) })) })), a.offset, 1) };
  const rows = detail ? r[detail.scenario].rows.filter(row => row.date >= (detail.fromMonth ?? request.startMonth)) : [];
  const count = detail?.months ?? 24;
  return { ...(a.view ? metadata : { ...context(b), evidenceFingerprint: resolved.metadata.evidenceFingerprint, scenario: resolved.metadata.scenario, identity: resolved.metadata.identity }), selected: a.selection ? metadata.selected : undefined, register: a.view ? { market: effect(r.register.market), employment: effect(r.register.employment), combined: effect(r.register.combined) } : undefined, request: metadata.request, retirementAge: metadata.retirementAge, retirementDate: metadata.retirementDate, endAge: r.endAge, endDate: r.endDate, unemploymentEnd: r.unemploymentEnd, recoveryEnd: r.recoveryEnd, terminalFloorToday: r.terminalFloorToday, baseline: outcome(r.baseline), market: outcome(r.market), employment: outcome(r.employment), combined: outcome(r.combined),
    matrix: includeMatrix ? r.matrix.map(x => ({ months: x.months, shock: x.shock, status: x.outcome.status, goalMet: x.outcome.goalMet, terminalMarginToday: x.outcome.terminalMarginToday, monthsBeforeLiquidityEvent: x.outcome.monthsBeforeLiquidityEvent })) : undefined,
    mitigations: includeMitigations ? r.mitigations.map((x, i) => ({ option: i + 1, intervention: mitigationKind(x.label), value: x.value, retirementAge: x.retirementAge, retirementDate: x.retirementDate, spendingReduction: x.request?.spendingReduction, postEmployment: x.request?.postEmployment, status: x.outcome.status, goalMet: x.outcome.goalMet, terminalMarginToday: x.outcome.terminalMarginToday, fundingFailure: event(x.outcome.fundingFailure) })) : undefined,
    detail: detail ? { scenario: detail.scenario, rows: rows.slice(0, count).map(x => ({ date: x.date, cashToday: x.cashToday, investmentsToday: x.investmentsToday, employmentToday: x.employmentToday, withdrawalsToday: x.withdrawalsToday, investmentDrawToday: x.investmentDrawToday, reserveGapToday: x.reserveGapToday, unfundedToday: x.unfundedToday })), nextMonth: rows[count]?.date ?? null } : undefined,
    simulations: r.simulations, assumptions: ["Configured career resumes after unemployment unless explicit reemployment terms are supplied. Zero recovery resumes configured returns without catch-up.", "Reserve breach is distinct from insolvency. Null events mean not observed in the evaluated horizon, not guaranteed absence. Rows after unpaid expenses are conditional on leaving those expenses unpaid.", "Unavailable means unsupported controls/windows or exhausted calculation budget."] };
}
const candidate = (c: FireCandidate | null) => c ? { assetProgress: c.assetProgress ? { projectedInvestmentsToday: c.assetProgress.projectedInvestmentsToday, additionalInvestmentsToday: c.assetProgress.additionalInvestmentsToday, requiredInvestmentsToday: c.assetProgress.requiredInvestmentsToday, adjacentLowerFails: c.assetProgress.adjacentLowerFails } : null, age: c.age, date: c.date, passes: c.passes, terminalFinancialAssetsToday: c.terminalFinancialAssetsToday, provisionalTax: c.provisionalTax, failure: failure(c.failure), monthlyFunding: c.monthlyFunding ? { months: c.monthlyFunding.months, employment: c.monthlyFunding.employment, otherIncome: c.monthlyFunding.otherIncome, withdrawals: c.monthlyFunding.withdrawals, livingCosts: c.monthlyFunding.livingCosts, tax: c.monthlyFunding.tax } : null, coastIncome: c.coastIncome ? boundary(c.coastIncome) : null } : null;
export function fireMilestones(b: CurrentBaseline, raw: unknown) {
  const a = fireInput.parse(raw), resolved = decisionContext(b, a), p = resolved.inputs, retirementAge = a.retirementAge ?? p.person.retirementAge;
  const alternatives = { retirementAge, stepMonths: a.stepMonths ?? 12, fullCppBenefitMultiplier: a.fullCppBenefitMultiplier ?? 1, solveCoastIncome: a.solveCoastIncome ?? false, coast: a.coastTerms ? resolveCareer(b, p, a.coastTerms) : a.coast ? terms(p, "coast", a.coast) : null, barista: a.baristaTerms ? resolveCareer(b, p, a.baristaTerms) : a.barista ? terms(p, "barista", a.barista) : null };
  const assumptions = { retirementAge, stepMonths: alternatives.stepMonths, fullCppBenefitMultiplier: alternatives.fullCppBenefitMultiplier, solveCoastIncome: alternatives.solveCoastIncome, coast: a.coastTerms ? { source: "configured" in a.coastTerms ? "configured_career" : "explicit_career_terms" } : a.coast ?? null, barista: a.baristaTerms ? { source: "configured" in a.baristaTerms ? "configured_career" : "explicit_career_terms" } : a.barista ?? null, notes: [...careerAssumptions, "Coast, Barista and Full are separate alternatives. Missing employment terms leave that alternative unavailable. First passing tested date only; an unavailable earlier check prevents an earliest-date claim."] };
  if (a.mode === "goal") {
    const r = calculateFireMilestones(p, alternatives, resolved.beforeSimulation);
    resolved.checkBudget();
    const adjustment = (x: NonNullable<typeof r.progress>[number]) => ({ path: x.path, retirementAge: x.retirementAge, date: x.date, status: x.status, statusLabel: readinessStatusLabel(x), failure: failure(x.failure), extraAssetsAtRetirementToday: x.extraAssetsAtRetirementToday, requirement: x.requirement ? { status: x.requirement.status, projectedFinancialAssetsToday: x.requirement.projectedFinancialAssetsToday, requiredFinancialAssetsToday: x.requirement.requiredFinancialAssetsToday, fundingMarginToday: x.requirement.fundingMarginToday } : null, spending: decisionPage(readinessSpendingRows(x), a.spendingOffset) });
    if (a.view === "tested") return { ...resolved.metadata, mode: a.mode, view: a.view, ...decisionPage(r.results.filter(x => x.kind === (a.kind ?? "full") && x.path === (a.path ?? "baseline")).flatMap(x => x.tested.map(candidate)), a.offset) };
    if (a.view === "progress" || a.view === "funding") return { ...resolved.metadata, mode: a.mode, view: a.view, continuation: "Use nextOffset as offset for retirement rows. For spending.nextOffset, keep the outer offset unchanged and use spendingOffset. Repeat all controls and evidenceFingerprint; reset spendingOffset to zero when starting another retirement page.", ...decisionPage((a.view === "progress" ? r.progress : r.fundingAdjustments)?.map(adjustment) ?? [], a.offset) };
    return { ...resolved.metadata, mode: a.mode, assumptions, lastCandidateAge: r.lastCandidateAge, stressConfigured: r.stressConfigured, results: r.results.map(x => ({ kind: x.kind, path: x.path, status: x.status, candidate: candidate(x.candidate), testedDates: x.tested.length })), fundingAdjustments: r.fundingAdjustments?.map(x => ({ path: x.path, retirementAge: x.retirementAge, date: x.date, status: x.status, failure: failure(x.failure), extraAssetsAtRetirementToday: x.extraAssetsAtRetirementToday })) };
  }
  const risk = riskDefaults(a.risk ?? { startMonth: p.startDate.slice(0, 7), shock: 0, unemploymentMonths: 0, recoveryMonths: 0 });
  const r = calculateCareerFire(p, { job: { annualSalary: 0, jobAge: a.jobChangeAge!, retirementAge, extraMonthlySaving: 0, stepMonths: 12, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career: a.career === null ? null : a.career ? resolveCareer(b, p, a.career) : terms(p, "reduced_income", { mode: "gross_estimate", annualGrossToday: 0 }) }, salaries: a.annualGrossSalaries!, alternatives, risks: a.risks ?? [], risk }, resolved.beforeSimulation);
  resolved.checkBudget();
  if (a.view === "progress" || a.view === "funding") throw new McpPlannerError("Progress and funding views belong to goal mode.");
  if (a.view === "tested") {
    const row = r.rows[(a.salary ?? 1) - 1];
    if (!row) throw new McpPlannerError("Unknown salary row. Select a row from the career summary.");
    const search = a.search ?? "full";
    const rows: Array<Record<string, unknown>> = search === "full" || search === "resilient"
      ? row[search === "full" ? "expected" : "resilient"].tested.map(x => ({ retirementAge: x.retirementAge, date: x.date, yearsWorked: x.yearsWorked, status: x.status, annualTakeHomeToday: x.annualTakeHome, terminalFinancialAssetsToday: x.terminalFinancialAssetsToday, risks: x.risks.map(y => ({ kind: y.kind, outcome: outcome(y.outcome) })) }))
      : [row[search].preferred, row[search].later].flatMap(x => x?.tested.map(y => ({ ...candidate(y), retirementAge: y.retirementAge, retirementDate: y.retirementDate, yearsWorked: y.yearsWorked })) ?? []);
    return { ...resolved.metadata, mode: a.mode, view: "tested" as const, salary: a.salary ?? 1, search, evidence: decisionPage(rows, a.offset, 1) };
  }
  const retirement = (x: CareerFireSearch<CareerFireRetirement>) => ({ status: x.status, testedDates: x.tested.length, candidate: x.candidate ? { retirementAge: x.candidate.retirementAge, date: x.candidate.date, yearsWorked: x.candidate.yearsWorked, status: x.candidate.status, annualTakeHomeToday: x.candidate.annualTakeHome, terminalFinancialAssetsToday: x.candidate.terminalFinancialAssetsToday, risks: x.candidate.risks.map(y => ({ kind: y.kind, status: y.outcome.status, goalMet: y.outcome.goalMet, terminalMarginToday: y.outcome.terminalMarginToday, policyFailure: event(y.outcome.policyFailure), reserveBreach: event(y.outcome.shockReserveBreach) })) } : null });
  const partial = (x: CareerFireSearch<CareerFireAlternative> | null) => x ? { status: x.status, testedDates: x.tested.length, candidate: x.candidate ? { ...candidate(x.candidate), retirementAge: x.candidate.retirementAge, retirementDate: x.candidate.retirementDate, yearsWorked: x.candidate.yearsWorked } : null } : null;
  return { ...resolved.metadata, mode: a.mode, view: "summary" as const, assumptions, jobChangeAge: a.jobChangeAge, risks: a.risks ?? [], risk, lastRetirementAge: r.lastRetirementAge, work: r.work, rows: r.rows.map(x => ({ annualGrossSalaryToday: x.salary, preferred: { retirementDate: decisionMonth(p, x.preferred.retirementAge), retirementAge: x.preferred.retirementAge, status: x.preferred.status, annualTakeHomeToday: x.preferred.annualTakeHome, monthlyInvestedToday: x.preferred.monthlyInvested, monthlyCashSavedToday: x.preferred.monthlyCashSaved, terminalFinancialAssetsToday: x.preferred.terminalFinancialAssetsToday }, full: retirement(x.expected), resilient: retirement(x.resilient), coast: { preferred: partial(x.coast.preferred), later: partial(x.coast.later) }, barista: { preferred: partial(x.barista.preferred), later: partial(x.barista.later) } })) };
}

export const reconciliationInput = z.strictObject({
  topic: z.enum(reconciliationTopics), mode: z.enum(["real", "nominal"]).optional(),
  fromYear: z.number().int().min(1900).max(2300).optional(), throughYear: z.number().int().min(1900).max(2300).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
}).refine(a => a.fromYear === undefined || a.throughYear === undefined || a.fromYear <= a.throughYear);
export function savedBaselineReconciliation(b: CurrentBaseline, raw: unknown) {
  const a = reconciliationInput.parse(raw), mode = a.mode ?? "real", offset = a.offset ?? 0;
  const inputs = structuredClone(b.projectionInputs), result = calculateProjection(inputs, {}, calculationBudget(b));
  const sections = baselineReconciliationSections(b, inputs, result, mode, a.topic);
  const rows = sections.flatMap(section => section.rows.map((row): Record<string, string | number> => ({ section: section.title, ...row }))).filter(row => {
    const year = typeof row.year === "number" ? row.year : typeof row.calendarYear === "number" ? row.calendarYear : typeof row.month === "string" ? Number(row.month.slice(0, 4)) : undefined;
    return year === undefined || ((a.fromYear === undefined || year >= a.fromYear) && (a.throughYear === undefined || year <= a.throughYear));
  });
  return { ...context(b), topic: a.topic, mode, amounts: a.topic === "registered_room" ? "regulatory_room_nominal_CAD_contribution_flows_selected_basis" : (a.topic === "income_history" || a.topic === "spending_history") ? "observed_nominal_CAD" : a.topic === "income_path" ? "today_dollars" : mode === "real" ? "today_dollars" : "nominal_dollars",
    evidenceFingerprint: createHash("sha256").update(JSON.stringify({ inputs: b.projectionInputs, window: b.transactionWindow, income: b.cashFlowAudit.income, spending: spendingHistorySections(b).map(section => section.rows), incomePath: baselineReconciliationSections(b, inputs, result, mode, "income_path").map(section => section.rows) })).digest("hex"),
    provenance: "resolved_baseline_and_projection", identity: "saved_plan_with_fresh_source_reads_no_temporary_overrides",
    completion: result.projectionCompletion.status, completedThroughDate: date(result.projectionCompletion.completedThroughDate),
    notes: sections.map(section => ({ section: section.title, description: section.description })),
    rows: rows.slice(offset, offset + 12), offset, nextOffset: offset + 12 < rows.length ? offset + 12 : null, totalRows: rows.length,
    continuation: "Repeat the same topic, basis and year range with nextOffset. Fresh reads may change between requests; restart if evidenceFingerprint changes. Generic groups/accounts are response-local.",
  };
}
