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
function displayAge(age: number) {
  const totalMonths = Math.round(age * 12);
  const years = Math.floor(totalMonths / 12), months = totalMonths % 12;
  return months ? `${years} years, ${months} ${months === 1 ? "month" : "months"}` : String(years);
}
function AssetComparison({ requirement }: { requirement: NonNullable<FireMilestoneResult["progress"]>[number]["requirement"] }) {
  if (!requirement || requirement.status !== "available" || requirement.requiredFinancialAssetsToday === null) return <p>The assets needed at this date could not be determined.</p>;
  const gap = requirement.projectedFinancialAssetsToday - requirement.requiredFinancialAssetsToday;
  return <p><strong>{money.format(Math.abs(gap))} {gap >= 0 ? "above" : "short of"} the assets needed</strong>: {money.format(requirement.projectedFinancialAssetsToday)} expected versus {money.format(requirement.requiredFinancialAssetsToday)} needed with this account mix, in today’s dollars.</p>;
}
export function FundingExplanation({ failure, inputs }: { failure: FundingFailure; inputs: ProjectionInputs }) {
  const descriptions: Record<FundingFailure["category"], string> = {
    terminal_floor: "More savings needed at the end of your plan",
    required_outflow: "Spending, tax or debt runs short",
    reserve: "Your cash reserve runs short",
    spendable_cash: "Your spending allowance runs short",
    required_savings: "Required saving cannot be covered",
    withdrawals: "Income cannot cover spending and saving without using investments",
    coast_saving: "This plan still needs saving or withdrawals",
    living_costs: "Income cannot cover living costs",
    incomplete: "The calculation stopped before the end of your plan",
  };
  return <p>{descriptions[failure.category]}{failure.shortfallToday !== null ? ` by ${money.format(failure.shortfallToday)}` : "; the shortfall amount could not be determined"} ({failure.date}).
    {failure.category !== "terminal_floor" && failure.category !== "reserve" && " This is a monthly gap, not the total savings needed."}
    {" "}{failure.category === "reserve" ? failure.message.includes("at transition") ? "Set aside this one-time amount before changing jobs; it is not a monthly spending gap." : "The reserve falls short during the plan; review income and spending at this date." : failure.category === "terminal_floor" ? `Save more or retire later to leave your chosen amount at age ${inputs.endAge}.` : "Review spending and the plan’s funding before retirement."}
  </p>;
}

