"use client";

import { AnalysisSettings } from "./right-side-drawer";
import { InfoTooltip } from "./explanations";
import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ComparisonScenarioConfig } from "@/src/config/types";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { EmploymentIncomeResult, IncomeBoundary, JobEvaluationRequest, JobPlanResult } from "@/src/domain/projection/employment-income";
import { careerPreset } from "@/src/domain/scenario/career";
import { CareerTransitionEditor } from "./career-transition";
import { FundingExplanation } from "./fire-milestones";
import { PathRates } from "./spending-capacity";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const amount = (n: number | null) => n === null ? "Unavailable" : money.format(n);
export function useEmploymentIncome({ inputs }: { inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[] }) {
  const initial = (): JobEvaluationRequest => ({ annualSalary: 60000, jobAge: inputs.person.currentAge, extraMonthlySaving: 0, solveEarlySaving: true, retirementAge: inputs.person.retirementAge, stepMonths: 12,
    maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career: null });
  const [settings, setRequest] = useState<JobEvaluationRequest | null>(null);
  const [explicit, setExplicit] = useState(false);
  const defaults = initial();
  if (inputs.person.employmentIncomePhases.length && inputs.person.retirementAge > inputs.person.currentAge) {
    defaults.career = careerPreset(inputs, "reduced_income").careerTransition!;
    defaults.career.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  }
  const request = settings ? { ...settings, career: explicit ? settings.career : defaults.career } : defaults;
  const [assumptionSource, setAssumptionSource] = useState("Illustrative Ontario payroll estimate; no employer match");
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<{ key: string; result?: EmploymentIncomeResult; error?: string } | null>(null);
  const [inverse, setInverse] = useState(false);
  const { annualSalary, jobAge, extraMonthlySaving, solveEarlySaving, ...curveRequest } = request;
  const key = JSON.stringify(inverse ? { inputs, employmentIncome: curveRequest } : { inputs, jobEvaluation: { ...curveRequest, annualSalary, jobAge, extraMonthlySaving, solveEarlySaving } });
  useEffect(() => {
    if (!submission) return;
    const controller = new AbortController();
    const submittedKey = submission.key;
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" }, body: submittedKey, signal: controller.signal })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.message ?? "The calculation could not finish. Review your inputs and try again.");
        if (!controller.signal.aborted) setResponse({ key: submittedKey, result: body });
      }).catch((error: unknown) => { if (!controller.signal.aborted) setResponse({ key: submittedKey, error: error instanceof Error ? error.message : "The calculation could not finish. Try again." }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  const current = response?.key === key ? response : null;
  return { inverse, setInverse, stale: !!response && response.key !== key, request, explicit, setExplicit, setRequest, assumptionSource, setAssumptionSource, busy, setBusy, setSubmission, key, current };
}
export function EmploymentIncome(props: { inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[] }) {
  return <EmploymentIncomeView {...props} state={useEmploymentIncome(props)} />;
}
export function EmploymentIncomeView({ inputs, definitions, state, onUseScenario }: { onUseScenario?: (inputs: ProjectionInputsWithReturnPaths, label: string) => void; inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[]; state: ReturnType<typeof useEmploymentIncome> }) {
  const { inverse, setInverse, stale, request, setExplicit, setRequest, assumptionSource, setAssumptionSource, busy, setBusy, setSubmission, key, current } = state;
  const field = (label: string, name: "retirementAge" | "maxAnnualGrossToday" | "annualSalary" | "jobAge" | "extraMonthlySaving") => <label>{label}<input type="number" step="any" value={request[name]} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, [name]: e.target.valueAsNumber, ...(name === "extraMonthlySaving" ? { solveEarlySaving: false } : {}) }); }} /></label>;
  const regularPoint = (age: number) => Math.abs((age - inputs.person.currentAge) - Math.round(age - inputs.person.currentAge)) < 1e-7 && Math.round((request.retirementAge - age) * 12) >= 12;
  const regularPoints = current?.result?.points.filter(p => regularPoint(p.age)) ?? [];
  const evidence = (boundary: IncomeBoundary) => {
    const failure = boundary.status === "not_found" ? boundary.tested.at(-1)?.failure : null;
    return <>
      {failure && <p>{failure.date}: {failure.message} {failure.action}</p>}
      <section><h3>{boundary.status === "available" ? "Tested boundary" : boundary.status === "not_found" ? "No passing sampled income" : "Unavailable"}</h3>
        <p>{boundary.reason}</p><p>{boundary.testedCount} distinct salaries sampled; showing range endpoints and boundary evidence.</p><p>{boundary.adjacentLowerFails ? "Adjacent lower salary fails at the selected resolution." : "No adjacent lower boundary certified."}</p>
        <ul>{boundary.tested.map(t => <li key={t.annualGrossToday}>{amount(t.annualGrossToday)} gross: {t.passes ? "Pass" : "Fail"}
          {t.failure && <span> — {t.failure.date}: {t.failure.message} Category: {t.failure.category}; shortfall / disallowed funding: {amount(t.failure.shortfallToday)} today. {t.failure.action}</span>}
        </li>)}</ul>
      </section>
    </>;
  };
  return <section className="report-card analysis-panel comparison-panel fire-panel income-panel" aria-labelledby="income-heading">
    <div className="explainable-title-row"><h2 id="income-heading" tabIndex={-1}>Career independence</h2><InfoTooltip title="Career independence" content="Test a job salary against your retirement plan. Estimates use your spending, debt, benefits and saving rules." /></div>
    <p>Can I take this job and still retire when I want?</p>
    <div className="career-editor">
      {field("Annual salary (CAD)", "annualSalary")}
      {field("Age when you change jobs", "jobAge")}
      {field("Retirement age", "retirementAge")}
    </div>
    <details className="analysis-comparison"><summary>Save more before changing jobs</summary>
      <p>Compare extra monthly saving from age {inputs.person.currentAge} to age {request.jobAge}. Your saved plan stays unchanged.</p>
      <label><input type="checkbox" checked={request.solveEarlySaving ?? false} onChange={e => setRequest({ ...request, solveEarlySaving: e.target.checked })} /> Find the saving needed for this job and retirement goal</label>
      {!request.solveEarlySaving && <div className="career-editor">{field("Extra saving per month (CAD)", "extraMonthlySaving")}</div>}
    </details>
    <p>Amounts are in today’s Canadian dollars. {assumptionSource === "Illustrative Ontario payroll estimate; no employer match" ? "Take-home pay uses an Ontario estimate with no employer match." : "Uses your selected job terms."} Future returns and taxes may differ.</p>
    <button className="button" type="button" disabled={busy} onClick={() => { setBusy(true); setSubmission({ key }); }}>Calculate</button>
    <div className="analysis-summary" aria-live="polite" aria-label="Career independence summary">
      {!current?.result && <p>{busy ? "Calculating…" : "Enter a salary and calculate to see when retirement could work."}</p>}
      {current?.result?.job && (() => {
        const job = current.result.job;
        const answer = (plan: JobPlanResult, conditional = false, alternative = false) => <>
          {(conditional || alternative) && !plan.target.failure && <p><strong>{plan.target.status === "funded" ? `Retirement at age ${plan.target.retirementAge} works with this salary.` : plan.target.failure?.category === "reserve" ? plan.target.failure.shortfallToday === null ? "The cash reserve could not be verified; its shortfall amount is unknown." : `Cash reserve short by ${amount(plan.target.failure.shortfallToday)}.` : plan.target.status === "shortfall" ? `Retirement at age ${plan.target.retirementAge} needs more funding.` : "This job could not be checked."}</strong></p>}
          {plan.target.status === "unavailable" && <p>{plan.target.reason ?? "The job terms or calculation limits prevented this check."}</p>}
          {!conditional && plan.target.annualTakeHome !== null && <p>Take-home pay at job start: <strong>{amount(plan.target.annualTakeHome)} / year</strong> ({amount(plan.target.annualTakeHome / 12)} / month at the starting pay rate), after payroll deductions and selected workplace saving.</p>}
          {!conditional && plan.target.monthlyInvested !== null && <p>Investment deposits: <strong>{amount(plan.target.monthlyInvested)} / month</strong> on average while in this job, using your plan’s saving choices and account limits.</p>}
          {!conditional && plan.target.monthlyCashSaved !== null && <p>Kept as cash: <strong>{amount(plan.target.monthlyCashSaved)} / month</strong> on average, including reserve deposits.</p>}
          {plan.target.failure && <FundingExplanation failure={plan.target.failure} inputs={inputs} />}
          {(plan.earliestRetirementAge !== null || (!conditional && !job.reserveFunding)) && <p>{plan.earliestRetirementAge !== null ? `Earliest retirement age that works: ${plan.earliestRetirementAge}.` : plan.tested.some(t => t.status === "unavailable") ? "Some retirement ages could not be checked; an earliest age is not available." : plan.target.failure?.category === "reserve" ? "Retirement needs a separate check with the reserve funded." : `No tested retirement age passed through age ${plan.lastRetirementAge}.`}</p>}
          {!conditional && (plan.target.status === "funded" || plan.waitYears === null) && <p>{plan.waitYears === 0 ? "You do not need to postpone this job change to meet the goal." : plan.waitYears !== null ? `Staying at your current income for ${plan.waitYears} more ${plan.waitYears === 1 ? "year" : "years"} and changing jobs at age ${job.request.jobAge + plan.waitYears} meets your retirement goal.` : plan.waiting.some(t => t.trial.status === "unavailable") || plan.target.status === "unavailable" ? "The effect of waiting could not be fully checked." : !plan.waiting.length ? "There is no later job-change age with a full working year before this goal." : "Waiting longer within your current working plan did not meet this retirement goal."}</p>}
        </>;
        return <>
          <h3>{amount(job.request.annualSalary)} / year job at age {job.request.jobAge} → retirement at {job.request.retirementAge}</h3>
          <p><strong>{job.currentPlan.target.status === "funded" ? "This job supports your chosen retirement with the current saving plan." : job.reserveFunding?.comparison.target.status === "funded" ? `This job passes with an added ${amount(job.reserveFunding.amountToday)} of external cash in the opening reserve.` : job.reserveFunding?.comparison.target.status === "unavailable" ? "The opening reserve can be topped up, but funding after that could not be determined." : job.reserveFunding ? "The opening reserve top-up alone is not enough to fund this job and retirement goal." : job.currentPlan.target.status === "unavailable" ? "The selected job and retirement goal could not be evaluated." : "This salary does not fund the chosen job change and retirement together."}</strong></p>
          {job.currentPlan.target.status !== "funded" && <ul aria-label="Verified job choices">
            {job.currentPlan.earliestRetirementAge !== null && <li>Keep this job change and retire at age <strong>{job.currentPlan.earliestRetirementAge}</strong> instead of {job.request.retirementAge}, using the selected job terms until then.</li>}
            {job.currentPlan.waitYears !== null && job.currentPlan.waitYears > 0 && <li>Keep retirement at age {job.request.retirementAge}: change jobs at <strong>{job.request.jobAge + job.currentPlan.waitYears}</strong> instead of {job.request.jobAge}, continuing your current income until then.</li>}
            {job.savingNeeded?.monthlyToday !== null && job.savingNeeded?.monthlyToday !== undefined && job.savingNeeded.status === "available" && <li>Keep both chosen ages: increase scheduled saving by <strong>{amount(job.savingNeeded.monthlyToday)} / month</strong> before changing jobs.</li>}
            {job.salaryAlternative?.status === "available" && <li>Keep both chosen ages and current saving: use a job paying <strong>{amount(job.salaryAlternative.annualGrossToday)} / year gross</strong> instead of {amount(job.request.annualSalary)}.</li>}
          </ul>}
          <div className="comparison-cards"><article className={job.currentPlan.target.status === "funded" ? "milestone-success" : "milestone-failure"}><h3>With your current saving plan</h3>{answer(job.currentPlan)}</article>
          {job.reserveFunding && <article className={job.reserveFunding.comparison.target.status === "funded" ? "milestone-success" : "milestone-failure"}>
            <h3>If you fund the opening reserve separately</h3>
            <p>Set aside <strong>{amount(job.reserveFunding.amountToday)}</strong> once before changing jobs. This hypothetical adds external cash to the reserve; it does not transfer or count your existing assets again.</p>
            {answer(job.reserveFunding.comparison, true)}
          </article>}
          {job.earlySaving && <article className={job.earlySaving.comparison?.target.status === "funded" ? "milestone-success" : "milestone-failure"}><h3>With extra saving before the job change</h3>
            <p>{job.earlySaving.reason}</p>
            {job.earlySaving.status === "funded" ? <><p>Additional investment deposits: {amount(job.earlySaving.monthlyAdded)} / month on average.</p>{job.earlySaving.comparison && answer(job.earlySaving.comparison, false, true)}</> : <p>{amount(job.earlySaving.monthlyMissing)} / month of the requested extra saving could not be added in at least one month. More available cash or contribution room is needed. No improved retirement date is assumed.</p>}
          </article>}</div>
          {job.savingNeeded && job.request.jobAge > inputs.person.currentAge && <div className="funding-explanation"><h3>What must I save before changing jobs?</h3>
          {job.savingNeeded.monthlyToday !== null && <p><strong>{amount(job.savingNeeded.monthlyToday)} / month</strong> increase in scheduled saving from age {inputs.person.currentAge} to {job.request.jobAge}.</p>}
          <p>{job.savingNeeded.reason}</p></div>}
          {job.sharedInputs && onUseScenario && <button className="button" type="button" onClick={() => onUseScenario(job.sharedInputs!, `Job at age ${job.request.jobAge}, ${money.format(job.request.annualSalary)} per year; retirement at ${job.request.retirementAge}${job.earlySaving?.status === "funded" && job.earlySaving.comparison?.target.status === "funded" ? `; ${money.format(job.earlySaving.monthlyAdded)} extra monthly saving before the job change` : ""}`)}>Use this temporary plan across all pages</button>}
          {job.sharedInputsReason && <p>{job.sharedInputsReason}</p>}
          <p>We check retirement ages yearly and at your goal, after at least one year in the job. For dates beyond your existing employment plan, this comparison continues the selected job salary and dated terms until that retirement age. <a href="#/spending-capacity">Explore monthly retirement spending</a>.</p>
        </>;
      })()}
      {inverse && current?.result && <p>The chart shows the salary needed for each job-change age. Each point keeps your current plan up to that age.</p>}
    </div>
    <>
      <AnalysisSettings title="Career independence">
      <label><input type="checkbox" checked={inverse} onChange={e => setInverse(e.target.checked)} /> Show required-salary chart instead of job evaluation</label>
      <div className="career-editor">
        <label>Income curve employment template<select value="" onChange={e => { const selected = definitions.find(s => s.id === e.target.value); if (selected?.careerTransition) { setExplicit(true); setAssumptionSource(`Configured scenarioComparison: ${selected.label}; temporary selection`); setRequest({ ...request, career: structuredClone(selected.careerTransition) }); } }}><option value="">Select configured job terms</option>{definitions.filter(s => s.careerTransition?.phases.every(p => p.kind !== "coast" && p.kind === s.careerTransition!.phases[0].kind)).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      </div>
      <button type="button" disabled={!inputs.person.employmentIncomePhases.length} onClick={() => {
        setExplicit(false); setAssumptionSource("Illustrative Ontario payroll estimate; no employer match");
        setRequest({ ...request, career: null });
      }}>Use illustrative Ontario terms (no match)</button>
      <button type="button" onClick={() => { setRequest(null); setExplicit(false); setAssumptionSource("Illustrative Ontario payroll estimate; no employer match"); }}>Reset income assumptions</button>
      <section><h3>Income curve search limits</h3><div className="career-editor">
        {field("Maximum salary to test", "maxAnnualGrossToday")}
        <label>Income curve transition spacing<select value={request.stepMonths} onChange={e => setRequest({ ...request, stepMonths: Number(e.target.value) })}><option value={12}>12 months</option><option value={3}>3 months</option><option value={1}>1 month</option></select></label>
        <label>Annual gross income resolution<select value={request.resolutionAnnualGrossToday} onChange={e => setRequest({ ...request, resolutionAnnualGrossToday: Number(e.target.value) })}>{[1, 10, 100, 1000].map(n => <option key={n} value={n}>{n} today</option>)}</select></label>
      </div><p>Search cap and resolution are computational limits, not salary forecasts. Up to 61 dates, 2 million simulated months and 30 seconds per request; uncomputed points are unavailable.</p></section>
      <section><h3>Income sources and interpretation</h3><p>Source: {assumptionSource}. Effective baseline date: {inputs.startDate}. Edits below are temporary overrides. The solver replaces salary and the outer interval dates. Internal phase ages stay fixed; edge terms extend when retirement moves. Illustrations preserve configured working spending and surplus routing, and optional personal saving. Workplace saving and employer match require explicit terms. All amounts on this curve remain annual today’s dollars, regardless of the main report’s dollar mode. Income inflates to transition, then follows the selected local growth.</p></section>
      {request.career && <section><h3>Income curve job terms and payroll sources</h3>
        <p>The salary field is replaced by the search. All other terms remain fixed. Only the dated Ontario gross estimate defines a supported salary relation; independent net overrides and employer match return unavailable. Accumulation prohibits working-life withdrawals; Barista permits spending withdrawals during the selected interval.</p>
        <CareerTransitionEditor milestoneTemplate value={request.career} inputs={inputs} onChange={career => { setExplicit(true); setAssumptionSource("Your edited job terms"); setRequest({ ...request, career }); }} />
      </section>}

      </AnalysisSettings>
      {!current && (busy || stale) && <p role="status">{busy ? "Calculating…" : "Assumptions changed. Calculate to update the answer."}</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && inverse && <div className="report-column">{(["baseline", "stress"] as const).filter(path => path === "baseline" || current.result!.stressConfigured).map(path => <article className="report-card" key={path}>
        <h3>{path === "baseline" ? "Required salary by job-change age" : "Required salary with your return scenario"}</h3>
        <p>Salary by yearly job-change age, in today’s Canadian dollars. Gaps are failed or unavailable results; every computed point remains in Calculation details.</p>
            <div className="income-curve" role="img" aria-label={`${path} annual gross income by transition age; exact values in table`}>
              <ResponsiveContainer width="100%" height={300}><LineChart data={regularPoints.filter(p => p.path === path).map(p => ({ age: p.age, required: p.required.annualGrossToday, living: p.livingCosts.annualGrossToday }))} margin={{ left: 15, right: 15, bottom: 20 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="age" type="number" domain={["dataMin", "dataMax"]} tickFormatter={n => Number(n).toFixed(1)} label={{ value: "Transition age", position: "bottom" }} /><YAxis stroke="var(--chart-axis)" width={85} tickFormatter={n => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", notation: "compact", maximumFractionDigits: 0 }).format(Number(n))} /><Tooltip contentStyle={{ background: "var(--surface-2)", borderColor: "var(--border)", color: "var(--text)" }} labelFormatter={n => `Transition age ${Number(n).toFixed(2)}`} formatter={value => amount(Number(value))} /><Legend verticalAlign="top" />
                <Line dataKey="required" name="Required annual gross today" stroke="var(--accent)" connectNulls={false} isAnimationActive={false} />
                <Line dataKey="living" name="Living-cost annual gross today" stroke="var(--chart-blue)" strokeDasharray="5 5" connectNulls={false} isAnimationActive={false} />
              </LineChart></ResponsiveContainer>
            </div>
      </article>)}</div>}
      {current?.result && <details className="analysis-audit"><summary>Calculation details</summary><div aria-live="polite">
        {current.result.job && <>
          <p>Job results use the active plan’s configured return and inflation paths. Investment deposits include actual personal, workplace and surplus deposits into investment accounts, averaged over the observed job months. Take-home is the annual rate at job start, after selected employee withholding.</p>
          {[{ label: "Current saving plan", plan: current.result.job.currentPlan }, ...(current.result.job.reserveFunding ? [{ label: "Hypothetical external reserve funding", plan: current.result.job.reserveFunding.comparison }] : []), ...(current.result.job.earlySaving?.comparison ? [{ label: "Extra saving", plan: current.result.job.earlySaving.comparison }] : [])].map(({ label, plan }) => <section key={label}>
            <h3>{label}: forward checks</h3>
            <ul>{[{ jobAge: request.jobAge, trial: plan.target }, ...plan.tested.map(trial => ({ jobAge: request.jobAge, trial })), ...plan.waiting].map(({ jobAge, trial }, i) => <li key={i}>Change jobs at {jobAge}; retire at {trial.retirementAge}: {trial.status}. {trial.reason} Ending assets: {amount(trial.terminalFinancialAssetsToday)}.</li>)}</ul>
          </section>)}
        </>}
        {!current.result.job && !current.result.stressConfigured && <p>Stress unavailable: no explicit return or inflation path configured.</p>}
        {(["baseline", "stress"] as const).filter(path => !current.result!.job && (path === "baseline" || current.result!.stressConfigured)).map(path => {
          const points = current.result!.points.filter(p => p.path === path);
          return <article key={path}>
            <h3>{path === "baseline" ? "Baseline audit" : "Configured stress audit"}</h3>
            <p>{path === "baseline" ? "Constant fallback returns and inflation." : "Explicit dated paths; configured stress is not necessarily adverse."} Gaps mean unavailable or no passing sampled income; see the table.</p>
            <div className="income-table"><table><caption>{path} tested income boundaries, annual today’s dollars</caption><thead><tr><th>Transition</th><th>Required gross / estimated net cash at transition</th><th>Living-cost gross / estimated net cash at transition</th><th>Terminal assets today</th></tr></thead><tbody>{points.map(p => <tr key={p.date}><th>{p.date}, age {p.age.toFixed(2)}<p>{Math.round((request.retirementAge - p.age) * 12)} working months remaining</p>{!regularPoint(p.age) && <p>Short-period / intermediate audit only. Salary figures are annualized rates, not a full year’s earnings or retirement income.{p.required.annualGrossToday !== null && <> Gross rate equivalent: {amount(p.required.annualGrossToday / 12)} per month before indexing. Actual partial-year take-home is not reported here.</>}</p>}</th><td>{amount(p.required.annualGrossToday)} / {amount(p.required.annualNetCashToday)}{evidence(p.required)}</td><td>{amount(p.livingCosts.annualGrossToday)} / {amount(p.livingCosts.annualNetCashToday)}{evidence(p.livingCosts)}</td><td>{amount(p.terminalFinancialAssetsToday)}{p.provisionalTax && <p>Provisional tax assumptions</p>}</td></tr>)}</tbody></table></div>
          </article>;
        })}
        <section><h3>Income curve active funding assumptions</h3>
        <p>Effective {current.result.effectiveDate}; horizon age {inputs.endAge}; terminal financial asset floor {amount(inputs.retirementRequirement.minimumEndingFinancialAssetsToday)} today ({inputs.retirementRequirement.activeValueSource}). Tax mode: {inputs.tax.mode}. Home equity cannot fund withdrawals.</p>
        <p>The required-income curve checks spending, taxes, debt, reserves, required savings and the terminal floor through the shared monthly engine. The living-cost comparator funds every career month’s essential/discretionary costs, debt, events and incremental tax from current income, after payroll/employee withholding and other income offsets. It excludes additional saving, reserve building and retirement funding; it uses the same actual candidate flows, not a second budget calculator.</p>
        <p>Positive results are passing tested boundaries with an adjacent lower failure, conditional on monotone feasibility. Full-range sampling detects observed reversals but cannot exclude unsampled feasible islands. No global minimum or probability of success is claimed. Zero is the non-negative lower bound.</p>
          <p>Baseline flows remain unchanged before transition. Optional personal savings capped by cash or contribution room do not alone fail funding. Historical reserve buildup may recover before transition; the reserve must be funded at transition and through the remaining working life. From full retirement, cash reserves may fund ordinary withdrawals; required outflows and the terminal floor still apply. Required outflows and employment savings remain protected.</p>
          <p>Active resolved baseline plus temporary report overrides. Monthly essential {amount(inputs.monthlyEssentialSpendingToday)}, discretionary {amount(inputs.monthlyDiscretionarySpendingToday)} before phase multipliers. Protected reserve {amount(inputs.surplusAllocation.targetCashReserveToday)} today, indexing {inputs.surplusAllocation.reserveIndexingRate * 100}%. Inflation fallback {inputs.annualInflation * 100}%.</p>
          <ul>{inputs.spendingPhases.map(p => <li key={p.id}>Ages {p.startAge}–{p.endAge}: essential ×{p.essentialMultiplier}, discretionary ×{p.discretionaryMultiplier}; {p.source}.</li>)}</ul>
          <p>CPP {amount(inputs.person.cpp.monthlyAmountAt65Today)}/month at 65 before selected multiplier, claim age {inputs.person.cpp.startAge}. CPP entitlement is not recalculated from salary; retroactive benefit changes are unavailable. OAS {amount(inputs.person.oas.fullMonthlyAmountAt65Today)}/month before configured eligibility, claim age {inputs.person.oas.startAge}; pension {amount(inputs.person.annualPensionToday)}/year from {inputs.person.pensionStartAge}. Existing benefit indexing, room, liabilities, events and drawdown policies remain active; see Planner Config and report explanations for their schedules.</p>
          {inputs.returnScenario?.inflationPath && <PathRates path={inputs.returnScenario.inflationPath} />}
          <ul>{inputs.accounts.map(a => <li key={a.id}>{a.label}: {a.type}, opening {amount(a.openingBalance)}, fallback return {a.annualReturn * 100}%, withdrawal priority {a.withdrawalPriority}.{a.returnPath && <PathRates path={a.returnPath} />}</li>)}</ul>
        </section>
        <section><h3>Payroll and export limitations</h3><p>Estimated net is deposited cash after dated approximate payroll and employee withholding, before the engine’s incremental taxes on other income. The payroll model’s partial-year, benefit and tax-credit limitations apply. These temporary curves and job descriptions are excluded from JSON/CSV exports.</p></section>
      </div></details>}
    </>
  </section>;
}
