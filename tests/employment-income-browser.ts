import { spendingHistorySections, baselineReconciliationSections } from "../src/domain/explanations/baseline-reconciliation";
import { readFile } from "node:fs/promises";
import { accumulationBenchmark, withdrawalBenchmark } from "./fixtures/canadian-benchmark";
import { createProjectionSnapshot } from "../src/domain/projection/export";
import { mortgageRenewalInputs } from "./fixtures/mortgage-renewals";
import { calculateProjection } from "../src/domain/projection/calculate";
import { savedAssumptions } from "../src/mcp/analysis";
// Synthetic production-browser acceptance. Run after npm run build with Chromium installed:
// node --import tsx tests/employment-income-browser.ts
// For the focused ledger/Explain regression and captures, set SURPLUS_EVIDENCE_DIR.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { careerPreset } from "../src/domain/scenario/career";
import { currentBaselineFixture } from "./fixtures/projection";
import { balancedSavingsFixture, simpleSavingsFixture } from "./fixtures/surplus";
import { annualTaxCareerInputs, fireInputs, nearFundedAnnualTaxInputs, zeroWorkBoundaryInputs } from "./fixtures/fire-milestones";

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
    const evidenceDir = process.env.TFSA_EVIDENCE_DIR ?? process.env.BENCHMARK_EVIDENCE_DIR ?? process.env.REVOLVING_EVIDENCE_DIR ?? process.env.MORTGAGE_EVIDENCE_DIR ?? process.env.SURPLUS_EVIDENCE_DIR ?? process.env.CAREER_EVIDENCE_DIR;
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
      await until(() => evaluate('!document.querySelector(".analysis-summary h3")'), Boolean);
      await edit(true);
      await until(() => evaluate('!!document.querySelector(".analysis-summary h3")'), Boolean);
      assert.equal(projections, countBeforeEdit, "Drawer edits invalidate results without submitting calculations");
      await capture(`${name}-drawer`, '[role=dialog]');
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      assert.equal(await evaluate('document.activeElement.textContent'), 'Advanced settings');
    };
    const setInput = async (label: string, value: number) => evaluate(`(() => {
      const input = [...document.querySelectorAll('label')].find(el => el.textContent.startsWith(${JSON.stringify(label)})).querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${value}');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const openPage = async (page: string, panel: string) => {
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/#/${page}` });
      await until(() => evaluate(`!!document.querySelector('${panel}') && window.syntheticRequests.length === ${baseline.scenarioComparison?.length ? 2 : 1}`), Boolean);
      if (page === "fire-milestones") await evaluate('Array.from(document.querySelectorAll("summary")).find(s=>s.textContent==="Existing goal-based FIRE analysis").click()');
    };
    const calculate = async (panel: string) => {
      const count = Number(await evaluate('window.syntheticRequests.length'));
      await evaluate(`[...document.querySelectorAll('${panel} button')].find(b => b.textContent === 'Calculate').click()`);
      await until(() => evaluate(`window.syntheticRequests.length > ${count} && ![...document.querySelectorAll('${panel} button')].find(b => b.textContent === 'Calculate').disabled`), Boolean, 35000);
    };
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
    if (process.env.TFSA_EVIDENCE_DIR) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      for (const [name, cash, room, enabled] of [
        ["partial-room", 1000, 400.25, true],
        ["limited-cash", 200, 100.25, true],
        ["unfunded", 200, 400.25, true],
        ["default", 1000, 400.25, false],
        ["balanced-fixed-bill", 0, 0, true],
      ] as const) {
        const input = name === "balanced-fixed-bill" ? balancedSavingsFixture() : simpleSavingsFixture();
        if (name !== "balanced-fixed-bill") {
          if (enabled) input.accounts[2].contributionPhases[0].contributionRule = "tfsa_only";
          input.accounts[4].contributionPhases[0].monthlyAmountToday = 0;
          input.person.employmentIncomePhases[0].annualNetCashToday = cash * 12;
          input.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = room;
          input.surplusAllocation.targetCashReserveToday = 0;
          if (input.savingsPolicy.mode !== "simple") throw new Error("fixture");
          input.savingsPolicy.reserveBuildingPhases = [];
          input.savingsPolicy.operatingCashTarget = { targetToday: 0, indexingRate: 0 };
          input.savingsPolicy.unplannedCash = "sweep_above_targets";
        }
        baseline.projectionInputs = input;
        await openPage("overview", "#accounts");
        await evaluate(`(() => {
          const heading = [...document.querySelectorAll('h2,h3')].find(h => h.textContent === 'Inspectable projection ledger');
          heading.closest('article').id = 'synthetic-ledger';
        })()`);
        const ledger = await evaluate(`(() => {
          const table = document.querySelector('#synthetic-ledger table');
          return { headers: [...table.querySelectorAll('th')].map(c => c.textContent), cells: [...table.querySelectorAll('tbody tr:first-child td')].map(c => c.textContent) };
        })()`) as { headers: string[]; cells: string[] };
        const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const result = await evaluate('window.syntheticRequests[0].result') as ReturnType<typeof calculateProjection>;
        const saving = result.annual[0].real.savingsPolicy;
        if (enabled) {
          for (const [label, value] of [["Personal planned", saving.personalPlanned], ["Personal invested", saving.personalAllowed], ["Personal retained cash", saving.personalRetainedAsCash]] as const) {
            assert.equal(ledger.cells[ledger.headers.indexOf(label)], money.format(value));
          }
          if (name === "balanced-fixed-bill") {
            assert.ok(saving.personalAllowed > 0 && saving.personalRetainedAsCash > 0);
            assert.ok(saving.workplaceAllowed > 0 && saving.reserveRedirected > 0 && saving.unplannedCashSwept > 0);
            assert.equal(result.annual[0].nominal.outflows.oneTime, 2698.05);
          } else {
            assert.equal(saving.personalAllowed, Math.min(1000, room, cash));
            assert.equal(saving.personalRetainedAsCash, Math.min(1000, cash) - saving.personalAllowed);
          }
        } else {
          assert.equal(ledger.headers.length, 12);
          assert(!ledger.headers.includes("Personal retained cash"));
        }
        if (enabled) {
          assert.equal(await evaluate(`(() => {
            const shell = document.querySelector('#synthetic-ledger .table-shell');
            shell.scrollLeft = shell.scrollWidth;
            const bounds = shell.getBoundingClientRect();
            return [...shell.querySelectorAll('th')].filter(cell => cell.textContent.startsWith('Personal ')).every(cell => {
              const rect = cell.getBoundingClientRect();
              return rect.left >= bounds.left && rect.right <= bounds.right;
            });
          })()`), true, "All three personal-saving columns are visible after horizontal scrolling");
        }
        await capture(`tfsa-${name}-ledger`, "#synthetic-ledger");
      }
      assert(projectionResponses.every(response => response.status === 200));
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      assert.deepEqual(exceptions, []);
      console.log("PASS: production TFSA-only ledger renders planned, invested and retained cash for partial room and limited cash, matches projection API, and preserves default columns.");
      return;
    }
    if (process.env.SPENDING_BASELINE_PATH) {
      Object.assign(baseline, JSON.parse(await readFile(process.env.SPENDING_BASELINE_PATH, "utf8")));
      await openPage("overview", "#accounts");
      assert.deepEqual(await evaluate('window.syntheticRequests[0].request.inputs'), baseline.projectionInputs);
      for (const mode of ["real", "nominal"] as const) {
        if (mode === "nominal") await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Future dollar amounts')).click()`);
        for (const kind of ["essential", "discretionary"] as const) {
          const label = kind === "essential" ? "Essential spending" : "Discretionary spending";
          await evaluate(`(() => { const dt = [...document.querySelectorAll('#assumptions dt')].find(d => d.textContent.includes(${JSON.stringify(label)})); [...dt.querySelectorAll('button')].find(b => b.textContent === 'Explain').click(); })()`);
          await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
          for (const section of spendingHistorySections(baseline, kind)) {
            const cells = await evaluate(`(() => {
              const details = [...document.querySelectorAll('[role=dialog] details')].find(d => d.querySelector('summary')?.textContent === ${JSON.stringify(section.title)});
              details.open = true;
              return [...details.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent));
            })()`);
            const formatter = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
            assert.deepEqual(cells, section.rows.map(row => section.columns.map(c => typeof row[c.key] === "number" ? formatter.format(row[c.key] as number) : row[c.key])), `${kind} ${mode} browser evidence`);
          }
          await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
          await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
        }
      }
      assert.deepEqual(exceptions, []);
      assert(projectionResponses.every(r => r.status === 200));
      console.log("PASS: both spending Explain selections match saved HTTP/MCP evidence in both dollar modes.");
      return;
    }
    if (process.env.BENCHMARK_EVIDENCE_DIR) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      const cases = [
        { name: "accumulation", baseline: { ...structuredClone(baseline), projectionInputs: accumulationBenchmark() } },
        { name: "withdrawal", baseline: { ...structuredClone(baseline), projectionInputs: withdrawalBenchmark() } },
      ];
      if (process.env.BENCHMARK_BASELINE_PATH) cases.push({ name: "saved-mcp-plan",
        baseline: JSON.parse(await readFile(process.env.BENCHMARK_BASELINE_PATH, "utf8")) });
      for (const entry of cases) {
        Object.assign(baseline, entry.baseline);
        const domain = calculateProjection(baseline.projectionInputs);
        await openPage("overview", "#accounts");
        const http = await evaluate('window.syntheticRequests[0].result') as typeof domain;
        const request = await evaluate('window.syntheticRequests[0].request') as { inputs: typeof domain.inputs };
        assert.deepEqual(request.inputs, baseline.projectionInputs, "Browser submits identical resolved input");
        assert.deepEqual(http.annual, domain.annual);
        assert.deepEqual(http.summary, domain.summary);
        await evaluate(`(() => {
          const heading = [...document.querySelectorAll('h2,h3')].find(h => h.textContent === 'Inspectable projection ledger');
          heading.closest('article').id = 'synthetic-ledger';
        })()`);
        const text = await evaluate('document.querySelector("#synthetic-ledger").innerText') as string;
        assert(text.includes(Math.round(domain.annual[0].real.balances.financialAssets).toLocaleString("en-CA")), "Displayed first-year assets agree with HTTP");
        await evaluate(`document.querySelectorAll('#synthetic-ledger *').forEach(element => { element.scrollLeft = 0; })`);
        await capture(`${entry.name}-ledger`, "#synthetic-ledger");
        const safe = createProjectionSnapshot(http, baseline, {}, "2026-12-04T00:00:00.000Z");
        // The public request is the actual resolved input transformed by the existing allowlist.
        await writeFile(join(evidenceDir!, `${entry.name}.json`), JSON.stringify({ synthetic: true,
          route: "/api/v1/projections", request: { inputs: safe.projection.inputs },
          response: { summary: safe.projection.summary,
            annual: safe.projection.annual.filter((a, i, rows) => entry.name !== "saved-mcp-plan"
              || i === 0 || a.calendarYear === http.summary.retirementYear || i === rows.length - 1) } }, null, 2) + "\n");
        assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      }
      assert.deepEqual(exceptions, []);
      assert(projectionResponses.every(r => r.status === 200));
      console.log("PASS: synthetic Canadian benchmark production browser requests, ledger and projection parity; empty browser storage.");
      return;
    }
    if (process.env.REVOLVING_EVIDENCE_DIR) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      const input = mortgageRenewalInputs();
      input.startDate = "2026-01-01";
      input.accounts[0].openingBalance = 10000;
      input.nonFinancialAssets = [];
      input.monthlyEssentialSpendingToday = 100;
      delete input.registeredAccountRoom;
      input.liabilities = [{ id: "synthetic-credit", label: "Synthetic revolving balance", origin: "lunchmoney",
        openingBalance: 3000, balanceAsOf: "2026-01-01", role: null, historicalPaymentHandling: "category_mapped",
        historicalMonthlyAverage: 300, treatment: { mode: "amortizing", annualInterestRate: 1.01 ** 12 - 1,
          interestRateConvention: "effective_annual", regularPayment: { amount: 300, frequency: "monthly", monthlyEquivalent: 300 },
          scheduleStartDate: "2026-01-01", lumpSumPayments: [] } }];
      baseline.projectionInputs = input;
      const domain = calculateProjection(input);
      await openPage("overview", "#accounts");
      const http = await evaluate('window.syntheticRequests[0].result') as typeof domain;
      assert.deepEqual(http.annual, domain.annual);
      const year = http.annual[0].nominal;
      assert(Math.abs(year.liabilitySchedules["synthetic-credit"].interest - 176.954640036453) < .01);
      assert(Math.abs(year.outflows.liabilityCashPayment - 3176.954640036453) < .01);
      assert.equal(year.outflows.essential, 1200);
      assert(Math.abs(year.balances.totalNetWorth - 5623.045359963547) < .01);
      await evaluate(`[...document.querySelector('#liability-schedule-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`document.querySelectorAll('[role=dialog] details').forEach(d => d.open = true)`);
      await capture("revolving-payment", "[role=dialog]");
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      assert.deepEqual(exceptions, []);
      assert(projectionResponses.every(r => r.status === 200));
      await writeFile(join(evidenceDir!, "evidence.json"), JSON.stringify({ synthetic: true, productionProjectionRoute: true,
        projectionResponses, annual: year, evidence }, null, 2) + "\n");
      console.log("PASS: production revolving payment HTTP/domain parity, independent annual reference, explanation and empty browser storage.");
      return;
    }
    if (process.env.MORTGAGE_EVIDENCE_DIR) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      for (const [name, date, expectedPayment, expectedStatus] of [
        ["current", "2026-01-15", 1150, "Configured contractual terms"],
        ["renewal", "2027-01-15", 1350, "Configured contractual terms"],
        ["assumed", "2028-01-15", 1300, "Explicit post-term assumption"],
        ["legacy", "2026-01-15", 1150, "Legacy single schedule"],
      ] as const) {
        const input = mortgageRenewalInputs(); input.startDate = date; input.liabilities[0].balanceAsOf = date; delete input.registeredAccountRoom;
        const treatment = input.liabilities[0].treatment;
        if (treatment.mode !== "amortizing") throw new Error("fixture");
        if (name === "legacy") { delete treatment.termEndDate; delete treatment.renewalTerms; }
        baseline.projectionInputs = input;
        const domain = calculateProjection(input);
        const mcp = savedAssumptions(baseline, { topics: ["mortgages"], asOfMonth: date.slice(0, 7) });
        assert.equal((mcp.topics.mortgages as Array<{ payment: { value: number } }>)[0].payment.value, expectedPayment);
        await openPage("overview", "#accounts");
        const http = await evaluate('window.syntheticRequests[0].result') as typeof domain;
        assert.deepEqual(http.annual.map(a => a.nominal.liabilitySchedules), domain.annual.map(a => a.nominal.liabilitySchedules));
        await evaluate(`[...document.querySelector('#liability-schedule-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
        await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
        await evaluate(`document.querySelectorAll('[role=dialog] details').forEach(d => d.open = true)`);
        const text = await evaluate('document.querySelector("[role=dialog]").innerText') as string;
        assert(text.includes(expectedStatus), `${name}: missing agreement status`);
        assert(text.includes(expectedPayment.toLocaleString("en-CA")), `${name}: missing payment`);
        assert(text.includes("whole effective calendar month"));
        if (name !== "legacy") {
          assert(text.includes("Post-term assumption"));
          assert(text.includes("2028-01-01"));
        }
        await capture(`mortgage-${name}`, "[role=dialog]");
        if (name !== "legacy") {
          await evaluate(`(() => {
            const section = [...document.querySelectorAll('[role=dialog] details')].find(d => d.querySelector('summary')?.textContent === 'Dated mortgage terms (nominal payments)');
            section.scrollIntoView({ block: 'start' });
          })()`);
          await capture(`mortgage-${name}-terms`, "[role=dialog]");
        }
        evidence.push({ name, startDate: date, expectedPayment, mcp, annualSchedules: http.annual.map(a => a.nominal.liabilitySchedules) });
        assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      }
      assert.deepEqual(exceptions, []);
      assert(projectionResponses.every(r => r.status === 200));
      await writeFile(join(evidenceDir!, "evidence.json"), JSON.stringify({ synthetic: true, productionProjectionRoute: true, projectionResponses, evidence }, null, 2) + "\n");
      console.log("PASS: production mortgage explanation, HTTP/domain/MCP parity for current, renewed, assumed and legacy schedules; browser storage remains empty.");
      return;
    }
    if (process.env.SURPLUS_EVIDENCE_DIR) {
      const input = simpleSavingsFixture();
      if (input.savingsPolicy.mode !== "simple") throw new Error("fixture");
      input.savingsPolicy.operatingCashTarget = { targetToday: 100, indexingRate: 0 };
      input.savingsPolicy.unplannedCash = "sweep_above_targets";
      baseline.projectionInputs = input;
      baseline.transactionWindow = { startDate: "2025-12-15", endDate: "2026-01-15", trailingMonths: 1, transactionCount: 2 };
      baseline.cashFlowAudit.income = { trailingTotal: 5000, monthlyAverage: 5000, transactionCount: 2, breakdown: [], skippedRecords: 0,
        history: [{ month: "2025-12", group: 1, treatment: "included_income", signedNetCash: 4000, transactionCount: 1 },
          { month: "2026-01", group: 1, treatment: "included_income", signedNetCash: 1000, transactionCount: 1 }] };
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      await openPage("overview", "#accounts");
      await evaluate(`(() => {
        const heading = [...document.querySelectorAll('h2,h3')].find(h => h.textContent === 'Inspectable projection ledger');
        heading.closest('article').id = 'synthetic-ledger';
      })()`);
      const ledger = await evaluate(`(() => {
        const table = document.querySelector('#synthetic-ledger table');
        return { headers: [...table.querySelectorAll('th')].map(c => c.textContent), cells: [...table.querySelectorAll('tbody tr:first-child td')].map(c => c.textContent) };
      })()`) as { headers: string[]; cells: string[] };
      assert(ledger.headers.includes("Surplus funded"));
      assert(!ledger.headers.includes("Reserve-plan investing"));
      assert.equal(ledger.cells[ledger.headers.indexOf("Surplus funded")], "$3,600");
      assert.equal(ledger.cells[ledger.headers.indexOf("Financial assets")], "$6,800");
      assert.equal(await evaluate(`(() => {
        const f = window.syntheticRequests[0].result.annual[0].nominal;
        return f.savingsPolicy.reserveRedirected === 1100 && f.savingsPolicy.unplannedCashSwept === 2500 && f.contributions.surplusFunded === 3600;
      })()`), true);
      await capture("surplus-ledger", "#synthetic-ledger");
      await evaluate(`[...document.querySelectorAll('#synthetic-ledger button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`document.querySelectorAll('[role=dialog] details').forEach(d => d.open = true)`);
      assert.equal(await evaluate(`(() => {
        const d = document.querySelector('[role=dialog]');
        return [...d.querySelectorAll('th')].some(c => c.textContent === 'Surplus funded')
          && d.textContent.includes('including reserve-plan redirection and unplanned cash sweeps')
          && d.textContent.includes('3,600');
      })()`), true);
      await evaluate(`(() => {
        const section = [...document.querySelectorAll('[role=dialog] details')].find(d => d.querySelector('summary')?.textContent === 'Displayed ledger data');
        section.scrollIntoView({ block: 'start' });
        const header = [...section.querySelectorAll('th')].find(c => c.textContent === 'Surplus funded');
        header.scrollIntoView({ block: 'nearest', inline: 'center' });
      })()`);
      await capture("surplus-explanation", "[role=dialog]");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`[...document.querySelector('#surplus-allocation-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      const assertSections = async (topics: Array<"income_history" | "income_path" | "funding" | "accounts" | "registered_room">, mode: "real" | "nominal" = "real") => {
        const projection = calculateProjection(input);
        for (const topic of topics) for (const section of baselineReconciliationSections(baseline, input, projection, mode, topic)) {
          if (!section.rows.length) continue;
          const cells = await evaluate(`(() => {
            const details = [...document.querySelectorAll('[role=dialog] details')].find(d => d.querySelector('summary')?.textContent === ${JSON.stringify(section.title)});
            details.open = true;
            return [...details.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent));
          })()`);
          const formatter = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
          assert.deepEqual(cells, section.rows.map(row => section.columns.map(c => typeof row[c.key] === "number" ? formatter.format(row[c.key] as number) : row[c.key])), section.title);
        }
      };
      await assertSections(["funding", "accounts"]);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`(() => { const dt = [...document.querySelectorAll('#assumptions dt')].find(d => d.textContent.includes('Monthly employment income')); [...dt.querySelectorAll('button')].find(b => b.textContent === 'Explain').click(); })()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      await assertSections(["income_history", "income_path"]);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`[...document.querySelector('#registered-room-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      await assertSections(["registered_room"]);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      Object.assign(input, simpleSavingsFixture(24));
      input.startDate = "2026-07-15";
      input.annualInflation = .025;
      input.person.employmentIncomePhases[0].rrspRoomGeneration = {
        annualEligibleEarnedIncomeToday: 300000, annualPensionAdjustmentToday: 1000,
        annualOtherRoomReductionToday: 500, annualGrowth: 0,
      };
      await openPage("overview", "#accounts");
      for (const mode of ["real", "nominal"] as const) {
        if (mode === "nominal") await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Future dollar amounts')).click()`);
        await evaluate(`[...document.querySelector('#registered-room-title').closest('article').querySelectorAll('button')].find(b => b.textContent === 'Explain').click()`);
        await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
        await assertSections(["registered_room"], mode);
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
        await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      }
      assert.deepEqual(exceptions, []);
      await writeFile(join(evidenceDir!, "evidence.json"), JSON.stringify({
        fixture: "Synthetic simpleSavingsFixture with operating target 100 and sweeping enabled",
        productionProjectionRoute: true, projectionResponses, ledger,
        reserveRedirected: 1100, unplannedCashSwept: 2500, surplusFunded: 3600, financialAssets: 6800, evidence,
      }, null, 2));
      console.log("PASS: production ledger, income history/path and annual funding/account/registered-room Explain rows match resolved evidence in both room dollar bases; surplus 3,600 and assets 6,800 unchanged.");
      return;
    }
    for (const width of [1440]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      // Overview: exact active inputs and practical joint budgets, including a tiny gap.
      baseline.projectionInputs = nearFundedAnnualTaxInputs();
      await openPage("overview", '[aria-label="Retirement decision"]');
      await evaluate(`document.querySelector('[aria-label="Retirement decision"] button').click()`);
      await until(() => evaluate(`!!document.querySelector('[aria-label="Retirement decision"] table')`), Boolean, 35000);
      assert.equal(await evaluate(`(() => {
        const r = window.syntheticRequests.at(-1);
        const text = document.querySelector('[aria-label="Retirement decision"]').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return r.request.retirementReadiness && r.result.active.extraAssetsAtRetirementToday > 0
          && text.includes(money(r.result.active.requirement.projectedFinancialAssetsToday))
          && r.result.active.spending.phases.every(p => text.includes(money(p.monthlyLifestyleCapacityToday)));
      })()`), true);
      await capture(`overview-${width}-readiness`, '[aria-label="Retirement decision"]');
      const downside = nearFundedAnnualTaxInputs();
      downside.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2028, annualReturn: -.1 }] };
      baseline.projectionInputs = downside;
      await openPage('overview', '[aria-label="Retirement decision"]');
      await evaluate(`document.querySelector('[aria-label="Retirement decision"] button').click()`);
      await until(() => evaluate(`window.syntheticRequests.at(-1)?.result?.constantReturns != null`), Boolean, 35000);
      assert.equal(await evaluate(`(() => {
        const r = window.syntheticRequests.at(-1).result;
        const text = document.querySelector('[aria-label="Retirement decision"]').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return text.includes('Comparison with constant returns and inflation') && text.includes('not a probability or guarantee')
          && [r.active, r.constantReturns].every(a => !a.requirement || text.includes(money(a.requirement.projectedFinancialAssetsToday)));
      })()`), true);
      await capture(`overview-${width}-downside`, '[aria-label="Retirement decision"]');
      // A funded Barista job with working withdrawals stays funded in Overview.
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.accounts[0].openingBalance = 0;
      baseline.projectionInputs.monthlyDiscretionarySpendingToday = 100;
      baseline.projectionInputs.spendingPhases = [{ ...baseline.projectionInputs.spendingPhases[0], endAge: 42 },
        { ...baseline.projectionInputs.spendingPhases[0], id: 'shared-retirement', startAge: 42, source: 'explicit_configuration' }];
      const savedDefinitions = baseline.scenarioComparison;
      baseline.scenarioComparison = [careerPreset(baseline.projectionInputs, "barista")];
      baseline.scenarioComparison[0].careerTransition!.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 6000 }; });
      await openPage("career-independence", ".income-panel");
      await evaluate(`Array.from(document.querySelectorAll('.income-panel button')).find(b => b.textContent === 'Advanced settings').click()`);
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      await evaluate(`(() => { const select = document.querySelector('[role=dialog] .career-editor select'); select.value = 'career-barista'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await evaluate(`document.querySelector('[role=dialog] .drawer-close').click()`);
      await setInput('Annual salary (CAD)', 6000);
      await calculate('.income-panel');
      assert.equal(await evaluate('!!window.syntheticRequests.at(-1).result.job.sharedInputs'), true);
      await evaluate(`window.sharedPlan = window.syntheticRequests.at(-1).result.job.sharedInputs; [...document.querySelectorAll('.income-panel button')].find(b => b.textContent.includes('Use this temporary plan')).click()`);
      await until(() => evaluate(`!!document.querySelector('[aria-label="Temporary plan"]') && JSON.stringify(window.syntheticRequests.at(-1).request.inputs) === JSON.stringify(window.sharedPlan)`), Boolean);
      await evaluate('location.hash = "overview"');
      await until(() => evaluate('!document.querySelector(".income-panel")'), Boolean);
      await evaluate(`document.querySelector('[aria-label="Retirement decision"] button').click()`);
      await until(() => evaluate(`!!document.querySelector('[aria-label="Retirement decision"] table')`), Boolean, 35000);
      assert.equal(await evaluate('window.syntheticRequests.at(-1).result.active.status'), 'funded');
      assert.equal(await evaluate('!!window.syntheticRequests.at(-1).result.active.spending'), true);
      await capture(`shared-plan-${width}`, '[aria-label="Retirement decision"]');
      for (const [page, panel] of [['fire-milestones', '.fire-panel'], ['spending-capacity', '.capacity-panel']]) {
        await evaluate(`location.hash = '#/${page}'`);
        await until(() => evaluate(`!!document.querySelector('${panel}')`), Boolean);
        await calculate(panel);
        assert.equal(await evaluate('JSON.stringify(window.syntheticRequests.at(-1).request.inputs) === JSON.stringify(window.sharedPlan)'), true);
      }
      await evaluate(`document.querySelector('[aria-label="Temporary plan"] button').click()`);
      await until(() => evaluate(`!document.querySelector('[aria-label="Temporary plan"]')`), Boolean);
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      baseline.scenarioComparison = savedDefinitions;
      baseline.projectionInputs = annualTaxCareerInputs();
      await openPage("career-independence", ".income-panel");
      await capture(`income-${width}-initial`, ".income-panel");
      // Hold delivery of a real HTTP response to exercise edits while busy.
      await evaluate(`(() => {
        const native = window.fetch;
        window.fetch = async (...args) => {
          const response = await native(...args);
          if (String(args[1]?.body).includes('"jobEvaluation"')) await new Promise(resolve => { window.releaseJobResponse = resolve; });
          return response;
        };
        window.restoreJobFetch = () => { window.fetch = native; };
        [...document.querySelectorAll('.income-panel button')].find(b => b.textContent === 'Calculate').click();
      })()`);
      await until(() => evaluate('typeof window.releaseJobResponse === "function"'), Boolean, 35000);
      const busyRequests = projections;
      await setInput('Annual salary (CAD)', 50000);
      await capture(`income-${width}-busy-edited`, '.income-panel');
      assert.equal(await evaluate('[...document.querySelectorAll(".income-panel button")].find(b => b.textContent === "Calculate").disabled'), true);
      await evaluate('window.restoreJobFetch(); window.releaseJobResponse();');
      await until(() => evaluate('![...document.querySelectorAll(".income-panel button")].find(b => b.textContent === "Calculate").disabled'), Boolean);
      assert.equal(await evaluate('!!document.querySelector(".analysis-summary h3")'), false);
      assert.equal(projections, busyRequests);
      await setInput('Annual salary (CAD)', 60000);
      await until(() => evaluate('!!document.querySelector(".analysis-summary h3")'), Boolean);
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.at(-1).result.job;
        const text = document.querySelector('.analysis-summary').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return result.request.annualSalary === 60000 && text.includes(money(result.currentPlan.target.annualTakeHome)) && text.includes(money(result.currentPlan.target.annualTakeHome / 12)) && text.includes(money(result.currentPlan.target.monthlyInvested));
      })()`), true, "Job pay and actual deposits agree with the production response");
      await capture(`income-${width}-completed`, '.income-panel');
      await checkDrawer('.income-panel', `income-${width}`);
      const beforeNavigation = projections;
      await evaluate('location.hash = "overview"');
      await until(() => evaluate('!document.querySelector(".income-panel")'), Boolean);
      await evaluate('history.back()');
      await until(() => evaluate('!!document.querySelector(".income-panel .analysis-summary h3")'), Boolean);
      assert.equal(projections, beforeNavigation);
      await setInput('Annual salary (CAD)', 30000);
      await until(() => evaluate('!document.querySelector(".income-panel .analysis-summary h3")'), Boolean);
      assert.equal(projections, beforeNavigation);
      await capture(`income-${width}-stale`, '.income-panel');
      await calculate('.income-panel');
      await capture(`income-${width}-low-salary`, '.income-panel');
      // Real funded early saving: no extra income, no withdrawals, existing route.
      const p = fireInputs();
      p.person.retirementAge = 50; p.endAge = 65;
      p.person.employmentIncomePhases[0].endAge = 50;
      p.person.employmentIncomePhases[0].annualNetCashToday = 48000;
      p.spendingPhases[0].endAge = 65;
      p.accounts.forEach(a => { a.openingBalance = 0; a.contributionPhases.forEach(c => { c.endAge = 50; }); });
      p.accounts[1].annualReturn = .08; p.monthlyEssentialSpendingToday = 2000;
      p.surplusAllocation.excess = { mode: "retain_as_cash" };
      baseline.projectionInputs = p;
      await openPage('career-independence', '.income-panel');
      await setInput('Annual salary (CAD)', 40000);
      await setInput('Age when you change jobs', 45);
      await setInput('Retirement age', 55);
      await evaluate('document.querySelector(".analysis-comparison").open = true');
      await evaluate(`Array.from(document.querySelectorAll('.income-panel label')).find(l => l.textContent.includes('Find the saving needed')).querySelector('input').click()`);
      await setInput('Extra saving per month (CAD)', 500);
      await calculate('.income-panel');
      assert.equal(await evaluate(`(() => {
        const job = window.syntheticRequests.at(-1).result.job;
        return job.currentPlan.earliestRetirementAge === 57 && job.earlySaving.status === 'funded' && job.earlySaving.comparison.earliestRetirementAge === 53 && job.currentPlan.target.status === 'shortfall' && job.earlySaving.comparison.target.status === 'funded';
      })()`), true);
      await capture(`income-${width}-funded-extra-saving`, '.income-panel');
      await evaluate(`Array.from(document.querySelectorAll('.income-panel label')).find(l => l.textContent.includes('Find the saving needed')).querySelector('input').click()`);
      await calculate('.income-panel');
      assert.equal(await evaluate(`(() => { const j = window.syntheticRequests.at(-1).result.job; return j.savingNeeded.status === 'available' && j.savingNeeded.monthlyToday > 0 && j.earlySaving.status === 'funded' && j.earlySaving.comparison.target.status === 'funded'; })()`), true);
      await capture(`income-${width}-solved-saving`, '.income-panel');
      await evaluate(`Array.from(document.querySelectorAll('.income-panel label')).find(l => l.textContent.includes('Find the saving needed')).querySelector('input').click()`);
      await setInput('Extra saving per month (CAD)', 10000);
      await calculate('.income-panel');
      assert.equal(await evaluate('window.syntheticRequests.at(-1).result.job.earlySaving.comparison === null'), true);
      assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("No improved retirement date is assumed")'), true);
      await capture(`income-${width}-unfunded-extra-saving`, '.income-panel');
      // Retain the secondary inverse chart and exact short-period audit.
      baseline.projectionInputs = fireInputs();
      await openPage('career-independence', '.income-panel');
      await evaluate(`[...document.querySelectorAll('.income-panel button')].find(b => b.textContent === 'Advanced settings').click()`);
      await evaluate('document.querySelector("[role=dialog] input[type=checkbox]").click()');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await calculate('.income-panel');
      assert.equal(await evaluate('!!document.querySelector(".income-curve svg") && document.querySelector(".analysis-audit").textContent.includes("1 working months remaining")'), true);
      await capture(`income-${width}-secondary-curve`, '.income-panel');
      // Opening reserve is a one-time condition before the first salary payment.
      for (const gap of [.01, 1000, 100000]) {
        baseline.projectionInputs = fireInputs();
        baseline.projectionInputs.accounts[0].openingBalance = 0;
        baseline.projectionInputs.surplusAllocation.targetCashReserveToday = gap;
        baseline.projectionInputs.surplusAllocation.reserveIndexingRate = 0;
        await openPage('career-independence', '.income-panel');
        await calculate('.income-panel');
        assert.equal(await evaluate('window.syntheticRequests.at(-1).result.job.currentPlan.target.failure.shortfallToday'), gap);
        assert.equal(await evaluate(`(() => {
          const job = window.syntheticRequests.at(-1).result.job;
          const text = document.querySelector('.analysis-summary').textContent;
          return job.reserveFunding.amountToday === ${gap} && job.reserveFunding.comparison.target.status === 'funded'
            && text.includes('once before changing jobs') && text.includes('hypothetical adds external cash')
            && !text.includes('This is a monthly gap') && !text.includes('No tested retirement age passed');
        })()`), true);
        await capture(`income-${width}-reserve-${gap}`, '.income-panel');
        await setInput('Age when you change jobs', 41);
        await calculate('.income-panel');
        assert.equal(await evaluate(`(() => {
          const job = window.syntheticRequests.at(-1).result.job;
          return !job.reserveFunding && job.currentPlan.target.status === '${gap < 100000 ? "funded" : "shortfall"}';
        })()`), true);
      }
      // The opening top-up is hypothetical; a later failure is not a recurring budget cut.
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.accounts[0].openingBalance = 0;
      baseline.projectionInputs.surplusAllocation.targetCashReserveToday = 1000;
      baseline.projectionInputs.surplusAllocation.reserveIndexingRate = 0;
      await openPage('career-independence', '.income-panel');
      await setInput('Annual salary (CAD)', 0);
      await calculate('.income-panel');
      assert.equal(await evaluate(`(() => {
        const job = window.syntheticRequests.at(-1).result.job;
        const failure = job.reserveFunding.comparison.target.failure;
        const text = document.querySelector('.analysis-summary').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return job.reserveFunding.comparison.target.status === 'shortfall'
          && text.includes('top-up alone is not enough') && text.includes(failure.date)
          && text.includes(money(failure.shortfallToday)) && !text.includes('What must I save before changing jobs?');
      })()`), true);
      await capture(`income-${width}-reserve-later-failure`, '.income-panel');
      // A $60k job cannot preserve the working reserve, but retirement is funded.
      baseline.projectionInputs = zeroWorkBoundaryInputs();
      await openPage('fire-milestones', '.fire-panel'); await calculate('.fire-panel');
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.at(-1).result;
        const job = result.results.find(r => r.kind === 'barista');
        const full = result.results.find(r => r.kind === 'full');
        const card = document.querySelector('[data-milestone="baseline-barista"]');
        return job.status === 'not_found' && job.candidate === null
          && job.tested.every(c => !c.passes && c.age < 42)
          && full.candidate.age === 40 && card.classList.contains('milestone-failure')
          && card.textContent.includes('No earlier transition found')
          && card.textContent.includes('before retirement at age 42 works with $60,000.00 / year gross')
          && card.textContent.includes('Separately, full retirement is funded at age 40')
          && !/Age 42|tested 0 months|from age 42 to 42/.test(card.textContent);
      })()`), true, 'No zero-work job milestone or contradictory green endpoint');
      await capture(`fire-${width}-no-job-before-retirement`, '.fire-panel');
      await evaluate('location.hash = "overview"');
      await until(() => evaluate(`!document.querySelector('.fire-panel') && [...document.querySelectorAll('.milestone')].some(e => e.textContent.includes('conditional full FIRE')) && !!document.querySelector('.recharts-surface')`), Boolean);
      assert.equal(await evaluate(`(() => {
        const markers = [...document.querySelectorAll('.milestone')].map(e => e.textContent).join(' ');
        return markers.includes('conditional full FIRE') && !markers.includes('conditional barista FIRE')
          && !!document.querySelector('.recharts-surface');
      })()`), true, 'Existing charts retain Full FIRE and omit the false job marker');
      await evaluate('location.hash = "#/fire-milestones"');
      await until(() => evaluate('!!document.querySelector(".fire-panel")'), Boolean);
      await evaluate('Array.from(document.querySelectorAll("summary")).find(s=>s.textContent==="Existing goal-based FIRE analysis").click()');
      await setInput('Annual salary — work less (CAD)', 150000);
      await calculate('.fire-panel');
      assert.equal(await evaluate(`(() => {
        const job = window.syntheticRequests.at(-1).result.results.find(r => r.kind === 'barista');
        const card = document.querySelector('[data-milestone="baseline-barista"]');
        return job.candidate.age === 40 && job.candidate.monthlyFunding.months === 24
          && card.classList.contains('milestone-success') && card.textContent.includes('Age 40')
          && card.textContent.includes('tested 24 months');
      })()`), true, 'A real working transition remains available');
      await capture(`fire-${width}-valid-job-before-retirement`, '.fire-panel');
      // Positive, near-funded and mixed FIRE outcomes, verified against real API.
      for (const [name, input] of [['positive', fireInputs()], ['near-funded', nearFundedAnnualTaxInputs()]] as const) {
        baseline.projectionInputs = input;
        await openPage('fire-milestones', '.fire-panel');
        await capture(`fire-${width}-${name}-initial`, '.fire-panel');
        await calculate('.fire-panel');
        assert.equal(await evaluate(`(() => {
          const result = window.syntheticRequests.at(-1).result;
          return result.results.every(r => document.querySelector('[data-milestone="' + r.path + '-' + r.kind + '"]').textContent.includes(r.candidate ? 'Age ' + Number(r.candidate.age.toFixed(1)) : r.kind === 'full' ? 'Not by age ' + result.lastCandidateAge : 'No earlier transition found'));
        })()`), true);
        assert.equal(await evaluate('document.querySelectorAll(".milestone-points").length'), 0);
        assert.equal(await evaluate(`(() => {
          const text = document.querySelector('.analysis-summary').textContent;
          return text.includes('independent alternatives, not steps to combine') && !/lower minimum|retirement funding is checked separately/i.test(text);
        })()`), true);
        if (name === 'near-funded') {
          const adjustment = await evaluate('JSON.stringify(window.syntheticRequests.at(-1).result.fundingAdjustments)');
          assert.equal(await evaluate(`(() => {
            const a = window.syntheticRequests.at(-1).result.fundingAdjustments[0];
            const text = document.querySelector('.analysis-summary').textContent;
            const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
            return a.extraAssetsAtRetirementToday > 0 && a.spending && text.includes(money(a.extraAssetsAtRetirementToday))
              && a.spending.phases.every(p => text.includes(money(p.monthlyLifestyleCapacityToday)))
              && text.includes('higher salary does not add retirement investments')
              && document.querySelectorAll('.funding-explanation').length === 1;
          })()`), true);
          await evaluate(`Array.from(document.querySelectorAll('.fire-panel label')).find(l => l.textContent.includes('Calculate the Coast salary needed')).querySelector('input').click()`);
          await setInput('Annual salary — stop saving (CAD)', 900000);
          await calculate('.fire-panel');
          assert.equal(await evaluate('JSON.stringify(window.syntheticRequests.at(-1).result.fundingAdjustments)'), adjustment);
        }
        await capture(`fire-${width}-${name}`, '.fire-panel');
        await checkDrawer('.fire-panel', `fire-${width}-${name}`);
      }
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.person.currentAge = 65; baseline.projectionInputs.person.retirementAge = 67; baseline.projectionInputs.endAge = 69;
      baseline.projectionInputs.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
      for (const phase of [...baseline.projectionInputs.person.employmentIncomePhases, ...baseline.projectionInputs.spendingPhases, ...baseline.projectionInputs.accounts.flatMap(a => a.contributionPhases)]) { phase.startAge += 25; phase.endAge += 25; }
      await openPage('fire-milestones', '.fire-panel'); await calculate('.fire-panel');
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.at(-1).result;
        return result.results.every(r => document.querySelector('[data-milestone="' + r.path + '-' + r.kind + '"]').textContent.includes(r.status === 'unavailable' ? 'Could not be checked' : r.kind === 'full' ? 'Not by age' : 'No earlier transition found'));
      })()`), true);
      await capture(`fire-${width}-mixed-unavailable`, '.fire-panel');
      baseline.projectionInputs = nearFundedAnnualTaxInputs();
      await openPage('spending-capacity', '.capacity-panel'); await calculate('.capacity-panel');
      assert.equal(await evaluate(`(() => {
        const r = window.syntheticRequests.at(-1).result;
        const text = document.querySelector('.analysis-summary').textContent;
        const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
        return r.status === 'available' && r.phases.some(p => p.monthlyDifferenceToday < 0)
          && text.includes('needs a lower monthly budget')
          && r.phases.every(p => text.includes(money(Math.abs(p.monthlyDifferenceToday))) && text.includes(money(p.monthlyLifestyleCapacityToday)))
          && !!document.querySelector('.income-curve svg');
      })()`), true);
      await capture(`capacity-${width}-underfunded`, '.capacity-panel');
      baseline.projectionInputs = fireInputs();
      baseline.projectionInputs.accounts[0].openingBalance = 1000000;
      baseline.projectionInputs.monthlyDiscretionarySpendingToday = 1000;
      baseline.projectionInputs.spendingPhases = [{ ...baseline.projectionInputs.spendingPhases[0], endAge: 42 }, { id: "synthetic-retirement", label: "Synthetic retirement", startAge: 42, endAge: 43, essentialMultiplier: 1, discretionaryMultiplier: 1, source: "explicit_configuration" }, { id: "later-retirement", label: "Later retirement", startAge: 43, endAge: baseline.projectionInputs.endAge, essentialMultiplier: 1.4, discretionaryMultiplier: 0.5, source: "explicit_configuration" }];
      await openPage('spending-capacity', '.capacity-panel');
      await capture(`capacity-${width}-initial`, '.capacity-panel');
      await calculate('.capacity-panel');
      assert.equal(await evaluate(`(() => {
        const result = window.syntheticRequests.at(-1).result;
        const text = document.querySelector('.analysis-summary').textContent;
        return result.phases.every(p => [p.monthlyLifestyleCapacityToday, p.monthlyEssentialToday, p.monthlyDiscretionaryCapacityToday, Math.abs(p.monthlyDifferenceToday)].every(n => text.includes(new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n))));
      })()`), true);
      assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("Your plan allows more for essentials in this period")'), true);
      assert.equal(await evaluate(`document.querySelector('[aria-label="Historical spending categories"]').textContent.includes('Groceries: $500.00')`), true);
      assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("×")'), false);
      await capture(`capacity-${width}-completed`, '.capacity-panel');
      await checkDrawer('.capacity-panel', `capacity-${width}`);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
      assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
      const beforeReturn = projections;
      await evaluate('location.hash = "overview"');
      await until(() => evaluate('!!document.querySelector("#overview")'), Boolean);
      await evaluate('history.back()');
      await until(() => evaluate('!!document.querySelector(".capacity-panel .analysis-summary h3")'), Boolean);
      await evaluate('history.forward()');
      await until(() => evaluate('!document.querySelector(".capacity-panel")'), Boolean);
      assert.equal(projections, beforeReturn);
      await send('Emulation.setEmulatedMedia', { media: 'print' });
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#overview")).display !== "none"'), true);
      await send('Emulation.setEmulatedMedia', { media: 'screen' });
      baseline.projectionInputs.monthlyDiscretionarySpendingToday = 0;
      await openPage('spending-capacity', '.capacity-panel'); await calculate('.capacity-panel');
      assert.equal(await evaluate('!!document.querySelector(".analysis-summary .comparison-cards")'), false);
      assert.equal(await evaluate('document.querySelector(".analysis-audit").textContent.includes("positive configured discretionary spending base")'), true);
      await capture(`capacity-${width}-unavailable`, '.capacity-panel');
      console.log(`PASS: production desktop salary, funded/unfunded extra saving, FIRE outcomes, spending breakdown, drawers, stale state, navigation, print and privacy at ${width}px.`);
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
