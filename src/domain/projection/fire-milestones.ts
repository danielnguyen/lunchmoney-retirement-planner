import { allocateRetirementCandidate, solveRetirementRequirement } from "./retirement-requirement";
import { solveIncomeBoundary, type IncomeBoundary } from "./employment-income";
import type { ProjectionInputsWithReturnPaths } from "./return-path-model";
import type { CareerTransitionConfig, CareerPhaseConfig } from "@/src/config/types";
import { parseCareerTransition } from "@/src/config/scenario-comparison";
import { applyCareerTransition, careerPhasesForInterval } from "@/src/domain/scenario/career";
import { calculateProjection, calculateSpendingCapacity, evaluateMilestoneFunding, openingReserveShortfall, type ComparisonProjectionOptions } from "./calculate";
import { scaleRetirementSpending, type SpendingCapacityResult } from "./spending-capacity";
import { validateProjectionInputs, type RetirementRequirementResult, type ProjectionInputs, type FundingFailure } from "./types";

export type FireKind = "coast" | "barista" | "full";
export type FireMilestoneRequest = {
  retirementAge: number;
  solveCoastIncome?: boolean;
  stepMonths: number;
  coast: CareerTransitionConfig | null;
  barista: CareerTransitionConfig | null;
  fullCppBenefitMultiplier: number;
};
export type FireCandidate = { assetProgress?: { projectedInvestmentsToday: number | null; additionalInvestmentsToday: number | null; requiredInvestmentsToday: number | null; reason: string; deposits: Array<{ accountId: string; amountToday: number }>; adjacentLowerFails: boolean | null }; monthlyFunding?: { months: number; employment: number; otherIncome: number; withdrawals: number; livingCosts: number; tax: number }; coastIncome?: IncomeBoundary; age: number; date: string; failure?: FundingFailure | null; passes: boolean; reason: string | null; terminalFinancialAssetsToday: number | null; provisionalTax: boolean };
export type FireMilestone = {
  kind: FireKind;
  path: "baseline" | "stress";
  status: "met_at_start" | "future" | "not_found" | "unavailable";
  reason: string;
  candidate: FireCandidate | null;
  tested: FireCandidate[];
};
export type FireFundingAdjustment = {
  path: "baseline" | "stress";
  retirementAge: number;
  date: string;
  status: "funded" | "adjustment" | "blocked" | "unavailable";
  reason: string | null;
  failure: FundingFailure | null;
  extraAssetsAtRetirementToday: number | null;
  requirement: RetirementRequirementResult | null;
  spending: SpendingCapacityResult | null;
};
export type FireMilestoneResult = {
  progress?: FireFundingAdjustment[];
  fundingAdjustments?: FireFundingAdjustment[];
  effectiveDate: string;
  request: FireMilestoneRequest;
  lastCandidateAge: number;
  results: FireMilestone[];
  stressConfigured: boolean;
};

export function parseFireMilestoneRequest(raw: unknown): FireMilestoneRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("FIRE assumptions must be an object.");
  const r = raw as Record<string, unknown>;
  if (Object.keys(r).some(k => !["retirementAge", "stepMonths", "coast", "barista", "fullCppBenefitMultiplier", "solveCoastIncome"].includes(k))) throw new Error("Unknown FIRE assumption.");
  if (typeof r.retirementAge !== "number" || !Number.isFinite(r.retirementAge)) throw new Error("Choose a full retirement age.");
  if (r.stepMonths !== 1 && r.stepMonths !== 3 && r.stepMonths !== 12) throw new Error("Candidate spacing must be 1, 3 or 12 months.");
  if (typeof r.fullCppBenefitMultiplier !== "number" || !Number.isFinite(r.fullCppBenefitMultiplier) || r.fullCppBenefitMultiplier < 0 || r.fullCppBenefitMultiplier > 1) throw new Error("Choose a Full FIRE CPP multiplier between zero and one.");
  const template = (value: unknown, kind: "coast" | "barista") => {
    if (value === null) return null;
    const career = parseCareerTransition(value);
    if (career.phases.some(p => p.kind !== kind)) throw new Error(`Select ${kind} intervals as the milestone employment template.`);
    return career;
  };
  if (r.solveCoastIncome !== undefined && typeof r.solveCoastIncome !== "boolean") throw new Error("Coast income search must be true or false.");
  return { ...(r.solveCoastIncome === undefined ? {} : { solveCoastIncome: r.solveCoastIncome }), retirementAge: r.retirementAge, stepMonths: r.stepMonths, fullCppBenefitMultiplier: r.fullCppBenefitMultiplier,
    coast: template(r.coast, "coast"), barista: template(r.barista, "barista") };
}

