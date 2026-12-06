import { calculateProjection, evaluateMilestoneFunding, openingReserveShortfall, type ComparisonProjectionOptions } from "./calculate";
import { validateProjectionInputs, type ProjectionInputs, type WithdrawalBreakdown } from "./types";
import type { ProjectionInputsWithReturnPaths } from "./return-path-model";
import { buildInflationFactors, calendarMonthKey, resolveMonthlyReturn } from "./return-path";
import { applyCareerTransition, careerPreset } from "../scenario/career";
import type { CareerPhaseConfig } from "@/src/config/types";

export type RiskRequest = {
  startMonth: string;
  shock: number;
  unemploymentMonths: number;
  recoveryMonths: number;
  postEmployment: CareerPhaseConfig["employment"] | { mode: "configured_path" };
  spendingReduction: number;
  durations: number[];
  shocks: number[];
};
export type RiskEvent = { date: string; amountToday: number | null; consequence: string };
export type RiskRow = { date: string; cashToday: number; investmentsToday: number; employmentToday: number; withdrawalsToday: number; investmentDrawToday: number; reserveGapToday: number; unfundedToday: number };
export type RiskOutcome = {
  status: "calculated" | "unavailable";
  reason: string;
  goalMet: boolean | null;
  reserveBreach: RiskEvent | null;
  reserveRecovered: string | null;
  shockReserveBreach: RiskEvent | null;
  shockObserved: boolean;
  forcedDraw: (RiskEvent & { accounts: Partial<WithdrawalBreakdown> }) | null;
  fundingFailure: RiskEvent | null;
  policyFailure: RiskEvent | null;
  reserveRunwayMonths: number | null;
  openingReserve: { availableToday: number; targetToday: number; gapToday: number; shortfallPercent: number | null } | null;
  liquidityEvent: RiskEvent | null;
  monthsBeforeLiquidityEvent: number | null;
  observedShockMonths: number;
  terminalBalanceToday: number | null;
  terminalMarginToday: number | null;
  retirementFundingMarginToday: number | null;
  retirementMarginReason: string;
  provisionalTax: boolean;
  rows: RiskRow[];
};
export type RiskResult = {
  date: string; retirementAge: number; retirementDate: string; endAge: number; endDate: string; terminalFloorToday: number; request: RiskRequest;
  unemploymentEnd: string; recoveryEnd: string | null;
  baseline: RiskOutcome; market: RiskOutcome; employment: RiskOutcome; combined: RiskOutcome;
  matrix: Array<{ months: number; shock: number; outcome: RiskOutcome }>;
  mitigations: Array<{ label: string; value: number; outcome: RiskOutcome; request?: RiskRequest; retirementAge?: number; retirementDate?: string; effect?: RiskComparison }>;
  register: { market: RiskComparison; employment: RiskComparison; combined: RiskComparison };
  boundaries: RiskBoundary[];
  simulations: number;
};

