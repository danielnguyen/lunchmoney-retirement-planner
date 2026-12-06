"use client";

import { DownloadableTable } from "./downloadable-table";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnalysisSettings } from "./right-side-drawer";
import { InfoTooltip } from "./explanations";
import { useEffect, useState } from "react";
import type { DeterministicInflationPath, DeterministicReturnPath } from "@/src/domain/projection/return-path";
import type { CashFlowAudit } from "@/src/domain/baseline/types";
import type { ProjectionInputs } from "@/src/domain/projection/types";
import type { SpendingCapacityResult } from "@/src/domain/projection/spending-capacity";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
export function PathRates({ path }: { path: DeterministicInflationPath | DeterministicReturnPath }) {
  return <p>Explicit {path.mode} path: {path.entries.map((entry) => {
    const period = "calendarYear" in entry ? entry.calendarYear : entry.calendarMonth;
    const rate = "annualReturn" in entry ? entry.annualReturn : "monthlyReturn" in entry ? entry.monthlyReturn : "annualInflation" in entry ? entry.annualInflation : entry.monthlyInflation;
    return `${period}: ${(rate * 100).toFixed(2)}%`;
  }).join("; ")}. Unlisted periods use the fallback.</p>;
}
export function useSpendingCapacity({ inputs }: { inputs: ProjectionInputs }) {
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [response, setResponse] = useState<{ key: string; result?: SpendingCapacityResult; error?: string } | null>(null);
  const eligible = inputs.spendingPhases.filter((p) => p.source === "explicit_configuration" && p.startAge >= inputs.person.retirementAge && p.endAge <= inputs.endAge);
  const phaseIds = (selected ?? eligible.map(p => p.id)).filter((id) => eligible.some((p) => p.id === id));
  const key = JSON.stringify({ inputs, spendingCapacity: { phaseIds } });
  const requested = phaseIds.length > 0;
  useEffect(() => {
    if (!submission) return;
    const submittedKey = submission.key;
    const controller = new AbortController();
    void fetch("/api/v1/projections", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: submittedKey, signal: controller.signal,
    }).then(async (res) => {
      if (!res.ok) throw new Error("Capacity analysis unavailable for these inputs.");
      const result = await res.json();
      if (!controller.signal.aborted) setResponse({ key: submittedKey, result });
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setResponse({ key: submittedKey, error: "Capacity analysis unavailable for these inputs." });
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  const current = requested && response?.key === key ? response : null;
  const result = current?.result;
  return { inputs, stale: !!response && response.key !== key, busy, setBusy, setSubmission, key, selected, setSelected, eligible, phaseIds, requested, current, result };
}
export function SpendingCapacity(props: { inputs: ProjectionInputs; cashFlowAudit?: CashFlowAudit }) {
  return <SpendingCapacityView state={useSpendingCapacity(props)} cashFlowAudit={props.cashFlowAudit} />;
}
export function SpendingCapacityView({ state, cashFlowAudit }: { state: ReturnType<typeof useSpendingCapacity>; cashFlowAudit?: CashFlowAudit }) {
  const { inputs, stale, busy, setBusy, setSubmission, key, setSelected, eligible, phaseIds, requested, current, result } = state;
  return <section className="report-card analysis-panel comparison-panel capacity-panel" aria-labelledby="capacity-heading">
    <div className="explainable-title-row"><h2 id="capacity-heading" tabIndex={-1}>Spending capacity</h2><InfoTooltip title="Spending capacity" content="See the monthly retirement budget your plan can fund. Bills and needs keep their planned allowances; lifestyle spending can change. All selected periods must work together." /></div>
    <p>How much can I spend each month in retirement?</p>
    <div className="analysis-summary" aria-live="polite" aria-label="Spending capacity summary">
      <p>Retirement age: {inputs.person.retirementAge}. Amounts are monthly, in today’s Canadian dollars. Future returns and taxes may differ.</p>
      {result && <div aria-live="polite">
        {result.status !== "available" && <p><strong>{result.status === "unavailable" ? "Result unavailable." : "No funded discretionary budget found."}</strong> A spending adjustment alone has not been verified. Review the funding condition in Calculation details before choosing a different plan.</p>}
        {result.status === "available" && <>
          <h3>{result.phases.some(p => p.monthlyDifferenceToday! < 0) ? "Your planned lifestyle needs a lower monthly budget." : "Your planned lifestyle fits within the tested monthly budget."}</h3>
          <p>With {money.format(result.effectiveInputs.projectedRetirementAssetsToday)} expected at retirement, these monthly amounts work together through age {result.effectiveInputs.terminalAge}, keeping at least {money.format(result.effectiveInputs.minimumEndingFinancialAssetsToday)} at the end under the tested assumptions.</p>
          <div className="comparison-cards">{result.phases.map(phase => <article key={phase.phaseId}>
            <h3>{eligible.find(p => p.id === phase.phaseId)?.label ?? "Retirement spending"}: ages {phase.startAge}–{phase.endAge}</h3>
            <p><strong>{money.format(phase.monthlyLifestyleCapacityToday!)} / month affordable</strong> versus {money.format(phase.monthlyEssentialToday + phase.configuredMonthlyDiscretionaryToday)} / month planned.</p>
            <p>{money.format(phase.monthlyEssentialToday)} for bills and needs + {money.format(phase.monthlyDiscretionaryCapacityToday!)} for lifestyle and wants.</p>
            <p>{phase.monthlyEssentialToday > result.phases[0].monthlyEssentialToday ? "Your plan allows more for essentials in this period." : phase.monthlyEssentialToday < result.phases[0].monthlyEssentialToday ? "Your plan allows less for essentials in this period." : "Uses your planned allowance for essentials."}</p>
            <p>{phase.monthlyDifferenceToday! >= 0 ? "Room for" : "Reduce lifestyle and wants by"} <strong>{money.format(Math.abs(phase.monthlyDifferenceToday!))} / month</strong>{phase.monthlyDifferenceToday! >= 0 ? " more than planned, or keep the smaller planned budget." : " to use this tested budget; bills and needs keep their allowance."}</p><p>Configured lifestyle allowance: {money.format(phase.configuredMonthlyDiscretionaryToday)} / month. The same adjustment is applied proportionally across the selected ages.</p>
          </article>)}</div>
</>}
      </div>}
      {!result && <p>{busy ? "Calculating…" : "Calculate to see the monthly spending your plan could support."}</p>}
      <p>To compare extra saving or a different retirement age, <a href="#/career-independence">calculate a job and saving plan</a>, then use the verified temporary plan across all pages. Return here to compare its monthly budget.</p>
      {result && <p>{result.effectiveInputs.inflationPath || result.effectiveInputs.accounts.some(account => account.returnPath) ? "Uses your plan’s changing returns and inflation." : "Uses your plan’s returns and inflation."}</p>}
    </div>
    <>
      <button className="button" type="button" disabled={busy || !requested} onClick={() => { setBusy(true); setSubmission({ key }); }}>Calculate</button>
      <AnalysisSettings title="Spending capacity">
      <fieldset><legend>Select retirement spending phases</legend>
        {eligible.map((phase) => <label key={phase.id}>
          <input type="checkbox" checked={phaseIds.includes(phase.id)} onChange={(event) => setSelected(event.target.checked ? [...phaseIds, phase.id] : phaseIds.filter((id) => id !== phase.id))} />
          {phase.label} (ages {phase.startAge}–{phase.endAge})
        </label>)}
      </fieldset></AnalysisSettings>
      {!eligible.length && <p>Your plan has no spending periods entirely within retirement. Add a retirement spending period in Planner Config to calculate capacity.</p>}
      {!!eligible.length && !phaseIds.length && <p>Select at least one retirement phase.</p>}
      {requested && !current && (busy || stale) && <p role="status">{busy ? "Calculating…" : "Assumptions changed. Calculate to update capacity."}</p>}
      {current?.error && <p role="status">{current.error}</p>}
      {result?.status === "available" && <article className="report-card">
        <h3>Supported monthly lifestyle</h3>
        <p>The periods below work together as one retirement budget. Bills and needs keep their planned allowances. The calculation adjusts lifestyle spending across the selected periods.</p>
        <p>Periods can differ because your plan allows more or less spending at different ages.</p>
        <div className="income-curve" role="img" aria-label="Monthly essential and discretionary spending capacity by retirement age interval">
          <ResponsiveContainer width="100%" height={300}><BarChart data={result.phases.map(p => ({ age: `${p.startAge}–${p.endAge}`, essential: p.monthlyEssentialToday, discretionary: p.monthlyDiscretionaryCapacityToday }))}>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="age" /><YAxis stroke="var(--chart-axis)" width={85} tickFormatter={n => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", notation: "compact", maximumFractionDigits: 0 }).format(Number(n))} /><Tooltip contentStyle={{ background: "var(--surface-2)", borderColor: "var(--border)", color: "var(--text)" }} formatter={n => money.format(Number(n))} /><Legend />
            <Bar isAnimationActive={false} dataKey="essential" name="Essentials" stackId="spending" fill="var(--chart-blue)" /><Bar isAnimationActive={false} dataKey="discretionary" name="Discretionary" stackId="spending" fill="var(--accent)" />
          </BarChart></ResponsiveContainer>
        </div>
      </article>}
      <section aria-label="Historical spending categories">
        <h3>What your spending includes</h3>
        <p>These are past monthly averages from your transactions. They show what each spending group includes; they are not future category budgets.</p>
        <div className="comparison-cards">{(["essentialSpending", "discretionarySpending"] as const).map(kind => {
          const audit = cashFlowAudit?.[kind];
          const groups = new Map<string, { name: string; amount: number }>();
          for (const row of audit?.breakdown ?? []) {
            const group = groups.get(row.categoryId) ?? { name: row.categoryName, amount: 0 };
            group.amount += row.monthlyAverage;
            groups.set(row.categoryId, group);
          }
          const active = kind === "essentialSpending" ? inputs.monthlyEssentialSpendingToday : inputs.monthlyDiscretionarySpendingToday;
          const historical = [...groups.values()].reduce((sum, group) => sum + group.amount, 0);
          return <article key={kind}><h4>{kind === "essentialSpending" ? "Bills and needs" : "Lifestyle and wants"}</h4>
            {groups.size ? <><ul>{[...groups.values()].sort((a, b) => b.amount - a.amount).map((group, index) => <li key={index}>{group.name}: {money.format(group.amount)} / month</li>)}</ul>
              <p>Historical category total: {money.format(historical)} / month.</p></> : <p>Historical category breakdown unavailable.</p>}
            <p>Starting allowance in your plan: {money.format(active)} / month.</p>
            {!!groups.size && Math.abs(historical - active) > .01 && <p>Your plan uses a different total from past spending. That difference has not been assigned to individual categories.</p>}
          </article>;
        })}</div>
      </section>
      {result && <div>
        <details className="analysis-audit"><summary>Calculation details</summary>
        <p>{result.reason}</p>
        {result.status === "available" && <>
          <section><h3>Monthly spending table</h3><div className="income-table"><DownloadableTable filename="spending-capacity" name="Monthly spending capacity">
          <caption>Inflation-adjusted monthly retirement lifestyle capacity</caption>
          <thead><tr><th>Phase ages</th><th>Essential</th><th>Discretionary capacity</th><th>Total lifestyle</th><th>Difference from configured</th></tr></thead>
          <tbody>{result.phases.map((phase) => <tr key={phase.phaseId}>
            <th>{phase.startAge}–{phase.endAge}</th><td>{money.format(phase.monthlyEssentialToday)}</td>
            <td>{money.format(phase.monthlyDiscretionaryCapacityToday!)}</td><td>{money.format(phase.monthlyLifestyleCapacityToday!)}</td><td>{money.format(phase.monthlyDifferenceToday!)}</td>
          </tr>)}</tbody>
        </DownloadableTable></div></section>
        </>}
        <p>Terminal financial assets: {result.terminalFinancialAssetsToday === null ? "Unavailable" : money.format(result.terminalFinancialAssetsToday)}.
          {result.status !== "unavailable" && <> First funding shortfall age: {result.firstShortfallAge ?? "None"}. Depletion age: {result.depletionAge ?? "None"}.</>}</p>
        <p>Effective {result.effectiveInputs.effectiveDate}; retirement age {result.effectiveInputs.retirementAge}; terminal age {result.effectiveInputs.terminalAge}; minimum ending assets {money.format(result.effectiveInputs.minimumEndingFinancialAssetsToday)} ({result.effectiveInputs.terminalFloorSource}). Projected retirement assets {money.format(result.effectiveInputs.projectedRetirementAssetsToday)}.</p>
        <p>Source: active resolved plan and temporary scenario overrides. {result.effectiveInputs.returnPath}. Tax mode: {result.effectiveInputs.taxMode}. Withdrawal strategy: configured static priority.</p>
        <section><h3>Effective return and inflation assumptions</h3>
          <p>Fallback annual inflation: {result.effectiveInputs.annualInflation * 100}%.</p>
          {result.effectiveInputs.inflationPath && <PathRates path={result.effectiveInputs.inflationPath} />}
          <ul>{result.effectiveInputs.accounts.map((account, index) => <li key={index}>
            {account.accountType}: withdrawal priority {account.withdrawalPriority}, fallback annual return {account.annualReturn * 100}%.
            {account.returnPath && <PathRates path={account.returnPath} />}
          </li>)}</ul>
        </section>
        <ul>{result.limitations.map((text) => <li key={text}>{text}</li>)}</ul></details>
      </div>}
    </>
  </section>;
}