export function assertUnchangedCppBeforeTransition(baseline: ProjectionInputs, multiplier: number | undefined, age: number) {
  // CPP is a whole-projection amount in the existing engine. Benefits use the
  // month-end age, so a claim age equal to the transition can affect its prefix.
  if (multiplier !== undefined && multiplier !== 1 && baseline.person.cpp.monthlyAmountAt65Today > 0 &&
      age > baseline.person.currentAge + 1e-8 && baseline.person.cpp.startAge <= age + 1e-8) {
    throw new Error("CPP adjustment unavailable: CPP is payable before this transition. Use a multiplier of 1 to preserve unchanged accumulation; dated CPP adjustments are not supported.");
  }
}

/** Keep every accumulation assumption before the boundary, including dated events. */
export function materializeFireCandidate(baseline: ProjectionInputs, request: FireMilestoneRequest, kind: FireKind, age: number): ProjectionInputs {
  const multiplier = kind === "full" ? request.fullCppBenefitMultiplier : request[kind]?.cppBenefitMultiplier;
  assertUnchangedCppBeforeTransition(baseline, multiplier, age);
  const inputs = structuredClone(baseline);
  if (kind !== "full" && age < request.retirementAge - 1e-8) {
    const template = request[kind];
    if (!template) throw new Error(`Configure ${kind} employment terms first.`);
    applyCareerTransition(inputs, { ...template, transitionAge: age, retirementAge: request.retirementAge,
      phases: careerPhasesForInterval(template, age, request.retirementAge) });
  } else {
    const oldRetirement = inputs.person.retirementAge;
    const prefix = <T extends { startAge: number; endAge: number }>(phases: T[]) => phases.filter(p => p.startAge < age - 1e-8).map(p => ({ ...p, endAge: Math.min(p.endAge, age) }));
    inputs.person.employmentIncomePhases = prefix(inputs.person.employmentIncomePhases);
    for (const account of inputs.accounts) account.contributionPhases = prefix(account.contributionPhases);
    inputs.contributionWaterfall.routes = inputs.contributionWaterfall.routes.filter(r => inputs.accounts.find(a => a.id === r.sourceAccountId)!.contributionPhases.length > 0);
    if (inputs.savingsPolicy.mode === "simple") inputs.savingsPolicy.reserveBuildingPhases = prefix(inputs.savingsPolicy.reserveBuildingPhases);
    const retired = inputs.spendingPhases.filter(p => p.endAge > Math.max(oldRetirement, age)).map(p => ({ ...p, id: `${p.id}:fire-retirement`, startAge: Math.max(age, p.startAge) }));
    if (!retired.length && age < inputs.endAge) throw new Error("No retirement spending interval is configured.");
    if (retired.length) retired[0].startAge = age;
    inputs.spendingPhases = [...prefix(inputs.spendingPhases), ...retired];
    inputs.person.retirementAge = age;
    inputs.person.cpp.monthlyAmountAt65Today *= kind === "full" ? request.fullCppBenefitMultiplier : request[kind]!.cppBenefitMultiplier;
  }
  return validateProjectionInputs(inputs);
}

export function evaluateFireCandidate(baseline: ProjectionInputs, request: FireMilestoneRequest, kind: FireKind, age: number, precedingPhases: CareerPhaseConfig[] = []): Omit<FireCandidate, "date"> {
  const inputs = materializeFireCandidate(baseline, request, kind, age);
  const phase = kind === "full" ? undefined : request[kind] ? careerPhasesForInterval(request[kind]!, age, request.retirementAge) : undefined;
  const funding = { months: 0, employment: 0, otherIncome: 0, withdrawals: 0, livingCosts: 0, tax: 0 };
  const result = evaluateCareerFunding(inputs, age, request.retirementAge, kind, [...precedingPhases, ...(phase ?? [])], m => {
    if (kind === "full" || m.age < age - 1e-8 || m.age >= request.retirementAge - 1e-8) return;
    funding.months++;
    funding.employment += m.flow.income.employment / m.inflationFactor;
    funding.otherIncome += (m.flow.income.total - m.flow.income.employment - m.targetedEventDeposits) / m.inflationFactor;
    funding.withdrawals += m.flow.withdrawals.total / m.inflationFactor;
    funding.livingCosts += (m.flow.outflows.essential + m.flow.outflows.discretionary + m.flow.outflows.liabilityCashPayment + m.flow.outflows.oneTime) / m.inflationFactor;
    funding.tax += m.flow.outflows.tax / m.inflationFactor;
  });
  const complete = funding.months > 0 && funding.months === Math.round((request.retirementAge - age) * 12);
  const monthlyFunding = complete ? { months: funding.months, employment: funding.employment / funding.months, otherIncome: funding.otherIncome / funding.months,
    withdrawals: funding.withdrawals / funding.months, livingCosts: funding.livingCosts / funding.months, tax: funding.tax / funding.months } : undefined;
  return { ...(monthlyFunding ? { monthlyFunding } : {}), failure: result.failure, age: result.age, passes: result.passes, reason: result.reason, provisionalTax: result.provisionalTax, terminalFinancialAssetsToday: result.terminalFinancialAssetsToday };
}

