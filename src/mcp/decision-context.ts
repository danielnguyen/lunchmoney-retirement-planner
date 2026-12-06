import { createHash } from "node:crypto";
import { z } from "zod";
import type { CurrentBaseline } from "@/src/domain/baseline/types";
import type { CareerTransitionConfig } from "@/src/config/types";
import type { ProjectionInputs } from "@/src/domain/projection/types";
import { calculateJobEvaluation } from "@/src/domain/projection/employment-income";
import { materializeComparisonInputs } from "@/src/domain/scenario/comparison";
import { careerPreset } from "@/src/domain/scenario/career";
import { calculationBudget, context, McpPlannerError } from "./planner";

const age = z.number().finite().min(18).max(120);
const amount = z.number().finite().min(0).max(2000000);
export const decisionEmployment = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("gross_estimate"), annualGrossToday: amount }),
  z.strictObject({ mode: z.literal("net_override"), annualNetCashToday: amount, annualTaxableEmploymentIncomeToday: amount, annualEligibleEarnedIncomeToday: amount }),
]);
export const careerSelection = z.union([
  z.strictObject({ configured: z.number().int().min(1).max(20) }),
  z.strictObject({ transitionAge: age, retirementAge: age, cppBenefitMultiplier: z.number().finite().min(0).max(1),
    phases: z.array(z.strictObject({ kind: z.enum(["accumulation", "coast", "barista"]), startAge: age, endAge: age,
      annualGrowth: z.number().finite().min(-.99).max(1), employment: decisionEmployment,
      annualPensionAdjustmentToday: amount, annualOtherRoomReductionToday: amount,
      essentialMultiplier: z.number().finite().min(0).max(100), discretionaryMultiplier: z.number().finite().min(0).max(100),
      surplusInvesting: z.enum(["retain_as_cash", "configured"]),
      contributions: z.array(z.strictObject({ account: z.number().int().min(1).max(100), monthlyAmountToday: amount,
        funding: z.enum(["cash", "income_withheld"]), employerMonthlyAmountToday: amount, requirement: z.enum(["required", "optional"]) })).max(100),
    })).min(1).max(24),
  }),
]);
export function resolveCareer(b: CurrentBaseline, p: ProjectionInputs, selection: z.infer<typeof careerSelection>): CareerTransitionConfig {
  if ("configured" in selection) {
    const career = b.scenarioComparison?.[selection.configured - 1]?.careerTransition;
    if (!career) throw new McpPlannerError("Configured career unavailable. Discover numbered scenarios with saved_scenario_comparison.");
    return structuredClone(career);
  }
  return { ...selection, phases: selection.phases.map((x, i) => ({ ...x, id: `decision-career-${i + 1}`, label: "Temporary career interval", contributions: x.contributions.map(c => {
    const account = p.accounts[c.account - 1];
    if (!account) throw new McpPlannerError("Unknown account selector. Discover numbered accounts with saved_plan_assumptions returns.");
    return { accountId: account.id, monthlyAmountToday: c.monthlyAmountToday, funding: c.funding, employerMonthlyAmountToday: c.employerMonthlyAmountToday, requirement: c.requirement, sourceDescription: "Explicit temporary career terms" };
  }) })) };
}
export const decisionScenario = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("saved") }),
  z.strictObject({ kind: z.literal("configured_comparison"), item: z.number().int().min(1).max(20) }),
  z.strictObject({ kind: z.literal("temporary_comparison"), baseItem: z.number().int().min(1).max(20).optional(), career: careerSelection,
    contributionPolicy: z.enum(["configured_fixed_plan", "cash_constrained"]).optional(),
    spending: z.array(z.strictObject({ period: z.number().int().min(1).max(100), adjustment: z.discriminatedUnion("mode", [
      z.strictObject({ mode: z.literal("annual_lifestyle_budget"), annualAmountToday: amount }),
      z.strictObject({ mode: z.literal("multipliers"), essentialMultiplier: z.number().finite().min(0).max(100), discretionaryMultiplier: z.number().finite().min(0).max(100) }),
    ]) })).max(24).optional(),
    personalContributions: z.array(z.strictObject({ account: z.number().int().min(1).max(100), phase: z.number().int().min(1).max(100), monthlyAmountToday: amount })).max(24).optional(),
  }),
  z.strictObject({ kind: z.literal("temporary_job"), annualSalary: z.number().finite().min(0).max(1000000), jobAge: age, retirementAge: age, extraMonthlySaving: z.number().finite().min(0).max(100000), solveEarlySaving: z.boolean().optional(), maxAnnualGrossToday: z.number().finite().positive().max(1000000).optional(), resolutionAnnualGrossToday: z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000)]).optional(), career: careerSelection.optional() }),
]);
export const decisionFields = {
  scenario: decisionScenario.optional(),
  evidenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
};

