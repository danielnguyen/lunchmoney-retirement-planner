"use client";

import { AnalysisSettings } from "./right-side-drawer";
import { InfoTooltip } from "./explanations";
import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ComparisonScenarioConfig } from "@/src/config/types";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { EmploymentIncomeRequest, EmploymentIncomeResult, IncomeBoundary } from "@/src/domain/projection/employment-income";
import { careerPreset } from "@/src/domain/scenario/career";
import { CareerTransitionEditor } from "./career-transition";
import { PathRates } from "./spending-capacity";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const amount = (n: number | null) => n === null ? "Unavailable" : money.format(n);
export function useEmploymentIncome({ inputs }: { inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[] }) {
  const initial = (): EmploymentIncomeRequest => ({ retirementAge: inputs.person.retirementAge, stepMonths: 12,
    maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100, career: null });
  const [settings, setRequest] = useState<EmploymentIncomeRequest | null>(null);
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
  const key = JSON.stringify({ inputs, employmentIncome: request });
  useEffect(() => {
    if (!submission) return;
    const controller = new AbortController();
    const submittedKey = submission.key;
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" }, body: submittedKey, signal: controller.signal })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.message ?? "Income curve unavailable.");
        if (!controller.signal.aborted) setResponse({ key: submittedKey, result: body });
      }).catch((error: unknown) => { if (!controller.signal.aborted) setResponse({ key: submittedKey, error: error instanceof Error ? error.message : "Income curve unavailable." }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  const current = response?.key === key ? response : null;
  const [selectedDate, setSelectedDate] = useState("");
  return { stale: !!response && response.key !== key, request, explicit, setExplicit, setRequest, assumptionSource, setAssumptionSource, busy, setBusy, setSubmission, key, current, selectedDate, setSelectedDate };
}
export function EmploymentIncome(props: { inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[] }) {
  return <EmploymentIncomeView {...props} state={useEmploymentIncome(props)} />;
}
export function EmploymentIncomeView({ inputs, definitions, state }: { inputs: ProjectionInputsWithReturnPaths; definitions: ComparisonScenarioConfig[]; state: ReturnType<typeof useEmploymentIncome> }) {
  const { stale, request, setExplicit, setRequest, assumptionSource, setAssumptionSource, busy, setBusy, setSubmission, key, current, selectedDate, setSelectedDate } = state;
  const field = (label: string, name: "retirementAge" | "maxAnnualGrossToday") => <label>{label}<input type="number" step="any" value={request[name]} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setRequest({ ...request, [name]: e.target.valueAsNumber }); }} /></label>;
  const regularPoint = (age: number) => Math.abs((age - inputs.person.currentAge) - Math.round(age - inputs.person.currentAge)) < 1e-7 && Math.round((request.retirementAge - age) * 12) >= 12;
  const regularPoints = current?.result?.points.filter(p => regularPoint(p.age)) ?? [];
  const auditPoints = current?.result?.points.filter(p => !regularPoint(p.age)) ?? [];
  const selectedPoint = regularPoints.find(p => p.path === "baseline" && p.date === selectedDate)
    ?? regularPoints.find(p => p.path === "baseline" && p.required.status === "available")
    ?? regularPoints.find(p => p.path === "baseline");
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
    <div className="explainable-title-row"><h2 id="income-heading" tabIndex={-1}>Career independence</h2><InfoTooltip title="Career independence" content="The gross salary tested to fund your selected retirement lifestyle while working until the retirement target. Estimated take-home is after illustrative payroll deductions; returns, taxes and future job terms remain uncertain." /></div>
    <p>How much would I need to earn if I changed jobs before retiring?</p>
    <div className="analysis-summary" aria-live="polite" aria-label="Career independence summary">
      <p>Current age {inputs.person.currentAge}. Full retirement target: age {request.retirementAge}.</p>
      {!current?.result && <p>{busy ? "Calculating…" : "Calculate to see the income needed before full retirement."}</p>}
      {current?.result && <>
        <label>Tested transition age<select disabled={!selectedPoint} value={selectedPoint?.date ?? ""} onChange={e => setSelectedDate(e.target.value)}>
          {regularPoints.filter(p => p.path === "baseline").map(p => <option key={p.date} value={p.date}>{p.age.toFixed(2)} ({p.date})</option>)}
        </select></label>
        <p>Primary choices are yearly transitions with at least 12 working months left. Shorter and intermediate intervals remain in Calculation details, not career recommendations. No employment salary applies at retirement.</p>
        {!!auditPoints.length && <p>Additional interval audit: {auditPoints.filter(p => p.required.status === "available").length} tested passing, {auditPoints.filter(p => p.required.status === "not_found").length} with no passing salary, {auditPoints.filter(p => p.required.status === "unavailable").length} unavailable. See Calculation details for their dates and causes.</p>}
        <div className="comparison-cards">{(["baseline", "stress"] as const).filter(path => path === "baseline" || current.result!.stressConfigured).map(path => {
          const date = selectedPoint?.date;
          const point = current.result!.points.find(p => p.path === path && p.date === date);
          return <article key={path}><h3>{path === "baseline" ? "Baseline" : "Configured stress"}</h3>
            {point ? <><p>Change jobs at age {point.age.toFixed(2)}; retire fully at {current.result!.request.retirementAge}.</p>
              <div className="income-answers">{[{ label: "Salary needed to retire at target age", boundary: point.required }, { label: "Salary to cover living costs", boundary: point.livingCosts }].map(({ label, boundary }) => <div key={label}>
                <div className="explainable-title-row"><h4>{label}</h4><InfoTooltip title={label} content={boundary === point.required ? "Funds the retirement lifestyle and terminal balance in your plan. Inherited personal saving targets remain subject to cash affordability and contribution room, using your configured allocation." : "Covers working-life spending, debt and incremental tax. This comparison excludes additional saving, reserve building and retirement funding, so it does not establish that retirement is affordable."} /></div>{boundary.status === "available" ? <p><strong>{amount(boundary.annualGrossToday)} gross / year</strong><br />{amount(boundary.annualNetCashToday)} estimated take-home / year</p> : <p>{boundary.status === "not_found" ? "No passing income found within the search cap." : /budget|not completed/i.test(boundary.reason) ? "Calculation incomplete." : "Result unavailable."} {boundary.reason}</p>}
                {boundary.status === "not_found" && boundary.tested.at(-1)?.failure && <p>{boundary.tested.at(-1)!.failure!.date}: {boundary.tested.at(-1)!.failure!.message} {boundary.tested.at(-1)!.failure!.action}</p>}
              </div>)}</div>
            </> : <p>{selectedPoint ? "No result returned for this transition age." : "No full working-year transition is available. Review the short-period audit below; a last-minute annualized salary is not a viable career recommendation."}</p>}
          </article>;
        })}</div>
        <p>Annual amounts in today’s Canadian dollars. Living costs exclude saving, reserve building and retirement funding.</p>
      </>}
      <p>Each point is a separate hypothetical job change, not a recommended income trajectory. Your configured employment and savings stay unchanged up to that transition.</p>
      <p>If that baseline leaves retirement underfunded, waiting can leave fewer earning years to close the gap and require a higher later salary. More saving early can change these results.</p>
      <p>To compare front-loaded plans, edit the early employment-income and contribution phases in Planner Config, then recalculate. Check that extra saving is funded by take-home income and reaches investments under your allocation and contribution-room rules.</p>
    </div>
    <>
      <div className="career-editor">{field("Full retirement age", "retirementAge")}</div>
      <p>{assumptionSource === "Illustrative Ontario payroll estimate; no employer match" ? "Uses an illustrative Ontario payroll estimate with no employer match, not actual job benefits." : "Uses your selected job terms and temporary edits; review them in Advanced settings."}</p>
      <button className="button" type="button" disabled={busy} onClick={() => { setBusy(true); setSubmission({ key }); }}>Calculate income curve</button>
      <AnalysisSettings title="Career independence">
      <div className="career-editor">
        <label>Income curve employment template<select value="" onChange={e => { const selected = definitions.find(s => s.id === e.target.value); if (selected?.careerTransition) { setExplicit(true); setAssumptionSource(`Configured scenarioComparison: ${selected.label}; temporary selection`); setRequest({ ...request, career: structuredClone(selected.careerTransition) }); } }}><option value="">Select configured job terms</option>{definitions.filter(s => s.careerTransition?.phases.every(p => p.kind !== "coast" && p.kind === s.careerTransition!.phases[0].kind)).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      </div>
      <button type="button" disabled={!inputs.person.employmentIncomePhases.length} onClick={() => {
        setExplicit(false); setAssumptionSource("Illustrative Ontario payroll estimate; no employer match");
        setRequest({ ...request, career: null });
      }}>Use illustrative Ontario terms (no match)</button>
      <button type="button" onClick={() => { setRequest(null); setExplicit(false); setAssumptionSource("Illustrative Ontario payroll estimate; no employer match"); }}>Reset income assumptions</button>
      <section><h3>Income curve search limits</h3><div className="career-editor">
        {field("Maximum annual gross income today", "maxAnnualGrossToday")}
        <label>Income curve transition spacing<select value={request.stepMonths} onChange={e => setRequest({ ...request, stepMonths: Number(e.target.value) })}><option value={12}>12 months</option><option value={3}>3 months</option><option value={1}>1 month</option></select></label>
        <label>Annual gross income resolution<select value={request.resolutionAnnualGrossToday} onChange={e => setRequest({ ...request, resolutionAnnualGrossToday: Number(e.target.value) })}>{[1, 10, 100, 1000].map(n => <option key={n} value={n}>{n} today</option>)}</select></label>
      </div><p>Search cap and resolution are computational limits, not salary forecasts. Up to 61 dates, 2 million simulated months and 30 seconds per request; uncomputed points are unavailable.</p></section>
      <section><h3>Income sources and interpretation</h3><p>Source: {assumptionSource}. Effective baseline date: {inputs.startDate}. Edits below are temporary overrides. The solver replaces salary and the outer interval dates. Internal phase ages stay fixed; edge terms extend when retirement moves. Illustrations preserve configured working spending and surplus routing, and optional personal saving. Workplace saving and employer match require explicit terms. All amounts on this curve remain annual today’s dollars, regardless of the main report’s dollar mode. Income inflates to transition, then follows the selected local growth.</p></section>
      {request.career && <section><h3>Income curve job terms and payroll sources</h3>
        <p>The salary field is replaced by the search. All other terms remain fixed. Only the dated Ontario gross estimate defines a supported salary relation; independent net overrides and employer match return unavailable. Accumulation prohibits working-life withdrawals; Barista permits spending withdrawals during the selected interval.</p>
        <CareerTransitionEditor milestoneTemplate value={request.career} inputs={inputs} onChange={career => { setExplicit(true); setAssumptionSource("Your edited job terms"); setRequest({ ...request, career }); }} />
      </section>}

      </AnalysisSettings>
      {!current && (busy || stale) && <p role="status">{busy ? "Calculating…" : "Assumptions changed. Calculate to update the curve."}</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.result && <div className="report-column">{(["baseline", "stress"] as const).filter(path => path === "baseline" || current.result!.stressConfigured).map(path => <article className="report-card" key={path}>
        <h3>{path === "baseline" ? "Baseline income curve" : "Configured stress income curve"}</h3>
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
        {!current.result.stressConfigured && <p>Stress unavailable: no explicit return or inflation path configured.</p>}
        {(["baseline", "stress"] as const).filter(path => path === "baseline" || current.result!.stressConfigured).map(path => {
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
