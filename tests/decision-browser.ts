import { tableCsvBrowser } from "./table-csv-browser";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComparisonScenarioConfig } from "../src/config/types";
import type { ProjectionInputs } from "../src/domain/projection/types";
export type BrowserDecision = { request: { inputs: ProjectionInputs } & Record<string, unknown>; result: Record<string, unknown>; comparison?: ComparisonScenarioConfig; variant?: string; selection?: { kind: "matrix" | "mitigation"; item: number } };
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic retirement browser timed out");
}

export async function decisionBrowser(origin: string, verify: (record: BrowserDecision, rendered: { text: string; tables: string[][][] }, temporary: boolean) => Promise<void>, variant = "funded", includeTemporary = true) {
  const captureDirectory = process.env.DECISION_EVIDENCE_DIR;
  if (captureDirectory) await mkdir(captureDirectory, { recursive: true });
  const listener = createServer().listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const profile = await mkdtemp(join(tmpdir(), "retirement-browser-"));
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
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.projections = []; const realFetch = window.fetch; window.fetch = async (...args) => { const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { window.projections.push({ request: JSON.parse(args[1].body), result: await r.clone().json() }); } return r; };` });

    await send("Page.navigate", { url: origin });
    await until(() => evaluate('window.projections.some(p => p.result.annual)'), Boolean);
    const click = async (selector: string, text: string) => evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) throw Error('Button unavailable: '+${JSON.stringify(text)}); b.click(); })()`);
    if (process.env.TABLE_CSV_EVIDENCE_DIR) {
      csv = await tableCsvBrowser(send, evaluate, variant);
      await csv.dashboard('saved-real');
      if (variant === 'taxable') { csv.assertCoverage(['withdrawal-comparison', 'annual-spendable-cash', 'taxable-accounts']); return; }
      if (variant === "funded") {
        await click('.segmented button', 'Future dollar amounts');
        await csv.dashboard('saved-nominal');
        await evaluate(`(() => { const input = document.querySelector('input[type="range"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, input.min); input.dispatchEvent(new Event('input', {bubbles:true})); })()`);
        await csv.dashboard('changed-allocation-year');
        await click('.segmented button', 'Adjusted for inflation');
      }
    }
    let comparison: ComparisonScenarioConfig | undefined;
    if (variant === "comparison-edited") {
      await evaluate(`location.hash = '/overview'`);
      await until(() => evaluate(`!!document.querySelector('[aria-labelledby="comparison-heading"]')`), Boolean);
      await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
      await evaluate(`(() => { const label = [...document.querySelectorAll('[aria-labelledby="comparison-heading"] label')].find(l => l.textContent.startsWith('Annual gross pay today')); const input = label.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '56000'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const record = await until(() => evaluate(`window.projections.findLast(p => p.request.scenarioComparison?.[0]?.careerTransition?.phases[0]?.employment?.annualGrossToday === 56000)`), Boolean) as { request: { scenarioComparison: ComparisonScenarioConfig[] } };
      comparison = record.request.scenarioComparison[0];
      // The fetch recorder observes the response before React renders its results.
      await until(() => evaluate(`!![...document.querySelectorAll('[aria-labelledby="comparison-heading"] button')].find(b => b.textContent.trim() === 'Use Synthetic selected career across planner views' && !b.disabled && b.checkVisibility())`), Boolean);
      await click('[aria-labelledby="comparison-heading"] button', 'Use Synthetic selected career across planner views');
      await until(() => evaluate(`document.body.innerText.includes('Synthetic selected career')`), Boolean);
      await csv?.dashboard('changed-configured-scenario');
    }
    const run = async (page: string, key: string, selector: string, button: string, temporary: boolean) => {
      await evaluate(`location.hash = ${JSON.stringify('/' + page)}`);
      await until(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), Boolean);
      await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
      const before = await evaluate('window.projections.length') as number;
      await click(`${selector} button`, button);
      const record = await until(() => evaluate(`window.projections.slice(${before}).find(p => p.request[${JSON.stringify(key)}])`), Boolean) as BrowserDecision;
      await until(() => evaluate(`![...document.querySelectorAll(${JSON.stringify(selector + ' button')})].some(b => b.disabled && b.textContent.trim() === ${JSON.stringify(button)})`), Boolean);
      await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
      const rendered = await evaluate(`({ text: document.querySelector(${JSON.stringify(selector)}).innerText, tables: [...document.querySelectorAll(${JSON.stringify(selector + ' table')})].map(t => [...t.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent))) })`) as { text: string; tables: string[][][] };
      await verify({ ...record, variant, comparison }, rendered, temporary);
      await csv?.check(`${key}-${temporary ? "temporary" : "saved"}`);
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await screenshot(`${variant}-${temporary ? 'temporary' : 'saved'}-${key}.png`);
      if (key === "riskResilience") {
        for (const [kind, index] of [["matrix", 1], ["mitigation", 3]] as const) {
          await evaluate(`(() => { const buttons = ${kind === "matrix" ? "[...document.querySelectorAll('.risk-matrix table button')]" : "[...document.querySelectorAll('[aria-labelledby=\"risk-heading\"] details table button')]"}; buttons[${index}].click(); })()`);
          await until(() => evaluate(`document.querySelector(${JSON.stringify(selector)}).innerText.includes('Showing:')`), Boolean);
          const selectedRendered = await evaluate(`({ text: document.querySelector(${JSON.stringify(selector)}).innerText, tables: [...document.querySelectorAll(${JSON.stringify(selector + ' table')})].map(t => [...t.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent))) })`) as { text: string; tables: string[][][] };
          await verify({ ...record, variant, comparison, selection: { kind, item: index + 1 } }, selectedRendered, temporary);
          await csv?.check(`risk-selected-${kind}-${temporary}`);
          await screenshot(`${variant}-${temporary ? 'temporary' : 'saved'}-risk-${kind}.png`);
        }
      }

    };
    for (const temporary of includeTemporary ? [false, true] : [false]) {
      if (temporary) {
        await evaluate(`location.hash = '/career-independence'`);
        await until(() => evaluate(`!![...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Use this temporary plan across all pages')`), Boolean);
        await click('button', 'Use this temporary plan across all pages');
        await until(() => evaluate(`document.body.innerText.includes('Shared temporary plan') || document.body.innerText.includes('Job at age')`), Boolean);
      } else {
        await run('career-independence', 'jobEvaluation', '[aria-labelledby="income-heading"]', 'Calculate', false);
      }
      await run('spending-capacity', 'spendingCapacity', '.capacity-panel', 'Calculate', temporary);
      await run('fire-milestones', 'careerFire', '.career-fire', 'Compare careers', temporary);
      await run('fire-milestones', 'fireMilestones', '[aria-labelledby="goal-fire-heading"]', 'Calculate', temporary);
      await run('risk-resilience', 'riskResilience', '[aria-labelledby="risk-heading"]', 'Calculate', temporary);
      if (temporary) await csv?.dashboard('temporary-job');
    }
    if (csv && variant === "funded") {
      await evaluate(`location.hash = '/career-independence'`);
      await until(() => evaluate(`!!document.querySelector('[aria-labelledby="income-heading"]')`), Boolean);
      await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
      await click('[aria-labelledby="income-heading"] button', 'Advanced settings');
      await evaluate(`(() => { const label = [...document.querySelectorAll('label')].find(l => l.textContent.includes('Show required-salary chart')); label.querySelector('input').click(); })()`);
      await click('button', '×');
      const before = await evaluate('window.projections.length') as number;
      await click('[aria-labelledby="income-heading"] button', 'Calculate');
      await until(() => evaluate(`window.projections.slice(${before}).some(p => p.request.employmentIncome)`), Boolean);
      await until(() => evaluate(`!!document.querySelector('[aria-labelledby="income-heading"] table')`), Boolean);
      await csv.check('career-income-curve');
      await evaluate(`location.hash = '/overview'`);
      await until(() => evaluate(`!!document.querySelector('[aria-label="Retirement decision"]')`), Boolean);
      await click('[aria-label="Retirement decision"] button', 'Check retirement budget');
      await until(() => evaluate(`!!document.querySelector('[aria-label="Retirement decision"] table')`), Boolean);
      await csv.check('retirement-readiness');
      csv.assertCoverage();
    }
  } finally {
    await csv?.close();
    ws?.close(); chrome.kill('SIGTERM'); await closed;
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