/** Shared forward constraints for milestones and income candidates. */
export function evaluateCareerFunding(inputs: ProjectionInputs, age: number, retirementAge: number, kind: FireKind | "accumulation" | "active_plan", phases?: CareerPhaseConfig | CareerPhaseConfig[], onMonth?: ComparisonProjectionOptions["onMonth"]): Omit<FireCandidate, "date"> & { livingCostsFunded: boolean; livingCostsFailure: FundingFailure | null } {
  const phaseAt = (at: number) => (Array.isArray(phases) ? phases : phases ? [phases] : []).find(p => at >= p.startAge - 1e-8 && at < p.endAge - 1e-8);
  let livingCostsFunded = true;
  let observedCareerMonths = 0;
  let reason: string | null = null;
  let failure: FundingFailure | null = null;
  let livingCostsFailure: FundingFailure | null = null;
  let previousReserve: { shortfall: number; factor: number } | null = null;
  let lastDate = inputs.startDate.slice(0, 7);
  const fail = (evidence: FundingFailure) => {
    if (failure) return;
    failure = evidence;
    reason = `${evidence.date}: ${evidence.message} ${evidence.action}`;
  };
  if (Math.abs(age - inputs.person.currentAge) < 1e-8) {
    const shortfallToday = openingReserveShortfall(inputs);
    if (shortfallToday > .005) fail({ date: lastDate, category: "reserve", shortfallToday,
      message: "Protected reserve is not funded at transition.", action: "Build the reserve before transition or choose a later transition." });
  }
  const inCareer = (at: number) => at >= age - 1e-8 && at < retirementAge - 1e-8;
  const result = evaluateMilestoneFunding(inputs, {
    cashConstrainedPersonalContributionsAtAge: at => kind !== "active_plan" && at >= age - 1e-8,
    retainSurplusAtAge: at => kind !== "active_plan" && inCareer(at)
      ? kind !== "full" && phaseAt(at)?.surplusInvesting === "retain_as_cash"
      : inputs.comparisonPolicy?.retainSurplusIntervals.some(interval => at >= interval.startAge - 1e-8 && at < interval.endAge - 1e-8) ?? false,
    // Coast must survive without adding uncommitted cash to retirement savings.
    consumeUncommittedSurplusAtAge: at => kind === "coast" && inCareer(at),
    onMonth: (month) => {
      onMonth?.(month);
      const { date, age: at, working, inflationFactor, flow, reserveShortfall, targetedEventDeposits } = month;
      const phase = phaseAt(at);
      lastDate = date;
      const evidence = (category: FundingFailure["category"], shortfall: number, message: string, action: string): FundingFailure =>
        ({ date, category, shortfallToday: shortfall / inflationFactor, message, action });
      if (inCareer(at)) observedCareerMonths++;
      const out = flow.outflows;
      // Cash needed for living costs, before voluntary saving or reserve building.
      // Income already excludes payroll and employee withholding. Other income
      // and untargeted events offset demand; targeted deposits cannot pay bills.
      const livingShortfall = Math.max(0, out.essential + out.discretionary + out.liabilityCashPayment + out.oneTime + out.tax - flow.income.total + targetedEventDeposits,
        out.unmetSpending, out.unmetRequiredOutflow);
      if (inCareer(at) && livingShortfall > .005) {
        livingCostsFunded = false;
        livingCostsFailure ??= evidence("living_costs", livingShortfall, "Current income does not cover living costs.", "Increase deposited income or reduce the selected costs.");
      }
      if (out.unmetSpending > .005 || out.unmetRequiredOutflow > .005) fail(evidence("required_outflow", Math.max(out.unmetSpending, out.unmetRequiredOutflow), "Required spending, tax or debt is unfunded.", "Review spending, debt payments and available withdrawal assets."));
      // A recovered historical buildup is allowed, but the opening transition
      // balance and remaining working months must retain the protected reserve.
      if (Math.abs(at - age) < 1e-8 && previousReserve && previousReserve.shortfall > .005) {
        fail({ date, category: "reserve", shortfallToday: previousReserve.shortfall / previousReserve.factor,
          message: "Protected reserve is not funded at transition.", action: "Build the reserve before transition or choose a later transition." });
      }
      if (working && at >= age - 1e-8 && reserveShortfall > .005) fail(evidence("reserve", reserveShortfall, "Protected reserve is not funded.", "Build the reserve before transition or revise income and spending."));
      previousReserve = { shortfall: reserveShortfall, factor: inflationFactor };
      if (flow.spendableCash && (flow.spendableCash.shortfall > .005 || flow.spendableCash.consumption > flow.spendableCash.target + .01)) fail(evidence("spendable_cash", Math.max(flow.spendableCash.shortfall, flow.spendableCash.consumption - flow.spendableCash.target), "Configured spendable cash target is not satisfied.", "Review the spendable cash target and spending."));
      if (!working) return;
      // Composed careers retain explicit saving requirements before the partial
      // transition. Check them against this path's actual flows, without applying
      // Coast/Barista contribution or surplus rules to the preceding job.
      const requiredSavingShortfall = Math.max(flow.contributions.unallocatedIncomeWithheld,
        phase?.contributions.filter(c => c.requirement === "required" || c.funding === "income_withheld")
          .reduce((sum, c) => sum + (flow.accountContributionDetails[c.accountId]?.unallocatedFromAccount ?? 0), 0) ?? 0);
      if (requiredSavingShortfall > .005) fail(evidence("required_savings", requiredSavingShortfall, "Required employment savings are not funded.", "Review required contribution amounts, room and deposited income."));
      if (at < age - 1e-8) {
        // Saving without an explicit requirement remains optional before the
        // transition; unauthorized withdrawals still fail accumulation.
        if (kind !== "active_plan" && flow.withdrawals.total > .005) fail(evidence("withdrawals", flow.withdrawals.total, "Unchanged accumulation depends on asset withdrawals.", "Review baseline income, spending and saving before transition."));
        return;
      }
      if (kind === "accumulation" && flow.withdrawals.total > .005) fail(evidence("withdrawals", flow.withdrawals.total, "Working-life withdrawals are not authorized by accumulation terms.", "Increase employment income or explicitly select Barista terms."));
      const direct = inputs.savingsPolicy.mode === "advanced" && inputs.surplusAllocation.excess.mode === "allocate_to_account" &&
        inputs.accounts.find(a => inputs.surplusAllocation.excess.mode === "allocate_to_account" && a.id === inputs.surplusAllocation.excess.destinationAccountId)?.type !== "cash" ? flow.surplusAllocation.redirected : 0;
      const investments = inputs.accounts.filter(a => a.type !== "cash").reduce((sum, a) => sum + (flow.accountContributions[a.id] ?? 0), direct);
      if (kind === "coast" && (investments > .005 || flow.withdrawals.total > .005)) fail(evidence("coast_saving", investments + flow.withdrawals.total, "Coast requires no investment saving or spending withdrawals.", "Review Coast income and contribution terms."));
      const available = Math.max(0, flow.income.total - targetedEventDeposits - out.essential - out.discretionary - out.liabilityCashPayment - out.oneTime - out.tax);
      if (flow.contributions.cashFunded + direct > available + .005) fail(evidence("withdrawals", flow.contributions.cashFunded + direct - available, "Investing depends on asset withdrawals.", "Reduce investment contributions or increase deposited income."));
    },
  });
  if (observedCareerMonths < Math.round((retirementAge - age) * 12)) livingCostsFunded = false;
  if (!result.complete) fail(result.failure ?? { date: lastDate, category: "incomplete", shortfallToday: null, message: "Projection stopped before the horizon.", action: "Review the first unfunded outflow." });
  if (!result.terminalFloorMet) fail({ date: lastDate, category: "terminal_floor", shortfallToday: Math.max(0, inputs.retirementRequirement.minimumEndingFinancialAssetsToday - result.terminalFinancialAssetsToday), message: "Terminal financial asset floor is not met.", action: "Increase saving, delay retirement or review the configured terminal floor." });
  return { livingCostsFunded, livingCostsFailure: livingCostsFailure ?? (!result.complete ? failure : null), failure, age, passes: reason === null, reason, provisionalTax: result.provisionalTax, terminalFinancialAssetsToday: result.complete ? result.terminalFinancialAssetsToday : null };
}

