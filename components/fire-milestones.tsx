"use client";

import { AnalysisSettings } from "./right-side-drawer";
import { InfoTooltip } from "./explanations";
import { useEffect, useState } from "react";
import type { ComparisonScenarioConfig } from "@/src/config/types";
import type { ProjectionInputs, FundingFailure } from "@/src/domain/projection/types";
import type { FireMilestoneRequest, FireMilestoneResult } from "@/src/domain/projection/fire-milestones";
import { careerPreset } from "@/src/domain/scenario/career";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import { PathRates } from "./spending-capacity";
import { CareerTransitionEditor } from "./career-transition";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
function FundingExplanation({ failure, inputs }: { failure: FundingFailure; inputs: ProjectionInputs }) {
  const months = (Number(failure.date.slice(0, 4)) - Number(inputs.startDate.slice(0, 4))) * 12
    + Number(failure.date.slice(5, 7)) - Number(inputs.startDate.slice(5, 7));
  const age = inputs.person.currentAge + months / 12;
  const descriptions: Record<FundingFailure["category"], string> = {
    terminal_floor: "Missing from your chosen ending balance",
    required_outflow: "First reported monthly shortfall for spending, tax or debt",
    reserve: "First reported gap in your protected cash reserve",
    spendable_cash: "First reported monthly difference from your spendable cash target",
    required_savings: "First reported monthly saving commitment that cannot be funded",
    withdrawals: "First reported month relying on withdrawals outside the selected job terms",
    coast_saving: "First reported month requiring saving or withdrawals under Coast terms",
    living_costs: "First reported monthly living costs not covered by income",
    incomplete: "Projection could not reach the end of the plan",
  };
  return <p>{descriptions[failure.category]}{failure.shortfallToday !== null ? `: ${money.format(failure.shortfallToday)} in today’s dollars` : ""} ({failure.date}, age {age.toFixed(2)}).
    {failure.category !== "terminal_floor" && " This is one reported month, not a total lifetime funding gap."}
    {" "}<a href="#/spending-capacity">Review spending capacity</a> or revise your {failure.category === "reserve" ? "reserve" : failure.category === "terminal_floor" ? "ending balance or retirement" : "spending and job"} target.
  </p>;
}

