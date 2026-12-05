import { readReserve, verifyReserve } from "./reserve-evidence-http";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { surplusExplainRows } from "../src/domain/projection/surplus-evidence";
import { readRrif, verifyRrif } from "./rrif-evidence-http";
import { rrifAmounts, rrifClosingValue, rrifExplainRows } from "../src/domain/projection/rrif-evidence";
import { annualTaxAmounts, annualTaxExplainRows } from "../src/domain/projection/annual-tax-evidence";
import type { savedAnnualTaxEvidence } from "../src/mcp/annual-tax-evidence";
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
import { taxableAmounts, taxableAmountFields, taxableExplainRows } from "../src/domain/projection/taxable-evidence";
import type { savedTaxableEvidence } from "../src/mcp/taxable-evidence";
type Page = ReturnType<typeof savedTaxableEvidence>;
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
    await until(() => evaluate('!!document.querySelector("#taxable-account-values-title") && window.projections.length > 0'), Boolean);
    const actual = await evaluate('window.projections[0].result') as ProjectionResult;
    assert.deepEqual(actual, api, "Browser/normal API projection parity");
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), v => v === "true");
      await evaluate(`(() => { const details = document.querySelector('#rrif-withdrawal-details-title').closest('details'); if (!details.open) details.querySelector('summary').click(); })()`);
      assert.equal(await evaluate('document.querySelector("#rrif-withdrawal-details-title").getBoundingClientRect().height > 0'), true);
      const rrif = api.rrif.annual.at(-1)!, rrifValues = rrifAmounts(rrif, mode);
      const rrifDetails = await evaluate('[...document.querySelector("#rrif-withdrawal-details-title").parentElement.querySelectorAll("dd")].map(c => c.textContent)');
      assert.deepEqual(rrifDetails, [String(api.rrif.conversionAge), String(rrif.calendarYear),
        ...[rrifValues.openingFairMarketValue, rrifValues.minimumRequired, rrifValues.ordinaryWithdrawals,
          rrifValues.forcedDecemberWithdrawal, rrifValues.remainingMinimum, rrifClosingValue(api, rrif.calendarYear, mode)!].map(v => money.format(v))], "RRIF Plan details match API/MCP in both bases");
      const latestTax = api.taxation.annual.at(-1)!;
      assert.equal(latestTax.mode, "canadian_annual");
      if (latestTax.mode !== "canadian_annual") throw new Error("Expected Canadian evidence");
      const amounts = annualTaxAmounts(latestTax), detail = amounts.progressive!;
      const percent = new Intl.NumberFormat("en-CA", { style: "percent", maximumFractionDigits: 1 });
      const taxValues = await evaluate('[...document.querySelector("#tax-income-title").closest(".plan-details-content").querySelectorAll("dd")].map(c => c.textContent)');
      assert.deepEqual(taxValues, [String(latestTax.taxYear),
        ...[detail.taxableIncome, detail.eligibleCanadianDividends, detail.capitalGains, detail.capitalLosses,
          detail.federalTax, detail.ontarioTax, ...(detail.ontarioSurtax !== 0 ? [detail.ontarioSurtax] : []),
          detail.ontarioHealthPremium, detail.oasRecoveryTax, detail.totalEstimatedTax].map(v => money.format(v)),
        percent.format(amounts.effectiveTaxRate),
        ...[detail.totalEstimatedTax, detail.alreadyReflectedTax, detail.additionalTaxPaidByProjection,
          detail.eligibleDividendGrossUp, detail.taxableEligibleDividends, detail.federalDividendTaxCredit,
          detail.ontarioDividendTaxCredit, detail.taxableCapitalGain, detail.currentYearExcessCapitalLoss].map(v => money.format(v))],
        "All annual tax Plan details remain nominal in either display basis");
      const latest = api.nonRegisteredTaxation.annual.at(-1)!;
      const expected = taxableAmounts(latest, mode);
      const fields = ["openingMarketValue", "closingMarketValue", "openingAdjustedCostBase", "closingAdjustedCostBase", "interestDistributions", "eligibleCanadianDividends", "foreignIncomeDistributions", "capitalGainDistributions", "dispositionProceeds", "adjustedCostBaseDisposed", "realizedCapitalGains", "realizedCapitalLosses", "closingUnrealizedGainOrLoss"] as const;
      const values = await evaluate('[...document.querySelector("#taxable-account-values-title").closest(".plan-details-content").querySelectorAll("dd")].map(c => c.textContent)');
      assert.deepEqual(values, fields.map(f => money.format(expected[f])), "Every taxable summary cell matches API/MCP numeric source");
      const accounts = await evaluate('[...document.querySelector("#taxable-account-evidence-title").parentElement.querySelectorAll("tbody tr")].map(r => [...r.querySelectorAll("td")].map(c => c.textContent))');
      assert.deepEqual(accounts, latest.accounts.map(r => { const amounts = taxableAmounts(r, mode); return ["openingMarketValue", "openingAdjustedCostBase", "closingMarketValue", "closingAdjustedCostBase"].map(k => money.format(amounts[k as keyof typeof amounts])); }));
      await evaluate(`[...document.querySelectorAll('.plan-detail-explanation-heading')].find(e => e.textContent.includes('About this tax estimate')).querySelector('button.explain-control').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      const explain = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'Non-registered return and adjusted-cost-base evidence');
        return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
      })()`);
      const number = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
      assert.deepEqual(explain, taxableExplainRows(api).map(r => Object.values(r).map(v => number.format(v))), "Explain remains native nominal in both display modes");
      const taxExplain = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'Annual tax evidence');
        return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
      })()`);
      assert.deepEqual(taxExplain, annualTaxExplainRows(api).map(r => Object.values(r).map(v => typeof v === "number" ? number.format(v) : v)), "Every annual Explain tax cell matches nominal API/MCP evidence");
      const rrifExplain = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'RRIF lifecycle and minimum evidence');
        if (!section.open) section.querySelector('summary').click();
        return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
      })()`);
      assert.deepEqual(rrifExplain, rrifExplainRows(api).map(r => Object.values(r).map(v => typeof v === "number" ? number.format(v) : v)), "RRIF Explain remains nominal in both bases");
      await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);
      await evaluate(`document.querySelector('[aria-labelledby="surplus-allocation-title"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      const point = await evaluate(`(() => {
        const chart = document.querySelector('[aria-labelledby="surplus-allocation-title"]');
        const tick = chart.querySelector('.recharts-xAxis .recharts-cartesian-axis-tick');
        const box = tick.getBoundingClientRect(), plot = chart.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: plot.y + plot.height / 2 };
      })()`) as { x: number; y: number };
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      const tooltip = await until(() => evaluate(`(() => {
        const t = document.querySelector('[aria-labelledby="surplus-allocation-title"] .recharts-tooltip-wrapper');
        return t && getComputedStyle(t).visibility === 'visible' ? { label: t.querySelector('.recharts-tooltip-label').textContent,
          values: [...t.querySelectorAll('.recharts-tooltip-item')].map(e => [e.querySelector('.recharts-tooltip-item-name').textContent, e.querySelector('.recharts-tooltip-item-value').textContent]) } : null;
      })()`), Boolean) as { label: string; values: string[][] };
      const chartRow = buildAnnualChartData(api.inputs, api, mode).find(r => r.periodLabel === tooltip.label)!;
      assert.ok(chartRow);
      assert.deepEqual(Object.fromEntries(tooltip.values), {
        "Reserve plan retained": money.format(chartRow.reserveCashRetained), "Reserve plan invested": money.format(chartRow.reservePlanRedirected),
        "Unplanned cash retained": money.format(chartRow.unplannedCashRetained), "Unplanned cash swept": money.format(chartRow.unplannedCashSwept),
        "Operating cash target": money.format(chartRow.operatingCashTarget), "Active reserve target": money.format(chartRow.surplusReserveTarget),
      }, "Production reserve tooltip matches API and MCP annual evidence");
      await evaluate(`[...document.querySelector('#surplus-allocation-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      const reserveExplain = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'Annual explicit savings and retained cash');
        if (!section.open) section.querySelector('summary').click();
        return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
      })()`);
      assert.deepEqual(reserveExplain, surplusExplainRows(buildAnnualChartData(api.inputs, api, mode)).map(r => Object.values(r).map(v => typeof v === "number" ? number.format(v) : v)), "Every annual reserve Explain cell matches API/MCP in both bases");
      await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);

    }

    const assumptionText = await evaluate('document.body.textContent') as string;
    const percent = new Intl.NumberFormat("en-CA", { style: "percent", maximumFractionDigits: 2 });
    for (const account of api.nonRegisteredTaxation.accounts) {
      const yields = account.annualDistributionYields!;
      assert.ok(assumptionText.includes(`Opening ACB ${money.format(account.openingAdjustedCostBase!)} · interest ${percent.format(yields.interest)} · eligible dividends ${percent.format(yields.eligibleCanadianDividends)} · foreign income ${percent.format(yields.foreignIncome)} · capital-gain distributions ${percent.format(yields.capitalGains)}`));
    }
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Planner Config').click()`);
    await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
    await evaluate('document.querySelector("[role=dialog] input[type=range]").focus()');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await until(() => evaluate('window.projections.at(-1).result.nonRegisteredTaxation'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.nonRegisteredTaxation));
    await until(() => evaluate('window.projections.at(-1).result.taxation'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.taxation));
    await evaluate('document.querySelector("#drawer-rrifConversionAge").focus()');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await until(() => evaluate('window.projections.at(-1).result.rrif'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.rrif));
  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