/** FIRE targets use Full FIRE terms; Overview evaluates the unchanged active plan. */
export function calculateFireFundingAdjustment(inputs: ProjectionInputs, request: FireMilestoneRequest,
  path: FireFundingAdjustment["path"], beforeSimulation: () => void = () => {}, activePlan = false, includeFunded = activePlan): FireFundingAdjustment {
  const offset = Math.round((request.retirementAge - inputs.person.currentAge) * 12);
  const date = new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7);
  const result: FireFundingAdjustment = { path, retirementAge: request.retirementAge, date,
    status: "unavailable", reason: null, failure: null, extraAssetsAtRetirementToday: null, requirement: null, spending: null };
  try {
    const active = activePlan ? structuredClone(inputs) : materializeFireCandidate(inputs, request, "full", request.retirementAge);
    beforeSimulation();
    // Readiness describes the ordinary active ledger, including permitted
    // working-life withdrawals. FIRE candidates retain their stricter contract.
    const fundingKind = activePlan ? "active_plan" : "full";
    const target = evaluateCareerFunding(active, request.retirementAge, request.retirementAge, fundingKind);
    result.failure = target.failure ?? null;
    if (target.passes && !includeFunded) return { ...result, status: "funded" };
    if (!target.passes && (!target.failure || target.failure.date < date || target.failure.category === "reserve")) return {
      ...result, status: "blocked", reason: "Resolve the earlier working-life or transition funding condition first; retirement assets or a lower retirement budget alone are not sufficient.",
    };
    // The requirement solver forward-checks its accepted cent and adjacent lower
    // cent using the captured retirement state (tax, room, liabilities and ACB).
    const requirement = calculateProjection(active, {}, beforeSimulation).retirementRequirement;
    result.requirement = requirement;
    if (requirement.status === "available" && requirement.solver.acceptedCandidatePassed && requirement.requiredFinancialAssetsToday !== null) {
      const extra = requirement.requiredFinancialAssetsToday - requirement.projectedFinancialAssetsToday;
      if (extra > 0) result.extraAssetsAtRetirementToday = extra;
    }
    if (active.retirementDrawdown?.annualSpendableCashTargetToday !== undefined) return {
      ...result, status: target.passes ? "funded" : result.extraAssetsAtRetirementToday !== null ? "adjustment" : "unavailable",
      reason: "The fixed spendable-cash target prevents a verified phase-budget adjustment.",
    };
    const phaseIds = active.spendingPhases.filter(p => p.startAge >= request.retirementAge && p.source === "explicit_configuration" && p.discretionaryMultiplier > 0).map(p => p.id);
    if (phaseIds.length) {
      const capacity = calculateSpendingCapacity(active, { phaseIds }, beforeSimulation);
      if (capacity.status === "available" && capacity.scale !== null && (includeFunded || capacity.scale < 1)) {
        // A practical whole-dollar reference budget, preserving the joint phase shape.
        const reference = Math.max(...capacity.phases.map(p => p.configuredMonthlyDiscretionaryToday));
        const scale = Math.floor(reference * capacity.scale) / reference;
        const adjusted = scaleRetirementSpending(active, phaseIds, scale);
        beforeSimulation();
        const verified = evaluateCareerFunding(adjusted, request.retirementAge, request.retirementAge, fundingKind);
        if (verified.passes) result.spending = { ...capacity, scale, nextCentFails: null,
          referenceMonthlyDiscretionaryToday: reference * scale,
          terminalFinancialAssetsToday: verified.terminalFinancialAssetsToday,
          phases: capacity.phases.map(p => ({ ...p,
            monthlyDiscretionaryCapacityToday: p.configuredMonthlyDiscretionaryToday * scale,
            monthlyLifestyleCapacityToday: p.monthlyEssentialToday + p.configuredMonthlyDiscretionaryToday * scale,
            monthlyDifferenceToday: p.configuredMonthlyDiscretionaryToday * (scale - 1),
          })) };
      }
      if (!result.spending && !result.extraAssetsAtRetirementToday) result.reason = capacity.reason;
    }
    result.status = target.passes ? "funded" : result.extraAssetsAtRetirementToday !== null || result.spending !== null ? "adjustment" : "unavailable";
    result.reason ??= result.status === "unavailable" ? requirement.reason ?? "No sufficient adjustment could be verified within the supported assumptions." : null;
  } catch (error) {
    result.status = result.extraAssetsAtRetirementToday !== null ? "adjustment" : "unavailable";
    result.reason = error instanceof Error ? error.message : "Funding adjustment could not be checked.";
  }
  return result;
}