export function useFireMilestones({ inputs, onResult }: {
  inputs: ProjectionInputs;
  definitions: ComparisonScenarioConfig[];
  onResult: (key: string, result: FireMilestoneResult | null) => void;
}) {
  const initial = (): FireMilestoneRequest => ({ retirementAge: inputs.person.retirementAge, stepMonths: 12,
    fullCppBenefitMultiplier: 1, coast: null, barista: null });
  const [settings, setRequest] = useState<FireMilestoneRequest | null>(null);
  const [salaries, setSalaries] = useState({ coast: 100000, barista: 60000 });
  const [explicit, setExplicit] = useState({ coast: false, barista: false });
  const request = { ...(settings ?? initial()) };
  for (const kind of ["coast", "barista"] as const) {
    if (!explicit[kind]) request[kind] = null;
    if (!explicit[kind] && inputs.person.employmentIncomePhases.length && inputs.person.retirementAge > inputs.person.currentAge) {
      request[kind] = careerPreset(inputs, kind).careerTransition!;
      request[kind]!.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: salaries[kind] }; });
    }
  }
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<{ key: string; result?: FireMilestoneResult; error?: string } | null>(null);
  const activePaths = inputs as ProjectionInputsWithReturnPaths;
  const inputKey = JSON.stringify(inputs);
  const key = JSON.stringify({ inputs, fireMilestones: request });
  useEffect(() => {
    onResult(inputKey, response?.key === key ? response.result ?? null : null);
  }, [key, inputKey, response, onResult]);
  useEffect(() => {
    if (!submission) return;
    const controller = new AbortController();
    const submittedKey = submission.key;
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" }, body: submittedKey, signal: controller.signal })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.message ?? "Milestones unavailable.");
        if (!controller.signal.aborted) setResponse({ key: submittedKey, result: body });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setResponse({ key: submittedKey, error: error instanceof Error ? error.message : "Milestones unavailable." });
      }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  const current = response?.key === key ? response : null;
  return { stale: !!response && response.key !== key, request, setRequest, salaries, setSalaries, explicit, setExplicit, busy, setBusy, setSubmission, key, current, activePaths };
}
type FireProps = Parameters<typeof useFireMilestones>[0];
export function FireMilestones(props: FireProps) {
  return <FireMilestonesView {...props} state={useFireMilestones(props)} />;
}
export function FireMilestonesView({ inputs, definitions, state }: Omit<FireProps, "onResult"> & { state: ReturnType<typeof useFireMilestones> }) {
  const { stale, request, setRequest, salaries, setSalaries, explicit, setExplicit, busy, setBusy, setSubmission, key, current, activePaths } = state;
  const sharedFailures = (["baseline", "stress"] as const).flatMap(path => {
    const results = current?.result?.results.filter(r => r.path === path) ?? [];
    const boundary = results[0]?.tested.at(-1);
    if (results.length !== 3 || !boundary?.failure || boundary.age !== request.retirementAge) return [];
    const same = results.every(r => r.status === "not_found" && r.tested.at(-1)?.age === boundary.age
      && JSON.stringify(r.tested.at(-1)?.failure) === JSON.stringify(boundary.failure));
    return same ? [{ path, failure: boundary.failure }] : [];
  });
  return <section className="report-card analysis-panel comparison-panel fire-panel" aria-labelledby="fire-heading">
    <div className="explainable-title-row"><h2 id="fire-heading" tabIndex={-1}>FIRE milestones</h2><InfoTooltip title="FIRE milestones" content="Each option tests when assets and future income can fund the selected spending and ending balance. A date is the earliest tested pass, not a guarantee or a claim about untested dates." /></div>
    <p>When could I stop saving for retirement, work less, or stop working?</p>
    <p>Estimates depend on your plan’s spending, returns and job terms; they are not guarantees.</p>
    <div className="analysis-summary" aria-live="polite" aria-label="FIRE milestones summary">
      <p>Desired full retirement: age {request.retirementAge}.</p>
      {current?.result ? <>
        {sharedFailures.map(({ path, failure }) => <div key={path} className="funding-explanation">
          <h3>{path === "baseline" ? "Baseline" : "Configured stress"}: no tested strategy meets the target</h3>
          <p>All three share this funding problem at the full-retirement boundary.</p>
          <FundingExplanation failure={failure} inputs={inputs} />
        </div>)}
        <div className="comparison-cards">{current.result.results.map(r => <article className={r.candidate ? "milestone-success" : "milestone-failure"} key={`${r.path}-${r.kind}`}>
          <h3>{r.kind === "full" ? "Full FIRE" : r.kind === "coast" ? "Coast FIRE" : "Barista FIRE"} — {r.path === "baseline" ? "Baseline" : "Configured stress"}</h3>
          <p><strong>{r.status === "met_at_start" ? "Condition met at modeled start" : r.status === "future" ? "Earliest tested date" : r.status === "not_found" ? "No milestone in tested range" : "Unavailable"}{r.candidate ? `: ${r.candidate.date}, age ${r.candidate.age.toFixed(2)}` : ""}.</strong></p>
          <p>{r.kind === "coast" ? "Stop retirement saving; employment still covers living costs." : r.kind === "barista" ? "Work with the selected income and use permitted withdrawals for spending." : "Stop employment and retirement saving."}</p>
          {r.status === "unavailable" && <p>{/18–64/.test(r.reason) ? "The payroll illustration only supports ages 18–64. Review the job terms." : "Review job terms or calculation limits in Advanced settings; details are below."}</p>}
          {r.kind !== "full" && r.candidate && r.candidate.age >= request.retirementAge && <p>This date is full retirement: there is no remaining paid-work interval.</p>}
          {r.status === "not_found" && !sharedFailures.some(s => s.path === r.path) && (() => {
            const boundary = r.tested.at(-1);
            return boundary?.failure ? <><p>For the last tested transition: age {boundary.age.toFixed(2)} ({boundary.date}).</p><FundingExplanation failure={boundary.failure} inputs={inputs} /></> : <p>No passing date was returned. Review calculation details.</p>;
          })()}

        </article>)}</div>
        {current.result.results.some(r => r.tested.some(c => c.provisionalTax)) && <p>Tax estimates are provisional under your plan’s tax assumptions.</p>}
</> : <p>{busy ? "Calculating…" : "Calculate to see when each option could work with your plan."}</p>}
    </div>
    <>
      <div className="career-editor">
        <label>Full retirement age<input type="number" step="any" value={request.retirementAge} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, retirementAge: e.target.valueAsNumber }); }} /></label>
      </div>
      <div className="career-editor">{(["coast", "barista"] as const).map(kind => {
        const phases = request[kind]?.phases ?? [];
        const gross = phases[0]?.employment.mode === "gross_estimate" ? phases[0].employment.annualGrossToday : null;
        const uniformGross = phases.length > 0 && phases.every(p => p.employment.mode === "gross_estimate" && p.employment.annualGrossToday === gross);
        return <div key={kind}>
          {!explicit[kind] || uniformGross ? <label>{kind === "coast" ? "Coast" : "Barista"} hypothetical annual gross salary
            <input type="number" min="0" step="any" value={explicit[kind] ? gross! : salaries[kind]} onChange={e => {
              if (!Number.isFinite(e.target.valueAsNumber)) return;
              if (explicit[kind]) {
                const career = structuredClone(request[kind]!);
                career.phases.forEach(p => { if (p.employment.mode === "gross_estimate") p.employment.annualGrossToday = e.target.valueAsNumber; });
                setRequest({ ...request, [kind]: career });
              } else setSalaries({ ...salaries, [kind]: e.target.valueAsNumber });
            }} />
          </label> : <p>{kind === "coast" ? "Coast" : "Barista"} uses your selected dated salaries. Edit them in Advanced settings.</p>}
          {explicit[kind] && <p>Uses your explicitly selected job terms.</p>}
        </div>;
      })}</div>
      {(!explicit.coast || !explicit.barista) && <p>{!explicit.coast && !explicit.barista ? "Both hypothetical salaries use" : !explicit.coast ? "The Coast hypothetical salary uses" : "The Barista hypothetical salary uses"} an illustrative Ontario payroll estimate with no employer match, in today’s Canadian dollars.</p>}
      <button className="button" type="button" disabled={busy} onClick={() => { setBusy(true); setSubmission({ key }); }}>Calculate FIRE milestones</button>
      <AnalysisSettings title="FIRE milestones">
      <section><h3>Search and benefit settings</h3><div className="career-editor"><label>Candidate spacing<select value={request.stepMonths} onChange={e => setRequest({ ...request, stepMonths: Number(e.target.value) })}><option value={12}>12 months</option><option value={3}>3 months</option><option value={1}>1 month</option></select></label>
        <label>Full FIRE CPP multiplier<input type="number" min="0" max="1" step="0.05" value={request.fullCppBenefitMultiplier} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, fullCppBenefitMultiplier: e.target.valueAsNumber }); }} /></label>
      </div>
      </section><section><h3>How milestones are tested</h3><p>Search starts in the baseline month and ends at the earlier of baseline retirement and chosen full retirement. Spacing is explicit; no dates between tested points are certified. CPP entitlement is not recomputed from earnings. Baseline uses constant fallback returns/inflation; stress uses only your explicitly configured dated paths, which need not be adverse.</p></section>
      {(["coast", "barista"] as const).map(kind => <section key={kind}><h3>{kind === "coast" ? "Coast" : "Barista"} employment assumptions and sources</h3>
        <p>Source: {explicit[kind] ? "Explicitly selected template or edited terms" : "Illustrative Ontario payroll estimate; no employer match"}. Selected intervals supply dated job and spending terms. Internal phase ages stay fixed; edge terms extend when the candidate or full retirement age moves.</p>
        <label>{kind} configured template<select value="" onChange={e => { const selected = definitions.find(s => s.id === e.target.value); if (selected?.careerTransition) { setExplicit({ ...explicit, [kind]: true }); setRequest({ ...request, [kind]: structuredClone(selected.careerTransition) }); } }}><option value="">Select configured terms</option>{definitions.filter(s => s.careerTransition?.phases.every(p => p.kind === kind)).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <p>Illustrations use the visible hypothetical gross salaries and no employer match. They are editable placeholders, not known future job terms. Coast must fund living costs without withdrawals or retirement saving, including surplus saving. Barista may withdraw for spending but must meet required contributions and liquidity.</p>
        {request[kind] && <CareerTransitionEditor milestoneTemplate value={request[kind]} inputs={inputs} onChange={value => { setExplicit({ ...explicit, [kind]: true }); setRequest({ ...request, [kind]: value }); }} />}
      </section>)}
      <button type="button" onClick={() => { setRequest(null); setExplicit({ coast: false, barista: false }); setSalaries({ coast: 100000, barista: 60000 }); }}>Reset milestone assumptions</button>
      </AnalysisSettings>
      {!current && (busy || stale) && <p role="status">{busy ? "Calculating…" : "Assumptions changed. Calculate to update milestones."}</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && <details className="analysis-audit"><summary>Calculation details</summary><div aria-live="polite">
        {current.result.results.map(r => <article key={`${r.path}-${r.kind}`}><h3>{r.kind} — {r.path}</h3><p>{r.reason}</p>
          <section><h3>Candidate evidence ({r.tested.length} tested)</h3><ul>{r.tested.map(c => <li key={c.date}>{c.date}: {c.passes ? "Pass" : c.reason}{c.failure && <> Shortfall / disallowed funding: {c.failure.shortfallToday?.toFixed(2) ?? "unavailable"} today ({c.failure.category}).</>}; terminal financial assets today {c.terminalFinancialAssetsToday?.toFixed(2) ?? "unavailable"}.</li>)}</ul></section>
        </article>)}
        <section><h3>Result scope and limitations</h3><p>Effective {current.result.effectiveDate}; {request.stepMonths}-month grid through age {current.result.lastCandidateAge}. Horizon {inputs.endAge}; terminal financial asset floor {inputs.retirementRequirement.minimumEndingFinancialAssetsToday} today ({inputs.retirementRequirement.activeValueSource}). Home equity is excluded. Tax model: {inputs.tax.mode}; existing tax coverage limitations apply.</p></section>
        {!current.result.stressConfigured && <p>Stress unavailable: no explicit return or inflation path configured. No stress assumptions were invented.</p>}
        <section><h3>Exact active assumptions</h3>
          <p>Source: active resolved baseline plus temporary controls, effective {inputs.startDate}. Employment, savings and CPP overrides are shown in the editable assumptions above. Full FIRE uses retirement spending from its candidate month; Coast and Barista use template spending until full retirement.</p>
          <p>Monthly spending today before multipliers: essential {inputs.monthlyEssentialSpendingToday}, discretionary {inputs.monthlyDiscretionarySpendingToday}. Reserve target today: {inputs.surplusAllocation.targetCashReserveToday}; annual reserve indexing {inputs.surplusAllocation.reserveIndexingRate * 100}%. Inflation fallback: {inputs.annualInflation * 100}%.</p>
          <ul>{inputs.spendingPhases.map(p => <li key={p.id}>{p.label}, ages {p.startAge}–{p.endAge}: essential multiplier {p.essentialMultiplier}, discretionary multiplier {p.discretionaryMultiplier}; {p.source.replaceAll("_", " ")}.</li>)}</ul>
          <p>CPP at 65 today: {inputs.person.cpp.monthlyAmountAt65Today}/month before the selected multiplier; starts at {inputs.person.cpp.startAge}. OAS full amount today: {inputs.person.oas.fullMonthlyAmountAt65Today}/month; starts at {inputs.person.oas.startAge}. Pension today: {inputs.person.annualPensionToday}/year; starts at {inputs.person.pensionStartAge}. Eligibility and indexing remain as configured.</p>
          {activePaths.returnScenario?.inflationPath && <PathRates path={activePaths.returnScenario.inflationPath} />}
          <ul>{activePaths.accounts.map(a => <li key={a.id}>{a.label} ({a.type}): opening balance {a.openingBalance}; annual return fallback {a.annualReturn * 100}%; withdrawal priority {a.withdrawalPriority}.{a.returnPath && <PathRates path={a.returnPath} />}</li>)}</ul>
          <p>Configured liabilities, dated events, tax/room assumptions and retirement drawdown policy remain active; their full schedules and sources are in Planner Config and the existing report explanations. Home equity remains unavailable for withdrawals.</p>
        </section>
        <section><h3>Export limitations</h3><p>Results are deterministic and temporary. They do not claim safety or achievement today for a future date. Exports continue to describe the configured forward projection and exclude this analysis.</p></section>
      </div></details>}
    </>
  </section>;
}
