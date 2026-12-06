import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectionResult } from "../src/domain/projection/types";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { liabilityExplainRow } from "../src/domain/projection/home-liability-evidence";
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic comparison browser timed out");
}

export async function homeLiabilityBrowser(origin: string, api: ProjectionResult) {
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
    await until(() => evaluate('!!document.querySelector("#liability-schedule-title") && window.projections.length > 0'), Boolean);
    assert.deepEqual(await evaluate('window.projections[0].result'), api, "Browser and normal API use identical saved inputs");
    for (const mode of ["real", "nominal"] as const) {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${mode === "real" ? "Adjusted for inflation" : "Future dollar amounts"}').click()`);
      await until(() => evaluate(`document.querySelector('[aria-label="Dollar display"] button:nth-child(${mode === "real" ? 1 : 2})').getAttribute('aria-pressed')`), v => v === "true");
      const figures = await evaluate(`[...document.querySelectorAll('[aria-label="Supporting retirement figures"] article')].map(a => a.querySelector('strong').textContent)`) as string[];
      assert.equal(figures[1], money.format(api.retirementSnapshot[mode].balances.homeEquity));
      assert.equal(figures[2], money.format(api.retirementSnapshot[mode].balances.totalLiabilities));
      await evaluate(`document.querySelector('[aria-labelledby="liability-schedule-title"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      const point = await evaluate(`(() => {
        const chart = document.querySelector('[aria-labelledby="liability-schedule-title"]');
        const tick = chart.querySelector('.recharts-xAxis .recharts-cartesian-axis-tick');
        const box = tick.getBoundingClientRect(), plot = chart.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: plot.y + plot.height / 2 };
      })()`) as { x: number; y: number };
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      const tooltip = await until(() => evaluate(`(() => {
        const t = document.querySelector('[aria-labelledby="liability-schedule-title"] .recharts-tooltip-wrapper');
        return t && getComputedStyle(t).visibility === 'visible' ? { label: t.querySelector('.recharts-tooltip-label').textContent,
          values: [...t.querySelectorAll('.recharts-tooltip-item')].map(e => [e.querySelector('.recharts-tooltip-item-name').textContent, e.querySelector('.recharts-tooltip-item-value').textContent]) } : null;
      })()`), Boolean) as { label: string; values: string[][] };
      const chartRow = buildAnnualChartData(api.inputs, api, mode).find(r => r.year === Number(tooltip.label))!;
      assert.ok(chartRow);
      assert.deepEqual(Object.fromEntries(tooltip.values), { "Home equity": money.format(chartRow.homeEquity), "Mortgage balance": money.format(chartRow.mortgageBalance), "Total liabilities": money.format(chartRow.totalLiabilities) });
      await evaluate(`[...document.querySelector('#liability-schedule-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      const rows = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'Annual liability schedule');
        if (!section.open) section.querySelector('summary').click();
        return [...section.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
      })()`);
      const number = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
      assert.deepEqual(rows, api.annual.flatMap(p => api.inputs.liabilities.filter(l => l.openingBalance > 0).map(l =>
        Object.values(liabilityExplainRow(api.inputs, p, mode, l.id, l.label)).map(v => typeof v === "number" ? number.format(v) : v))), "Every liability Explain cell matches shared API/MCP rows");
      const terms = await evaluate(`(() => {
        const section = [...document.querySelectorAll('.explanation-data-section')].find(e => e.querySelector('summary').textContent === 'Dated mortgage terms (nominal payments)');
        if (!section.open) section.querySelector('summary').click();
        return [...section.querySelectorAll('tbody tr')].map(r => r.lastElementChild.textContent);
      })()`);
      assert.deepEqual(terms, [1150, 1350, 1300].map(v => number.format(v)), "Contract terms remain nominal in both display modes");
      await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);
    }
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Planner Config').click()`);
    await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
    await evaluate(`(() => { const input = [...document.querySelectorAll('[role=dialog] input')].find(i => i.id.includes('regularPayment.amount')); if (!input) throw new Error('Mortgage control missing'); input.focus(); })()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await until(() => evaluate('window.projections.at(-1).result.annual'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.annual));
  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true });
  }
}
