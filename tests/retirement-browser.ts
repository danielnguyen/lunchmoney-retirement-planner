import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectionResult } from "../src/domain/projection/types";
import type { calculateRetirementReadiness } from "../src/domain/projection/fire-milestones";
import type { savedRetirementEvidence } from "../src/mcp/retirement-evidence";
import { formatOverviewDate } from "../src/domain/projection/outlook-presentation";
import { readinessSpendingRows, readinessStatusLabel } from "../src/domain/projection/readiness-presentation";
type Readiness = ReturnType<typeof calculateRetirementReadiness>;
type Outlook = Extract<ReturnType<typeof savedRetirementEvidence>, { supportingSnapshot: unknown }>;
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean): Promise<T> {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* startup or render pending */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Synthetic retirement browser timed out");
}

export async function retirementBrowser(origin: string, api: ProjectionResult, readiness: Readiness, outlooks: Outlook[], scenario: string, temporary = false) {
  const captureDirectory = process.env.RETIREMENT_EVIDENCE_DIR;
  const observations: Array<Record<string, unknown>> = [];
  if (captureDirectory) await mkdir(captureDirectory, { recursive: true });
  const listener = createServer().listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const profile = await mkdtemp(join(tmpdir(), "retirement-browser-"));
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
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.projections = []; const realFetch = window.fetch; window.fetch = async (...args) => { const r = await realFetch(...args); if (String(args[0]).endsWith('/api/v1/projections') && args[1]?.body) { window.projections.push({ request: JSON.parse(args[1].body), result: await r.clone().json() }); } return r; };` });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate('!!document.querySelector("#account-burndown-title") && window.projections.some(p => p.result.annual)'), Boolean);
    assert.deepEqual(await evaluate('window.projections.find(p => p.result.annual).result'), api, "Browser and normal API use identical saved inputs");
    const cents = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
    const click = async (text: string) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) throw Error('Button unavailable'); b.click(); })()`);
    for (const o of outlooks) {
      await click(o.mode === "real" ? "Adjusted for inflation" : "Future dollar amounts");
      const actual = await until(() => evaluate(`({ values: [...document.querySelectorAll('#overview strong')].map(e => e.textContent), duration: document.querySelector('.savings-duration-summary').textContent })`), v => !!v && (v as { values: string[] }).values.includes(money.format(o.supportingSnapshot.totalNetWorth))) as { values: string[]; duration: string };
      const expected = [money.format(o.expectedRetirementSavingsToday), o.personalTargetComparison, money.format(o.personalTargetToday),
        money.format(o.importedStartingFinancialAssetsToday), money.format(o.supportingSnapshot.homeEquity), money.format(o.supportingSnapshot.liabilities), money.format(o.supportingSnapshot.totalNetWorth),
        o.minimum.requiredAssetsToday === null ? "Unavailable" : money.format(o.minimum.requiredAssetsToday), o.minimum.comparison];
      assert.deepEqual(actual.values, expected);
      assert.equal(actual.duration, o.savingsDuration);
      const text = await evaluate(`document.querySelector('#overview').textContent`) as string;
      assert.ok(text.includes(`At retirement on ${formatOverviewDate(o.retirementDate!)}`));
      assert.ok(text.includes(`Imported balances as of ${formatOverviewDate(o.importedAsOf!)}`));
      if (o.mortgagePayoffDate) assert.ok(text.includes(`Mortgage payoff ${formatOverviewDate(o.mortgagePayoffDate)}`));
      if (o.minimum.status === "available") assert.ok(text.includes(`through age ${o.minimum.terminalAge}`));
      assert.ok(text.includes(`Minimum ending balance ${money.format(o.minimum.endingBalanceToday)}`));
      await evaluate(`document.querySelector('#overview').scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await evaluate('window.scrollBy(0, -150)');
      await screenshot(`${scenario}-${o.mode}-outlook.png`);
      observations.push({ view: "outlook", mode: o.mode, values: actual.values, duration: actual.duration });
    }
    await click("Check retirement budget");
    await until(() => evaluate(`document.querySelectorAll('[aria-label="Retirement decision"] article').length`), v => v === (readiness.constantReturns ? 2 : 1));
    assert.deepEqual(await evaluate('window.projections.findLast(p => p.request.retirementReadiness).result'), readiness);
    const cards = await evaluate(`([...document.querySelectorAll('[aria-label="Retirement decision"] article')].map(a => ({ label: a.querySelector('h3').textContent, status: a.querySelector('strong').textContent, text: a.innerText, rows: [...a.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent)) })))`) as Array<{ label: string; status: string; text: string; rows: string[][] }>;
    for (const [i, r] of [readiness.active, readiness.constantReturns].filter(r => r !== null).entries()) {
      assert.equal(cards[i].status, readinessStatusLabel(r));
      if (r.status === "blocked" && r.failure?.shortfallToday !== null && r.failure) assert.ok(cards[i].text.includes(cents.format(r.failure.shortfallToday)));
      const rows = readinessSpendingRows(r);
      assert.deepEqual(cards[i].rows, rows.map(p => [p.ages, cents.format(p.plannedMonthlyToday), cents.format(p.fundedMonthlyToday!), cents.format(p.essentialMonthlyToday), `${cents.format(Math.abs(p.changeMonthlyToday!))} ${p.changeMonthlyToday! >= 0 ? "more" : "less"}`]));
      if (r.requirement?.status === "available" && r.requirement.requiredFinancialAssetsToday !== null) {
        const gap = r.requirement.projectedFinancialAssetsToday - r.requirement.requiredFinancialAssetsToday;
        assert.ok(cards[i].text.includes(`${cents.format(Math.abs(gap))} ${gap >= 0 ? "above" : "short of"} the assets needed`));
        assert.ok(cards[i].text.includes(`${cents.format(r.requirement.projectedFinancialAssetsToday)} expected versus ${cents.format(r.requirement.requiredFinancialAssetsToday)} needed`));
      }
      if (r.extraAssetsAtRetirementToday !== null) assert.ok(cards[i].text.includes(`Add ${cents.format(r.extraAssetsAtRetirementToday)} at retirement`));
    }
    await evaluate(`document.querySelector('[aria-label="Retirement decision"]').scrollIntoView({ block: 'start', behavior: 'instant' })`);
    await evaluate('window.scrollBy(0, -150)');
    await screenshot(`${scenario}-readiness.png`);
    if (readiness.constantReturns) {
      await evaluate(`document.querySelectorAll('[aria-label="Retirement decision"] article')[1].scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy(0, -160)`);
      await screenshot(`${scenario}-constant-readiness.png`);
    }
    observations.push({ view: "readiness", cards });
    if (temporary) {
      await until(() => evaluate(`!![...document.querySelectorAll('button')].find(b => b.textContent === 'Use Synthetic temporary career across planner views' && !b.disabled)`), Boolean);
      const beforeEdit = await evaluate('window.projections.filter(p => p.request.scenarioComparison).length');
      await evaluate(`(() => { document.querySelector('.comparison-panel details').open = true; const input = [...document.querySelectorAll('.comparison-cards > fieldset label')].find(l => l.textContent.startsWith('Annual net cash after payroll')).querySelector('input'); input.focus(); input.select(); })()`);
      await send("Input.insertText", { text: "47213" });
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await until(() => evaluate(`window.projections.filter(p => p.request.scenarioComparison).length > ${beforeEdit} && !![...document.querySelectorAll('button')].find(b => b.textContent === 'Use Synthetic temporary career across planner views' && !b.disabled)`), Boolean);
      await click("Use Synthetic temporary career across planner views");
      await until(() => evaluate(`document.querySelector('[aria-label="Temporary plan"]')?.textContent.includes('Temporary browser edits')`), Boolean);
      await until(() => evaluate('window.projections.findLast(p => !p.request.retirementReadiness && !p.request.scenarioComparison)?.result.annual'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.annual));
      await evaluate(`document.querySelector('[aria-label="Temporary plan"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await screenshot(`${scenario}-temporary-career.png`);
      await click("Return to saved plan and controls");
      await until(() => evaluate(`!document.querySelector('[aria-label="Temporary plan"]')`), Boolean);
      await until(() => evaluate('window.projections.at(-1).result.annual'), v => JSON.stringify(v) === JSON.stringify(api.annual));
      await click("Planner Config");
      await until(() => evaluate('!!document.querySelector("[role=dialog] input[type=range]")'), Boolean);
      await evaluate(`(() => { const input = [...document.querySelectorAll('[role=dialog] input')].find(i => i.id.includes('regularPayment.amount')); if (!input) throw Error('Mortgage control missing'); input.focus(); })()`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
      await until(() => evaluate('window.projections.at(-1).result.annual'), v => !!v && JSON.stringify(v) !== JSON.stringify(api.annual));
      observations.push({ unsavedCareerEditAndControlChangedBrowser: true });
    }
    return { chromium: await send("Browser.getVersion"), viewport: { width: 1440, height: 1200 }, observations };
  } finally {
    ws?.close(); chrome.kill("SIGTERM"); await closed; await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
