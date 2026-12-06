import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData, buildAnnualLedgerData } from "../src/domain/projection/presentation";
import { visibleLedgerColumns } from "../src/domain/projection/asset-evidence";
import { buildExplanation } from "../src/domain/explanations/build";
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic asset browser timed out");
}

export async function assetBrowser(origin: string, api: ProjectionResult, scenario = "saved") {
  const captureDirectory = process.env.ASSET_EVIDENCE_DIR;
  const observations: Array<Record<string, unknown>> = [];
  if (captureDirectory) await mkdir(captureDirectory, { recursive: true });
  const listener = createServer().listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const profile = await mkdtemp(join(tmpdir(), "asset-browser-"));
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
    const screenshot = async (name: string) => {
      if (!captureDirectory) return;
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      await writeFile(join(captureDirectory, name), Buffer.from(shot.data as string, "base64"));
    };
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.projections = []; const realFetch = window.fetch; window.fetch = async (...args) => { const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { window.projections.push({ request: JSON.parse(args[1].body), result: await r.clone().json() }); } return r; };` });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate('!!document.querySelector("#account-burndown-title") && window.projections.length > 0'), Boolean);
    assert.deepEqual(await evaluate('window.projections[0].result'), api, "Browser and normal API use identical saved inputs");
    const baseline = await (await fetch(`${origin}/api/v1/baseline/current`)).json();
    const exact = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const number = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), v => v === "true");
      await new Promise(resolve => setTimeout(resolve, 1800));
      const chart = buildAnnualChartData(api.inputs, api, mode);
      await evaluate(`document.querySelector('#accounts').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      const plot = await evaluate(`(() => {
        const chart = document.querySelector('[aria-labelledby="account-burndown-title"]');
        const line = chart.querySelector('.recharts-cartesian-grid-horizontal line').getBoundingClientRect();
        const box = chart.getBoundingClientRect(); return { x: line.x, width: line.width, y: box.y + box.height / 2 };
      })()`) as { x: number; width: number; y: number };
      const tooltips = [];
      for (let i = 0; i < chart.length; i++) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: plot.x + plot.width * (chart.length === 1 ? .5 : i / (chart.length - 1)), y: plot.y });
        const tooltip = await until(() => evaluate(`(() => {
          const t = document.querySelector('#accounts .recharts-tooltip-wrapper');
          return t && getComputedStyle(t).visibility === 'visible' ? { label: t.querySelector('.recharts-tooltip-label').textContent,
            values: [...t.querySelectorAll('.recharts-tooltip-item')].map(e => [e.querySelector('.recharts-tooltip-item-name').textContent, e.querySelector('.recharts-tooltip-item-value').textContent]) } : null;
        })()`), v => !!v && (v as { label: string }).label === chart[i].periodLabel) as { label: string; values: string[][] };
        const expected = [...api.inputs.accounts.map(a => [a.label, money.format(Number(chart[i][`account:${a.id}`]))]), ["Financial assets", money.format(chart[i].financialAssets)], ["Goal", money.format(chart[i].goal)]];
        assert.deepEqual(tooltip.values, expected.sort((a, b) => a[0].localeCompare(b[0])));
        tooltips.push(tooltip);
      }
      const milestones = await evaluate(`[...document.querySelectorAll('#accounts .milestone')].map(e => e.textContent)`);
      assert.deepEqual(milestones, api.annual.filter(p => p.milestones.length).map(p => `${p.calendarYear}: ${p.milestones.join(" · ")}`));
      assert.equal(await evaluate(`document.querySelectorAll('#accounts .recharts-reference-line').length`), Math.min(10, api.annual.filter(p => p.milestones.length).length));
      await screenshot(`${scenario}-${mode}-accounts.png`);
      const ledger = await evaluate(`(() => { const table = [...document.querySelectorAll('article')].find(a => a.textContent.includes('Inspectable projection ledger')).querySelector('table'); return { columns: [...table.querySelectorAll('thead th')].map(c => c.textContent), rows: [...table.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent)) }; })()`) as { columns: string[]; rows: string[][] };
      const columns = visibleLedgerColumns(api.inputs);
      assert.deepEqual(ledger.columns, columns.map(c => c.label));
      assert.deepEqual(ledger.rows, buildAnnualLedgerData(api.inputs, api, mode).map(row => columns.map(c => c.format === "currency" ? money.format(Number(row[c.key])) : c.format === "exactCurrency" ? exact.format(Number(row[c.key])) : String(row[c.key]))));
      await evaluate(`[...document.querySelectorAll('article')].find(a => a.textContent.includes('Inspectable projection ledger')).scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await evaluate(`window.scrollBy(0, -170)`);
      await screenshot(`${scenario}-${mode}-ledger.png`);
      await evaluate(`(() => { const shell = [...document.querySelectorAll('article')].find(a => a.textContent.includes('Inspectable projection ledger')).querySelector('.table-shell'); shell.scrollLeft = shell.scrollWidth; })()`);
      await screenshot(`${scenario}-${mode}-ledger-end.png`);
      const allocations = [];
      for (const year of [...new Set([api.annual[0].calendarYear, api.annual.at(-1)!.calendarYear])]) {
        await evaluate(`(() => { const input = document.querySelector('.allocation-slider input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${year}'); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await until(() => evaluate(`document.querySelector('#asset-allocation-title').textContent`), v => v === `Asset allocation in ${year}`);
        await new Promise(resolve => setTimeout(resolve, 1800));
        const point = api.annual.find(p => p.calendarYear === year)!;
        const positive = [{ name: "Cash", value: point[mode].allocation.cash }, { name: "Fixed income", value: point[mode].allocation.fixedIncome }, { name: "Equity", value: point[mode].allocation.equity }].filter(p => p.value > 0);
        const total = positive.reduce((n, p) => n + p.value, 0);
        await evaluate(`document.querySelector('[aria-labelledby="asset-allocation-title"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
        const labels = await until(() => evaluate(`[...document.querySelectorAll('[aria-labelledby="asset-allocation-title"] .recharts-pie-label-text')].map(e => e.textContent)`), v => Array.isArray(v) && v.length === positive.length);
        assert.deepEqual(labels, positive.map(p => `${p.name} ${Math.round(p.value / total * 100)}%`));
        await screenshot(`${scenario}-${mode}-allocation-${year}.png`);
        await evaluate(`[...document.querySelector('#asset-allocation-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
        await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
        const doc = buildExplanation("asset-allocation", { baseline, inputs: api.inputs, projection: api, displayMode: mode, overrides: {}, selectedAllocationYear: year });
        const rows = await evaluate(`[...document.querySelectorAll('.explanation-data-section tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent))`);
        assert.deepEqual(rows, doc.dataSections[0].rows.map(r => doc.dataSections[0].columns.map(c => typeof r[c.key] === "number" ? number.format(r[c.key] as number) : r[c.key])));
        allocations.push({ year, rows });
        await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);
      }
      observations.push({ mode, tooltips, milestones, ledger, allocations, matched: true });
    }
    if (scenario === "saved") {
      await evaluate(`location.hash = '#/fire-milestones'`);
      await until(() => evaluate(`!!document.querySelector('.fire-panel')`), Boolean);
      await evaluate(`[...document.querySelectorAll('.fire-panel button')].find(b => b.textContent.trim() === 'Calculate').click()`);
      await until(() => evaluate(`document.querySelectorAll('[data-milestone]').length`), v => Number(v) > 0);
      await screenshot(`${scenario}-temporary-fire.png`);
    }
    if (scenario === "saved") {
      await evaluate(`location.hash = '#/'`);
      await until(() => evaluate('!!document.querySelector("#account-burndown-title")'), Boolean);
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Planner Config').click()`);
    await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
    await evaluate(`(() => { const input = [...document.querySelectorAll('[role=dialog] input')].find(i => i.id.includes('regularPayment.amount')); if (!input) throw new Error('Mortgage control missing'); input.focus(); })()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await until(() => evaluate('window.projections.at(-1).result.annual'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.annual));
    }
    return { chromium: await send("Browser.getVersion"), viewport: { width: 1440, height: 1000 }, observations };
  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true });
  }
}
