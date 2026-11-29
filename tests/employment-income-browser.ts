// Synthetic production-browser acceptance. Run after npm run build with Chromium installed:
// node --import tsx tests/employment-income-browser.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { currentBaselineFixture } from "./fixtures/projection";
import { annualTaxCareerInputs, fireInputs, nearFundedAnnualTaxInputs } from "./fixtures/fire-milestones";

async function port() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  await new Promise<void>(done => server.close(() => done()));
  return address.port;
}
async function until<T>(read: () => Promise<T>, accepts: (v: T) => boolean, timeout = 15000): Promise<T> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await read(); if (accepts(value)) return value; } catch { /* Startup/navigation may not be ready. */ }
    await new Promise(done => setTimeout(done, 100));
  }
  throw new Error("Synthetic browser condition timed out");
}
async function main() {
  const appPort = await port(), debugPort = await port();
  const profile = await mkdtemp(join(tmpdir(), "income-browser-"));
  await cp(resolve(".next/static"), resolve(".next/standalone/.next/static"), { recursive: true });
  const app = spawn(process.execPath, [resolve(".next/standalone/server.js")], { env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(appPort), LUNCHMONEY_API_TOKEN: "", PLANNER_CONFIG_PATH: "/nonexistent/synthetic-config.yaml" }, stdio: "ignore" });
  const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, "about:blank"], { env: { ...process.env, XDG_CONFIG_HOME: join(profile, "config"), XDG_CACHE_HOME: join(profile, "cache") }, stdio: "ignore" });
  const appClosed = once(app, "close"), chromeClosed = once(chrome, "close");
  let ws: WebSocket | undefined;
  try {
    await until(async () => (await fetch(`http://127.0.0.1:${appPort}/api/v1/health`)).status, s => s === 200);
    const tabs = await until(async () => await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json() as Array<{ type: string; webSocketDebuggerUrl: string }>, t => t.some(x => x.type === "page"));
    ws = new WebSocket(tabs.find(t => t.type === "page")!.webSocketDebuggerUrl);
    await new Promise<void>((done, reject) => { ws!.onopen = () => done(); ws!.onerror = () => reject(new Error("Chromium connection failed")); });
    let id = 0;
    const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    const send = (method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
      const key = ++id;
      pending.set(key, { resolve, reject });
      ws!.send(JSON.stringify({ id: key, method, params }));
    });
    const baseline = structuredClone(currentBaselineFixture);
    baseline.projectionInputs = annualTaxCareerInputs();
    const categoryRow = (categoryId: string, categoryName: string, accountId: string, monthlyAverage: number) => ({ categoryId, categoryName, accountId, accountName: "Synthetic account", monthlyAverage, trailingTotal: monthlyAverage * 12, transactionCount: 12 });
    baseline.cashFlowAudit.essentialSpending.breakdown = [categoryRow("synthetic-food", "Groceries", "synthetic-a", 300), categoryRow("synthetic-food", "Groceries", "synthetic-b", 200), categoryRow("synthetic-housing", "Housing", "synthetic-a", 1200)];
    baseline.cashFlowAudit.discretionarySpending.breakdown = [categoryRow("synthetic-travel", "Travel", "synthetic-a", 400), categoryRow("synthetic-dining", "Dining", "synthetic-b", 100)];
    const exceptions: string[] = [];
    let projections = 0;
    const projectionResponses: Array<{ status: number; mimeType: string }> = [];
    ws.onmessage = event => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const task = pending.get(message.id); pending.delete(message.id);
        if (message.error) task?.reject(new Error(message.error.message)); else task?.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      if (message.method === "Network.requestWillBeSent" && message.params.request.url.endsWith("/api/v1/projections")) projections++;
      if (message.method === "Network.responseReceived" && message.params.response.url.endsWith("/api/v1/projections")) {
        projectionResponses.push({ status: message.params.response.status, mimeType: message.params.response.mimeType });
      }
      if (message.method === "Fetch.requestPaused") {
        const config = message.params.request.url.includes("/config/sync");
        void send("Fetch.fulfillRequest", { requestId: message.params.requestId, responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          body: Buffer.from(JSON.stringify(config ? { available: false } : baseline)).toString("base64") });
      }
    };
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/v1/baseline/current" }, { urlPattern: "*/api/v1/config/sync" }] });
    const evaluate = async (expression: string) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error("Browser script failed");
      return (r.result as { value: unknown }).value;
    };
    const evidenceDir = process.env.CAREER_EVIDENCE_DIR;
    const evidence: Array<Record<string, unknown>> = [];
    if (evidenceDir) await mkdir(evidenceDir, { recursive: true });
    const capture = async (name: string, selector: string) => {
      if (!evidenceDir) return;
      await evaluate("scrollTo(0, 0)");
      const bounds = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`) as Record<string, number>;
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...bounds, scale: 1 } });
      await writeFile(join(evidenceDir, `${name}.png`), Buffer.from(String(shot.data), "base64"));
      evidence.push({ capture: name, projectionRequests: projections,
        text: await evaluate(`document.querySelector(${JSON.stringify(selector)}).innerText`) });
    };
    const checkDrawer = async (panel: string, name: string) => {
      await evaluate(`Array.from(document.querySelectorAll('${panel} button')).find(b => b.textContent === 'Advanced settings').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      assert.equal(await evaluate('document.querySelectorAll("[role=dialog] details details").length'), 0);
      assert.equal(await evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)'), true);
      assert.equal(await evaluate('document.querySelector("[role=dialog]").getBoundingClientRect().right <= innerWidth + 1'), true);
      if (panel === ".income-panel") {
        await send("Page.bringToFront");
        const tab = async (reverse = false) => {
          const key = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: reverse ? 8 : 0 };
          await send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
        };
        for (const open of [false, true]) {
          await evaluate(`(() => {
            const dialog = document.querySelector('[role=dialog]');
            const details = dialog.querySelector('details');
            details.open = ${open};
            window.drawerLastControl = ${open} ? Array.from(details.querySelectorAll('a[href]')).at(-1) : details.querySelector('summary');
            window.drawerLastControl.focus();
          })()`);
          assert.equal(await evaluate('document.activeElement === window.drawerLastControl'), true);
          await tab();
          assert.equal(await evaluate('document.activeElement === document.querySelector("[role=dialog] .drawer-close")'), true, `Forward wrap with payroll disclosure open=${open}`);
          await tab(true);
          assert.equal(await evaluate('document.activeElement === window.drawerLastControl'), true, `Reverse wrap with payroll disclosure open=${open}`);
        }
        await evaluate('document.querySelector("[role=dialog] details").open = false');
      }
      const countBeforeEdit = projections;
      const edit = async (restore: boolean) => evaluate(`(() => {
        const dialog = document.querySelector('[role=dialog]');
        const input = dialog.querySelector('${panel === ".income-panel" ? "input[type=number]" : panel.includes("capacity") ? "fieldset label:last-child input" : "select"}');
        if (!${restore}) window.drawerOriginalValue = input.value;
        if (input.type === 'checkbox') input.click();
        else {
          const value = ${restore} ? window.drawerOriginalValue : (input.tagName === 'SELECT' ? '3' : '400000');
          Object.getOwnPropertyDescriptor(input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(input, value);
          input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
        }
      })()`);
      await edit(false);
      await until(() => evaluate('!document.querySelector(".analysis-summary .comparison-cards")'), Boolean);
      await edit(true);
      await until(() => evaluate('!!document.querySelector(".analysis-summary .comparison-cards")'), Boolean);
      assert.equal(projections, countBeforeEdit, "Drawer edits invalidate results without submitting calculations");
      await capture(`${name}-drawer`, '[role=dialog]');
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      assert.equal(await evaluate('document.activeElement.textContent'), 'Advanced settings');
    };
    const changeAge = async (panel: string, age: number) => evaluate(`(() => {
      const input = document.querySelector('${panel} input[type=number]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${age}');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.syntheticRequests = [];
      const nativeFetch = window.fetch;
      window.fetch = async (...args) => {
        const response = await nativeFetch(...args);
        if (String(args[0]).includes('/api/v1/projections')) {
          window.syntheticRequests.push({ request: JSON.parse(args[1].body), result: await response.clone().json() });
        }
        return response;
      };
    ` });
    for (const width of [390, 1440]) {
      baseline.projectionInputs = annualTaxCareerInputs();
      await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 500 });
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}` });
      await until(() => evaluate('!!document.querySelector("#overview")'), Boolean);
      assert.equal(await evaluate('document.querySelectorAll(".income-panel, .fire-panel, .capacity-panel").length'), 0, "Overview must not mount analyses");
      await capture(`overview-${width}`, "#overview");
      const beforeNavigation = projections;
      await evaluate('location.hash = "/career-independence"');
      await until(() => evaluate('!!document.querySelector(".income-panel input[type=number]")'), Boolean);
      assert.equal(projections, beforeNavigation, "Navigation must reuse the projection");
      await capture(`income-${width}-initial`, ".income-panel");
      await evaluate(`(() => {
        window.incomeRequests = 0; window.incomeTicks = 0;
        const originalFetch = window.fetch;
        window.fetch = (...args) => { if (String(args[1]?.body).includes('"employmentIncome"')) window.incomeRequests++; return originalFetch(...args); };
        window.incomeTimer = setInterval(() => window.incomeTicks++, 20);
        [...document.querySelectorAll('.income-panel button')].find(x => x.textContent === 'Calculate income curve').click();
      })()`);
      await until(() => evaluate('[...document.querySelectorAll(".income-panel button")].find(x => x.textContent === "Calculate income curve")?.disabled'), Boolean);
      await evaluate(`(() => {
        const input = [...document.querySelectorAll('.income-panel label')].find(x => x.textContent.includes('Full retirement age')).querySelector('input');
        for (const value of ['64', '63', '65']) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()`);
      await capture(`income-${width}-busy-edited`, '.income-panel');
      await until(() => evaluate('document.querySelector(".income-panel")?.textContent.includes("Tested boundary")'), Boolean, 35000);
      assert.equal(await evaluate('window.incomeRequests'), 1, "Editing must not launch repeated expensive requests");
      assert(Number(await evaluate('window.incomeTicks')) > 5, "Browser event loop must remain responsive during calculation");
      await evaluate('clearInterval(window.incomeTimer)');
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.find(x => x.request.employmentIncome).result;
        const point = result.points.find(p => p.path === "baseline" && p.required.status === "available") ?? result.points[0];
        const text = document.querySelector('.analysis-summary').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return [point.required.annualGrossToday, point.required.annualNetCashToday, point.livingCosts.annualGrossToday, point.livingCosts.annualNetCashToday].every(n => text.includes(money(n)));
      })()`), true, "Income summary matches the real response");
      await capture(`income-${width}-completed`, '.income-panel');
      await checkDrawer(".income-panel", `income-${width}`);
      const beforeSelection = projections;
      await evaluate(`(() => { const select = document.querySelector('.analysis-summary select'); select.value = select.options[1].value; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      assert.equal(projections, beforeSelection, "Selecting an existing point must not calculate");
      await evaluate('location.hash = "overview"');
      await until(() => evaluate('!document.querySelector(".income-panel")'), Boolean);
      await evaluate('history.back()');
      await until(() => evaluate('!!document.querySelector(".income-panel .analysis-summary select")'), Boolean);
      assert.equal(projections, beforeSelection, "Back must retain results without requests");
      assert.equal(await evaluate('document.querySelector(".analysis-summary select").selectedIndex'), 1);
      await evaluate('[...document.querySelectorAll(".income-panel details")].filter(x=>["Calculation details", "Advanced settings", "Chart and tested income details"].includes(x.querySelector("summary").textContent)).forEach(x => x.open = true)');

      const geometry = await evaluate(`(() => {
        const panel = document.querySelector('.income-panel');
        const controls = [...panel.querySelectorAll('input, select')];
        return { width: panel.clientWidth, scroll: panel.scrollWidth,
          controlsFit: controls.every(e => e.getBoundingClientRect().right <= innerWidth + 1),
          svg: !!panel.querySelector('.income-curve svg'),
          rows: panel.querySelectorAll('tbody tr').length,
          text: panel.textContent.includes('today’s dollars') };
      })()`) as { width: number; scroll: number; controlsFit: boolean; svg: boolean; rows: number; text: boolean };
      assert(geometry.controlsFit, `Controls overflow at ${width}`);
      assert(geometry.scroll <= geometry.width + 1, `Panel overflow at ${width}`);
      assert(geometry.svg && geometry.rows === 26 && geometry.text, "Chart and accessible exact values must render");
      await capture(`income-${width}-details`, '.income-panel');
      await changeAge('.income-panel', 64);
      await until(() => evaluate('!document.querySelector(".income-curve")'), Boolean);
      assert.equal(await evaluate('window.incomeRequests'), 1);
      await capture(`income-${width}-stale`, '.income-panel');
      await evaluate('location.hash = "/fire-milestones"');
      await until(() => evaluate('!!document.querySelector(".fire-panel:not(.income-panel) input[type=number]")'), Boolean);
      await until(() => evaluate('[...document.querySelectorAll(".fire-panel:not(.income-panel) button")].some(x => x.textContent === "Calculate FIRE milestones")'), Boolean);
      await capture(`fire-${width}-initial`, ".fire-panel:not(.income-panel)");
      await evaluate(`(() => {
        window.fireRequests = 0;
        const originalFetch = window.fetch;
        window.fetch = (...args) => { if (String(args[1]?.body).includes('"fireMilestones"')) window.fireRequests++; return originalFetch(...args); };
        [...document.querySelectorAll('.fire-panel:not(.income-panel) button')].find(x => x.textContent === 'Calculate FIRE milestones').click();
      })()`);
      await until(() => evaluate('document.querySelector(".fire-panel:not(.income-panel) [role=status]")?.textContent.includes("Calculating")'), Boolean);
      await changeAge('.fire-panel:not(.income-panel)', 64);
      await capture(`fire-${width}-busy-edited`, '.fire-panel:not(.income-panel)');
      await changeAge('.fire-panel:not(.income-panel)', 65);
      await until(() => evaluate('!!document.querySelector(".fire-panel:not(.income-panel) .comparison-cards")'), Boolean, 35000);
      assert.equal(await evaluate('window.fireRequests'), 1, "FIRE edits must not repeat requests");
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.find(x => x.request.fireMilestones).result;
        const cards = [...document.querySelectorAll('.fire-panel .analysis-summary article')];
        return result.results.every((r, i) => (r.candidate || cards[i].textContent.includes(r.reason)) && (!r.candidate || cards[i].textContent.includes(r.candidate.age.toFixed(2))));
      })()`), true, "FIRE summary matches the real response");
      await capture(`fire-${width}-completed`, '.fire-panel:not(.income-panel)');
      await checkDrawer(".fire-panel:not(.income-panel)", `fire-${width}`);
      await changeAge('.fire-panel:not(.income-panel)', 64);
      await until(() => evaluate('!document.querySelector(".fire-panel:not(.income-panel) .comparison-cards")'), Boolean);
      await capture(`fire-${width}-stale`, '.fire-panel:not(.income-panel)');
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.accounts[0].openingBalance = 0;
      baseline.projectionInputs.surplusAllocation.targetCashReserveToday = 1000;
      baseline.projectionInputs.surplusAllocation.reserveIndexingRate = 0;
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}` });
      await until(() => evaluate('!!document.querySelector("#overview")'), Boolean);
      assert.equal(await evaluate('document.querySelectorAll(".income-panel, .fire-panel, .capacity-panel").length'), 0, "Overview must not mount analyses");
      const beforeNegativeNavigation = projections;
      await evaluate('location.hash = "/career-independence"');
      await until(() => evaluate('!!document.querySelector(".income-panel input[type=number]")'), Boolean);
      assert.equal(projections, beforeNegativeNavigation, "Navigation must reuse the projection");
      await evaluate('[...document.querySelectorAll(".income-panel button")].find(x => x.textContent === "Calculate income curve").click()');
      await until(() => evaluate('document.querySelector(".income-panel")?.textContent.includes("2026-01: Protected reserve is not funded at transition.")'), Boolean);
      assert.equal(await evaluate('document.querySelector(".income-table")?.textContent.includes("1,000.00 today")'), true);
      assert.equal(await evaluate('document.querySelectorAll(".income-panel details[open]").length'), 0);
      await capture(`income-${width}-unavailable`, '.income-panel');
      await evaluate('[...document.querySelectorAll(".income-panel details")].filter(x=>["Calculation details", "Advanced settings", "Chart and tested income details"].includes(x.querySelector("summary").textContent)).forEach(x => x.open = true)');
      assert.equal(await evaluate('document.querySelectorAll(".analysis-audit details").length'), 0);
      await capture(`income-${width}-failure`, '.income-panel');
      await evaluate('location.hash = "/fire-milestones"');
      await until(() => evaluate('!!document.querySelector(".fire-panel:not(.income-panel) input[type=number]")'), Boolean);
      await until(() => evaluate('[...document.querySelectorAll(".fire-panel:not(.income-panel) button")].some(x => x.textContent === "Calculate FIRE milestones")'), Boolean);
      await evaluate('[...document.querySelectorAll(".fire-panel:not(.income-panel) button")].find(x => x.textContent === "Calculate FIRE milestones").click()');
      await until(() => evaluate('!!document.querySelector(".fire-panel:not(.income-panel) .comparison-cards")'), Boolean);
      await changeAge('.fire-panel:not(.income-panel)', 40);
      await evaluate('[...document.querySelectorAll(".fire-panel:not(.income-panel) button")].find(x => x.textContent === "Calculate FIRE milestones").click()');
      await until(() => evaluate('!!document.querySelector(".fire-panel:not(.income-panel) [role=alert]")'), Boolean);
      await capture(`fire-${width}-failure`, '.fire-panel:not(.income-panel)');
      await evaluate('location.hash = "/career-independence"');
      await until(() => evaluate('!!document.querySelector(".income-panel input[type=number]")'), Boolean);
      await changeAge(".income-panel", 41);
      assert.equal(await evaluate('!!document.querySelector(".income-panel .income-curve")'), false);
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.accounts[0].openingBalance = 1000000;
      baseline.projectionInputs.monthlyDiscretionarySpendingToday = 1000;
      baseline.projectionInputs.spendingPhases = [{ ...baseline.projectionInputs.spendingPhases[0], endAge: 42 }, { id: "synthetic-retirement", label: "Synthetic retirement", startAge: 42, endAge: 43, essentialMultiplier: 1, discretionaryMultiplier: 1, source: "explicit_configuration" }, { id: "later-retirement", label: "Later retirement", startAge: 43, endAge: baseline.projectionInputs.endAge, essentialMultiplier: 1.4, discretionaryMultiplier: 0.5, source: "explicit_configuration" }];
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/spending-capacity` });
      await until(() => evaluate('!!document.querySelector(".capacity-panel")'), Boolean);
      await until(() => evaluate('!!document.querySelector(".capacity-panel button")'), Boolean);
      await capture(`capacity-${width}-initial`, ".capacity-panel");
      await evaluate('[...document.querySelectorAll(".capacity-panel button")].find(x=>x.textContent === "Calculate spending capacity").click()');
      await until(() => evaluate('!!document.querySelector(".capacity-panel .analysis-summary .comparison-cards")'), Boolean, 35000);
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.find(x => x.request.spendingCapacity).result;
        const text = document.querySelector('.analysis-summary').textContent;
        return result.phases.every(p => [p.monthlyLifestyleCapacityToday, p.monthlyEssentialToday, p.monthlyDiscretionaryCapacityToday, p.monthlyDifferenceToday].every(n => text.includes(new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n))));
      })()`), true, "Capacity summary matches the real response");
      assert.equal(await evaluate(`document.querySelector('[aria-label="Historical spending categories"]')?.textContent.includes("Groceries: $500.00")`), true);
      await capture(`capacity-${width}-completed`, '.capacity-panel');
      await checkDrawer(".capacity-panel", `capacity-${width}`);
      assert.equal(await evaluate('document.querySelectorAll(".capacity-panel details[open]").length'), 0);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "No page overflow");
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0, "No financial values persisted");
      assert.equal(await evaluate('location.hash'), '#/spending-capacity');
      const beforeReturn = projections;
      await evaluate('location.hash = "overview"');
      await until(() => evaluate('!document.querySelector(".capacity-panel")'), Boolean);
      await evaluate('history.back()');
      await until(() => evaluate('!!document.querySelector(".capacity-panel .analysis-summary .comparison-cards")'), Boolean);
      await evaluate('history.forward()');
      await until(() => evaluate('!document.querySelector(".capacity-panel")'), Boolean);
      assert.equal(projections, beforeReturn);
      await send("Emulation.setEmulatedMedia", { media: "print" });
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#overview")).display !== "none"'), true);
      await send("Emulation.setEmulatedMedia", { media: "screen" });
      await evaluate('[...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Planner Config").click()');
      await until(() => evaluate('!!document.getElementById("drawer-monthlyEssentialSpendingToday")'), Boolean);
      await evaluate(`(() => {
        const input = document.getElementById("drawer-monthlyEssentialSpendingToday");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1234');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      })()`);
      await until(() => evaluate('window.syntheticRequests.at(-1)?.request.inputs.monthlyEssentialSpendingToday === 1234'), Boolean);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
      const beforeOverrideNavigation = projections;
      for (const page of ['career-independence', 'fire-milestones', 'spending-capacity']) {
        await evaluate(`location.hash = '/${page}'`);
        await until(() => evaluate(`document.querySelector('[aria-current="page"]')?.getAttribute('href') === '#/${page}'`), Boolean);
      }
      assert.equal(projections, beforeOverrideNavigation, "Temporary override navigation must not project again");
      await evaluate('[...document.querySelectorAll(".capacity-panel button")].find(x=>x.textContent === "Calculate spending capacity").click()');
      await until(() => evaluate('window.syntheticRequests.at(-1)?.request.spendingCapacity && window.syntheticRequests.at(-1)?.request.inputs.monthlyEssentialSpendingToday === 1234'), Boolean);
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      for (const page of ['career-independence', 'fire-milestones', 'spending-capacity']) {
        await send("Page.navigate", { url: "about:blank" });
        await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/${page}` });
        await until(() => evaluate(`document.querySelector('[aria-current="page"]')?.getAttribute('href') === '#/${page}'`), Boolean);
        await until(() => evaluate('window.syntheticRequests.length === 1'), Boolean);
        assert.equal(await evaluate('!!window.syntheticRequests[0].request.inputs && !window.syntheticRequests[0].request.employmentIncome && !window.syntheticRequests[0].request.fireMilestones && !window.syntheticRequests[0].request.spendingCapacity'), true);
      }
      await evaluate(`document.querySelector('nav[aria-label="Planner pages"] a').focus()`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      assert.equal(await evaluate('document.activeElement.textContent'), 'Career independence');
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await until(() => evaluate('document.activeElement.id === "income-heading"'), Boolean);
      // A near-funded plan can fail every milestone while missing spending by only a few dollars.
      baseline.projectionInputs = nearFundedAnnualTaxInputs();
      for (const [page, panel, button] of [
        ["career-independence", ".income-panel", "Calculate income curve"],
        ["fire-milestones", ".fire-panel", "Calculate FIRE milestones"],
        ["spending-capacity", ".capacity-panel", "Calculate spending capacity"],
      ]) {
        await send("Page.navigate", { url: "about:blank" });
        await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/${page}` });
        await until(() => evaluate(`!!document.querySelector('${panel}')`), Boolean);
        await evaluate(`Array.from(document.querySelectorAll('${panel} button')).find(b => b.textContent === '${button}').click()`);
        await until(() => evaluate(`!!document.querySelector('${panel} .analysis-summary .comparison-cards')`), Boolean, 35000);
        if (page === "career-independence") {
          assert.equal(await evaluate('document.querySelector(".analysis-summary select").options.length'), 2);
          assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("41.92")'), false);
        }
        if (page === "fire-milestones") assert.equal(await evaluate(`(() => {
          const result = window.syntheticRequests.at(-1).result;
          const text = document.querySelector('.analysis-summary').textContent;
          return result.results.every(r => r.status === 'not_found' && text.includes(new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(r.tested.at(-1).failure.shortfallToday)));
        })()`), true);
        if (page === "spending-capacity") assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("$6.10 below")'), true);
        await capture(`${page}-${width}-near-funded`, panel);
      }
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.person.currentAge = 65;
      baseline.projectionInputs.person.retirementAge = 67;
      baseline.projectionInputs.endAge = 69;
      baseline.projectionInputs.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
      for (const phase of [...baseline.projectionInputs.person.employmentIncomePhases, ...baseline.projectionInputs.spendingPhases, ...baseline.projectionInputs.accounts.flatMap(a => a.contributionPhases)]) {
        phase.startAge += 25; phase.endAge += 25;
      }
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/fire-milestones` });
      await until(() => evaluate('!!document.querySelector("#fire-heading")'), Boolean);
      await evaluate('[...document.querySelectorAll(".fire-panel button")].find(x => x.textContent === "Calculate FIRE milestones").click()');
      await until(() => evaluate('!!document.querySelector(".fire-panel .comparison-cards")'), Boolean);
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.at(-1).result;
        const cards = [...document.querySelectorAll('.analysis-summary article')];
        return result.results.every((r, i) => cards[i].textContent.includes(r.status === 'unavailable' ? 'Unavailable' : 'No milestone'));
      })()`), true);
      assert.equal(await evaluate('document.querySelectorAll(".milestone-points").length'), 0);
      await capture(`fire-${width}-mixed-unavailable`, '.fire-panel');
      baseline.projectionInputs = nearFundedAnnualTaxInputs();
      // A valid zero-base fixture must explain unavailability, not invent capacity.
      baseline.projectionInputs.monthlyDiscretionarySpendingToday = 0;
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/spending-capacity` });
      await until(() => evaluate('!!document.querySelector(".capacity-panel")'), Boolean);
      await until(() => evaluate('!!document.querySelector(".capacity-panel button")'), Boolean);
      await evaluate('[...document.querySelectorAll(".capacity-panel button")].find(x=>x.textContent === "Calculate spending capacity").click()');
      await until(() => evaluate('document.querySelector(".capacity-panel .analysis-summary")?.textContent.includes("positive configured discretionary spending base")'), Boolean);
      assert.equal(await evaluate('!!document.querySelector(".capacity-panel .analysis-summary .comparison-cards")'), false);
      await capture(`capacity-${width}-unavailable`, '.capacity-panel');
      console.log(`PASS: synthetic production income and FIRE at ${width}px, expanded controls, chart, exact table, dated failure evidence and one-click defaults.`);
    }
    if (evidenceDir) await writeFile(join(evidenceDir, "evidence.json"), JSON.stringify({
      fixture: "Synthetic annualTaxCareerInputs and underfunded fireInputs; no private configuration",
      productionProjectionRoute: true, projectionResponses, evidence,
    }, null, 2));
    assert(projections >= 8, "Projection requests must use the real HTTP route");
    assert.deepEqual(exceptions, []);
  } finally {
    ws?.close();
    app.kill("SIGTERM"); chrome.kill("SIGTERM");
    await Promise.all([appClosed, chromeClosed]);
    await rm(profile, { recursive: true, force: true });
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
