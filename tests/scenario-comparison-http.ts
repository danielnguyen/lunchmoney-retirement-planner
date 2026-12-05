// Invoked by mcp-http.ts against its production server and synthetic saved YAML.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { buildAnnualLedgerData } from "../src/domain/projection/presentation";
import type { ProjectionResult } from "../src/domain/projection/types";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import { materializeComparisonInputs, type ComparisonResult } from "../src/domain/scenario/comparison";
import { careerPreset } from "../src/domain/scenario/career";
import type { savedScenarioComparison } from "../src/mcp/scenario-comparison";

type Page = ReturnType<typeof savedScenarioComparison>;
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic comparison browser timed out");
}

async function browser(origin: string, api: ComparisonResult[], baseline: CurrentBaseline) {
  const listener = createServer().listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const profile = await mkdtemp(join(tmpdir(), "comparison-browser-"));
  const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { env: { ...process.env, XDG_CONFIG_HOME: join(profile, "config"), XDG_CACHE_HOME: join(profile, "cache") }, stdio: "ignore" });
  const closed = once(chrome, "close");
  let ws: WebSocket | undefined;
  try {
    const tabs = await until(async () => await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{ type: string; webSocketDebuggerUrl: string }>, t => t.some(x => x.type === "page"));
    ws = new WebSocket(tabs.find(t => t.type === "page")!.webSocketDebuggerUrl);
    await new Promise<void>((done, reject) => { ws!.onopen = () => done(); ws!.onerror = () => reject(new Error("Chromium unavailable")); });
    let id = 0;
    const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    ws.onmessage = e => {
      const m = JSON.parse(String(e.data)), task = pending.get(m.id);
      if (task) { pending.delete(m.id); if (m.error) task.reject(new Error(m.error.message)); else task.resolve(m.result); }
    };
    const send = (method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); ws!.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression: string) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      assert.ok(!r.exceptionDetails, "Browser evaluation succeeds"); return (r.result as { value: unknown }).value;
    };
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.comparisons = []; window.projections = []; window.requests = []; const realFetch = window.fetch; window.fetch = async (...args) => { if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) window.requests.push(JSON.parse(args[1].body)); const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { const request = JSON.parse(args[1].body); if (request.scenarioComparison) { window.comparisons.push({request, result: await r.clone().json()}); if (window.holdComparison) { window.holdComparison = false; await new Promise(resolve => { window.releaseComparison = resolve; }); } } else window.projections.push({request, result: await r.clone().json()}); } return r; };` });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate('!!document.querySelector(".comparison-panel tbody") && window.comparisons.length > 0'), Boolean);
    const actual = await evaluate('window.comparisons[0]') as { request: { inputs: unknown; scenarioComparison: unknown }; result: ComparisonResult[] };
    assert.deepEqual(actual.request.inputs, baseline.projectionInputs, "Browser uses identical refreshed inputs");
    assert.deepEqual(actual.request.scenarioComparison, baseline.scenarioComparison);
    assert.deepEqual(actual.result, api, "Production browser and projection HTTP results match");
    const score = await evaluate('[...document.querySelectorAll(".comparison-panel .comparison-table[role=region] tbody tr")].map(r => [...r.querySelectorAll("td")].map(c => c.textContent))') as string[][];
    const expected = api.map(r => [r.status,
      r.summary ? r.workingLifeFeasible ? "Feasible" : "Failed" : "Unavailable",
      r.summary ? r.lifetimeViable ? "Meets funding and terminal floor" : "Failed" : "Unavailable",
      r.coastVerified === null ? "Not selected" : r.coastVerified ? "Verified" : "Not verified",
      r.coastFundingWithoutSurplusToday === null ? "Not verified" : money.format(r.coastFundingWithoutSurplusToday),
      String(r.retirementAge), r.retirementRequirement?.requiredFinancialAssetsToday != null ? money.format(r.retirementRequirement.requiredFinancialAssetsToday) : "Unavailable",
      r.summary ? money.format(r.summary.financialAssetsAtRetirementToday) : "Unavailable",
      String(r.summary?.mortgagePayoffAge ?? "No projected payoff"),
      String(r.firstFundingShortfallAge ?? (r.summary ? "None calculated" : "Unavailable")),
      String(r.summary?.financialAssetsDepletionAge ?? (r.summary ? "None calculated" : "Unavailable")),
      r.summary?.endingFinancialAssetsToday != null ? money.format(r.summary.endingFinancialAssetsToday) : "Unavailable", "Not calculated"]);
    assert.deepEqual(score, expected[0].map((_, i) => expected.map(r => r[i])));
    const tables = await evaluate('[...document.querySelectorAll(".comparison-panel table")].slice(1).map(t => [...t.querySelectorAll("tbody tr")].map(r => [...r.children].map(c => c.textContent)))') as string[][][];
    const fields = ["takeHome", "lifestyle", "liabilityPayments", "extraDebtPayments", "plannedPersonal", "actualPersonal", "personalDeposits", "withdrawalFundedPersonal", "withheld", "withdrawals", "tax", "otherOutflows", "retained", "targetedDeposits", "unfunded", "unallocatedPersonal", "reconciliationDifference"] as const;
    assert.deepEqual(tables, [...api.map(r => r.annual.map(row => [`${row.year} / ${row.months}`, ...fields.map(f => cents.format(row[f]))])), ...api.map(r => r.trajectory.map(row => [String(row.age), money.format(row.financialAssetsToday)]))]);
    await evaluate(`(() => { document.querySelector('.comparison-panel details').open = true; const input = [...document.querySelectorAll('.comparison-panel label')].find(l => l.textContent.startsWith('Discretionary multiplier')).querySelector('input'); input.focus(); input.select(); })()`);
    await send("Input.insertText", { text: "3" });
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await until(() => evaluate('window.comparisons.length > 1 && ![...document.querySelectorAll(".comparison-panel [role=status]")].some(e => e.textContent.includes("Calculating scenarios"))'), Boolean);
    const edited = await evaluate('window.comparisons.at(-1)') as typeof actual;
    assert.notDeepEqual(edited.request.scenarioComparison, baseline.scenarioComparison);
    assert.notDeepEqual(edited.result[0].annual, api[0].annual, "Temporary edit changes browser result");
    if (baseline.scenarioComparison?.some(s => s.careerTransition)) {
      const click = async (text: string) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(text)}); if (!b || b.disabled) throw Error('Button unavailable: ' + ${JSON.stringify(text)}); b.click(); })()`);
      assert.equal(await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Use synthetic-unavailable-career across planner views').disabled`), true);
      await evaluate(`(() => { const fieldset = [...document.querySelectorAll('.comparison-cards > fieldset')].at(-1); const input = [...fieldset.querySelectorAll('label')].filter(l => l.textContent.startsWith('Annual net cash after payroll')).at(-1).querySelector('input'); input.focus(); input.select(); })()`);
      await send("Input.insertText", { text: "47213" });
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await until(() => evaluate('window.comparisons.length === 3 && ![...document.querySelectorAll(".comparison-panel [role=status]")].some(e => e.textContent.includes("Calculating scenarios"))'), Boolean);
      const selectedComparisons = await evaluate('window.comparisons.at(-1)') as { request: { scenarioComparison: NonNullable<CurrentBaseline["scenarioComparison"]> }; result: ComparisonResult[] };
      for (const index of [3, 5]) {
        const definition = selectedComparisons.request.scenarioComparison[index];
        const expectedInputs = materializeComparisonInputs(baseline.projectionInputs, definition);
        await click(`Use ${definition.label} across planner views`);
        await until(() => evaluate(`document.querySelector('[aria-label="Temporary plan"]')?.textContent.includes(${JSON.stringify(definition.label)})`), Boolean);
        const selected = await until(() => evaluate('window.projections.at(-1)'), v => !!v && JSON.stringify((v as { request: { inputs: unknown } }).request.inputs) === JSON.stringify(expectedInputs)) as { result: ProjectionResult };
        assert.deepEqual(selected.result.summary, selectedComparisons.result[index].summary, "Selected normal projection matches comparison");
        const ledger = buildAnnualLedgerData(expectedInputs, selected.result, "real");
        await until(() => evaluate(`(() => { const t = [...document.querySelectorAll('table')].find(t => t.querySelector('th')?.textContent === 'Year'); return t && [...t.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent)); })()`), v => {
          if (!Array.isArray(v) || v.length !== ledger.length) return false;
          return ledger.every((row, i) => JSON.stringify((v[i] as string[]).slice(0, 9)) === JSON.stringify([row.periodLabel, String(row.age), ...[row.income, row.withdrawals, row.tax, row.spending, row.liabilityCashPayment, row.actualContributions, row.surplusFundedContributions].map(n => money.format(n))]) && (v[i] as string[]).at(-3) === money.format(row.financialAssets));
        });

        assert.equal(await evaluate('window.comparisons.length'), 3, "Applying does not recalculate on selected inputs");
        assert.ok(await evaluate(`document.querySelector('[aria-label="Temporary plan"]').textContent.includes('${index === 3 ? 'YAML configuration' : 'Temporary browser edits'}')`));
        if (index === 5) {
          for (const [page, field] of [["career-independence", "jobEvaluation"], ["fire-milestones", "careerFire"], ["spending-capacity", "spendingCapacity"], ["risk-resilience", "riskResilience"]]) {
            await evaluate(`location.hash = '/${page}'`);
            await until(() => evaluate(`document.querySelector('a[aria-current="page"]')?.getAttribute('href') === '#/${page}'`), Boolean);
            await click(page === 'fire-milestones' ? 'Compare careers' : 'Calculate');
            const request = await until(() => evaluate(`window.requests.findLast(r => r.${field})`), Boolean) as { inputs: unknown };
            assert.deepEqual(request.inputs, expectedInputs, `${page} uses the selected inputs`);
          }
          await evaluate("location.hash = 'overview'");
          await until(() => evaluate(`document.querySelector('a[aria-current="page"]')?.getAttribute('href') === '#overview'`), Boolean);
          // Export the exact browser scope through the ordinary share-safe route.
          const exported = await fetch(`${origin}/api/v1/exports/projection`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseline, inputs: expectedInputs, overrides: {} }) });
          assert.equal(exported.status, 200);
          const snapshot = await exported.json();
          assert.deepEqual(snapshot.activeInputs.comparisonPolicy, expectedInputs.comparisonPolicy);
          assert.equal(snapshot.activeInputs.person.cpp.monthlyAmountAt65Today, expectedInputs.person.cpp.monthlyAmountAt65Today);
          assert.deepEqual(snapshot.activeInputs.person.employmentIncomePhases.map((p: { annualNetCashToday: number }) => p.annualNetCashToday), expectedInputs.person.employmentIncomePhases.map(p => p.annualNetCashToday));
          assert.equal(snapshot.resolvedBaseline.comparisonPolicy, undefined);
          assert.ok(!JSON.stringify(snapshot).includes(definition.label));
        }
      }
      await click('Return to saved plan and controls');
      await until(() => evaluate(`!document.querySelector('[aria-label="Temporary plan"]')`), Boolean);
      await until(() => evaluate('window.projections.at(-1)?.request.inputs'), v => JSON.stringify(v) === JSON.stringify(baseline.projectionInputs));
      await click(`Use ${baseline.scenarioComparison[3].label} across planner views`);
      await click('Planner Config');
      await until(() => evaluate(`!!document.querySelector('[role="dialog"]')`), Boolean);
      await click('Reset all');
      assert.equal(await evaluate(`!!document.querySelector('[aria-label="Temporary plan"]')`), false);
      await evaluate("document.querySelector('.drawer-close').click()");
      await click(`Use ${baseline.scenarioComparison[3].label} across planner views`);
      // Hold a comparison across refresh; it must not replace the new base's rows.
      await evaluate(`(() => { window.holdComparison = true; const input = [...document.querySelectorAll('.comparison-panel label')].find(l => l.textContent.startsWith('Scenario name')).querySelector('input'); input.focus(); input.select(); })()`);
      await send("Input.insertText", { text: "Stale pending comparison" });
      await until(() => evaluate('typeof window.releaseComparison === "function"'), Boolean);
      await click('Refresh Lunch Money');
      await until(() => evaluate(`!!document.querySelector(".comparison-panel tbody") && !document.querySelector('[aria-label="Temporary plan"]')`), Boolean);
      await evaluate('window.releaseComparison()');
      assert.equal(await evaluate(`document.querySelector('.comparison-panel').textContent.includes('Stale pending comparison')`), false);
      await evaluate("location.hash = '/career-independence'");
      await until(() => evaluate('!!document.querySelector(".income-panel")'), Boolean);
      await evaluate(`(() => { const input = [...document.querySelectorAll('.income-panel label')].find(l => l.textContent.startsWith('Age when you change jobs')).querySelector('input'); input.focus(); input.select(); })()`);
      await send("Input.insertText", { text: String(baseline.projectionInputs.person.currentAge + 2) });
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await click('Calculate');
      const job = await until(() => evaluate(`window.projections.findLast(p => p.request.jobEvaluation && p.request.jobEvaluation.jobAge === ${baseline.projectionInputs.person.currentAge + 2})?.result.job`), Boolean) as { sharedInputs?: unknown; sharedInputsReason?: string; currentPlan: { target: { reason?: string } } };
      assert.ok(job.sharedInputs, job.sharedInputsReason ?? job.currentPlan.target.reason);
      await until(() => evaluate(`!![...document.querySelectorAll('button')].find(b => b.textContent === 'Use this temporary plan across all pages')`), Boolean);
      await click('Use this temporary plan across all pages');
      await until(() => evaluate(`document.querySelector('[aria-label="Temporary plan"]')?.textContent.includes('Career Independence')`), Boolean);

    }

  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

