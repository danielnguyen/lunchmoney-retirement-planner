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
import type { ProjectionResult } from "../src/domain/projection/types";
import { annualSpendableCashRows, annualSpendableCashColumns, withdrawalComparisonRows } from "../src/domain/projection/withdrawal-evidence";
import type { savedWithdrawalEvidence } from "../src/mcp/withdrawal-evidence";
type Page = ReturnType<typeof savedWithdrawalEvidence>;
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic comparison browser timed out");
}

async function browser(origin: string, api: ProjectionResult) {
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
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.projections = []; const realFetch = window.fetch; window.fetch = async (...args) => { const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { window.projections.push({ request: JSON.parse(args[1].body), result: await r.clone().json() }); } return r; };` });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate('!!document.querySelector("#retirement-income") && window.projections.length > 0'), Boolean);
    const actual = await evaluate('window.projections[0].result') as ProjectionResult;
    assert.deepEqual(actual, api, "Browser/normal API projection parity");
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), v => v === "true");
      const expected = annualSpendableCashRows(api, mode);
      const cells = await evaluate('[...document.querySelectorAll("#retirement-income details tbody tr")].map(r => [...r.querySelectorAll("th,td")].map(c => c.textContent))');
      assert.deepEqual(cells, expected.map(r => [String(r.year), ...annualSpendableCashColumns.map(c => money.format(r[c]))]), "Every rendered annual cell matches shared evidence");
      const comparisons = await evaluate('[...document.querySelectorAll("#retirement-income > .plan-detail-table-shell tbody tr")].map(r => [...r.querySelectorAll("td")].map(c => c.textContent))');
      assert.deepEqual(comparisons, withdrawalComparisonRows(api).map(r => [money.format(r.lifetimeTaxesToday), money.format(r.lifetimeOasRecoveryToday), r.terminalAssetsToday === null ? "Not reached" : money.format(r.terminalAssetsToday), r.terminalLiquidationAssetsToday === null ? "Not reached" : money.format(r.terminalLiquidationAssetsToday), money.format(r.shortfallToday), r.terminalFloorMet ? "Met" : "Not met"]), "Comparison stays today dollars");
    }
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Planner Config').click()`);
    await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
    await evaluate('document.querySelector("[role=dialog] input[type=range]").focus()');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await until(() => evaluate('window.projections.at(-1).request.inputs'), v => JSON.stringify(v) !== JSON.stringify(api.inputs));
  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

export async function verifyWithdrawalEvidence(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const read = async (args: Record<string, unknown>): Promise<Page> => {
    const response = await client.callTool({ name: "saved_withdrawal_evidence", arguments: args });
    assert.ok(!response.isError, JSON.stringify(response));
    assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
    for (const marker of ["synthetic-private", "manual:", "projectionInputs", "sourceDescription", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
    return response.structuredContent as Page;
  };
  try {
    assert.equal((await read({ view: "annual" })).status, "not_configured");
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" };
    config.employmentIncomePhases[0].annualNetCashToday = 76500;
    config.assumptions.pensionAnnualIncome = 105000;
    config.registeredRoom.rrsp.availableAtStart = 300000;
    const initialBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
    const now = new Date(initialBaseline.projectionInputs.startDate);
    config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026, futureIndexingRate: .02, pensionIncomeCreditEligible: true,
      openingTaxYearBeforeProjectionMonth: { calendarYear: now.getUTCFullYear(), throughMonth: now.getUTCMonth(), income: { employment: 91700, cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0, interest: 0, eligibleCanadianDividends: 0, foreignIncome: 0, capitalGains: 0, capitalLosses: 0 } } };
    config.nonRegisteredTaxation = { mode: "simplified_canadian", accounts: [{ accountId: "projection:future-taxable", annualDistributionYields: { interest: .005, eligibleCanadianDividends: .01, foreignIncome: 0, capitalGains: 0 } }] };
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 200000; });
    await writeFile(fixturePath, JSON.stringify(fixture));
    for (const strategy of ["static_priority", "planned_registered_bridge"] as const) {
      config.retirementDrawdown = { strategy, annualSpendableCashTargetToday: 36000, ...(strategy === "planned_registered_bridge" ? { annualRegisteredWithdrawalToday: 41500 } : {}) };
      await writeFile(active, stringify(config));
      const saved = await readFile(active, "utf8");
      const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
      assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
      const baseline = await baselineResponse.json();
      const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs }) });
      assert.equal(response.status, 200, await response.clone().text());
      const api: ProjectionResult = await response.json();
      const comparison = await read({ view: "comparison" });
      assert.deepEqual(comparison.rows, withdrawalComparisonRows(api));
      for (const mode of ["real", "nominal"] as const) {
        const first = await read({ view: "annual", mode });
        const rows = [...first.rows]; let offset = first.nextOffset;
        while (offset !== null) { const page = await read({ view: "annual", mode, offset, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...page.rows); offset = page.nextOffset; }
        const expected = annualSpendableCashRows(api, mode);
        assert.deepEqual(rows, expected);
        assert.ok(expected[0].months < 12);
        assert.ok(expected.some(r => r.mandatoryRrifPayments > 0));
        assert.ok(expected.some(r => r.oasRecovery > 0));
        assert.deepEqual((await read({ view: "annual", mode, fromYear: expected[0].year, throughYear: expected[0].year })).rows, [expected[0]]);
      }
      await browser(origin, api);
      console.log(`Withdrawal ${strategy}: browser/API/MCP cells and both dollar bases passed`);
      assert.equal(await readFile(active, "utf8"), saved, "Browser temporary change never writes YAML");
      assert.deepEqual(await read({ view: "comparison" }), comparison, "Browser temporary change never changes saved MCP");
      config.assumptions.pensionAnnualIncome++;
      await writeFile(active, stringify(config));
      const changed = await client.callTool({ name: "saved_withdrawal_evidence", arguments: { view: "annual", offset: 12, evidenceFingerprint: comparison.evidenceFingerprint } });
      assert.equal(changed.isError, true); assert.equal(changed.structuredContent, undefined);
    }
    config.retirementDrawdown.annualSpendableCashTargetToday = 100000000;
    await writeFile(active, stringify(config));
    const stoppedBaseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
    const stoppedResponse = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: stoppedBaseline.projectionInputs }) });
    assert.equal(stoppedResponse.status, 200);
    const stoppedApi: ProjectionResult = await stoppedResponse.json();
    const stopped = await read({ view: "comparison" });
    assert.ok(stopped.rows.some(r => "shortfallToday" in r && r.shortfallToday > 0));
    assert.deepEqual(stopped.rows, withdrawalComparisonRows(stoppedApi));
    assert.deepEqual((await read({ view: "annual" })).rows, annualSpendableCashRows(stoppedApi, "real").slice(0, 12));
    await browser(origin, stoppedApi);
    console.log("Withdrawal evidence: production Chromium/API/MCP static/planned, tax/OAS/RRIF, partial years, both bases, paging and saved isolation passed");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