export function useFireMilestones({ inputs, onResult }: {
  inputs: ProjectionInputs;
  definitions: ComparisonScenarioConfig[];
  onResult: (key: string, result: FireMilestoneResult | null) => void;
}) {
  const initial = (): FireMilestoneRequest => ({ retirementAge: inputs.person.retirementAge, stepMonths: 12, solveCoastIncome: true,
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
export function FireMilestonesView({ inputs, definitions, state, headingId = "fire-heading" }: Omit<FireProps, "onResult"> & { headingId?: string; state: ReturnType<typeof useFireMilestones> }) {
  const { stale, request, setRequest, salaries, setSalaries, explicit, setExplicit, busy, setBusy, setSubmission, key, current, activePaths } = state;
  const sharedFailures = (["baseline", "stress"] as const).flatMap(path => {
    const results = current?.result?.results.filter(r => r.path === path) ?? [];
    const boundary = results[0]?.tested.at(-1);
    if (results.length !== 3 || !boundary?.failure || boundary.age !== request.retirementAge) return [];
    const same = results.every(r => r.status === "not_found" && r.tested.at(-1)?.age === boundary.age
      && JSON.stringify(r.tested.at(-1)?.failure) === JSON.stringify(boundary.failure));
    return same ? [{ path, failure: boundary.failure }] : [];
  });
  return <section className="report-card analysis-panel comparison-panel fire-panel" aria-labelledby={headingId}>
    <div className="explainable-title-row"><h2 id={headingId} tabIndex={-1}>FIRE milestones</h2><InfoTooltip title="FIRE milestones" content="See when you can stop saving, change jobs or stop working while funding your plan." /></div>
    <p>When could I stop saving for retirement, change jobs, or stop working?</p>
    <p>Estimates depend on your plan’s spending, returns and job terms; they are not guarantees.</p>
    <div className="analysis-summary" aria-live="polite" aria-label="FIRE milestones summary">
      <p>Today, age {displayAge(inputs.person.currentAge)}: {money.format(inputs.accounts.filter(a => a.type !== "cash").reduce((sum, a) => sum + a.openingBalance, 0))} invested toward your choices below. Retirement goal: age {displayAge(request.retirementAge)}. Amounts are in today’s Canadian dollars.</p>
      {current?.result ? <>
        <h3>Your choices along the way</h3>
        <p>Each option keeps your existing plan until its own date. These are independent alternatives, not steps to combine into one journey.</p>
        <p>{current.result.results.some(r => r.candidate) ? "Continue your planned saving until the date of the option you choose." : "No funded date was returned by the goal. Keep the current accumulation plan as the comparison; the gaps and verified adjustments below show what would need to change."}</p>
        <div className="comparison-cards">{[...current.result.results].sort((a, b) => a.path.localeCompare(b.path) || (a.candidate?.age ?? Infinity) - (b.candidate?.age ?? Infinity)).map(r => <article className={r.candidate ? "milestone-success" : "milestone-failure"} key={`${r.path}-${r.kind}`} data-milestone={`${r.path}-${r.kind}`}>
          <h3>{r.kind === "full" ? "When can I stop working?" : r.kind === "coast" ? "When can I stop saving for retirement?" : "When can I take a different job?"} — {r.path === "baseline" ? current.result?.stressConfigured ? "Constant-return comparison" : "Current plan" : "Active configured return path"}</h3>
          <p><strong>{r.candidate ? `Age ${displayAge(r.candidate.age)}` : r.status === "not_found" ? r.kind === "full" ? `Not by age ${displayAge(current.result!.lastCandidateAge)}` : "No earlier transition found" : "Could not be checked"}</strong></p>
          {r.kind !== "full" && r.status === "not_found" && (() => {
            const phases = request[r.kind]?.phases ?? [];
            const employment = phases[0]?.employment;
            const uniformGross = employment?.mode === "gross_estimate" && phases.every(p => p.employment.mode === "gross_estimate" && p.employment.annualGrossToday === employment.annualGrossToday);
            const terms = r.kind === "coast" && request.solveCoastIncome ? "the tested living-cost salaries and job terms" : uniformGross ? `${money.format(employment.annualGrossToday)} / year gross and the selected job terms` : "the selected dated pay and job terms";
            const full = current.result!.results.find(option => option.path === r.path && option.kind === "full")?.candidate;
            return <>
              <p>No tested date to {r.kind === "coast" ? "stop saving" : "change jobs"} before retirement at age {displayAge(request.retirementAge)} works with {terms}. Dates between grid points were not tested.</p>
              {full && full.age < request.retirementAge && <p>Separately, full retirement is funded at age {displayAge(full.age)} if you keep your existing plan until then. This does not rely on taking this job first.</p>}
            </>;
          })()}
          {r.tested.some(c => c.coastIncome?.status === "not_found") && <p>{r.reason}</p>}
          {r.kind === "coast" && (() => { const c = r.candidate ?? r.tested[0]; const pay = c?.coastIncome; return pay?.annualGrossToday !== null && pay?.annualGrossToday !== undefined ? <p>Living-cost salary at age {displayAge(c.age)}: <strong>{money.format(pay.annualGrossToday)} / year</strong> gross. {pay.annualGrossToday > 0 ? "The next $100 lower tested salary does not cover living costs." : "No employment income is needed."} {c.passes ? `This salary and investment balance fund the plan through retirement at age ${displayAge(request.retirementAge)} under these assumptions.` : `This covers living costs; the retirement goal at age ${displayAge(request.retirementAge)} still needs funding.`}</p> : null; })()}
          <p>{r.kind === "coast" ? "Coast salary covers living costs after stopping retirement saving; higher salary does not add retirement investments in this mode." : r.kind === "barista" ? "The tested job changes pay and job terms; it does not specify fewer working hours." : "Full retirement depends on your plan before stopping work, not either salary entered; no paid-work interval remains at that boundary."}</p>
          {r.candidate && r.kind !== "full" && (r.kind === "barista" || !request.solveCoastIncome) && request[r.kind] && <ul>{request[r.kind]!.phases.map((p, i, phases) => <li key={i}>{p.employment.mode === "gross_estimate" ? `${money.format(p.employment.annualGrossToday)} / year gross` : "Selected take-home job terms"}{phases.length > 1 ? `; configured ages ${displayAge(p.startAge)}–${displayAge(p.endAge)}` : ` until retirement at age ${displayAge(request.retirementAge)}`}</li>)}</ul>}
          {r.kind === "coast" && r.tested.some(c => c.assetProgress) && <div><h4>Investments when saving stops</h4>{r.tested.filter(c => c.assetProgress).map(c => <div key={c.date}>
            <p>Age {displayAge(c.age)} ({c.date}): {c.assetProgress!.projectedInvestmentsToday === null ? "The investment balance could not be determined." : <><strong>{money.format(c.assetProgress!.projectedInvestmentsToday!)} invested</strong>{c.passes ? " is enough under the tested salary and assumptions, with no further retirement saving or investment withdrawals." : " expected under your existing plan."}</>}</p>
            {c.assetProgress!.requiredInvestmentsToday !== null ? <p>To fund this option: {money.format(c.assetProgress!.requiredInvestmentsToday)} in investments, including <strong>{money.format(c.assetProgress!.additionalInvestmentsToday!)} extra at this date</strong>. This verified alternative adds hypothetical taxable investments; it is not a monthly saving amount.</p> : !c.passes && <>{c.failure ? <FundingExplanation failure={c.failure} inputs={inputs} /> : <p>The investment amount needed with this salary and account access could not be determined.</p>}</>}
          </div>)}</div>}
          {r.kind === "full" && r.candidate && <AssetComparison requirement={current.result?.progress?.find(p => p.path === r.path && p.retirementAge === r.candidate!.age)?.requirement ?? null} />}
          {r.kind === "barista" && (() => { const c = r.candidate ?? r.tested[0]; const f = c?.monthlyFunding; return f ? <div><h4>Monthly funding from age {displayAge(c.age)} to {displayAge(request.retirementAge)}</h4>
            <p>Monthly averages over the tested {f.months} months:</p>
            <dl><dt>Take-home employment + other income</dt><dd>{money.format(f.employment)} + {money.format(f.otherIncome)} / month</dd>
              <dt>Investment withdrawals</dt><dd>{money.format(f.withdrawals)} / month{f.withdrawals === 0 ? " — investments are not used for spending in this interval." : " used alongside income."}</dd>
              <dt>Living costs and debt + remaining tax</dt><dd>{money.format(f.livingCosts)} + {money.format(f.tax)} = {money.format(f.livingCosts + f.tax)} / month</dd></dl>
            <p>Employment is after payroll deductions. Remaining tax is additional; surplus and saving stay in the ledger. Monthly amounts can vary.</p>
          </div> : null; })()}
          {r.status === "unavailable" && <p>{/18–64/.test(r.reason) ? "The payroll illustration only supports ages 18–64. Review the job terms." : "Review job terms or calculation limits in Advanced settings; details are below."}</p>}
          {r.status === "not_found" && !sharedFailures.some(s => s.path === r.path) && !current.result!.fundingAdjustments?.some(a => a.path === r.path && a.status !== "funded" && JSON.stringify(a.failure) === JSON.stringify(r.tested.at(-1)?.failure)) && (() => {
            const boundary = r.tested.at(-1);
            return boundary?.failure ? <><FundingExplanation failure={boundary.failure} inputs={inputs} /></> : <p>No passing date was returned. Review calculation details.</p>;
          })()}

        </article>)}</div>
        {current.result.progress && <div className="table-scroll"><h3>Progress toward full retirement</h3><p>Projected versus required assets if you stop work at each tested age. Required assets use that date’s projected account mix, taxes and withdrawal access.</p><table><thead><tr><th>Age</th><th>Return assumptions</th><th>Projected assets</th><th>Required assets</th><th>Gap or surplus</th></tr></thead><tbody>{current.result.progress.map(p => <tr key={`${p.path}-${p.retirementAge}`}><td>{displayAge(p.retirementAge)}</td><td>{p.path === "baseline" ? "Constant returns" : "Configured return path"}</td><td>{p.requirement ? money.format(p.requirement.projectedFinancialAssetsToday) : "Unavailable"}</td><td>{p.requirement?.status === "available" ? money.format(p.requirement.requiredFinancialAssetsToday!) : "Could not determine the assets needed"}</td><td>{p.requirement?.status === "available" && p.requirement.requiredFinancialAssetsToday !== null ? `${money.format(Math.abs(p.requirement.projectedFinancialAssetsToday - p.requirement.requiredFinancialAssetsToday))} ${p.requirement.projectedFinancialAssetsToday >= p.requirement.requiredFinancialAssetsToday ? "above needed" : "short"}` : "Could not be determined"}</td></tr>)}</tbody></table></div>}

        {current.result.fundingAdjustments?.map(a => a.status === "funded" ? <p key={a.path}>{a.path === "baseline" ? current.result?.stressConfigured ? "Constant-return comparison" : "Current plan" : "Active configured return path"}: retirement at the selected age {displayAge(a.retirementAge)} passes the funding check ({a.date}).</p> : <div key={a.path} className="funding-explanation">
          <h3>{a.path === "baseline" ? current.result?.stressConfigured ? "Constant-return comparison" : "Current plan" : "Active configured return path"}: ways to fund retirement at age {displayAge(a.retirementAge)}</h3>
          {a.extraAssetsAtRetirementToday !== null && <p>Add <strong>{money.format(a.extraAssetsAtRetirementToday)}</strong> to retirement assets at {a.date}, in today’s dollars, using the projected account mix. This hypothetical total passes the retirement funding check; it is not cash available today or a monthly saving amount.</p>}
          {a.spending && <><p>Or use these verified monthly retirement budgets, in today’s dollars:</p><ul>{a.spending.phases.map(p => <li key={p.phaseId}>Ages {displayAge(p.startAge)}–{displayAge(p.endAge)}: <strong>{money.format(p.monthlyLifestyleCapacityToday!)}</strong> per month, {money.format(-p.monthlyDifferenceToday!)} less than planned. Bills and needs stay at {money.format(p.monthlyEssentialToday)}.</li>)}</ul></>}
          {(a.status === "blocked" || a.status === "unavailable") && !a.failure && <p>The retirement adjustment could not be determined with the current salary, reserves and account access.</p>}
          {(a.status === "blocked" || a.status === "unavailable") && a.failure && <FundingExplanation failure={a.failure} inputs={inputs} />}
        </div>)}
        {sharedFailures.filter(s => !current.result!.fundingAdjustments?.some(a => a.path === s.path && a.status !== "funded")).map(({ path, failure }) => <div key={path} className="funding-explanation">
          <h3>{path === "baseline" ? "Current plan" : "Your return scenario"}: retirement needs more funding</h3>
          <FundingExplanation failure={failure} inputs={inputs} />
        </div>)}
        <p>Full-retirement dates end at the existing employment plan; wages are not extended. To test working longer with explicit job terms, <a href="#/career-independence">try a job salary</a> or <a href="#/spending-capacity">review retirement spending</a>.</p>
</> : <p>{busy ? "Calculating…" : "Calculate to see when each option could work with your plan."}</p>}
    </div>
    <>
      <div className="career-editor">
        <label>Retirement age<input type="number" step="any" value={request.retirementAge} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, retirementAge: e.target.valueAsNumber }); }} /></label>
      <label><input type="checkbox" checked={request.solveCoastIncome ?? false} onChange={e => setRequest({ ...request, solveCoastIncome: e.target.checked })} /> Calculate the Coast salary needed to cover living costs</label>
      {(["coast", "barista"] as const).map(kind => {
        if (kind === "coast" && request.solveCoastIncome) return null;
        const phases = request[kind]?.phases ?? [];
        const gross = phases[0]?.employment.mode === "gross_estimate" ? phases[0].employment.annualGrossToday : null;
        const uniformGross = phases.length > 0 && phases.every(p => p.employment.mode === "gross_estimate" && p.employment.annualGrossToday === gross);
        return <div key={kind}>
          {!explicit[kind] || uniformGross ? <label>Annual salary — {kind === "coast" ? "stop saving" : "work less"} (CAD)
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
      <button className="button" type="button" disabled={busy} onClick={() => { setBusy(true); setSubmission({ key }); }}>Calculate</button>
      <AnalysisSettings title="FIRE milestones">
      <section><h3>Search and benefit settings</h3><div className="career-editor"><label>Candidate spacing<select value={request.stepMonths} onChange={e => setRequest({ ...request, stepMonths: Number(e.target.value) })}><option value={12}>12 months</option><option value={3}>3 months</option><option value={1}>1 month</option></select></label>
        <label>Full FIRE CPP multiplier<input type="number" min="0" max="1" step="0.05" value={request.fullCppBenefitMultiplier} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, fullCppBenefitMultiplier: e.target.valueAsNumber }); }} /></label>
      </div>
      </section><section><h3>How milestones are tested</h3><p>Search starts in the baseline month and ends at the earlier of baseline retirement and chosen full retirement. Coast and Barista dates must leave paid work before the chosen retirement age; Full FIRE includes that boundary. Spacing is explicit; no dates between tested points are certified. CPP entitlement is not recomputed from earnings. Baseline uses constant fallback returns/inflation; stress uses only your explicitly configured dated paths, which need not be adverse.</p></section>
      {(["coast", "barista"] as const).map(kind => <section key={kind}><h3>{kind === "coast" ? "Coast" : "Barista"} employment assumptions and sources</h3>
        <p>Source: {explicit[kind] ? "Explicitly selected template or edited terms" : "Illustrative Ontario payroll estimate; no employer match"}. Selected intervals supply dated job and spending terms. Internal phase ages stay fixed; edge terms extend when the candidate or full retirement age moves.</p>
        <label>{kind} configured template<select value="" onChange={e => { const selected = definitions.find(s => s.id === e.target.value); if (selected?.careerTransition) { setExplicit({ ...explicit, [kind]: true }); setRequest({ ...request, [kind]: structuredClone(selected.careerTransition) }); } }}><option value="">Select configured terms</option>{definitions.filter(s => s.careerTransition?.phases.every(p => p.kind === kind)).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <p>Illustrations use Ontario payroll terms and no employer match. Automatic Coast income searches through $500,000 gross in $100 steps; this is a calculation limit, not an earning forecast. They are editable placeholders, not known future job terms. Coast must fund living costs without withdrawals or retirement saving, including surplus saving. Barista may withdraw for spending but must meet required contributions and liquidity.</p>
        {request[kind] && <CareerTransitionEditor milestoneTemplate value={request[kind]} inputs={inputs} onChange={value => { setExplicit({ ...explicit, [kind]: true }); setRequest({ ...request, [kind]: value }); }} />}
      </section>)}
      <button type="button" onClick={() => { setRequest(null); setExplicit({ coast: false, barista: false }); setSalaries({ coast: 100000, barista: 60000 }); }}>Reset milestone assumptions</button>
      </AnalysisSettings>
      {!current && (busy || stale) && <p role="status">{busy ? "Calculating…" : "Assumptions changed. Calculate to update milestones."}</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && <details className="analysis-audit"><summary>Calculation details</summary><div aria-live="polite">
        {current.result.results.map(r => <article key={`${r.path}-${r.kind}`}><h3>{r.kind} — {r.path}</h3><p>{r.reason}</p>
          <ul>{r.tested.filter(c => c.assetProgress).map(c => <li key={c.date}>{c.date}: {c.assetProgress!.reason}</li>)}</ul>
          <section><h3>Candidate evidence ({r.tested.length} tested)</h3><ul>{r.tested.map(c => <li key={c.date}>{c.date}: {c.passes ? "Pass" : c.reason}{c.failure && <> Shortfall / disallowed funding: {c.failure.shortfallToday?.toFixed(2) ?? "unavailable"} today ({c.failure.category}).</>}; terminal financial assets today {c.terminalFinancialAssetsToday?.toFixed(2) ?? "unavailable"}.</li>)}</ul></section>
        </article>)}
        {current.result.progress?.map(p => <p key={`${p.path}-${p.retirementAge}`}>{p.path}, age {displayAge(p.retirementAge)}: {p.reason}</p>)}
        {current.result.fundingAdjustments?.map(a => <p key={a.path}>{a.path}: {a.reason}</p>)}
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

export function RetirementReadiness({ inputs }: { inputs: ProjectionInputs }) {
  type Readiness = ReturnType<typeof import("@/src/domain/projection/fire-milestones").calculateRetirementReadiness>;
  const key = JSON.stringify(inputs);
  const [response, setResponse] = useState<{ key: string; result?: Readiness; error?: string } | null>(null);
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (!submission) return;
    const submittedKey = submission.key;
    const controller = new AbortController();
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inputs: JSON.parse(submittedKey), retirementReadiness: true }), signal: controller.signal })
      .then(async res => { const result = await res.json(); if (!res.ok) throw new Error(result.message ?? "Readiness unavailable.");
        if (!controller.signal.aborted) setResponse({ key: submittedKey, result }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setResponse({ key: submittedKey, error: error instanceof Error ? error.message : "Readiness unavailable." }); });
    return () => controller.abort();
  }, [submission]);
  const current = response?.key === key ? response : null;
  const busy = submission?.key === key && current === null;
  const answer = (a: Readiness["active"], label: string) => <article>
    <h3>{label}</h3>
    <p><strong>{a.status === "funded" ? "Your planned retirement spending is funded under these assumptions." : a.status === "adjustment" ? `Retirement at age ${displayAge(a.retirementAge)} needs a change to assets or spending.` : a.status === "blocked" ? "An earlier funding gap must be resolved before relying on this retirement plan." : "Retirement funding could not be determined for this plan."}</strong></p>
    {a.requirement && <AssetComparison requirement={a.requirement} />}
    {a.extraAssetsAtRetirementToday !== null && <p>Add {money.format(a.extraAssetsAtRetirementToday)} at retirement with the projected account mix{a.spending ? ", or reduce spending to the verified budget below." : "."}</p>}
    {a.spending && <div className="table-scroll"><p>Choose the monthly lifestyle below as an alternative to changing retirement assets. These periods work together through age {displayAge(inputs.endAge)}.</p><table><thead><tr><th>Ages</th><th>Planned / month</th><th>Funded budget / month</th><th>Bills and needs / month</th><th>Change / month</th></tr></thead><tbody>{a.spending.phases.map(p => <tr key={p.phaseId}><td>{displayAge(p.startAge)}–{displayAge(p.endAge)}</td><td>{money.format(p.monthlyEssentialToday + p.configuredMonthlyDiscretionaryToday)}</td><td>{money.format(p.monthlyLifestyleCapacityToday!)}</td><td>{money.format(p.monthlyEssentialToday)}</td><td>{money.format(Math.abs(p.monthlyDifferenceToday!))} {p.monthlyDifferenceToday! >= 0 ? "more" : "less"}</td></tr>)}</tbody></table></div>}
    {!a.spending && <p>A joint monthly budget could not be verified for the configured spending periods.</p>}
    <details className="analysis-audit"><summary>Calculation details — {label}</summary>{a.reason && <p>{a.reason}</p>}<p>Budget alternatives round down the shared lifestyle allowance and pass a fresh funding check. Spending capacity shows the highest tested allowance. Asset requirements use the projected account mix, taxes and withdrawal access; they are separate from your personal savings target.</p></details>
    {a.status === "blocked" && a.failure && <FundingExplanation failure={a.failure} inputs={inputs} />}
  </article>;
  return <section className="report-card analysis-panel" aria-label="Retirement decision">
    <h2>Can I afford retirement at age {displayAge(inputs.person.retirementAge)}?</h2>
    <p>Compare your planned monthly lifestyle with a funded budget through age {displayAge(inputs.endAge)}, in today’s dollars.</p>
    <button className="button" type="button" disabled={busy} onClick={() => { setResponse(null); setSubmission({ key }); }}>Check retirement budget</button>
    {busy && <p role="status">Calculating your retirement budget…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {current?.result?.active && answer(current.result.active, "Active plan")}
    {current?.result?.constantReturns && answer(current.result.constantReturns, "Comparison with constant returns and inflation")}
    {current?.result?.constantReturns && <p>The active plan uses your configured dated paths. This comparison is not a probability or guarantee; a configured path need not be adverse.</p>}
    {response && !current && <p>Assumptions changed. Check the budget again.</p>}
    <p><a href="#/fire-milestones">See progress toward stopping work</a> · <a href="#/career-independence">Compare a job</a> · <a href="#/spending-capacity">Explore retirement spending</a></p>
  </section>;
}
