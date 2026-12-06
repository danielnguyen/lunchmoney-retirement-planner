"use client";

import { DownloadableTable } from "./downloadable-table";

import { useEffect, useState } from "react";
import { Bar, BarChart, ReferenceLine, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { AnalysisSettings } from "./right-side-drawer";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { RiskBoundary, RiskComparison, RiskEvent, RiskOutcome, RiskRequest, RiskResult } from "@/src/domain/projection/risk-resilience";

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const money = (n: number | null) => n === null ? "Unavailable" : cad.format(n);
const mitigationValue = (m: RiskResult["mitigations"][number]) => m.label.startsWith("Discretionary") ? `${m.value * 100}%` : m.label.startsWith("Years") ? `${m.value} years` : money(m.value);
export function useRiskResilience(inputs: ProjectionInputsWithReturnPaths) {
  const initial: RiskRequest = { startMonth: inputs.startDate.slice(0, 7), shock: .2, unemploymentMonths: 6, recoveryMonths: 12, spendingReduction: 0,
    postEmployment: { mode: "configured_path" }, durations: [0, 6, 12], shocks: [0, .2, .4] };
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
function Comparison({ effect }: { effect: RiskComparison }) {
  if (!effect.available) return <p>{effect.reason}</p>;
  const changes = [
    ["Unpaid expenses", effect.unfundedChangeToday],
    ["Investment withdrawals", effect.investmentDrawChangeToday],
    ["Deposited employment income", effect.incomeChangeToday],
    ["Ending-asset margin", effect.endingMarginChangeToday],
  ] as const;
  return <>
    {changes.filter(([,value])=>value !== null && Math.abs(value)>.005).map(([label,value])=><p key={label}>{label} {value! < 0 ? "decrease" : "increase"} by {money(Math.abs(value!))} versus the reference over the remaining horizon.</p>)}
    {changes.every(([,value])=>value !== null && Math.abs(value)<=.005) && <p>Income, investment withdrawals, unpaid expenses and the ending margin are unchanged from the reference.</p>}
    {effect.avoidsForcedDraw ? <p>This avoids the reference plan’s pre-retirement investment draw while funding expenses.</p> : effect.forcedDrawDelayMonths !== null && effect.forcedDrawDelayMonths !== 0 ? <p>The first pre-retirement investment draw moves by {effect.forcedDrawDelayMonths} months (positive means later).</p> : null}
  </>;
}
function Boundary({ boundary: b }: { boundary: RiskBoundary }) {
  const value = (n: number) => b.label.includes("fraction") ? `${Math.round(n*100)}% loss` : b.label.includes("months") ? `${n} months` : b.label.includes("years") ? `${n} years` : `${money(n)}${b.label.includes("salary") ? "/year" : ""}`;
  const known = b.samples.filter(s=>s.passes !== null);
  return <article><h4>{b.label}</h4>
    {b.brackets.length ? b.brackets.map((bracket,i)=><p key={i}>Tested boundary: {value(bracket.passing)} passes; {value(bracket.failing)} fails. {bracket.event ? `${bracket.event.date}: ${money(bracket.event.amountToday)}. ${bracket.event.consequence}` : bracket.reason}</p>) : <p>{!known.length ? "Boundary unavailable for these terms or within the calculation budget." : known.every(s=>s.passes) ? "All calculated candidates pass; no failure boundary was found in this range." : known.every(s=>!s.passes) ? "All calculated candidates fail; no passing boundary was found in this range." : "No supported boundary was established."}</p>}
    {b.nonmonotonic && <p>Results reverse the expected direction. Do not interpret any bracket as a single threshold.</p>}
    <details><summary>Boundary evidence and limits</summary><p>Tested range: {b.samples.length ? `${Math.min(...b.samples.map(s=>s.value))}–${Math.max(...b.samples.map(s=>s.value))}` : "unavailable"}; target refinement resolution: {b.resolution}. A wider bracket remains uncertain.</p>
    <p>{b.samples.map(s=>`${s.value}: ${s.passes === null ? "unavailable" : s.passes ? "passes" : "fails"}`).join("; ")}</p><p>{b.explanation}</p></details>
  </article>;
}
function Outcome({ outcome: o, result, showEmploymentEffect }: { outcome: RiskOutcome; result: RiskResult; showEmploymentEffect: boolean }) {
  if (o.status === "unavailable") return <p role="status">Unavailable: {o.reason}</p>;
  const reserve = o.openingReserve;
  return <>
    <h3>{o.reason}</h3>
    {o.fundingFailure && <p id="risk-funding-warning">{o.fundingFailure.date}: {money(o.fundingFailure.amountToday)} required expenses unpaid. Ending margins are withheld; later balances do not establish affordability.</p>}
    <div className="risk-overview">
      <article className="risk-reserve">
        <h4>{reserve?.shortfallPercent === null ? "No reserve target configured" : reserve ? `You’re ${reserve.shortfallPercent.toLocaleString("en-CA", { maximumFractionDigits: 1 })}% short of your reserve target.` : "Reserve target unavailable"}</h4>
        {reserve && <><div className="risk-numbers"><span>Available reserve cash <strong>{money(reserve.availableToday)}</strong></span><span>Target <strong>{money(reserve.targetToday)}</strong></span></div>
          {reserve.targetToday > 0 && <progress aria-label="Reserve target funded" max={reserve.targetToday} value={Math.min(reserve.availableToday, reserve.targetToday)} />}
          <p>Gap {money(reserve.gapToday)} · opening cash at {result.date.slice(0,7)}</p></>}
      </article>
      <article><h4>Time before forced investment draw or unpaid expenses</h4>
        <strong className="risk-stat">{o.monthsBeforeLiquidityEvent !== null ? `${o.monthsBeforeLiquidityEvent} full months` : o.shockObserved ? `${o.observedShockMonths} months observed` : "Unavailable"}</strong>
        <ol className="risk-timeline"><li><time>{result.request.startMonth}</time><span>Shock starts</span></li><li><time>{o.liquidityEvent?.date ?? o.rows.at(-1)?.date ?? "Unavailable"}</time><span>{o.liquidityEvent ? `${money(o.liquidityEvent.amountToday)} · ${o.liquidityEvent.consequence}` : o.shockObserved ? "No forced draw or unpaid expense after shock start." : "Projection did not reach the shock."}</span></li></ol>
        {o.fundingFailure && o.fundingFailure.date < result.request.startMonth && <p>Funding already fails before the shock.</p>}
        <small>A reserve target gap is not cash depletion.</small>
      </article>
    </div>
    <div className="risk-numbers risk-goal">
      <span>Retirement funding margin · age {result.retirementAge} ({result.retirementDate})<strong>{money(o.retirementFundingMarginToday)}</strong></span>
      <span>Projected end balance · age {result.endAge} ({result.endDate})<strong>{money(o.terminalBalanceToday)}</strong></span>
      <span>Required end floor<strong>{money(result.terminalFloorToday)}</strong>{(result.terminalFloorToday > 0 || o.terminalMarginToday === null) && <>End margin {money(o.terminalMarginToday)}</>}</span>
    </div>
    {showEmploymentEffect && result.request.postEmployment.mode !== "configured_path" && <p>Alternative employment changes total deposited income by {money(result.register.employment.incomeChangeToday)} over the plan. Compare the dated paths below.</p>}
    {o.policyFailure && <Evidence title="Unmet plan condition" event={o.policyFailure}/>}
    {o.provisionalTax && <small>Conditional on the plan’s provisional tax model.</small>}
  </>;
}
function MarginChart({ rows, label }: { rows: Array<{ name: string; value: number | null }>; label: string }) {
  return <figure className="risk-chart" aria-label={label}>
    <figcaption>{label}</figcaption>
    <ResponsiveContainer width="100%" height={Math.max(190, rows.length * 45)}><BarChart data={rows} layout="vertical" margin={{ left: 0, right: 20 }}>
      <CartesianGrid stroke="var(--chart-grid)" horizontal={false}/><XAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} type="number" tickFormatter={n => cad.format(Number(n))}/><YAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} type="category" dataKey="name" width={115}/><Tooltip formatter={n=>money(Number(n))}/><ReferenceLine x={0} stroke="var(--text)"/><Bar dataKey="value" name={label} fill="var(--chart-blue)" isAnimationActive={false}/>
    </BarChart></ResponsiveContainer>
    <div className="risk-chart-values">{rows.map(row=><span key={row.name}>{row.name}: <strong>{money(row.value)}</strong></span>)}</div>
  </figure>;
}
export function RiskResilienceView({ state }: { state: ReturnType<typeof useRiskResilience> }) {
  const { request: r, setEdited, busy, response, stale, calculate } = state;
  const result = response?.result;
  const [durationText, setDurationText] = useState(r.durations.join(","));
  const [shockText, setShockText] = useState(r.shocks.map(n => n * 100).join(","));
  const [selection, setSelection] = useState<{ key: string; index: number; kind: "matrix" | "mitigation" } | null>(null);
  const chosen = result && selection?.key === state.key ? (selection.kind === "matrix" ? result.matrix[selection.index]?.outcome : result.mitigations[selection.index]?.outcome) : result?.combined;
  const helpful = result?.mitigations.filter(m=>m.outcome.status === "calculated" && m.effect?.available && (
    (m.outcome.goalMet && !result.combined.goalMet) || m.effect.avoidsForcedDraw || (m.effect.forcedDrawDelayMonths ?? 0)>0 || (m.effect.unfundedChangeToday ?? 0)<-.005 || (m.effect.investmentDrawChangeToday ?? 0)<-.005 || (m.effect.endingMarginChangeToday ?? 0)>.005
  )) ?? [];
  const update = <K extends keyof RiskRequest>(key: K, value: RiskRequest[K]) => setEdited({ ...r, [key]: value });
  const numeric = (key: "shock" | "unemploymentMonths" | "recoveryMonths" | "spendingReduction", label: string, max: number, scale = 1) => <label>{label}<input type="number" min={0} max={max} step={1} value={Number.isFinite(r[key]) ? r[key] * scale : ""} onChange={e => update(key, e.target.value === "" ? NaN : Number(e.target.value) / scale)} /></label>;
  const selectedMatrix = result && selection?.key === state.key && selection.kind === "matrix" ? result.matrix[selection.index] : null;
  const selectedMitigation = result && selection?.key === state.key && selection.kind === "mitigation" ? result.mitigations[selection.index] : null;
  const displayed = selectedMitigation?.request ?? (selectedMatrix ? { ...r, shock: selectedMatrix.shock, unemploymentMonths: selectedMatrix.months } : r);
  const employmentLabel = displayed.unemploymentMonths === 0 ? "No employment interruption; configured career path" : displayed.postEmployment.mode === "configured_path" ? "Resume configured career path" : displayed.postEmployment.mode === "gross_estimate" ? `Alternative ${money(displayed.postEmployment.annualGrossToday)}/year gross` : `Alternative ${money(displayed.postEmployment.annualNetCashToday)}/year deposited pay`;
  return <section className="report-card analysis-panel" aria-labelledby="risk-heading">
    <h2 id="risk-heading" tabIndex={-1}>Risk &amp; Resilience</h2>
    <div className="analysis-summary" aria-live="polite">
      <p className="risk-assumptions">{displayed.shock * 100}% investment loss · {displayed.startMonth} · {displayed.unemploymentMonths} months unemployed · {displayed.shock > 0 && displayed.recoveryMonths ? `${displayed.recoveryMonths}-month hypothetical catch-up` : "No catch-up"}<br/>{employmentLabel}{displayed.spendingReduction > 0 ? ` · ${displayed.spendingReduction * 100}% discretionary spending cut` : ""}. Today-dollar CAD; temporary active plan.</p>
      {result && selection?.key === state.key && <p>Showing: {selection?.key === state.key ? selection.kind === "matrix" ? `${result.matrix[selection.index].months} months unemployment and ${result.matrix[selection.index].shock * 100}% investment loss` : `${result.mitigations[selection.index].label}: ${mitigationValue(result.mitigations[selection.index])}` : "selected combined scenario"}.</p>}
      {chosen ? <Outcome outcome={chosen} showEmploymentEffect={chosen === result?.combined} result={{ ...result!, request: displayed, ...(selectedMitigation?.retirementAge ? { retirementAge: selectedMitigation.retirementAge, retirementDate: selectedMitigation.retirementDate! } : {}) }} /> : <p>{busy ? "Calculating combined financial shocks…" : "Calculate to see what fails first and which change helps. No personal outcome has been calculated yet."}</p>}
      {stale && <p role="status">Assumptions changed. Calculate again; previous outcomes are hidden.</p>}
      {response?.error && <p role="alert">{response.error}</p>}
    </div>
    <div className="risk-actions"><button className="button" type="button" disabled={busy} onClick={calculate}>Calculate</button>
    <AnalysisSettings title="Risk & Resilience">
      <p>Default: resume the dated configured career path after the gap, including later salary and saving changes. Alternative reemployment terms are an explicit choice. Shocks and recovery are hypothetical.</p>
      <label>Shock and unemployment start<input type="month" value={r.startMonth} onChange={e => update("startMonth", e.target.value)} /></label>
      {numeric("shock", "Investment-account shock (%)", 90, 100)}
      {numeric("unemploymentMonths", "Unemployment duration (months)", 60)}
      {numeric("recoveryMonths", "Hypothetical recovery duration (months)", 120)}
      <p>Zero recovery months means no catch-up: normal configured returns resume after the shock. Otherwise the hypothetical price path catches up to the unshocked compounded path at the end of the recovery window, before cash flows. Portfolio balances need not recover. Future gains are not guaranteed.</p>
      <label>Reemployment terms<select value={r.postEmployment.mode} onChange={e => update("postEmployment", e.target.value === "configured_path" ? { mode: "configured_path" } : e.target.value === "gross_estimate" ? { mode: "gross_estimate", annualGrossToday: 0 } : { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 })}><option value="configured_path">Resume configured career path</option><option value="net_override">Explicit net, taxable and eligible income</option><option value="gross_estimate">Ontario gross-pay estimate</option></select></label>
      {r.postEmployment.mode === "gross_estimate" ? <label>Annual gross pay (today CAD)<input type="number" min={0} max={2000000} value={r.postEmployment.annualGrossToday} onChange={e => update("postEmployment", { mode: "gross_estimate", annualGrossToday: Number(e.target.value) })} /></label> : r.postEmployment.mode === "net_override" ? ([ ["annualNetCashToday", "Annual deposited pay"], ["annualTaxableEmploymentIncomeToday", "Annual taxable employment income"], ["annualEligibleEarnedIncomeToday", "Annual RRSP-eligible earned income"] ] as const).map(([key, label]) => <label key={key}>{label} (today CAD)<input type="number" min={0} max={2000000} value={r.postEmployment.mode === "net_override" ? r.postEmployment[key] : 0} onChange={e => { if (r.postEmployment.mode === "net_override") update("postEmployment", { ...r.postEmployment, [key]: Number(e.target.value) }); }} /></label>) : null}
      <p>{r.postEmployment.mode === "configured_path" ? "Original dated earnings, saving, withholding and room assumptions resume after the gap. Later retirement is unavailable without explicit future work terms." : "Alternative pay replaces later employment until retirement, indexed with inflation, without workplace withholding, match or room reductions. Personal saving resumes. Zero unemployment leaves employment unchanged."}</p>
      {numeric("spendingReduction", "Discretionary spending reduction from shock onward (%)", 100, 100)}
      <label>Matrix unemployment months (1–5 comma-separated integers)<input value={durationText} onChange={e => { setDurationText(e.target.value); update("durations", e.target.value.split(",").map(n => n.trim() ? Number(n) : NaN)); }} /></label>
      <label>Matrix investment shocks (1–5 comma-separated percentages)<input value={shockText} onChange={e => { setShockText(e.target.value); update("shocks", e.target.value.split(",").map(n => n.trim() ? Number(n) / 100 : NaN)); }} /></label>
    </AnalysisSettings></div>
    {result && <>
      <h3>Risk register</h3>
      <p>{r.shock * 100}% loss / {r.unemploymentMonths} months unemployed · end-of-plan margin at age {result.endAge} ({result.endDate}), today-dollar CAD.</p>
      <MarginChart label="End margin (today CAD)" rows={[["No added risk",result.baseline],["Market only",result.market],["Employment only",result.employment],["Combined",result.combined]].map(([name,o])=>({name: name as string, value:(o as RiskOutcome).terminalMarginToday}))}/>
      <p>{r.recoveryMonths ? `Hypothetical catch-up reaches the unshocked price path by ${result.recoveryEnd ?? "the selected recovery end"}, before deposits and withdrawals; balances can finish higher or lower.` : "No catch-up: normal returns resume after the loss."} {r.postEmployment.mode === "configured_path" ? "Employment resumes its dated path." : "Alternative salary replaces later career phases; compare the income paths below."}</p>
      {r.postEmployment.mode !== "configured_path" && <figure aria-label="Baseline versus alternative employment path">
        <figcaption>Deposited employment per month · today-dollar CAD</figcaption>
        <ResponsiveContainer width="100%" height={220}><LineChart data={result.baseline.rows.map((row,i)=>({date:row.date,baseline:row.employmentToday,scenario:result.employment.rows[i]?.employmentToday}))}><XAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} dataKey="date" minTickGap={60}/><YAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} width={85} tickFormatter={n=>money(Number(n))}/><Tooltip formatter={n=>money(Number(n))}/><Legend/><Line dataKey="baseline" name="Configured path" stroke="var(--chart-blue)" dot={false} isAnimationActive={false}/><Line dataKey="scenario" name="Alternative path" stroke="var(--accent)" dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer>

      </figure>}
      <details><summary>Risk register evidence</summary>
        {([ ["Market loss",result.market,result.register.market], ["Employment interruption",result.employment,result.register.employment], ["Combined exposure",result.combined,result.register.combined] ] as const).map(([label,o,effect])=><article key={label}><h4>{label}</h4><p>{o.reason}</p><Evidence title="Reserve consequence" event={o.shockReserveBreach}/><Evidence title="Investment draw" event={o.forcedDraw}/><Evidence title="Funding failure" event={o.fundingFailure}/><Comparison effect={effect}/></article>)}
        <p>Cash and property are excluded from market shocks. Security-level exposure is unavailable. No EI or new benefits; configured CPP is unchanged. All four cases retain the selected spending adjustment and configured paths. Unpaid expenses suppress ending margins. Comparisons overlap and are not additive causes.</p>
      </details>
      <h3>Combined risk matrix</h3><p>Choose a cell to see its dated consequences above and its ledger below. All other selected assumptions, including recovery and spending, stay fixed.</p>
      <div className="risk-table risk-matrix"><DownloadableTable filename="risk-matrix" name="Risk matrix"><caption>Unemployment months × investment-account decline</caption><thead><tr><th scope="col">Months without employment</th>{r.shocks.map(s => <th scope="col" key={s}>{s * 100}% loss</th>)}</tr></thead><tbody>{r.durations.map(m => <tr key={m}><th scope="row">{m} months</th>{r.shocks.map(s => { const index = result.matrix.findIndex(c => c.months === m && c.shock === s); const o = result.matrix[index].outcome; return <td key={s}><button className={o.status === "unavailable" ? "risk-unknown" : o.fundingFailure ? "risk-fail" : !o.goalMet ? "risk-missed" : o.forcedDraw || o.reserveBreach ? "risk-caution" : "risk-pass"} type="button" aria-label={`${m} months unemployment, ${s * 100}% investment loss: ${o.reason}`} aria-pressed={selection?.key === state.key && selection.kind === "matrix" && selection.index === index} onClick={() => { setSelection({ key: state.key, index, kind: "matrix" }); document.getElementById("risk-heading")?.focus(); }}>{o.status === "unavailable" ? "Unavailable" : o.fundingFailure ? "Unpaid expenses" : !o.goalMet ? "Retirement goal missed" : o.forcedDraw ? "Investment draw" : o.reserveBreach ? "Reserve below target" : "Goal maintained"}</button></td>; })}</tr>)}</tbody></DownloadableTable></div>
      <button className="button secondary" type="button" onClick={() => { setSelection(null); document.getElementById("risk-heading")?.focus(); }}>Show selected combined scenario</button>
      <h3 id="risk-boundaries">Tested breaking points</h3>
      <div className="risk-boundaries">{result.boundaries.filter(b=>b.brackets.length>0).map(b => <Boundary key={b.label} boundary={b} />)}</div>
      <details><summary>Other tested ranges and unavailable boundaries</summary>{result.boundaries.filter(b=>!b.brackets.length).map(b=><Boundary key={b.label} boundary={b}/>)}</details>
      <h3 id="risk-mitigations">Which mitigation changes the result?</h3>
      <p>Tested changes versus combined. External cash is new hypothetical money.</p>
      <div className="mitigation-conclusions">{helpful.length ? <MarginChart label={result.combined.fundingFailure ? "Reduction in unpaid expenses (today CAD)" : "Change in end margin (today CAD)"} rows={[...helpful].sort((a,b)=>result.combined.fundingFailure ? (a.effect?.unfundedChangeToday ?? 0)-(b.effect?.unfundedChangeToday ?? 0) : (b.effect?.endingMarginChangeToday ?? -Infinity)-(a.effect?.endingMarginChangeToday ?? -Infinity)).slice(0,4).map(m=>({name: `${m.label.startsWith("Discretionary") ? "Spending cut" : m.label.startsWith("Hypothetical") ? "Extra cash" : m.label.startsWith("Combined") ? "20% cut + cash" : m.label.startsWith("Years") ? "Delay" : "Gross pay"} ${mitigationValue(m)}`,value:result.combined.fundingFailure ? -(m.effect?.unfundedChangeToday ?? 0) : m.effect?.endingMarginChangeToday ?? null}))}/> : <p>No tested control establishes an improvement.</p>}</div>
      {result.combined.fundingFailure && <p>Margin comparisons are unavailable after unpaid expenses. {helpful.filter(m=>m.outcome.goalMet).length} tested controls restore the retirement goal; inspect their funded outcomes below.</p>}
      <details><summary>All mitigation results and selection</summary>
      <div className="risk-table"><DownloadableTable filename="risk-mitigations" name="Risk mitigations"><thead><tr><th>Control and tested value</th><th>Actual result</th><th>Ending margin</th><th>Change from combined</th></tr></thead><tbody>{result.mitigations.map((m,i) => <tr key={i}><th><button type="button" aria-pressed={selection?.key === state.key && selection.kind === "mitigation" && selection.index === i} onClick={() => { setSelection({ key: state.key, index: i, kind: "mitigation" }); document.getElementById("risk-heading")?.focus(); }}>{m.label}: {mitigationValue(m)}</button></th><td>{m.outcome.reason}{m.effect && <Comparison effect={m.effect}/>}</td><td>{money(m.outcome.terminalMarginToday)}</td><td>{money(m.outcome.terminalMarginToday !== null && result.combined.terminalMarginToday !== null ? m.outcome.terminalMarginToday - result.combined.terminalMarginToday : null)}</td></tr>)}</tbody></DownloadableTable></div>
      </details>
      <details><summary>Balance path, dates and reserve evidence</summary>
      {chosen?.status === "calculated" && <>
        <h3>Cash and investments through the shock</h3>{chosen.fundingFailure && <p>Balances after the first funding failure leave required expenses unpaid. They are conditional evidence, not a funded plan.</p>}
        <div role="img" aria-label="Monthly cash and investment balances in present-day CAD"><ResponsiveContainer width="100%" height={300}><LineChart data={chosen.rows}><CartesianGrid stroke="var(--chart-grid)" /><XAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} dataKey="date" minTickGap={60} /><YAxis tick={{ fill: "var(--chart-axis)", fontSize: 14 }} width={90} tickFormatter={n => cad.format(Number(n))} /><Tooltip formatter={n => cad.format(Number(n))} /><Legend /><Line isAnimationActive={false} dot={false} dataKey="cashToday" name="Cash" stroke="var(--chart-blue)" /><Line isAnimationActive={false} dot={false} dataKey="investmentsToday" name="Investments" stroke="var(--accent)" /></LineChart></ResponsiveContainer></div>
      </>}
      {chosen && <><Evidence title="First reserve breach" event={chosen.reserveBreach}/><p>First recovery to the reserve target: {chosen.reserveRecovered ?? "not observed"}. Reserve-target runway from shock: {chosen.reserveRunwayMonths === null ? "no breach observed or shock not reached" : `${chosen.reserveRunwayMonths} months`}; not survival time.</p><Evidence title="First pre-retirement investment draw" event={chosen.forcedDraw}/>{chosen.forcedDraw && <p>Account classes: TFSA {money(chosen.forcedDraw.accounts.tfsa ?? 0)}; RRSP/RRIF {money(chosen.forcedDraw.accounts.rrspRrif ?? 0)}; non-registered {money(chosen.forcedDraw.accounts.nonRegistered ?? 0)}.</p>}</>}
      </details>
      <details><summary>Calculation details and monthly evidence</summary>
        <p>Recovery formula: shock-month factor = baseline factor × (1 − shock). Each of the next N months uses baseline factor × (1 − shock)^(−1/N). After N months, configured returns resume. Recovery ends {result.recoveryEnd ?? "no catch-up path selected"}. Existing investment paths outside the window and all inflation/cash paths are retained; overlapping investment paths are rejected.</p>
        <p>The goal is funding required expenses through the horizon and preserving the configured end-of-plan asset floor while retiring at the selected age. A separate personal asset aspiration is not a computed funding requirement. Scheduled saving is suspended during unemployment. Existing taxes, contribution room and withdrawal policy remain authoritative. Gross estimates use the existing 2026 Ontario model for ages 18–64; CPP entitlement, future tax changes and employer benefits are not forecast.</p>
        <p>{chosen?.retirementMarginReason} Matrix and mitigation cells use forward funding checks; inverse retirement asset margins are calculated only for the selected combined scenario. {result.simulations} simulations; at most 25 matrix cells, 30 seconds and two million projected months.</p>
        {chosen && <div className="risk-table"><DownloadableTable filename="risk-monthly-detail" name="Risk monthly detail"><thead><tr><th>Month</th><th>Cash</th><th>Investments</th><th>Employment</th><th>Withdrawals</th><th>Reserve gap</th><th>Unfunded</th></tr></thead><tbody>{chosen.rows.map(row => <tr key={row.date}><th>{row.date}</th><td>{money(row.cashToday)}</td><td>{money(row.investmentsToday)}</td><td>{money(row.employmentToday)}</td><td>{money(row.withdrawalsToday)}</td><td>{money(row.reserveGapToday)}</td><td>{money(row.unfundedToday)}</td></tr>)}</tbody></DownloadableTable></div>}
      </details>
    </>}
  </section>;
}
