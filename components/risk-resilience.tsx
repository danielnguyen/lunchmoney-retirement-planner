"use client";

import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { AnalysisSettings } from "./right-side-drawer";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { RiskEvent, RiskOutcome, RiskRequest, RiskResult } from "@/src/domain/projection/risk-resilience";

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const money = (n: number | null) => n === null ? "Unavailable" : cad.format(n);
const mitigationValue = (m: RiskResult["mitigations"][number]) => m.label.startsWith("Discretionary") ? `${m.value * 100}%` : m.label.startsWith("Years") ? `${m.value} years` : money(m.value);
export function useRiskResilience(inputs: ProjectionInputsWithReturnPaths) {
  const employment = inputs.person.employmentIncomePhases[0];
  const initial: RiskRequest = { startMonth: inputs.startDate.slice(0, 7), shock: .2, unemploymentMonths: 6, recoveryMonths: 12, spendingReduction: 0,
    postEmployment: { mode: "net_override", annualNetCashToday: employment?.annualNetCashToday ?? 0, annualTaxableEmploymentIncomeToday: employment?.annualTaxableEmploymentIncomeToday ?? 0, annualEligibleEarnedIncomeToday: employment?.rrspRoomGeneration?.annualEligibleEarnedIncomeToday ?? 0 }, durations: [0, 6, 12], shocks: [0, .2, .4] };
  const [edited, setEdited] = useState<RiskRequest | null>(null);
  const request = edited ?? initial;
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  const [response, setResponse] = useState<{ key: string; result?: RiskResult; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify({ inputs, riskResilience: request });
  useEffect(() => {
    if (!submission) return;
    const controller = new AbortController();
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" }, body: submission.key, signal: controller.signal }).then(async res => {
      if (!res.ok) throw new Error("Check the risk assumptions and try again. No result is available.");
      const result: RiskResult = await res.json();
      if (!controller.signal.aborted) setResponse({ key: submission.key, result });
    }).catch(() => { if (!controller.signal.aborted) setResponse({ key: submission.key, error: "Risk calculation failed. Check dates, ranges and employment terms, then calculate again." }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  return { inputs, request, setEdited, busy, key, stale: !!response && response.key !== key,
    response: response?.key === key ? response : null,
    calculate: () => { if (!busy) { setBusy(true); setSubmission({ key }); } } };
}
function Evidence({ title, event }: { title: string; event: RiskEvent | null }) {
  return <p><strong>{title}:</strong> {event ? `${event.date}: ${money(event.amountToday)}. ${event.consequence}` : "None observed in the calculated months."}</p>;
}
function Outcome({ outcome }: { outcome: RiskOutcome }) {
  if (outcome.status === "unavailable") return <p>Unavailable: {outcome.reason}</p>;
  return <>
    <h3>{outcome.reason}</h3>
    <Evidence title="First reserve breach" event={outcome.reserveBreach} />
    {outcome.reserveBreach && <p>First recovery to the reserve target: {outcome.reserveRecovered ?? "not observed"}. Later breaches remain visible in the ledger.</p>}
    <Evidence title="First pre-retirement investment draw" event={outcome.forcedDraw} />
    {outcome.forcedDraw && <p>Account classes: TFSA {money(outcome.forcedDraw.accounts.tfsa ?? 0)}; RRSP/RRIF {money(outcome.forcedDraw.accounts.rrspRrif ?? 0)}; non-registered {money(outcome.forcedDraw.accounts.nonRegistered ?? 0)}.</p>}
    <Evidence title="First required funding failure" event={outcome.fundingFailure} />
    {outcome.policyFailure && <Evidence title="First unmet plan condition" event={outcome.policyFailure} />}
    <p>Reserve runway from shock start: {outcome.reserveRunwayMonths === null ? "no breach observed in calculated months" : `${outcome.reserveRunwayMonths} months`}. This measures the configured cushion, not time until insolvency.</p>
    <p>Ending assets above the required floor: {money(outcome.terminalMarginToday)}. Retirement asset funding margin: {money(outcome.retirementFundingMarginToday)}.</p>
    {outcome.provisionalTax && <p>Tax coverage is provisional in this plan; the result is conditional on its configured tax model.</p>}
  </>;
}
export function RiskResilienceView({ state }: { state: ReturnType<typeof useRiskResilience> }) {
  const { inputs, request: r, setEdited, busy, response, stale, calculate } = state;
  const result = response?.result;
  const [durationText, setDurationText] = useState(r.durations.join(","));
  const [shockText, setShockText] = useState(r.shocks.map(n => n * 100).join(","));
  const [selection, setSelection] = useState<{ key: string; index: number; kind: "matrix" | "mitigation" } | null>(null);
  const chosen = result && selection?.key === state.key ? (selection.kind === "matrix" ? result.matrix[selection.index]?.outcome : result.mitigations[selection.index]?.outcome) : result?.combined;
  const update = <K extends keyof RiskRequest>(key: K, value: RiskRequest[K]) => setEdited({ ...r, [key]: value });
  const numeric = (key: "shock" | "unemploymentMonths" | "recoveryMonths" | "spendingReduction", label: string, max: number, scale = 1) => <label>{label}<input type="number" min={0} max={max} step={1} value={Number.isFinite(r[key]) ? r[key] * scale : ""} onChange={e => update(key, e.target.value === "" ? NaN : Number(e.target.value) / scale)} /></label>;
  return <section className="report-card analysis-panel" aria-labelledby="risk-heading">
    <h2 id="risk-heading" tabIndex={-1}>Risk &amp; Resilience</h2>
    <p>Can this plan pay its bills and preserve retirement if work and investments are hit together?</p>
    <div className="analysis-summary" aria-live="polite">
      <p>Active plan dated {inputs.startDate}; retirement at age {inputs.person.retirementAge}, tested through age {inputs.endAge}. All amounts are present-day CAD. Temporary plan overrides apply.</p>
      {result && <p>Showing: {selection?.key === state.key ? selection.kind === "matrix" ? `${result.matrix[selection.index].months} months unemployment and ${result.matrix[selection.index].shock * 100}% investment loss` : `${result.mitigations[selection.index].label}: ${mitigationValue(result.mitigations[selection.index])}` : "selected combined scenario"}.</p>}
      {chosen ? <Outcome outcome={chosen} /> : <p>{busy ? "Calculating combined financial shocks…" : "Calculate to see what fails first and which change helps. No personal outcome has been calculated yet."}</p>}
      {stale && <p role="status">Assumptions changed. Calculate again; previous outcomes are hidden.</p>}
      {response?.error && <p role="alert">{response.error}</p>}
    </div>
    <button className="button" type="button" disabled={busy} onClick={calculate}>Calculate</button>
    <AnalysisSettings title="Risk & Resilience">
      <p>Editable scenario suggestions: 20% account shock, six months without employment and twelve recovery months. Reemployment amounts start from the first active income phase; confirm the terms. These are assumptions, not forecasts.</p>
      <label>Shock and unemployment start<input type="month" value={r.startMonth} onChange={e => update("startMonth", e.target.value)} /></label>
      {numeric("shock", "Investment-account shock (%)", 90, 100)}
      {numeric("unemploymentMonths", "Unemployment duration (months)", 60)}
      {numeric("recoveryMonths", "Hypothetical recovery duration (months)", 120)}
      <p>Zero recovery months means no catch-up: normal configured returns resume after the shock. Otherwise the hypothetical price path catches up to the unshocked compounded path at the end of the recovery window, before cash flows. Portfolio balances need not recover. Future gains are not guaranteed.</p>
      <label>Reemployment terms<select value={r.postEmployment.mode} onChange={e => update("postEmployment", e.target.value === "gross_estimate" ? { mode: "gross_estimate", annualGrossToday: 0 } : { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 })}><option value="net_override">Explicit net, taxable and eligible income</option><option value="gross_estimate">Ontario gross-pay estimate</option></select></label>
      {r.postEmployment.mode === "gross_estimate" ? <label>Annual gross pay (today CAD)<input type="number" min={0} max={2000000} value={r.postEmployment.annualGrossToday} onChange={e => update("postEmployment", { mode: "gross_estimate", annualGrossToday: Number(e.target.value) })} /></label> : ([ ["annualNetCashToday", "Annual deposited pay"], ["annualTaxableEmploymentIncomeToday", "Annual taxable employment income"], ["annualEligibleEarnedIncomeToday", "Annual RRSP-eligible earned income"] ] as const).map(([key, label]) => <label key={key}>{label} (today CAD)<input type="number" min={0} max={2000000} value={r.postEmployment.mode === "net_override" ? r.postEmployment[key] : 0} onChange={e => { if (r.postEmployment.mode === "net_override") update("postEmployment", { ...r.postEmployment, [key]: Number(e.target.value) }); }} /></label>)}
      <p>Reemployment lasts until the selected retirement age, indexed with baseline inflation. No workplace withholding, employer match, pension adjustment or other room reduction is assumed. Personal saving resumes as configured. Zero unemployment leaves all employment and contribution terms unchanged.</p>
      {numeric("spendingReduction", "Discretionary spending reduction from shock onward (%)", 100, 100)}
      <label>Matrix unemployment months (1–5 comma-separated integers)<input value={durationText} onChange={e => { setDurationText(e.target.value); update("durations", e.target.value.split(",").map(n => n.trim() ? Number(n) : NaN)); }} /></label>
      <label>Matrix investment shocks (1–5 comma-separated percentages)<input value={shockText} onChange={e => { setShockText(e.target.value); update("shocks", e.target.value.split(",").map(n => n.trim() ? Number(n) / 100 : NaN)); }} /></label>
    </AnalysisSettings>
    {result && <>
      <h3>Risk register</h3>
      <div className="comparison-cards">
        <article><h4>Market loss</h4><p>{r.shock * 100}% shock in {r.startMonth}. Cash and real estate are excluded. This stresses total investment-account returns; security-level exposure is unavailable.</p><p>Control: cash can absorb expenses while investments are lower. Residual consequence: {result.market.reason}</p></article>
        <article><h4>Employment interruption</h4><p>{r.unemploymentMonths} months without salary or scheduled contributions starting {r.startMonth}; the interval ends {result.unemploymentEnd}. Reemployment applies only if working time remains before retirement. No EI or new benefits are invented; configured CPP is unchanged, not recalculated from reduced earnings.</p><p>Control: existing cash, benefits and withdrawal order. Residual consequence: {result.employment.reason}</p></article>
        <article><h4>Combined risk exposure</h4><p>Withdrawals during a market loss can leave fewer assets participating in recovery. Residual consequence: {result.combined.reason}</p><p>Practical controls below test spending, external cash and explicit work assumptions individually.</p></article>
      </div>
      <h3>Same plan, different shocks</h3>
      <div className="risk-table"><table><caption>Comparisons use identical non-overridden assumptions; the no-risk case retains configured return paths and the selected spending adjustment.</caption><thead><tr><th>Scenario</th><th>Outcome</th><th>Ending margin</th><th>Difference from no added risk</th></tr></thead><tbody>{([ ["No added risk", result.baseline], ["Market only", result.market], ["Employment only", result.employment], ["Combined", result.combined] ] as const).map(([label,o]) => <tr key={label}><th>{label}</th><td>{o.reason}</td><td>{money(o.terminalMarginToday)}</td><td>{money(o.terminalMarginToday !== null && result.baseline.terminalMarginToday !== null ? o.terminalMarginToday - result.baseline.terminalMarginToday : null)}</td></tr>)}</tbody></table></div>
      <h3>Combined risk matrix</h3><p>Choose a cell to see its dated consequences above and its ledger below. All other selected assumptions, including recovery and spending, stay fixed.</p>
      <div className="risk-table risk-matrix"><table><caption>Unemployment months × investment-account decline</caption><thead><tr><th scope="col">Months without employment</th>{r.shocks.map(s => <th scope="col" key={s}>{s * 100}% loss</th>)}</tr></thead><tbody>{r.durations.map(m => <tr key={m}><th scope="row">{m} months</th>{r.shocks.map(s => { const index = result.matrix.findIndex(c => c.months === m && c.shock === s); const o = result.matrix[index].outcome; return <td key={s}><button type="button" aria-label={`${m} months unemployment, ${s * 100}% investment loss: ${o.reason}`} aria-pressed={selection?.key === state.key && selection.kind === "matrix" && selection.index === index} onClick={() => { setSelection({ key: state.key, index, kind: "matrix" }); document.getElementById("risk-heading")?.focus(); }}>{o.status === "unavailable" ? "Unavailable" : o.fundingFailure ? "Unpaid expenses" : !o.goalMet ? "Retirement goal missed" : o.forcedDraw ? "Investment draw" : o.reserveBreach ? "Reserve below target" : "Goal maintained"}</button></td>; })}</tr>)}</tbody></table></div>
      <button className="button secondary" type="button" onClick={() => { setSelection(null); document.getElementById("risk-heading")?.focus(); }}>Show selected combined scenario</button>
      <h3>Tested breaking points</h3>
      {result.boundaries.map(b => <article key={b.label}><h4>{b.label}</h4><p>Tested range: {b.samples.length ? `${Math.min(...b.samples.map(s => s.value))}–${Math.max(...b.samples.map(s => s.value))}; resolution is the listed candidate spacing` : "unavailable for the selected terms"}.</p><p>{b.samples.map(s => `${s.value}: ${s.passes === null ? "unavailable" : s.passes ? "passes" : "fails"}`).join("; ")}</p><p>{b.explanation}</p></article>)}
      <h3>Which mitigation changes the result?</h3><p>Each comparison changes only the named control relative to the selected combined scenario. Cash additions are hypothetical outside money, never a transfer counted twice. Listed candidates are tested ranges, not global minimum requirements. Salary candidates require gross-pay mode; explicit net mode has no inferred gross salary threshold.</p>
      {result.combined.status === "calculated" && <p>{result.combined.goalMet ? "The selected scenario already funds the retirement goal; controls below compare the remaining cushion." : result.mitigations.some(m => m.outcome.goalMet) ? "At least one tested mitigation funds the retirement goal. Select it below to inspect when and how it helps." : "No tested mitigation has established a funded retirement goal. Unavailable candidates are not evidence of failure."}</p>}
      <div className="risk-table"><table><thead><tr><th>Control and tested value</th><th>Actual result</th><th>Ending margin</th><th>Change from combined</th></tr></thead><tbody>{result.mitigations.map((m,i) => <tr key={i}><th><button type="button" aria-pressed={selection?.key === state.key && selection.kind === "mitigation" && selection.index === i} onClick={() => { setSelection({ key: state.key, index: i, kind: "mitigation" }); document.getElementById("risk-heading")?.focus(); }}>{m.label}: {mitigationValue(m)}</button></th><td>{m.outcome.reason}</td><td>{money(m.outcome.terminalMarginToday)}</td><td>{money(m.outcome.terminalMarginToday !== null && result.combined.terminalMarginToday !== null ? m.outcome.terminalMarginToday - result.combined.terminalMarginToday : null)}</td></tr>)}</tbody></table></div>
      {chosen?.status === "calculated" && <>
        <h3>Cash and investments through the shock</h3>
        <div role="img" aria-label="Monthly cash and investment balances in present-day CAD"><ResponsiveContainer width="100%" height={300}><LineChart data={chosen.rows}><CartesianGrid stroke="var(--chart-grid)" /><XAxis dataKey="date" minTickGap={60} /><YAxis width={90} tickFormatter={n => cad.format(Number(n))} /><Tooltip formatter={n => cad.format(Number(n))} /><Legend /><Line isAnimationActive={false} dot={false} dataKey="cashToday" name="Cash" stroke="var(--chart-blue)" /><Line isAnimationActive={false} dot={false} dataKey="investmentsToday" name="Investments" stroke="var(--accent)" /></LineChart></ResponsiveContainer></div>
      </>}
      <details><summary>Calculation details and monthly evidence</summary>
        <p>Recovery formula: shock-month factor = baseline factor × (1 − shock). Each of the next N months uses baseline factor × (1 − shock)^(−1/N). After N months, configured returns resume. Recovery ends {result.recoveryEnd ?? "no catch-up path selected"}. Existing investment paths outside the window and all inflation/cash paths are retained; overlapping investment paths are rejected.</p>
        <p>The goal is funding required expenses through the horizon and preserving the configured terminal asset floor at the selected retirement age. A separate personal asset aspiration is not a computed funding requirement. Scheduled saving is suspended during unemployment. Existing taxes, contribution room and withdrawal policy remain authoritative. Gross estimates use the existing 2026 Ontario model for ages 18–64; CPP entitlement, future tax changes and employer benefits are not forecast.</p>
        <p>{chosen?.retirementMarginReason} Matrix and mitigation cells use forward funding checks; inverse retirement asset margins are calculated only for the selected combined scenario. {result.simulations} simulations; at most 25 matrix cells, 30 seconds and two million projected months.</p>
        {chosen && <div className="risk-table"><table><thead><tr><th>Month</th><th>Cash</th><th>Investments</th><th>Employment</th><th>Withdrawals</th><th>Reserve gap</th><th>Unfunded</th></tr></thead><tbody>{chosen.rows.map(row => <tr key={row.date}><th>{row.date}</th><td>{money(row.cashToday)}</td><td>{money(row.investmentsToday)}</td><td>{money(row.employmentToday)}</td><td>{money(row.withdrawalsToday)}</td><td>{money(row.reserveGapToday)}</td><td>{money(row.unfundedToday)}</td></tr>)}</tbody></table></div>}
      </details>
    </>}
  </section>;
}