export async function verifySavedComparison(origin: string, active: string, client: Client) {
  const original = await readFile(active, "utf8"), config = parse(original);
  const read = async (args: Record<string, unknown>): Promise<Page> => {
    const response = await client.callTool({ name: "saved_scenario_comparison", arguments: args });
    assert.ok(!response.isError, "Saved comparison succeeds");
    const text = JSON.stringify(response);
    assert.ok(Buffer.byteLength(text) < 32768);
    for (const marker of ["synthetic-private", "manual:", "activeInputs", "sourceDescription", "employment", "warnings\":\"", "synthetic-lunch-token"]) assert.ok(!text.includes(marker), "Comparison privacy allowlist");
    return response.structuredContent as Page;
  };
  try {
    assert.equal((await read({ view: "scorecard" })).status, "empty");
    // Isolate cash-flow shortfalls from the separate unfunded-liability stop.
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" };
    config.employmentIncomePhases[0].annualNetCashToday = 72000;
    config.savingsPolicy.reserveBuilding.targetToday = 10000;
    // Keep mandatory workplace deposits funded before the legacy job change.
    // Shortfall/unavailable scenarios below exercise their separate failure paths.
    config.registeredRoom.rrsp.availableAtStart = 200000;
    config.scenarioComparison = Array.from({ length: 6 }, (_, i) => ({ id: `synthetic-private-scenario-${i}`, label: `synthetic-private-label-${i}`, contributionPolicy: "cash_constrained", personalContributions: [], spending: [{ phaseId: "current-lifestyle", adjustment: i === 2 ? { mode: "annual_lifestyle_budget", annualAmountToday: 0 } : { mode: "multipliers", essentialMultiplier: 1, discretionaryMultiplier: i === 1 ? 1000000 : 1 } }] }));
    await writeFile(active, stringify(config));
    for (const full of [false, true]) {
      if (full) {
        const b: CurrentBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
        config.scenarioComparison[5] = careerPreset(b.projectionInputs, "reduced_income");
        config.scenarioComparison[5].id = "synthetic-private-career";
        config.scenarioComparison[5].label = "synthetic-private-employer";
        config.scenarioComparison[3] = careerPreset(b.projectionInputs, "coast");
        config.scenarioComparison[3].id = "synthetic-retained-career";
        config.scenarioComparison[3].label = "Synthetic retained career";
        config.scenarioComparison[3].careerTransition.cppBenefitMultiplier = .83;
        config.scenarioComparison[4] = structuredClone(config.scenarioComparison[3]);
        config.scenarioComparison[4].id = "synthetic-unavailable-career";
        config.scenarioComparison[4].label = "synthetic-unavailable-career";
        config.scenarioComparison[4].spending = [{ phaseId: "current-lifestyle", adjustment: { mode: "annual_lifestyle_budget", annualAmountToday: 0 } }];
        const career = config.scenarioComparison[5].careerTransition;
        const firstPhase = career.phases[0];
        const gapEnd = firstPhase.startAge + .5;
        career.phases = [{ ...structuredClone(firstPhase), id: "synthetic-gap", endAge: gapEnd,
          employment: { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 } },
          { ...firstPhase, startAge: gapEnd }, ...career.phases.slice(1)];

        await writeFile(active, stringify(config));
      }
      const baseline: CurrentBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
      const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs, scenarioComparison: baseline.scenarioComparison }) });
      assert.equal(response.status, 200, response.ok ? undefined : await response.text());
      const api: ComparisonResult[] = await response.json();
      const first = await read({ view: "scorecard" });
      const second = await read({ view: "scorecard", offset: first.nextOffset, evidenceFingerprint: first.evidenceFingerprint });
      const scores = [...first.rows, ...second.rows] as Array<Record<string, unknown>>;
      assert.equal(second.nextOffset, null);
      assert.equal(api[0].status, "calculated", "Unchanged saved scenario calculates");
      assert.equal(api[1].status, "infeasible", JSON.stringify(api[1].warnings)); assert.equal(api[2].status, "unavailable");
      for (const [i, r] of api.entries()) {
        assert.equal(scores[i].status, r.status);
        assert.equal(scores[i].financialAssetsAtRetirementToday, r.summary?.financialAssetsAtRetirementToday ?? null);
        assert.equal(scores[i].endingFinancialAssetsToday, r.summary?.endingFinancialAssetsToday ?? null);
        assert.equal(scores[i].requiredFinancialAssetsToday, r.retirementRequirement?.requiredFinancialAssetsToday ?? null);
        assert.equal(scores[i].workingLifeFeasible, r.summary ? r.workingLifeFeasible : null);
        assert.equal(scores[i].lifetimeViable, r.summary ? r.lifetimeViable : null);
      }
      for (const view of ["cash_flow", "trajectory"] as const) {
        let offset = 0; const rows: unknown[] = [];
        for (;;) {
          const page = await read({ view, scenario: 1, offset, evidenceFingerprint: first.evidenceFingerprint });
          assert.equal(page.allocationHorizon, full ? "full_horizon" : "working_life");
          rows.push(...page.rows);
          if (page.nextOffset === null) break;
          offset = page.nextOffset;
        }
        assert.deepEqual(rows, view === "cash_flow" ? api[0].annual : api[0].trajectory);
        assert.deepEqual((await read({ view, scenario: 1, offset: rows.length })).rows, []);
        assert.deepEqual((await read({ view, scenario: 3 })).rows, []);
      }
      assert.ok(api[0].annual.some(r => r.months < 12), "Partial cash-flow period");
      const saved = await readFile(active, "utf8");
      await browser(origin, api, baseline);
      assert.equal(await readFile(active, "utf8"), saved);
      assert.deepEqual(await read({ view: "scorecard" }), first, "Temporary browser edits leave saved MCP unchanged");
      config.scenarioComparison[0].label += " changed"; await writeFile(active, stringify(config));
      const stale = await client.callTool({ name: "saved_scenario_comparison", arguments: { view: "trajectory", scenario: 1, evidenceFingerprint: first.evidenceFingerprint } });
      assert.equal(stale.isError, true); assert.ok(JSON.stringify(stale).includes("Saved comparison changed"));
      assert.ok(!JSON.stringify(stale).includes("synthetic-private"));
    }
    const beforeBaselineChange = await read({ view: "scorecard" });
    config.retirementGoal += 1; await writeFile(active, stringify(config));
    const changedBaseline = await client.callTool({ name: "saved_scenario_comparison", arguments: { view: "cash_flow", scenario: 1, evidenceFingerprint: beforeBaselineChange.evidenceFingerprint } });
    assert.equal(changedBaseline.isError, true);
    assert.ok(JSON.stringify(changedBaseline).includes("Saved comparison changed"));
    const invalid = await client.callTool({ name: "saved_scenario_comparison", arguments: { view: "trajectory", scenario: 20 } });
    assert.equal(invalid.isError, true);
    console.log("PASS: saved comparison production browser/API/MCP scorecards, working/full-horizon ledgers, partial periods, trajectory endpoints, unavailable/shortfall, pagination, changed definitions, privacy and temporary-edit isolation.");
  } finally { await writeFile(active, original); }
}