export function decisionContext(b: CurrentBaseline, selectors: Record<string, unknown>) {
  const { offset = 0, spendingOffset = 0, evidenceFingerprint: expected, ...controls } = selectors;
  const scenario = decisionScenario.parse(selectors.scenario ?? { kind: "saved" });
  const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
    inputs: b.projectionInputs, definitions: b.scenarioComparison, dataThrough: b.dataThrough,
    window: b.transactionWindow, controls,
  })).digest("hex");
  if (((offset !== 0 || spendingOffset !== 0) && !expected) || (expected && expected !== evidenceFingerprint)) {
    throw new McpPlannerError("Decision inputs or controls changed. Restart at offset zero and use the returned evidenceFingerprint for continuation.");
  }
  const budget = calculationBudget(b);
  let exhausted = false;
  const beforeSimulation = () => {
    try { budget(); } catch { exhausted = true; throw new Error("Decision calculation limit reached"); }
  };
  const checkBudget = () => { if (exhausted) throw new Error("Decision calculation limit reached"); };
  let inputs = structuredClone(b.projectionInputs);
  if (scenario.kind === "configured_comparison") {
    const definition = b.scenarioComparison?.[scenario.item - 1];
    if (!definition) throw new McpPlannerError("Unknown scenario. Discover numbered scenarios with saved_scenario_comparison scorecard.");
    inputs = materializeComparisonInputs(inputs, definition);
  }
  if (scenario.kind === "temporary_comparison") {
    const base = scenario.baseItem === undefined ? undefined : b.scenarioComparison?.[scenario.baseItem - 1];
    if (scenario.baseItem !== undefined && !base) throw new McpPlannerError("Unknown configured comparison selector.");
    inputs = materializeComparisonInputs(inputs, {
      id: "temporary-decision-comparison", label: "Temporary comparison",
      careerTransition: resolveCareer(b, inputs, scenario.career),
      contributionPolicy: scenario.contributionPolicy ?? base?.contributionPolicy ?? "cash_constrained",
      spending: scenario.spending?.map(x => {
        const period = inputs.spendingPhases[x.period - 1];
        if (!period) throw new McpPlannerError("Unknown spending period. Discover saved_plan_assumptions spending selectors.");
        return { phaseId: period.id, adjustment: x.adjustment };
      }) ?? base?.spending ?? [],
      personalContributions: scenario.personalContributions?.map(x => {
        const account = inputs.accounts[x.account - 1], phase = account?.contributionPhases[x.phase - 1];
        if (!phase) throw new McpPlannerError("Unknown contribution phase. Discover saved_plan_assumptions decisions selectors.");
        return { target: { mode: "account" as const, accountId: account.id }, phaseId: phase.id, monthlyAmountToday: x.monthlyAmountToday };
      }) ?? base?.personalContributions ?? [],
    });
  }
  if (scenario.kind === "temporary_job") {
    const career = scenario.career ? resolveCareer(b, inputs, scenario.career) : careerPreset(inputs, "reduced_income").careerTransition!;
    if (!scenario.career) career.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
    const result = calculateJobEvaluation(inputs, { annualSalary: scenario.annualSalary, jobAge: scenario.jobAge,
      retirementAge: scenario.retirementAge, extraMonthlySaving: scenario.extraMonthlySaving,
      solveEarlySaving: scenario.solveEarlySaving ?? true, stepMonths: 12, maxAnnualGrossToday: scenario.maxAnnualGrossToday ?? 500000, resolutionAnnualGrossToday: scenario.resolutionAnnualGrossToday ?? 100, career }, beforeSimulation);
    checkBudget();
    if (!result.job?.sharedInputs) throw new McpPlannerError("Temporary job plan is unavailable for these controls. No saved values are substituted.");
    inputs = result.job.sharedInputs;
  }
  return {
    inputs, beforeSimulation, checkBudget,
    metadata: { ...context(b), evidenceFingerprint, scenario: scenario.kind === "temporary_job" ? { kind: scenario.kind, annualSalary: scenario.annualSalary, jobAge: scenario.jobAge, retirementAge: scenario.retirementAge, extraMonthlySaving: scenario.extraMonthlySaving, solveEarlySaving: scenario.solveEarlySaving ?? true, career: scenario.career ? "configured" in scenario.career ? { configured: scenario.career.configured } : "explicit_terms" : "default_preset" } : scenario.kind === "temporary_comparison" ? { kind: scenario.kind, baseItem: scenario.baseItem ?? null } : scenario,
      identity: scenario.kind === "saved" ? "saved_plan" : "explicit_temporary_selection_from_saved_plan",
      units: { amounts: "CAD_today", monthlyAmounts: "CAD_today_per_month", annualAmounts: "CAD_today_per_year", ages: "years", dates: "calendar_month" },
      continuation: "Repeat identical controls and scenario with nextOffset and evidenceFingerprint. Any input, source or selector change requires restarting. No saved configuration is written.",
    },
  };
}
export function decisionPage<T>(rows: T[], offset = 0, size = 4) {
  return { rows: rows.slice(offset, offset + size), offset, totalRows: rows.length, nextOffset: offset + size < rows.length ? offset + size : null };
}

export function decisionMonth(inputs: ProjectionInputs, age: number) {
  return new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + Math.round((age - inputs.person.currentAge) * 12), 1)).toISOString().slice(0, 7);
}