export async function verifyTaxableEvidence(origin: string, active: string, fixturePath: string, client: Client) {
  const original = await readFile(active, "utf8"), originalFixture = await readFile(fixturePath, "utf8");
  const config = parse(original), fixture = JSON.parse(originalFixture);
  const read = async (args: Record<string, unknown>): Promise<Page> => {
    const response = await client.callTool({ name: "saved_taxable_evidence", arguments: args });
    assert.ok(!response.isError, JSON.stringify(response));
    assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
    for (const marker of ["synthetic-private", "manual:", "plaid:", "projectionInputs", "sourceDescription", "accountId", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
    return response.structuredContent as Page;
  };
  const readTax = async (args: Record<string, unknown>) => {
    const response = await client.callTool({ name: "saved_annual_tax_evidence", arguments: args });
    assert.ok(!response.isError, JSON.stringify(response));
    assert.ok(Buffer.byteLength(JSON.stringify(response)) < 32768);
    for (const marker of ["synthetic-private", "manual:", "plaid:", "projectionInputs", "sourceDescription", "accountId", "synthetic-lunch-token"]) assert.ok(!JSON.stringify(response).includes(marker));
    return response.structuredContent as ReturnType<typeof savedAnnualTaxEvidence>;
  };
  try {
    assert.equal((await read({ view: "summary" })).status, "unavailable_compatibility");
    const flat = await readTax({ view: "summary" });
    assert.equal(flat.taxationMode, "flat_compatibility");
    assert.equal((flat.rows[0] as { progressive: unknown }).progressive, null);
    assert.equal(typeof (flat.rows[0] as { projectionFundedTax: unknown }).projectionFundedTax, "number");
    const initial = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
    const now = new Date(initial.projectionInputs.startDate);
    config.accountMappings["manual:synthetic-primary-mortgage"] = { include: false, type: "exclude" };
    config.employmentIncomePhases[0].annualNetCashToday = 76500;
    config.registeredRoom.rrsp.availableAtStart = 300000;
    config.assumptions.pensionAnnualIncome = 0;
    config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026, futureIndexingRate: .02, pensionIncomeCreditEligible: true,
      openingTaxYearBeforeProjectionMonth: { calendarYear: now.getUTCFullYear(), throughMonth: now.getUTCMonth(), income: { employment: 91700, cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0, interest: 0, eligibleCanadianDividends: 0, foreignIncome: 0, capitalGains: 0, capitalLosses: 0 } } };
    config.nonRegisteredTaxation = { mode: "simplified_canadian", accounts: [] };
    fixture.accounts.forEach((a: { to_base: number }) => { a.to_base = 200000; });
    for (let i = 1; i <= 2; i++) {
      const id = `synthetic-private-taxable-${i}`;
      config.accountMappings[`manual:${id}`] = { include: true, type: "non_registered", roles: i === 1 ? ["personal_taxable"] : [], withdrawalPriority: i };
      fixture.accounts.push({ source: "manual", id, name: `synthetic-private-label-${i}`, display_name: null, to_base: i === 1 ? 200000 : 1000000, status: "active", balance_as_of: initial.projectionInputs.startDate, balance_last_update: initial.projectionInputs.startDate });
      config.nonRegisteredTaxation.accounts.push({ accountId: `manual:${id}`, openingAdjustedCostBase: { amount: i === 1 ? 100000 : 1500000, effectiveDate: initial.projectionInputs.startDate, sourceDescription: "synthetic-private-cost-evidence" }, annualDistributionYields: { interest: .005, eligibleCanadianDividends: .01, foreignIncome: .002, capitalGains: .003 } });
    }
    config.retirementDrawdown = { strategy: "static_priority", annualSpendableCashTargetToday: 60000 };
    await writeFile(fixturePath, JSON.stringify(fixture));
    await writeFile(active, stringify(config));
    const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
    assert.equal(baselineResponse.status, 200, await baselineResponse.clone().text());
    const baseline = await baselineResponse.json();
    const response = await fetch(`${origin}/api/v1/projections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: baseline.projectionInputs }) });
    assert.equal(response.status, 200, await response.clone().text());
    const api: ProjectionResult = await response.json(), annual = api.nonRegisteredTaxation.annual;
    assert.equal(annual[0].periodStatus, "partial_period");
    assert.ok(annual.some(r => r.totalDistributions > 0));
    assert.ok(annual.some(r => r.dispositionProceeds > 0));
    assert.ok(annual.at(-1)!.closingMarketValue > 0);
    assert.notEqual(annual.at(-1)!.closingMarketValue, annual.at(-1)!.closingMarketValueToday);
    for (const mode of ["real", "nominal"] as const) {
      const summary = await read({ view: "summary", mode });
      for (const f of taxableAmountFields) assert.equal((summary.rows[0] as unknown as Record<string, unknown>)[f], taxableAmounts(annual.at(-1)!, mode)[f]);
      for (const view of ["annual", "accounts"] as const) {
        const first = await read({ view, mode }), rows = [...first.rows]; let next = first.nextOffset;
        while (next !== null) { const page = await read({ view, mode, offset: next, evidenceFingerprint: first.evidenceFingerprint }); rows.push(...page.rows); next = page.nextOffset; }
        const raw = view === "annual" ? annual : annual.flatMap(r => r.accounts);
        assert.equal(rows.length, raw.length);
        rows.forEach((r, i) => { for (const f of taxableAmountFields) assert.equal((r as unknown as Record<string, unknown>)[f], taxableAmounts(raw[i], mode)[f]); });
        const year = annual[1].calendarYear;
        const selected = await read({ view, mode, fromYear: year, throughYear: year, ...(view === "accounts" ? { account: 2 } : {}) });
        assert.equal(selected.rows.length, 1);
      }
    }
    for (const row of [taxableExplainRows(api)[0], taxableExplainRows(api).at(-1)!]) {
      const page = await read({ view: "explain", fromYear: row.year, throughYear: row.year });
      assert.equal(page.mode, "nominal");
      for (const [key, value] of Object.entries(row)) assert.equal((page.rows[0] as unknown as Record<string, unknown>)[key], value);
    }
    const taxFirst = await readTax({ view: "annual" }), taxRows = [...taxFirst.rows];
    let taxNext = taxFirst.nextOffset;
    assert.equal(taxNext, 4);
    while (taxNext !== null) {
      const page = await readTax({ view: "annual", offset: taxNext, evidenceFingerprint: taxFirst.evidenceFingerprint });
      taxRows.push(...page.rows); taxNext = page.nextOffset;
    }
    assert.equal(taxRows.length, api.taxation.annual.length);
    taxRows.forEach((r, i) => { for (const [key, value] of Object.entries(annualTaxAmounts(api.taxation.annual[i]))) assert.deepEqual((r as unknown as Record<string, unknown>)[key], value); });
    assert.ok(api.taxation.annual.some(t => t.mode === "canadian_annual" && t.fullAnnualTax.totals.oasRecoveryTax > 0));
    const firstTax = api.taxation.annual[0];
    assert.equal(firstTax.mode, "canadian_annual");
    if (firstTax.mode === "canadian_annual") {
      assert.ok(firstTax.openingIncome.employment > 0);
      assert.ok(firstTax.embeddedIncome.employment > firstTax.openingIncome.employment);
      assert.ok(firstTax.fullAnnualTax.incomeAdjustments.taxableEligibleDividends > 0);
    }
    for (const row of annualTaxExplainRows(api)) {
      const page = await readTax({ view: "explain", fromYear: row.year, throughYear: row.year });
      assert.deepEqual((page.rows[0] as { explain: unknown }).explain, row);
    }
    const taxSummary = await readTax({ view: "summary" });
    for (const [key, value] of Object.entries(annualTaxAmounts(api.taxation.annual.at(-1)!))) assert.deepEqual((taxSummary.rows[0] as unknown as Record<string, unknown>)[key], value);
    assert.equal((await readTax({ view: "annual", fromYear: 2300 })).status, "no_matching_evidence");
    const changedSelection = await client.callTool({ name: "saved_annual_tax_evidence", arguments: { view: "summary", evidenceFingerprint: taxFirst.evidenceFingerprint } });
    assert.equal(changedSelection.isError, true);
    const assumptions = await read({ view: "assumptions" });
    assert.deepEqual(assumptions.rows, api.nonRegisteredTaxation.accounts.map(r => ({
      account: api.inputs.accounts.filter(a => a.type === "non_registered").findIndex(a => a.id === r.accountId) + 1,
      openingAdjustedCostBase: r.openingAdjustedCostBase, effectiveDate: api.inputs.startDate,
      annualDistributionYields: r.annualDistributionYields,
    })));
    assert.equal((await read({ view: "accounts", account: 999 })).status, "no_matching_evidence");
    const first = await read({ view: "accounts" }), saved = await readFile(active, "utf8");
    const rrifFirst = await verifyRrif(client, api);
    const reserveFirst = await verifyReserve(client, api);
    await browser(origin, api);
    assert.equal(await readFile(active, "utf8"), saved);
    assert.deepEqual(await read({ view: "accounts" }), first, "Temporary browser override leaves saved MCP unchanged");
    assert.deepEqual(await readTax({ view: "annual" }), taxFirst, "Temporary browser tax override leaves saved tax MCP unchanged");
    assert.deepEqual(await readRrif(client, { view: "accounts" }), rrifFirst, "Temporary browser changes preserve saved RRIF evidence");
    assert.deepEqual(await readReserve(client, { view: "annual" }), reserveFirst, "Temporary browser edits preserve saved reserve evidence");
    config.assumptions.nonRegisteredReturn += .001;
    await writeFile(active, stringify(config));
    const stale = await client.callTool({ name: "saved_taxable_evidence", arguments: { view: "accounts", offset: 8, evidenceFingerprint: first.evidenceFingerprint } });
    assert.equal(stale.isError, true);
    assert.ok(JSON.stringify(stale).includes("selection changed"));
    const staleTax = await client.callTool({ name: "saved_annual_tax_evidence", arguments: { view: "annual", offset: 4, evidenceFingerprint: taxFirst.evidenceFingerprint } });
    assert.equal(staleTax.isError, true);
    assert.ok(JSON.stringify(staleTax).includes("selection changed"));
    const staleRrif = await client.callTool({ name: "saved_rrif_evidence", arguments: { view: "accounts", offset: 4, evidenceFingerprint: rrifFirst.evidenceFingerprint } });
    assert.equal(staleRrif.isError, true);
    const staleReserve = await client.callTool({ name: "saved_reserve_evidence", arguments: { view: "annual", offset: 4, evidenceFingerprint: reserveFirst.evidenceFingerprint } });
    assert.equal(staleReserve.isError, true);
    delete config.rrifMinimumWithdrawals;
    await writeFile(active, stringify(config));
    assert.equal((await readRrif(client, { view: "summary" })).status, "unavailable_compatibility");
    assert.deepEqual((await readRrif(client, { view: "accounts" })).rows, []);
    console.log("PASS: RRIF production Chromium/API/MCP Plan details in both bases, nominal Explain, lifecycle/account evidence, partial years, true-up, pagination, privacy, stale selection/source, compatibility and temporary browser isolation.");
    console.log("PASS: annual tax production Chromium/API/MCP Plan details and Explain parity, nominal basis, funded bridge, opening/embedded income, OAS, pagination, flat/missing years and saved isolation.");
    console.log("PASS: taxable production Chromium/API/MCP summary, account table, nominal Explain, partial periods, distributions/dispositions, aliases, pagination, stale saved input and temporary override isolation.");
  } finally { await writeFile(active, original); await writeFile(fixturePath, originalFixture); }
}