/** Exhaustive chronological grid: no monotonicity assumption or binary search. */
export function searchFireCandidates(ages: number[], evaluate: (age: number) => FireCandidate) {
  const tested: FireCandidate[] = [];
  for (const age of ages) {
    const candidate = evaluate(age);
    tested.push(candidate);
    if (candidate.passes) return { candidate, tested };
  }
  return { candidate: null, tested };
}

export function calculateFireMilestones(inputs: ProjectionInputsWithReturnPaths, raw: unknown, externalBeforeSimulation?: () => void): FireMilestoneResult {
  const request = parseFireMilestoneRequest(raw);
  const start = inputs.person.currentAge;
  if (request.retirementAge <= start || request.retirementAge > inputs.endAge || Math.abs((request.retirementAge - start) * 12 - Math.round((request.retirementAge - start) * 12)) > 1e-7) throw new Error("Full retirement must align to a projection month after the starting age and within the horizon.");
  const lastCandidateAge = Math.min(inputs.person.retirementAge, request.retirementAge);
  const months = Math.round((lastCandidateAge - start) * 12);
  const offsets = Array.from({ length: Math.floor(months / request.stepMonths) + 1 }, (_, i) => i * request.stepMonths);
  if (offsets.at(-1) !== months) offsets.push(months);
  if (offsets.length > 601) throw new Error("Search exceeds 601 candidates per milestone; choose a coarser spacing.");
  const normal = structuredClone(inputs);
  const stressConfigured = !!inputs.returnScenario?.inflationPath || inputs.accounts.some(a => !!a.returnPath);
  delete normal.returnScenario;
  normal.accounts.forEach(a => { delete a.returnPath; });
  const paths = stressConfigured ? [{ path: "baseline" as const, inputs: normal }, { path: "stress" as const, inputs }] : [{ path: "baseline" as const, inputs }];
  const deadline = Date.now() + 30000;
  let simulatedMonths = 0;
  const beforeSimulation = () => {
    externalBeforeSimulation?.();
    if (Date.now() > deadline || simulatedMonths + Math.round((inputs.endAge - start) * 12) > 2000000) throw new Error("Bounded simulation budget reached; remaining calculations were not computed.");
    simulatedMonths += Math.round((inputs.endAge - start) * 12);
  };
  // Give the actionable target calculation priority within the existing shared budget.
  const fundingAdjustments = paths.map(({ path, inputs: active }) => calculateFireFundingAdjustment(active, request, path, beforeSimulation));
  const results = paths.flatMap(({ path, inputs: active }) => (["coast", "barista", "full"] as const).map((kind): FireMilestone => {
    const tested: FireCandidate[] = [];
    const empty = { kind, path, candidate: null, tested };
    if (kind !== "full" && !request[kind]) return { ...empty, status: "unavailable", reason: `Select explicit ${kind} employment assumptions.` };
    try {
      // Employment milestones need at least one working month before the goal.
      // An earlier baseline endpoint remains eligible; Full FIRE keeps its boundary.
      const ages = offsets.map(n => start + n / 12).filter(age => kind === "full" || age < request.retirementAge - 1e-8);
      const searched = searchFireCandidates(ages, age => {
        const offset = Math.round((age - start) * 12);
        const date = new Date(Date.UTC(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7);
        let candidateRequest = request;
        let coastIncome: IncomeBoundary | undefined;
        if (kind === "coast" && request.solveCoastIncome && age < request.retirementAge - 1e-8) {
          if (request.coast!.phases.some(p => p.employment.mode !== "gross_estimate" || p.contributions.some(c => c.employerMonthlyAmountToday > 0))) throw new Error("Coast income search requires supported gross payroll terms without employer match.");
          const atSalary = (gross: number) => ({ ...request, coast: { ...request.coast!, phases: request.coast!.phases.map(p => ({ ...p, employment: { mode: "gross_estimate" as const, annualGrossToday: gross } })) } });
          coastIncome = solveIncomeBoundary(500000, 100, gross => {
            beforeSimulation();
            const trial = atSalary(gross);
            const scenario = materializeFireCandidate(active, trial, kind, age);
            return evaluateCareerFunding(scenario, age, request.retirementAge, kind, careerPhasesForInterval(trial.coast!, age, request.retirementAge)).livingCostsFunded;
          });
          if (coastIncome.status === "not_found") {
            // The cap belongs to this date. Keep its evidence without hiding
            // later dates whose unchanged accumulation may cover the expense.
            const candidate: FireCandidate = { age, date, passes: false, coastIncome,
              reason: `Living-cost salary could not be verified: ${coastIncome.reason}`,
              terminalFinancialAssetsToday: null, provisionalTax: false };
            tested.push(candidate);
            return candidate;
          }
          if (coastIncome.status !== "available" || coastIncome.annualGrossToday === null) throw new Error(`Living-cost salary could not be verified: ${coastIncome.reason}`);
          candidateRequest = atSalary(coastIncome.annualGrossToday);
        }
        beforeSimulation();
        const candidate = { ...evaluateFireCandidate(active, candidateRequest, kind, age), date, ...(coastIncome ? { coastIncome } : {}) };
        tested.push(candidate);
        return candidate;
      });
      const salaryLimited = tested.some(c => c.coastIncome?.status === "not_found");
      return { kind, path, ...searched, status: searched.candidate ? searched.candidate.age === start ? "met_at_start" : "future" : "not_found",
        reason: salaryLimited
          ? "Some earlier dates had no passing sampled salary within the $500,000 annual gross cap. Later dates were still checked; this does not establish the earliest feasible transition."
          : searched.candidate ? "Earliest passing tested month; every earlier grid candidate failed. Conditional on these assumptions." : kind === "full" ? "No passing candidate in the tested range. See failures; dates between grid points were not tested." : "No tested employment transition before the chosen retirement age passes under these terms. Dates between grid points were not tested." };
    } catch (error) {
      return { ...empty, status: "unavailable", reason: error instanceof Error ? error.message : "Candidate simulation failed." };
    }
  }));
  // A Coast balance remedy is a dated hypothetical addition to investments,
  // never extra salary, cash reserve or an assumed contribution instruction.
  for (const milestone of results.filter(r => r.kind === "coast")) {
    const active = paths.find(p => p.path === milestone.path)!.inputs;
    const selected = [...new Set([milestone.tested[0], milestone.tested.filter(c => c.age < request.retirementAge).at(-1), milestone.candidate].filter((c): c is FireCandidate => !!c && c.age < request.retirementAge))];
    for (const candidate of selected) {
      const balances = new Map(active.accounts.map(a => [a.id, a.openingBalance]));
      try {
        if (candidate.age > start) {
          beforeSimulation();
          let captured = false;
          evaluateMilestoneFunding(structuredClone(active), { onMonth: m => {
            if (Math.abs(m.age + 1 / 12 - candidate.age) < 1e-7) {
              for (const a of active.accounts) {
                const balance = m.flow.accountBalances[a.id];
                if (!Number.isFinite(balance)) throw new Error("The transition balances could not be captured.");
                balances.set(a.id, balance / m.inflationFactor);
              }
              captured = true;
            }
          } });
          if (!captured) throw new Error("The transition balances could not be captured.");
        }
        const accounts = active.accounts.filter(a => a.type !== "cash").map(a => ({ accountId: a.id, accountType: a.type, projectedBalanceToday: balances.get(a.id)! }));
        const projectedInvestmentsToday = accounts.reduce((n, a) => n + a.projectedBalanceToday, 0);
        const taxable = accounts.filter(a => a.accountType === "non_registered");
        const depositMix = taxable.some(a => a.projectedBalanceToday > 0) ? taxable : taxable.map(a => ({ ...a, projectedBalanceToday: 1 }));
        candidate.assetProgress = { projectedInvestmentsToday, additionalInvestmentsToday: null, requiredInvestmentsToday: null,
          reason: candidate.passes ? "The projected investments pass. A lower minimum was not calculated." : "No balance remedy verified.", deposits: [], adjacentLowerFails: null };
        if (candidate.passes) continue;
        if (!candidate.failure || candidate.failure.date < candidate.date || ["reserve", "living_costs", "required_savings", "coast_saving", "spendable_cash"].includes(candidate.failure.category)) {
          candidate.assetProgress.reason = "Resolve the dated income, reserve or account restriction first; more invested assets alone are not a verified remedy.";
          continue;
        }
        if (!depositMix.length) throw new Error("No taxable investment account is available for this balance remedy. Adding directly to registered accounts would bypass contribution-room rules; no asset target is reported.");
        const terms = structuredClone(request);
        if (candidate.coastIncome?.annualGrossToday !== undefined && candidate.coastIncome.annualGrossToday !== null) {
          terms.coast!.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: candidate.coastIncome!.annualGrossToday! }; });
        }
        const plan = materializeFireCandidate(active, terms, "coast", candidate.age);
        const deposits = (amount: number) => allocateRetirementCandidate(Math.round(amount * 100), depositMix)!.composition.map(a => ({ accountId: a.accountId, amountToday: a.requiredBalanceToday! }));
        const diagnostics: { failure: FundingFailure | null } = { failure: null };
        const boundary = solveRetirementRequirement({
          projectedFinancialAssetsToday: 0, ownerGoalToday: 0, terminalAge: active.endAge,
          minimumEndingFinancialAssetsToday: active.retirementRequirement.minimumEndingFinancialAssetsToday,
          minimumEndingBalanceBaselineSource: active.retirementRequirement.baselineSource,
          minimumEndingBalanceActiveValueSource: active.retirementRequirement.activeValueSource,
          taxModel: active.tax.mode === "canadian_annual" ? "canadian_annual_federal_ontario_forecast" : "flat_retirement_tax_compatibility",
          provisionalTax: candidate.provisionalTax, accounts: depositMix, initialUpperBoundToday: .01,
          hasRetirementLiabilityOverlap: active.liabilities.length > 0,
          evaluate: balancesToday => {
            beforeSimulation();
            const trial = structuredClone(plan);
            trial.events.push(...[...balancesToday].map(([accountId, amountToday], i) => ({ id: `coast-target-${i}`, label: "Hypothetical invested assets at Coast transition", calendarYear: Number(candidate.date.slice(0, 4)), month: Number(candidate.date.slice(5, 7)), direction: "inflow" as const, amountToday, targetAccountId: accountId })));
            const checked = evaluateCareerFunding(trial, candidate.age, request.retirementAge, "coast", careerPhasesForInterval(terms.coast!, candidate.age, request.retirementAge));
            diagnostics.failure = checked.failure ?? null;
            return { passes: checked.passes, terminalFinancialAssetsToday: checked.terminalFinancialAssetsToday ?? 0,
              failure: checked.passes ? null : checked.failure?.category === "terminal_floor" ? "terminal_balance" : "unmet_required_outflow" };
          },
        });
        if (boundary.status === "available" && boundary.requiredFinancialAssetsToday !== null && boundary.solver.acceptedCandidatePassed) candidate.assetProgress = {
          projectedInvestmentsToday, additionalInvestmentsToday: boundary.requiredFinancialAssetsToday, requiredInvestmentsToday: projectedInvestmentsToday + boundary.requiredFinancialAssetsToday,
          reason: "Verified with additional invested balances at transition, routed to existing taxable investment accounts in their projected proportions (equal shares if all are empty); registered balances and cash reserves stay unchanged. This is a hypothetical asset target, not a contribution or monthly saving recommendation.",
          deposits: deposits(boundary.requiredFinancialAssetsToday), adjacentLowerFails: boundary.solver.oneCentBelowFailed,
        };
        else candidate.assetProgress.reason = `${boundary.reason ?? "No sufficient invested-asset addition was verified with this living-cost salary, tax and account routing."}${diagnostics.failure ? ` Last tested funding condition: ${diagnostics.failure.message}` : ""}`;
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Coast target unavailable.";
        if (candidate.assetProgress) candidate.assetProgress.reason = reason;
        else candidate.assetProgress = { projectedInvestmentsToday: null, additionalInvestmentsToday: null,
          requiredInvestmentsToday: null, reason, deposits: [], adjacentLowerFails: null };
      }
    }
  }
  // Representative retirement dates are independently evaluated; no crossing is inferred.
  const ages = [...new Set([start, start + Math.floor(months / 24), lastCandidateAge])];
  const progress = paths.flatMap(({ path, inputs: active }) => ages.map(age => {
    try {
      return calculateFireFundingAdjustment(active, { ...request, retirementAge: age }, path, beforeSimulation, false, true);
    } catch (error) {
      return { path, retirementAge: age, date: "", status: "unavailable" as const, reason: error instanceof Error ? error.message : "Progress unavailable.", failure: null, extraAssetsAtRetirementToday: null, requirement: null, spending: null };
    }
  }));
  return { effectiveDate: inputs.startDate, request, lastCandidateAge, results, stressConfigured, fundingAdjustments, progress };
}

/** Overview uses the exact effective inputs, without changing the employment or spending plan. */
export function calculateRetirementReadiness(inputs: ProjectionInputsWithReturnPaths, beforeSimulation?: () => void) {
  const deadline = Date.now() + 30000;
  let months = 0;
  const budget = () => {
    beforeSimulation?.();
    months += Math.round((inputs.endAge - inputs.person.currentAge) * 12);
    if (Date.now() > deadline || months > 2000000) throw new Error("Calculation limit reached; remaining results are unavailable.");
  };
  const request: FireMilestoneRequest = { retirementAge: inputs.person.retirementAge, stepMonths: 12,
    fullCppBenefitMultiplier: 1, coast: null, barista: null };
  const active = calculateFireFundingAdjustment(inputs, request, "baseline", budget, true);
  const configured = !!inputs.returnScenario?.inflationPath || inputs.accounts.some(a => !!a.returnPath);
  if (!configured) return { active, constantReturns: null };
  const normal = structuredClone(inputs);
  delete normal.returnScenario;
  normal.accounts.forEach(a => { delete a.returnPath; });
  return { active, constantReturns: calculateFireFundingAdjustment(normal, request, "baseline", budget, true) };
}
