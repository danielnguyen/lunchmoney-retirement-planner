"use client";

import { DownloadableTable } from "./downloadable-table";

import { useEffect, useState } from "react";
import type { ProjectionInputsWithReturnPaths } from "@/src/domain/projection/return-path-model";
import type { CareerFireAlternative, CareerFireRequest, CareerFireResult, CareerFireRetirement, CareerFireSearch } from "@/src/domain/projection/career-fire";
import type { useEmploymentIncome } from "./employment-income";
import type { useFireMilestones } from "./fire-milestones";
import type { useRiskResilience } from "./risk-resilience";
import { CareerTransitionEditor } from "./career-transition";

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const ageText = (age: number) => { const months = Math.round(age * 12); return `${Math.floor(months / 12)}${months % 12 ? `y ${months % 12}m` : ""}`; };
export function useCareerFire(inputs: ProjectionInputsWithReturnPaths, income: ReturnType<typeof useEmploymentIncome>, fire: ReturnType<typeof useFireMilestones>, risk: ReturnType<typeof useRiskResilience>) {
  const [salaries, setSalaries] = useState([60000, 90000, 120000]);
  const [risks, setRisks] = useState<CareerFireRequest["risks"]>([]);
  const request: CareerFireRequest = { job: { ...income.request, extraMonthlySaving: 0, solveEarlySaving: false }, salaries,
    alternatives: { ...fire.request, retirementAge: income.request.retirementAge, solveCoastIncome: false }, risks, risk: risk.request };
  const key = JSON.stringify({ inputs, careerFire: request });
  const [submission, setSubmission] = useState<{ key: string } | null>(null);
  const [response, setResponse] = useState<{ key: string; result?: CareerFireResult; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!submission) return;
    const controller = new AbortController();
    void fetch("/api/v1/projections", { method: "POST", headers: { "Content-Type": "application/json" }, body: submission.key, signal: controller.signal }).then(async res => {
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "Career comparison unavailable.");
      if (!controller.signal.aborted) setResponse({ key: submission.key, result: body });
    }).catch((error: unknown) => { if (!controller.signal.aborted) setResponse({ key: submission.key, error: error instanceof Error ? error.message : "Career comparison unavailable." }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [submission]);
  return { salaries, setSalaries, risks, setRisks, request, busy, stale: !!response && response.key !== key, current: response?.key === key ? response : null,
    calculate: () => { if (!busy) { setBusy(true); setSubmission({ key }); } } };
}
function Retirement({ search }: { search: CareerFireSearch<CareerFireRetirement> }) {
  const c = search.candidate;
  return c ? <><strong>Age {ageText(c.retirementAge)}</strong><span>{c.date} · {ageText(c.yearsWorked)} years after new job</span></> : <><strong>{search.status === "not_found" ? "Not found in range" : search.status === "not_selected" ? "Select risks" : "Unavailable"}</strong><span>{search.reason}</span></>;
}
function Alternative({ result }: { result: { preferred: CareerFireSearch<CareerFireAlternative>; later: CareerFireSearch<CareerFireAlternative> | null } }) {
  const preferred = result.preferred.candidate, later = result.later?.candidate, c = preferred ?? later;
  return <>
    {!preferred && <span>{result.preferred.status === "unavailable" ? "Preferred date: unavailable." : "No tested transition funds the preferred date."}</span>}
    {c ? <><strong>Switch at {ageText(c.age)} → retire at {ageText(c.retirementAge)}</strong><span>{c.date} → {c.retirementDate}</span><span>{ageText(c.yearsWorked)} years at the new job</span>
      {c.monthlyFunding && <span>Then {cad.format(c.monthlyFunding.employment)}/mo take-home + {cad.format(c.monthlyFunding.withdrawals)}/mo withdrawals (averages).</span>}
      {later && <span>Verified later path; other retirement dates were not searched.</span>}
    </> : <span>{result.later ? `Later endpoint: ${result.later.status === "unavailable" ? "unavailable" : "no passing transition"}.` : result.preferred.reason}</span>}
  </>;
}
export function CareerFireView({ inputs, state, income, fire, risk }: { inputs: ProjectionInputsWithReturnPaths; state: ReturnType<typeof useCareerFire>; income: ReturnType<typeof useEmploymentIncome>; fire: ReturnType<typeof useFireMilestones>; risk: ReturnType<typeof useRiskResilience> }) {
  const { request, current } = state;
  const editJob = (key: "jobAge" | "retirementAge", value: number) => { if (Number.isFinite(value)) income.setRequest({ ...income.request, [key]: value }); };
  const paySummary = (kind: "coast" | "barista") => request.alternatives[kind]?.phases.map(p => `${p.startAge}–${p.endAge}: ${cad.format(p.employment.mode === "gross_estimate" ? p.employment.annualGrossToday : p.employment.annualNetCashToday)} annual ${p.employment.mode === "gross_estimate" ? "gross" : "net"}`).join("; ") ?? "No terms selected";
  return <section className="report-card analysis-panel career-fire" aria-labelledby="fire-heading">
    <h2 id="fire-heading" tabIndex={-1}>How long would I need to work at a new salary?</h2>
    <p>Compare independent paths from the same job change. Full retirement stops work; Coast stops retirement saving and covers living costs with work; Barista allows withdrawals alongside a lower-paying job.</p>
    <div className="career-fire-controls">
      <label>New-job age<input type="number" step="any" value={request.job.jobAge} onChange={e => editJob("jobAge", e.target.valueAsNumber)} /></label>
      <label>Preferred retirement age<input type="number" step="any" value={request.job.retirementAge} onChange={e => editJob("retirementAge", e.target.valueAsNumber)} /></label>
      {state.salaries.map((salary, i) => <label key={i}>Salary {i + 1} · annual gross CAD<input type="number" min={0} max={1000000} value={salary} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) state.setSalaries(state.salaries.map((s, index) => index === i ? e.target.valueAsNumber : s)); }} /></label>)}
    </div>
    <p>Each row replaces employment from age {ageText(request.job.jobAge)} with that salary through its own retirement date. Earlier plan inputs stay intact. Ontario payroll estimates; no employer match by default. Existing dated personal saving continues, with no extra saving assumed. Actual deposits depend on cash and contribution room.</p>
    <button type="button" disabled={state.busy} onClick={state.calculate}>{state.busy ? "Comparing careers…" : "Compare careers"}</button>
    {state.stale && <p role="status">Inputs changed. Compare again to update the dates.</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {current?.result && <div aria-live="polite">
      <p>Preferred age {ageText(request.job.retirementAge)} is a reference, not a deadline. Full retirement tests annual dates after at least one working year, plus the preferred date and final age {ageText(current.result.lastRetirementAge)}. Results use your configured returns.</p>
      <p>{request.risks.length ? `Resilience tests: ${request.risks.join(", ")} from ${request.risk.startMonth}; market loss ${request.risk.shock * 100}%, recovery ${request.risk.recoveryMonths} months; unemployment ${request.risk.unemploymentMonths} months. Settings below.` : "No risk scenarios selected; resilient retirement has not been tested."}</p>
      <div className="career-fire-scroll"><DownloadableTable filename="career-fire" name="Career FIRE alternatives"><caption>Independent career choices · today’s CAD</caption><thead><tr><th>New salary</th><th>Expected full retirement</th><th>Resilient full retirement</th><th>Coast alternative<span>{fire.explicit.coast ? "Custom pay terms below" : `${cad.format(fire.salaries.coast)}/year gross`}</span></th><th>Barista alternative<span>{fire.explicit.barista ? "Custom pay terms below" : `${cad.format(fire.salaries.barista)}/year gross`}</span></th></tr></thead><tbody>
        {current.result.rows.map((row, i) => <tr key={i}><th scope="row"><strong>{cad.format(row.salary)}/year</strong><span>Preferred age: {row.preferred.status === "funded" ? "funded" : row.preferred.status === "shortfall" ? "not funded" : "unavailable"}</span>{row.preferred.monthlyInvested !== null && <span>{cad.format(row.preferred.monthlyInvested)}/mo invested on preferred path (average)</span>}{row.preferred.monthlyCashSaved !== null && <span>{cad.format(row.preferred.monthlyCashSaved)}/mo retained as cash (average)</span>}</th><td data-label="Expected full retirement"><Retirement search={row.expected} /></td><td data-label="Resilient full retirement"><Retirement search={row.resilient} /></td><td data-label="Coast alternative"><Alternative result={row.coast} /></td><td data-label="Barista alternative"><Alternative result={row.barista} /></td></tr>)}
      </tbody></DownloadableTable></div>
      <p>Coast and Barista test transitions every {request.alternatives.stepMonths} months from the new-job date, excluding retirement itself. If none funds the preferred date, the only later retirement target tested is age {ageText(current.result.lastRetirementAge)}.</p>
      <p>Resilient dates must fund expenses, required saving, the reserve and ending goal in every selected scenario. Employment gaps must end by retirement; inapplicable tests are unavailable. These modeled scenarios are not a safety guarantee.</p>
      <details><summary>Tested dates and funding evidence</summary><p>{current.result.work.simulations} forward simulations; {current.result.work.simulatedMonths} projected months. Shared limit: 30 seconds or two million months. An unfinished earlier check prevents an earliest-date claim.</p>
        {current.result.rows.map((row, i) => <div key={i}><h3>{cad.format(row.salary)} annual gross</h3><p>Preferred date: {row.preferred.reason ?? "Funded."}</p>{(["expected", "resilient"] as const).map(kind => <div key={kind}><h4>{kind}</h4>{row[kind].tested.map(t => <div key={t.retirementAge}><p>Age {ageText(t.retirementAge)} ({t.date}): {t.status}. {t.reason}</p>{t.risks.map(r => <p key={r.kind}>{r.kind}: {r.outcome.reason} Ending assets: {r.outcome.terminalBalanceToday === null ? "unavailable" : cad.format(r.outcome.terminalBalanceToday)}.</p>)}</div>)}</div>)}{(["coast", "barista"] as const).map(kind => <div key={kind}><h4>{kind}</h4>{[row[kind].preferred, row[kind].later].flatMap(s => s?.tested ?? []).map(t => <p key={`${t.age}-${t.retirementAge}`}>Switch {ageText(t.age)}, retire {ageText(t.retirementAge)}: {t.passes ? "funded" : t.reason}.</p>)}</div>)}</div>)}
      </details>
    </div>}
    <details><summary>New-job growth, saving and benefit terms</summary>
      <p>The row salary replaces template pay in every new-job interval. Growth and saving terms below apply to all rows; edge terms extend to the tested retirement date, up to age {ageText(Math.min(65, inputs.endAge))}.</p>
      {request.job.career && <CareerTransitionEditor milestoneTemplate inputs={inputs} value={request.job.career} onChange={career => { income.setExplicit(true); income.setRequest({ ...income.request, career }); }} />}
    </details>
    <div className="career-fire-controls">
      {(["coast", "barista"] as const).map(kind => <label key={kind}>{kind === "coast" ? "Coast" : "Barista"} annual gross CAD<input type="number" min={0} value={fire.salaries[kind]} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) { fire.setExplicit({ ...fire.explicit, [kind]: false }); fire.setSalaries({ ...fire.salaries, [kind]: e.target.valueAsNumber }); } }} /></label>)}
    </div>
    <p>Coast tests the entered pay with no retirement contributions. Barista uses separate pay and saving terms. Each starts after working at the row salary; these alternatives cannot be combined into a sequence.</p>
    {(fire.explicit.coast || fire.explicit.barista) && <p>Custom terms in use: Coast {paySummary("coast")}. Barista {paySummary("barista")}. Editing a salary above restores that option’s default terms.</p>}
    <details><summary>Coast and Barista terms</summary>{(["coast", "barista"] as const).map(kind => <div key={kind}><h3>{kind === "coast" ? "Coast" : "Barista"}</h3>{request.alternatives[kind] && <CareerTransitionEditor milestoneTemplate inputs={inputs} value={request.alternatives[kind]!} onChange={value => { fire.setExplicit({ ...fire.explicit, [kind]: true }); fire.setRequest({ ...fire.request, [kind]: value }); }} />}</div>)}</details>
    <fieldset><legend>Risk scenarios required for resilient retirement</legend>
      {(["market", "employment", "combined"] as const).map(kind => <label key={kind}><input type="checkbox" checked={state.risks.includes(kind)} onChange={e => state.setRisks(e.target.checked ? [...state.risks, kind] : state.risks.filter(k => k !== kind))} />{kind === "market" ? "Market only" : kind === "employment" ? "Employment only" : "Combined market and employment"}</label>)}
      <p>Risk &amp; Resilience settings: {request.risk.startMonth}; {request.risk.shock * 100}% investment shock with {request.risk.recoveryMonths} months of hypothetical price-path recovery; {request.risk.unemploymentMonths} months unemployed. Afterwards: {request.risk.postEmployment.mode === "configured_path" ? "resume this row’s dated career" : request.risk.postEmployment.mode === "gross_estimate" ? `${cad.format(request.risk.postEmployment.annualGrossToday)} annual gross override` : `${cad.format(request.risk.postEmployment.annualNetCashToday)} annual net override`}. Discretionary spending reduction: {request.risk.spendingReduction * 100}%.</p>
      <div className="career-fire-controls"><label>Risk start month<input type="month" value={request.risk.startMonth} onChange={e => risk.setEdited({ ...risk.request, startMonth: e.target.value })} /></label><label>Investment shock (%)<input type="number" min={0} max={90} value={request.risk.shock * 100} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) risk.setEdited({ ...risk.request, shock: e.target.valueAsNumber / 100 }); }} /></label><label>Unemployment months<input type="number" min={0} max={60} value={request.risk.unemploymentMonths} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) risk.setEdited({ ...risk.request, unemploymentMonths: e.target.valueAsNumber }); }} /></label></div>
      <a href="#/risk-resilience">Edit recovery and reemployment terms in Risk &amp; Resilience</a>
    </fieldset>

  </section>;
}