function number(value: unknown, label: string, max: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max || (integer && !Number.isInteger(value))) throw new Error(`${label} must be ${integer ? "an integer" : "a number"} between 0 and ${max}.`);
  return value;
}
export function parseRiskRequest(raw: unknown): RiskRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Risk assumptions are required.");
  const r = raw as RiskRequest;
  const allowed = ["startMonth", "shock", "unemploymentMonths", "recoveryMonths", "postEmployment", "spendingReduction", "durations", "shocks"];
  if (Object.keys(r).some(k => !allowed.includes(k))) throw new Error("Unknown risk assumption.");
  if (typeof r.startMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.startMonth)) throw new Error("Select a valid shock start month.");
  number(r.shock, "Shock", .9); number(r.unemploymentMonths, "Unemployment months", 60, true);
  number(r.recoveryMonths, "Recovery months", 120, true); number(r.spendingReduction, "Spending reduction", 1);
  for (const [key, max, integer] of [["durations", 60, true], ["shocks", .9, false]] as const) {
    if (!Array.isArray(r[key]) || r[key].length < 1 || r[key].length > 5 || new Set(r[key]).size !== r[key].length) throw new Error(`${key} requires 1–5 unique candidates.`);
    r[key].forEach(v => number(v, key, max, integer));
  }
  const e = r.postEmployment;
  if (!e || typeof e !== "object") throw new Error("Choose the configured career path or explicit employment terms.");
  if (e.mode === "configured_path" && Object.keys(e).length === 1) return structuredClone(r);
  const fields = e.mode === "gross_estimate" ? ["mode", "annualGrossToday"] : e.mode === "net_override" ? ["mode", "annualNetCashToday", "annualTaxableEmploymentIncomeToday", "annualEligibleEarnedIncomeToday"] : [];
  if (!fields.length || Object.keys(e).some(k => !fields.includes(k))) throw new Error("Unsupported employment terms.");
  for (const key of fields.slice(1)) number((e as unknown as Record<string, unknown>)[key], key, 2000000);
  return structuredClone(r);
}
const monthAt = (inputs: ProjectionInputs, offset: number) => calendarMonthKey(Number(inputs.startDate.slice(0, 4)), Number(inputs.startDate.slice(5, 7)), offset + 1).key;
function offsetOf(inputs: ProjectionInputs, date: string) {
  return (Number(date.slice(0, 4)) - Number(inputs.startDate.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(inputs.startDate.slice(5, 7));
}

/** Temporary composition only. Existing rates outside the stress window survive. */
export function materializeRisk(inputs: ProjectionInputsWithReturnPaths, r: RiskRequest): ProjectionInputsWithReturnPaths {
  const p = structuredClone(inputs);
  const start = offsetOf(p, r.startMonth), total = Math.round((p.endAge - p.person.currentAge) * 12);
  const working = Math.round((p.person.retirementAge - p.person.currentAge) * 12);
  if (start < 0 || start >= total) throw new Error("Shock start must be within the projection.");
  if (r.shock > 0 && start + r.recoveryMonths >= total) throw new Error("The complete recovery window must fit within the projection.");
  if (r.unemploymentMonths && start + r.unemploymentMonths > working) throw new Error("Unemployment must end by the selected retirement date.");
  if (r.shock > 0) {
    for (const account of p.accounts.filter(a => a.type !== "cash")) {
      const entries = [];
      for (let m = 0; m < total; m++) {
        const date = monthAt(p, m), inWindow = m >= start && m <= start + r.recoveryMonths;
        const rate = resolveMonthlyReturn({ fallbackAnnualReturn: account.annualReturn, path: account.returnPath, calendarYear: Number(date.slice(0, 4)), calendarMonth: Number(date.slice(5, 7)) });
        if (inWindow && rate.source !== "constant_annual_fallback") throw new Error("Risk window overlaps a configured investment return path. Choose a non-overlapping date; no path was replaced.");
        if (inWindow || rate.source !== "constant_annual_fallback") {
          // Recovery targets the unshocked compounded price path, before deposits/withdrawals.
          const multiplier = m === start ? 1 - r.shock : inWindow && r.recoveryMonths > 0 ? Math.pow(1 - r.shock, -1 / r.recoveryMonths) : 1;
          entries.push({ calendarMonth: date, monthlyReturn: multiplier === 1 ? rate.monthlyReturn : (1 + rate.monthlyReturn) * multiplier - 1 });
        }
      }
      account.returnPath = { mode: "monthly", source: "explicit_configuration", entries };
    }
    if (p.accounts.some(a => a.type !== "cash")) p.returnScenario = { ...p.returnScenario, label: "Temporary risk scenario composed with configured paths", source: "explicit_configuration" };
  }
  if (r.unemploymentMonths > 0) {
    const from = p.person.currentAge + start / 12, to = from + r.unemploymentMonths / 12;
    // Materialize explicit reemployment through the established career seam.
    const postEmployment = r.postEmployment;
    if (postEmployment.mode !== "configured_path" && to < p.person.retirementAge - 1e-8) {
      const career = careerPreset(p, "reduced_income").careerTransition!;
      career.transitionAge = to;
      career.phases = career.phases.filter(x => x.endAge > to).map(x => ({ ...x, startAge: Math.max(to, x.startAge), employment: postEmployment, annualGrowth: p.annualInflation }));
      applyCareerTransition(p, career);
    }
    const inflation = buildInflationFactors({ fallbackAnnualInflation: p.annualInflation, path: p.returnScenario?.inflationPath,
      startYear: Number(p.startDate.slice(0, 4)), startMonth: Number(p.startDate.slice(5, 7)), totalMonths: total });
    // Preserve dated employment on both sides, rebasing only phase-local amounts.
    const localScale = (startAge: number, rate: number) => Math.pow(1 + rate, to - startAge) * inflation[Math.round((startAge - p.person.currentAge) * 12)] / inflation[Math.round((to - p.person.currentAge) * 12)];
    p.person.employmentIncomePhases = p.person.employmentIncomePhases.flatMap(x => {
      if (x.endAge <= from || x.startAge >= to - 1e-8) return [x];
      const segments = x.startAge < from ? [{ ...x, endAge: from }] : [];
      if (x.endAge > to) {
        const scale = x.phaseLocalIndexing ? localScale(x.startAge, x.annualGrowth) : 1;
        const room = x.rrspRoomGeneration;
        const roomScale = x.phaseLocalIndexing && room ? localScale(x.startAge, room.annualGrowth) : 1;
        segments.push({ ...x, id: `${x.id}:after-risk`, startAge: to,
          annualNetCashToday: x.annualNetCashToday * scale,
          ...(x.annualTaxableEmploymentIncomeToday === undefined ? {} : { annualTaxableEmploymentIncomeToday: x.annualTaxableEmploymentIncomeToday * scale }),
          ...(room ? { rrspRoomGeneration: { ...room,
            annualEligibleEarnedIncomeToday: room.annualEligibleEarnedIncomeToday * roomScale,
            annualPensionAdjustmentToday: room.annualPensionAdjustmentToday * roomScale,
            annualOtherRoomReductionToday: room.annualOtherRoomReductionToday * roomScale } } : {}),
        });
      }
      return segments;
    });
    p.person.employmentIncomePhases.push({ id: "risk-unemployment", label: "Hypothetical unemployment; no EI assumed", startAge: from, endAge: to, annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualGrowth: 0,
      rrspRoomGeneration: { annualEligibleEarnedIncomeToday: 0, annualPensionAdjustmentToday: 0, annualOtherRoomReductionToday: 0, annualGrowth: 0 } });
    p.person.employmentIncomePhases.sort((a, b) => a.startAge - b.startAge);
    // Scheduled saving is suspended during unemployment, including withholding.
    for (const account of p.accounts) account.contributionPhases = account.contributionPhases.flatMap(x => {
      if (x.endAge <= from || x.startAge >= to - 1e-8) return [x];
      const segments = x.startAge < from ? [{ ...x, endAge: from }] : [];
      if (x.endAge > to) {
        const scale = x.phaseLocalIndexing ? localScale(x.startAge, x.indexingRate) : Math.pow(1 + x.indexingRate, to - x.startAge);
        segments.push({ ...x, id: `${x.id}:after-risk`, startAge: to, monthlyAmountToday: x.monthlyAmountToday * scale });
      }
      // Retain route identity even for a fully suspended contribution phase.
      if (!segments.length) segments.push({ ...x, monthlyAmountToday: 0 });
      return segments;
    });
    if (p.savingsPolicy.mode === "simple") p.savingsPolicy.reserveBuildingPhases = p.savingsPolicy.reserveBuildingPhases.flatMap(x => {
      if (x.endAge <= from || x.startAge >= to - 1e-8) return [x];
      const segments = x.startAge < from ? [{ ...x, endAge: from }] : [];
      if (x.endAge > to) segments.push({ ...x, id: `${x.id}:after-risk`, startAge: to, monthlyAmountToday: x.monthlyAmountToday * Math.pow(1 + x.indexingRate, to - x.startAge) });
      return segments;
    });
  }
  if (r.spendingReduction) {
    const age = p.person.currentAge + start / 12;
    p.spendingPhases = p.spendingPhases.flatMap(x => x.endAge <= age ? [x] : [
      ...(x.startAge < age ? [{ ...x, endAge: age }] : []),
      { ...x, id: `${x.id}:risk-spending`, startAge: Math.max(age, x.startAge), discretionaryMultiplier: x.discretionaryMultiplier * (1 - r.spendingReduction) },
    ]);
  }
  return validateProjectionInputs(p) as ProjectionInputsWithReturnPaths;
}

const unavailable = (reason: string): RiskOutcome => ({ status: "unavailable", reason, goalMet: null, reserveBreach: null, reserveRecovered: null, shockReserveBreach: null, shockObserved: false, forcedDraw: null, fundingFailure: null, policyFailure: null, reserveRunwayMonths: null, openingReserve: null, liquidityEvent: null, monthsBeforeLiquidityEvent: null, observedShockMonths: 0, terminalBalanceToday: null, terminalMarginToday: null, retirementFundingMarginToday: null, retirementMarginReason: "Not calculated.", provisionalTax: true, rows: [] });
export function evaluateRisk(inputs: ProjectionInputsWithReturnPaths, startMonth: string, observe?: ComparisonProjectionOptions["onMonth"]): RiskOutcome {
  const out = unavailable(""); out.status = "calculated";
  const target = inputs.surplusAllocation.targetCashReserveToday;
  const available = inputs.accounts.filter(a => inputs.surplusAllocation.reserveAccountIds.includes(a.id)).reduce((sum,a) => sum + a.openingBalance, 0);
  out.openingReserve = { availableToday: available, targetToday: target, gapToday: Math.max(0, target - available), shortfallPercent: target > 0 ? Math.max(0, target - available) / target * 100 : null };
  const gap = openingReserveShortfall(inputs);
  if (gap > .005) out.reserveBreach = { date: inputs.startDate.slice(0, 7), amountToday: gap, consequence: "The opening reserve target is not funded; this is not insolvency." };
  let previousGap = gap;
  const result = evaluateMilestoneFunding(inputs, { onMonth: (month) => {
    observe?.(month);
    const { date, working, inflationFactor: f, flow, reserveShortfall } = month;
    const event = (amount: number, consequence: string): RiskEvent => ({ date, amountToday: amount / f, consequence });
    if (date === startMonth) {
      out.shockObserved = true;
      if (previousGap > .005) out.shockReserveBreach = { date, amountToday: previousGap, consequence: "The reserve is already below target when the shock starts." };
    }
    if (date >= startMonth && reserveShortfall > .005 && !out.shockReserveBreach) out.shockReserveBreach = event(reserveShortfall, "The reserve falls below target during or after the shock.");
    previousGap = reserveShortfall / f;
    if (!out.reserveBreach && reserveShortfall > .005) out.reserveBreach = event(reserveShortfall, "Cash is below its configured cushion; bills may still be paid.");
    if (out.reserveBreach && reserveShortfall <= .005 && !out.reserveRecovered) out.reserveRecovered = date;
    const w = flow.withdrawals, invested = w.tfsa + w.rrspRrif + w.nonRegistered;
    if (working && invested > .005 && !out.forcedDraw) out.forcedDraw = { ...event(invested, "Investments are sold before retirement to support the configured cash flows."), accounts: { tfsa: w.tfsa / f, rrspRrif: w.rrspRrif / f, nonRegistered: w.nonRegistered / f } };
    if (!out.policyFailure && flow.contributions.unallocatedIncomeWithheld > .005) out.policyFailure = event(flow.contributions.unallocatedIncomeWithheld, "Required employment withholding cannot be allocated under the configured room and contribution policy.");
    if (!out.policyFailure && flow.spendableCash && (flow.spendableCash.shortfall > .005 || flow.spendableCash.consumption > flow.spendableCash.target + .01)) out.policyFailure = event(Math.max(flow.spendableCash.shortfall, flow.spendableCash.consumption - flow.spendableCash.target), "The configured spendable-cash target is not satisfied.");
    const unfunded = flow.outflows.unmetSpending + flow.outflows.unmetRequiredOutflow;
    if (date >= startMonth) {
      out.observedShockMonths++;
      if (!out.liquidityEvent && (unfunded > .005 || (working && invested > .005))) {
        out.liquidityEvent = event(unfunded > .005 ? unfunded : invested, unfunded > .005 ? "Required expenses go unpaid." : "First investment draw after shock start.");
        out.monthsBeforeLiquidityEvent = offsetOf(inputs, date) - offsetOf(inputs, startMonth);
      }
    }
    if (unfunded > .005 && !out.fundingFailure) out.fundingFailure = event(unfunded, "Required spending or outflows cannot be funded by income and available withdrawals.");
    out.rows.push({ date, cashToday: flow.balances.cash / f, investmentsToday: (flow.balances.financialAssets - flow.balances.cash) / f, employmentToday: flow.income.employment / f, withdrawalsToday: w.total / f, investmentDrawToday: invested / f, reserveGapToday: reserveShortfall / f, unfundedToday: unfunded / f });
  } });
  if (result.failure && !out.fundingFailure) out.fundingFailure = { date: result.failure.date, amountToday: result.failure.shortfallToday, consequence: result.failure.message };
  if (!out.liquidityEvent && out.fundingFailure && out.fundingFailure.date >= startMonth) {
    out.liquidityEvent = out.fundingFailure;
    out.monthsBeforeLiquidityEvent = offsetOf(inputs, out.fundingFailure.date) - offsetOf(inputs, startMonth);
  }
  out.terminalBalanceToday = result.complete && !out.fundingFailure ? result.terminalFinancialAssetsToday : null;
  out.provisionalTax = result.provisionalTax;
  out.terminalMarginToday = result.complete && !out.fundingFailure ? result.terminalFinancialAssetsToday - inputs.retirementRequirement.minimumEndingFinancialAssetsToday : null;
  out.goalMet = !out.fundingFailure && !out.policyFailure && result.complete && result.terminalFloorMet;
  out.reserveRunwayMonths = out.shockReserveBreach ? Math.max(0, offsetOf(inputs, out.shockReserveBreach.date) - offsetOf(inputs, startMonth)) : null;
  out.reason = out.fundingFailure ? "Required expenses cannot all be paid." : out.policyFailure ? "Bills are funded, but a required contribution or spendable-cash condition is not met." : !out.goalMet ? "Bills are funded, but the retirement ending-asset goal is missed." : out.forcedDraw ? "The retirement goal is funded, using investments before retirement." : out.reserveBreach ? "The retirement goal is funded, but the cash cushion is below target at least once." : "The retirement goal and cash cushion are maintained under these assumptions.";
  return out;
}


export type RiskComparison = {
  available: boolean;
  reason: string;
  incomeChangeToday: number | null;
  shockMonthInvestmentChangeToday: number | null;
  cashBeforeShockToday: number | null;
  unfundedChangeToday: number | null;
  investmentDrawChangeToday: number | null;
  endingMarginChangeToday: number | null;
  forcedDrawDelayMonths: number | null;
  avoidsForcedDraw: boolean;
};
/** Differences of observed engine evidence, never a second financial projection. */
export function compareRisk(reference: RiskOutcome, candidate: RiskOutcome, startMonth: string, openingCash: number): RiskComparison {
  const empty: RiskComparison = { available: false, reason: "One comparison is unavailable or ends early; no improvement is inferred.", incomeChangeToday: null, shockMonthInvestmentChangeToday: null, cashBeforeShockToday: null, unfundedChangeToday: null, investmentDrawChangeToday: null, endingMarginChangeToday: null, forcedDrawDelayMonths: null, avoidsForcedDraw: false };
  if (reference.status !== "calculated" || candidate.status !== "calculated" || !reference.rows.length || reference.rows.length !== candidate.rows.length) return empty;
  const sum = (o: RiskOutcome, key: "employmentToday" | "unfundedToday" | "investmentDrawToday") => o.rows.filter(row => row.date >= startMonth).reduce((total, row) => total + row[key], 0);
  const first = reference.rows.findIndex(row => row.date >= startMonth);
  if (first < 0) return empty;
  const dateMonths = (date: string) => Number(date.slice(0,4)) * 12 + Number(date.slice(5,7));
  return { available: true, reason: "Changes relative to the reference over the same calculated horizon.",
    incomeChangeToday: sum(candidate, "employmentToday") - sum(reference, "employmentToday"),
    shockMonthInvestmentChangeToday: candidate.rows[first].investmentsToday - reference.rows[first].investmentsToday,
    cashBeforeShockToday: first ? reference.rows[first - 1].cashToday : openingCash,
    unfundedChangeToday: sum(candidate, "unfundedToday") - sum(reference, "unfundedToday"),
    investmentDrawChangeToday: sum(candidate, "investmentDrawToday") - sum(reference, "investmentDrawToday"),
    endingMarginChangeToday: candidate.terminalMarginToday !== null && reference.terminalMarginToday !== null ? candidate.terminalMarginToday - reference.terminalMarginToday : null,
    forcedDrawDelayMonths: reference.forcedDraw && candidate.forcedDraw ? dateMonths(candidate.forcedDraw.date) - dateMonths(reference.forcedDraw.date) : null,
    avoidsForcedDraw: !!reference.forcedDraw && !candidate.forcedDraw && !candidate.fundingFailure,
  };
}
export type RiskBoundary = {
  label: string;
  samples: Array<{ value: number; passes: boolean | null; reason: string; event: RiskEvent | null }>;
  brackets: Array<{ passing: number; failing: number; event: RiskEvent | null; reason: string }>;
  resolution: number;
  nonmonotonic: boolean;
  explanation: string;
};
/** Refine every observed transition, not a presumed globally monotonic threshold. */
export function refineRiskBoundary(label: string, values: number[], resolution: number, improves: boolean, run: (value: number) => RiskOutcome, passes: (o: RiskOutcome) => boolean, event: (o: RiskOutcome) => RiskEvent | null): RiskBoundary {
  const tested = new Map<number, RiskBoundary["samples"][number]>();
  const test = (value: number) => { const o = run(value); tested.set(value, { value, passes: o.status === "unavailable" ? null : passes(o), reason: o.reason, event: event(o) }); };
  const sorted = () => [...tested.values()].sort((a,b) => a.value-b.value);
  [...new Set(values)].forEach(test);
  for (let n=0; n<24; n++) {
    const samples = sorted();
    const index = samples.findIndex((a,i) => { const b=samples[i+1]; return b && a.passes !== null && b.passes !== null && a.passes !== b.passes && b.value-a.value > resolution+1e-8; });
    if (index < 0) break;
    const a=samples[index], b=samples[index+1];
    const middle = Number((a.value + Math.max(1,Math.floor((b.value-a.value)/resolution/2))*resolution).toFixed(8));
    test(middle);
  }
  const samples = sorted();
  const known = samples.filter(s=>s.passes !== null);
  const nonmonotonic = known.some((s,i)=> i>0 && s.passes !== known[i-1].passes && s.passes !== improves);
  const brackets: RiskBoundary["brackets"] = [];
  // Preserve supported brackets across unavailable inner probes without claiming adjacency.
  known.forEach((s,i)=> {const previous=known[i-1]; if(previous && previous.passes !== s.passes) { const fail=s.passes ? previous:s; brackets.push({passing:s.passes?s.value:previous.value,failing:fail.value,event:fail.event,reason:fail.reason}); }});
  return { label, samples, brackets, resolution, nonmonotonic,
    explanation: "Only these engine evaluations are established. At most 24 refinement probes per boundary; unavailable probes and wider brackets retain uncertainty. Untested islands and reversals are possible, so this is not a global minimum or maximum." };
}

export function calculateRiskResilience(inputs: ProjectionInputsWithReturnPaths, raw: unknown, externalBeforeSimulation?: () => void): RiskResult {
  const r = parseRiskRequest(raw), began = Date.now(); let simulations = 0;
  const months = Math.round((inputs.endAge - inputs.person.currentAge) * 12);
  const charge = () => { externalBeforeSimulation?.(); if (++simulations * months > 2000000 || Date.now() - began > 30000) throw new Error("Calculation budget reached; untested results are unavailable."); };
  const cache = new Map<string, RiskOutcome>();
  const run = (request: RiskRequest, cash = 0): RiskOutcome => {
    const key = JSON.stringify([request, cash]); if (cache.has(key)) return cache.get(key)!;
    let outcome: RiskOutcome;
    try {
      charge(); const p = materializeRisk(inputs, request);
      if (cash) p.accounts.find(a => a.id === p.surplusAllocation.reserveRefillAccountId)!.openingBalance += cash;
      outcome = evaluateRisk(p, r.startMonth);
    } catch (e) { outcome = unavailable(e instanceof Error ? e.message : "Calculation unavailable."); }
    cache.set(key, outcome); return outcome;
  };
  const noRisk = { ...r, shock: 0, unemploymentMonths: 0 };
  const baseline = run(noRisk);
  const combined = run(r);
  if (combined.status === "calculated" && !combined.fundingFailure) {
    try {
      const projection = calculateProjection(materializeRisk(inputs, r), {}, charge);
      combined.retirementFundingMarginToday = projection.retirementRequirement.fundingMarginToday;
      combined.retirementMarginReason = projection.retirementRequirement.reason ?? "Projected minus required retirement assets, using the projected account mix and the same future path.";
    } catch { combined.retirementMarginReason = "Retirement asset requirement unavailable within the calculation budget."; }
  }
  const matrix = r.durations.flatMap(unemploymentMonths => r.shocks.map(shock => ({ months: unemploymentMonths, shock, outcome: run({ ...r, unemploymentMonths, shock }) })));
  const mitigations: RiskResult["mitigations"] = [0, .1, .2].map(value => ({ label: "Discretionary spending reduction from shock month onward", value, request: { ...r, spendingReduction: value }, outcome: run({ ...r, spendingReduction: value }) }));
  for (const value of [0, 10000, 25000, 50000]) mitigations.push({ label: "Hypothetical external cash added at projection start; not existing assets", value, request: r, outcome: run(r, value) });
  if (r.unemploymentMonths && r.postEmployment.mode === "gross_estimate") for (const value of [0, 50000, 100000, 150000, 200000]) mitigations.push({ label: "Post-unemployment annual gross; Ontario estimate, no withholding or employer match", value, request: { ...r, postEmployment: { mode: "gross_estimate", annualGrossToday: value } }, outcome: run({ ...r, postEmployment: { mode: "gross_estimate", annualGrossToday: value } }) });
  for (const value of [10000, 25000]) mitigations.push({ label: "Combined control: 20% discretionary reduction plus hypothetical external cash at projection start", value, request: { ...r, spendingReduction: .2 }, outcome: run({ ...r, spendingReduction: .2 }, value) });
  // Later retirement requires positive, explicitly selected employment intervals.
  for (const years of [1, 2, 3]) {
    let outcome: RiskOutcome;
    try {
      const postEmployment = r.postEmployment;
      if (postEmployment.mode === "configured_path") throw new Error("Retirement delay requires explicit future employment terms beyond configured work.");
      if (!r.unemploymentMonths) throw new Error("Retirement delay unavailable without a selected unemployment/reemployment interval; future salary is not inferred.");
      const retirementAge = inputs.person.retirementAge + years;
      if (retirementAge >= inputs.endAge) throw new Error("Later retirement is outside the supported horizon.");
      const p = materializeRisk(inputs, r);
      const transitionAge = p.person.currentAge + (offsetOf(p, r.startMonth) + r.unemploymentMonths) / 12;
      if (transitionAge >= inputs.person.retirementAge) throw new Error("A positive reemployment interval is required for retirement delay.");
      const career = careerPreset(p, "reduced_income").careerTransition!;
      career.transitionAge = transitionAge; career.retirementAge = retirementAge;
      career.phases = career.phases.filter(x => x.endAge > transitionAge).map(x => ({ ...x, startAge: Math.max(transitionAge, x.startAge), employment: postEmployment, annualGrowth: p.annualInflation }));
      career.phases[career.phases.length - 1].endAge = retirementAge;
      applyCareerTransition(p, career); charge();
      outcome = evaluateRisk(validateProjectionInputs(p) as ProjectionInputsWithReturnPaths, r.startMonth);
    } catch (e) { outcome = unavailable(e instanceof Error ? e.message : "Retirement delay unavailable."); }
    mitigations.push({ label: "Years of retirement delay with continued selected employment terms; no extra saving invented", value: years, request: r, outcome, retirementAge: inputs.person.retirementAge + years, retirementDate: monthAt(inputs, Math.round((inputs.person.retirementAge + years - inputs.person.currentAge) * 12)) });
  }
  const market = run({ ...noRisk, shock: r.shock }), employment = run({ ...noRisk, unemploymentMonths: r.unemploymentMonths });
  const openingCash = inputs.accounts.filter(a=>a.type === "cash").reduce((sum,a)=>sum+a.openingBalance,0);
  const compare = (reference: RiskOutcome, candidate: RiskOutcome) => compareRisk(reference,candidate,r.startMonth,openingCash);
  for (const m of mitigations) m.effect = compare(combined,m.outcome);
  const consequence = (o: RiskOutcome): RiskEvent | null => o.fundingFailure ?? o.policyFailure ?? (
    o.terminalMarginToday !== null && o.terminalMarginToday < -.005
      ? { date: o.rows.at(-1)!.date, amountToday: -o.terminalMarginToday, consequence: "Ending assets fall short of the required floor even though expenses are funded." }
      : o.forcedDraw ?? o.shockReserveBreach
  );
  const durations = (n: number) => run({...r,unemploymentMonths:n});
  const boundaries = [
    refineRiskBoundary("Unemployment months without reserve breach from shock start",r.durations,1,false,durations,o=>o.shockObserved && !o.shockReserveBreach && !o.fundingFailure,o=>o.shockReserveBreach ?? o.fundingFailure),
    refineRiskBoundary("Unemployment months without forced investment draw",r.durations,1,false,durations,o=>!o.forcedDraw && !o.fundingFailure,o=>o.forcedDraw ?? o.fundingFailure),
    refineRiskBoundary("Unemployment months with all required expenses funded",r.durations,1,false,durations,o=>!o.fundingFailure,o=>o.fundingFailure),
    refineRiskBoundary("Investment shock fraction maintaining the retirement goal",r.shocks,.01,false,n=>run({...r,shock:n}),o=>o.goalMet === true,consequence),
    refineRiskBoundary("External cash addition avoiding pre-retirement investment draws (CAD)",[0,10000,25000,50000],1000,true,n=>run(r,n),o=>!o.forcedDraw && !o.fundingFailure,o=>o.forcedDraw ?? o.fundingFailure),
    refineRiskBoundary("Post-reemployment gross salary maintaining the goal (CAD/year)",r.unemploymentMonths && r.postEmployment.mode === "gross_estimate" ? [0,50000,100000,150000,200000] : [],1000,true,n=>run({...r,postEmployment:{mode:"gross_estimate",annualGrossToday:n}}),o=>o.goalMet === true,consequence),
    refineRiskBoundary("Retirement delay maintaining the goal (years)",[1,2,3],1,true,n=>mitigations.find(m=>m.label.startsWith("Years") && m.value===n)!.outcome,o=>o.goalMet === true,consequence),
  ];
  return { unemploymentEnd: monthAt(inputs, offsetOf(inputs, r.startMonth) + r.unemploymentMonths), recoveryEnd: r.shock > 0 && r.recoveryMonths > 0 ? monthAt(inputs, offsetOf(inputs, r.startMonth) + r.recoveryMonths) : null, date: inputs.startDate, retirementAge: inputs.person.retirementAge, retirementDate: monthAt(inputs, Math.round((inputs.person.retirementAge - inputs.person.currentAge) * 12)), endAge: inputs.endAge, endDate: monthAt(inputs, months - 1), terminalFloorToday: inputs.retirementRequirement.minimumEndingFinancialAssetsToday, request: r, baseline, market, employment, combined, matrix, mitigations,
    register: {market:compare(baseline,market),employment:compare(baseline,employment),combined:compare(baseline,combined)}, boundaries, simulations };
}
