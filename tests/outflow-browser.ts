import { cashNeedsColumns } from "../src/domain/projection/outflow-evidence";
import { tableCsvBrowser } from "./table-csv-browser";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { buildExplanation } from "../src/domain/explanations/build";
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic outflow browser timed out");
}

export async function outflowBrowser(origin: string, api: ProjectionResult, inflationPathYear?: number) {
  const captureDirectory = process.env.OUTFLOW_EVIDENCE_DIR;
  const observations: Array<Record<string, unknown>> = [];
  if (captureDirectory) await mkdir(captureDirectory, { recursive: true });
  const listener = createServer().listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const profile = await mkdtemp(join(tmpdir(), "outflow-browser-"));
  const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { env: { ...process.env, XDG_CONFIG_HOME: join(profile, "config"), XDG_CACHE_HOME: join(profile, "cache") }, stdio: "ignore" });
  const closed = once(chrome, "close");
  let ws: WebSocket | undefined;
  let csv: Awaited<ReturnType<typeof tableCsvBrowser>> | undefined;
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
    const screenshot = async (name: string) => {
      if (!captureDirectory) return;
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      await writeFile(join(captureDirectory, name), Buffer.from(shot.data as string, "base64"));
    };
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.projections = []; const realFetch = window.fetch; window.fetch = async (...args) => { const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { window.projections.push({ request: JSON.parse(args[1].body), result: await r.clone().json() }); } return r; };` });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate('!!document.querySelector("#annual-outflows-title") && window.projections.length > 0'), Boolean);
    assert.deepEqual(await evaluate('window.projections[0].result'), api, "Browser and normal API use identical saved inputs");
    csv = await tableCsvBrowser(send, evaluate, "cash-flow");
    const checkCashSummary = async (projection: ProjectionResult, mode: "real" | "nominal", stage: string) => {
      const exact = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
      for (const row of buildAnnualChartData(projection.inputs, projection, mode)) {
        await evaluate(`(() => { const select = document.querySelector('[aria-label="Cash-flow period"]'); select.value = '${row.year}'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await until(() => evaluate(`document.querySelector('#cash-uses-summary caption').textContent`), value => String(value).includes(String(row.year)));
        const point = projection.annual.find(point => point.calendarYear === row.year)!;
        const expectedPeriod = `${point.period.startDate} to ${point.period.endDate}${point.period.status === "partial_period" ? " · partial period" : ""}${point.rrif.periodStatus === "stopped_incomplete" ? " · projection stopped" : ""} · ${mode === "real" ? "today’s dollars" : "nominal dollars"} · active scenario`;
        assert.equal(await evaluate(`document.querySelector('#cash-sources-summary caption').textContent`), `Cash sources · ${expectedPeriod}`);
        assert.equal(await evaluate(`document.querySelector('#cash-uses-summary caption').textContent`), `Cash uses · ${expectedPeriod}`);
        const uses = await evaluate(`Array.from(document.querySelectorAll('#cash-uses-summary tbody tr'), r => Array.from(r.cells, c => c.innerText))`);
        assert.deepEqual(uses, cashNeedsColumns.map(({ key, label }) => [label, typeof row[key] === "number" ? exact.format(row[key]) : row[key]]));
        const sources = await evaluate(`Array.from(document.querySelectorAll('#cash-sources-summary tbody tr'), r => Array.from(r.cells, c => c.innerText))`);
        assert.deepEqual(sources, [
          ["Deposited employment income", row.employmentNetCash], ["CPP", row.cpp], ["OAS", row.oas], ["Pension", row.pension],
          ["Other external inflows", row.otherIncome], ["Cash withdrawals", row.cashWithdrawal], ["Non-registered withdrawals", row.nonRegisteredWithdrawal],
          ["RRSP / RRIF withdrawals", row.rrspWithdrawal], ["TFSA withdrawals", row.tfsaWithdrawal], ["Total cash sources", row.grossCashInflow],
        ].map(([label, amount]) => [label, exact.format(Number(amount))]));
        if (row.year === inflationPathYear) {
          const cells = Object.fromEntries(uses as string[][]);
          const unavailable = "Unavailable — use nominal dollars";
          const mortgage = point.nominal.liabilitySchedules[projection.inputs.liabilities[0].id];
          for (const key of ["requiredMortgagePayment", "essentialCashNeeds", "otherLiabilityCashPayment"]) {
            const label = cashNeedsColumns.find(column => column.key === key)!.label;
            const nominal = key === "otherLiabilityCashPayment" ? 0 : key === "essentialCashNeeds"
              ? point.nominal.outflows.essential + mortgage.regularPayment : mortgage.regularPayment;
            assert.equal(cells[label], mode === "real" ? unavailable : exact.format(nominal), `Independent ${key} path expectation`);
          }
          assert.equal(await evaluate(`document.body.innerText.includes('Mortgage cash breakdowns are unavailable')`), mode === "real");
        }
        observations.push({ stage, mode, year: row.year, sources, uses, matched: true });
      }
      const evidenceYear = inflationPathYear ?? projection.annual.find(point => point.nominal.outflows.liabilityLumpSumPrincipal > 0)?.calendarYear ?? projection.annual[0].calendarYear;
      await evaluate(`(() => { const select = document.querySelector('[aria-label="Cash-flow period"]'); select.value = '${evidenceYear}'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await until(() => evaluate(`document.querySelector('#cash-uses-summary caption').textContent`), value => String(value).includes(String(evidenceYear)));
      for (const width of [1440, 390]) {
        await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width === 390 });
        assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, `No page overflow at ${width}px`);
        for (const id of ["cash-sources-summary", "cash-uses-summary"]) {
          await evaluate(`document.querySelector('#${id}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
          assert.equal(await evaluate(`(() => { const t = document.querySelector('#${id}'); const r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && t.scrollWidth <= t.clientWidth; })()`), true, `Summary amounts fit ${width}px`);
          await screenshot(`${stage}-${mode}-${width}-${id}.png`);
        }
      }
      await csv!.check(`${stage}-${mode}`);
    };
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), v => v === "true");
      await checkCashSummary(api, mode, "saved");
      // Let Recharts finish its 1.5-second transition before retaining a frame.
      if (captureDirectory) await new Promise(resolve => setTimeout(resolve, 1800));
      await evaluate(`document.querySelector('[aria-labelledby="annual-outflows-title"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      const point = await evaluate(`(() => {
        const chart = document.querySelector('[aria-labelledby="annual-outflows-title"]');
        const tick = chart.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick')[2];
        const box = tick.getBoundingClientRect(), plot = chart.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: plot.y + plot.height / 2 };
      })()`) as { x: number; y: number };
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      const tooltip = await until(() => evaluate(`(() => {
        const t = document.querySelector('[aria-labelledby="annual-outflows-title"] .recharts-tooltip-wrapper');
        return t && getComputedStyle(t).visibility === 'visible' ? { label: t.querySelector('.recharts-tooltip-label').textContent,
          values: [...t.querySelectorAll('.recharts-tooltip-item')].map(e => [e.querySelector('.recharts-tooltip-item-name').textContent, e.querySelector('.recharts-tooltip-item-value').textContent]) } : null;
      })()`), Boolean) as { label: string; values: string[][] };
      const chartRow = buildAnnualChartData(api.inputs, api, mode).find(r => r.periodLabel === tooltip.label)!;
      assert.ok(chartRow);
      const expectedTooltip = Object.fromEntries([
        ["Essential", chartRow.essential], ["Discretionary", chartRow.discretionary], ["Dated events", chartRow.oneTime],
        ["Liability payments", chartRow.liabilityCashPayment], ["Additional cash tax", chartRow.tax], ["Cash-funded contributions", chartRow.contributions],
      ].map(([key, value]) => [key, money.format(Number(value))]));
      assert.deepEqual(Object.fromEntries(tooltip.values), expectedTooltip);
      await screenshot(`${mode}-tooltip.png`);
      const sections: Array<Record<string, unknown>> = [];
      await evaluate(`[...document.querySelector('#annual-outflows-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      const baseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
      const document = buildExplanation("annual-outflows", { baseline, inputs: api.inputs, projection: api,
        displayMode: mode, overrides: {}, selectedAllocationYear: api.annual[0].calendarYear });
      const number = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
      for (const section of document.dataSections) {
        const rows = await evaluate(`(() => {
          const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === ${JSON.stringify(section.title)});
          if (!section.open) section.querySelector('summary').click();
          return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
        })()`);
        const expected = section.rows.map(r => section.columns.map(c => typeof r[c.key] === "number" ? number.format(r[c.key] as number) : r[c.key]));
        assert.deepEqual(rows, expected.length ? expected : [["No records were available."]], `Every ${section.title} Explain cell matches normal API`);
        if (inflationPathYear && section.title === "Essential cash needs and other uses") {
          const pathRow = (rows as string[][]).find(row => row[0].includes(String(inflationPathYear)))!;
          assert.ok(pathRow, "Inflation-path period is shown in Explain");
          const otherIndex = section.columns.findIndex(column => column.key === "otherLiabilityCashPayment");
          assert.equal(pathRow[otherIndex], mode === "real" ? "Unavailable — use nominal dollars" : "0");
          const needsIndex = section.columns.findIndex(column => column.key === "essentialCashNeeds");
          if (mode === "real") assert.equal(pathRow[needsIndex], "Unavailable — use nominal dollars");
        }
        sections.push({ title: section.title, columns: section.columns, browserRows: rows, apiRows: expected, matched: true });
        if (captureDirectory && ["Data behind this chart", "Cash-funded contributions by period"].includes(section.title)) {
          await evaluate(`(() => {
            const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === ${JSON.stringify(section.title)});
            section.scrollIntoView({ block: 'start', behavior: 'instant' });
            const cell = section.querySelector(${JSON.stringify(section.title === 'Data behind this chart' ? 'thead th:last-child' : 'thead th:first-child')});
            cell.scrollIntoView({ block: 'nearest', inline: ${JSON.stringify(section.title === 'Data behind this chart' ? 'end' : 'start')}, behavior: 'instant' });
          })()`);
          await screenshot(`${mode}-${section.title === "Data behind this chart" ? "total" : "cash-contributions"}.png`);
        }
      }
      observations.push({ mode, tooltip, apiTooltip: expectedTooltip, sections, matched: true });
      await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);
    }
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Planner Config').click()`);
    await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
    await evaluate(`(() => { const input = [...document.querySelectorAll('[role=dialog] input')].find(i => i.id.includes('regularPayment.amount')); if (!input) throw new Error('Mortgage control missing'); input.focus(); })()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await until(() => evaluate('window.projections.at(-1).result.annual'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.annual));
    await evaluate(`document.querySelector('[aria-label="Close planner configuration"]').click()`);
    const changed = await evaluate('window.projections.at(-1).result') as ProjectionResult;
    await until(() => evaluate('!!document.querySelector("#cash-uses-summary")'), Boolean);
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), value => value === "true");
      await checkCashSummary(changed, mode, "temporary");
    }
    csv.assertCoverage(["cash-sources", "cash-uses"]);
    return { chromium: await send("Browser.getVersion"), viewport: { width: 1440, height: 1000 }, observations };
  } finally {
    await csv?.close();
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
