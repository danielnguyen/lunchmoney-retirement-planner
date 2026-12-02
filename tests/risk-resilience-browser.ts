// Synthetic production-browser acceptance. Run after npm run build with Chromium installed:
// node --import tsx tests/risk-resilience-browser.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { currentBaselineFixture } from "./fixtures/projection";
import type { RiskResult } from "../src/domain/projection/risk-resilience";
import { fireInputs, multiPhaseRiskInputs } from "./fixtures/fire-milestones";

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
  const profile = await mkdtemp(join(tmpdir(), "risk-browser-"));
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
    const exceptions: string[] = [];
    let calls = 0, failNext = false;
    const observed: { result: RiskResult | null } = { result: null };
    ws.onmessage = event => {
      const message = JSON.parse(String(event.data));
      if (message.id) { const task = pending.get(message.id); pending.delete(message.id); if (message.error) task?.reject(new Error(message.error.message)); else task?.resolve(message.result); }
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      if (message.method === "Fetch.requestPaused") {
        const req = message.params.request;
        if (req.url.endsWith("/projections")) {
          const body = JSON.parse(req.postData);
          if (body.riskResilience) {
            calls++;
            if (failNext) { failNext = false; void send("Fetch.fulfillRequest", { requestId: message.params.requestId, responseCode: 400, body: Buffer.from('{}').toString('base64') }); return; }
            // Observe real production HTTP evidence; no fixture replaces projection results.
            void fetch(`http://127.0.0.1:${appPort}/api/v1/projections`, { method: "POST", headers: { "Content-Type": "application/json" }, body: req.postData }).then(async response => {
              const text = await response.text(); observed.result = JSON.parse(text);
              await send("Fetch.fulfillRequest", { requestId: message.params.requestId, responseCode: response.status, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(text).toString("base64") });
            });
          } else void send("Fetch.continueRequest", { requestId: message.params.requestId });
        } else void send("Fetch.fulfillRequest", { requestId: message.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify(req.url.includes("/config/sync") ? { available: false } : baseline)).toString("base64") });
      }
    };
    await send("Page.enable"); await send("Runtime.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/v1/baseline/current" }, { urlPattern: "*/api/v1/config/sync" }, { urlPattern: "*/api/v1/projections" }] });
    const evaluate = async (expression: string) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error("Browser script failed"); return (r.result as { value: unknown }).value; };
    const evidenceDir = process.env.RISK_EVIDENCE_DIR;
    if (evidenceDir) await mkdir(evidenceDir, { recursive: true });
    const evidence: Array<Record<string, unknown>> = [];
    const edit = async (label: string, value: string, select = false) => evaluate(`(() => {const label=Array.from(document.querySelectorAll("[role=dialog] label")).find(e=>e.textContent.startsWith(${JSON.stringify(label)})); const e=label.querySelector(${JSON.stringify(select ? "select" : "input")}); Object.getOwnPropertyDescriptor(${select ? "HTMLSelectElement" : "HTMLInputElement"}.prototype,"value").set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(${JSON.stringify(select ? "change" : "input")},{bubbles:true}));})()`);
    const capture = async (name: string, selector = "#risk-heading") => {
      if (!evidenceDir) return;
      await evaluate(`document.documentElement.style.scrollBehavior = "auto"; window.scrollTo({ top: document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top + scrollY - (getComputedStyle(document.querySelector(".application-header")).position === "sticky" ? document.querySelector(".application-header").getBoundingClientRect().height : 0) - 16, behavior: "instant" })`);
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      await writeFile(join(evidenceDir, `${name}.png`), Buffer.from(String(shot.data), "base64"));
      evidence.push({ name, summary: await evaluate('document.querySelector(".analysis-summary").innerText'), visibleWordCount: String(await evaluate('document.querySelector("[aria-labelledby=risk-heading]").innerText')).split(/\s+/).length, server: observed.result ? { reason: observed.result.combined.reason, terminalMarginToday: observed.result.combined.terminalMarginToday } : null });
    };
    for (const width of [1440, 390]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 500 });
      for (const kind of ["passing", "reserve", "forced", "goal", "shortfall", "unavailable", "multi", "higher", "lower", "no-recovery"] as const) {
        const p = ["multi","higher","lower","no-recovery"].includes(kind) ? multiPhaseRiskInputs() : fireInputs(); p.surplusAllocation.reserveIndexingRate = 0;
        p.surplusAllocation.targetCashReserveToday = kind === "passing" ? 6000 : 20000;
        if (kind === "reserve") p.accounts[0].openingBalance = 10000;
        if (["forced", "shortfall"].includes(kind)) p.accounts[0].openingBalance = 0;
        if (kind === "goal") p.retirementRequirement.minimumEndingFinancialAssetsToday = 1000000;
        if (kind === "shortfall") p.accounts[1].openingBalance = 0;
        if (kind === "unavailable") { p.returnScenario = { label: "Synthetic overlap", source: "explicit_configuration" }; p.accounts[1].returnPath = { mode: "monthly", source: "explicit_configuration", entries: [{ calendarMonth: "2026-01", monthlyReturn: -.1 }] }; }
        baseline.projectionInputs = p;
        await send("Page.navigate", { url: `http://127.0.0.1:${appPort}/?syntheticCase=${kind}-${width}#/risk-resilience` });
        await until(() => evaluate('!!document.querySelector("#risk-heading") && !document.body.innerText.includes("Combined risk matrix")'), Boolean);
        if (["higher","lower","no-recovery"].includes(kind)) {
          await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Advanced settings").click()');
          if (kind === "no-recovery") await edit("Hypothetical recovery duration", "0");
          else { await edit("Reemployment terms", "gross_estimate", true); await edit("Annual gross pay", kind === "higher" ? "150000" : "20000"); }
          await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
        }
        await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Calculate").click()');
        await until(() => evaluate('document.body.innerText.includes("Combined risk matrix")'), Boolean);
        const text = String(await evaluate('document.querySelector(".analysis-summary").innerText'));
        assert(observed.result); assert(text.includes(observed.result.combined.reason), "Visible conclusion matches production server evidence");
        if (kind === "reserve") { assert(text.includes("50% short"),text); assert(text.includes("48 months observed"),text); assert.equal(observed.result.combined.reserveRunwayMonths,0); }
        const comparisonText=String(await evaluate('Array.from(document.querySelectorAll("figure")).find(e=>e.getAttribute("aria-label")==="End margin (today CAD)").innerText'));
        const money=(n:number|null)=>n===null?"Unavailable":new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",maximumFractionDigits:0}).format(n);
        for(const o of [observed.result.baseline,observed.result.market,observed.result.employment,observed.result.combined]) assert(comparisonText.includes(money(o.terminalMarginToday)),"Chart labels match engine margins");
        if (kind === "multi") { assert.equal(observed.result.request.postEmployment.mode,"configured_path"); assert(Math.abs(observed.result.baseline.rows[180].employmentToday-observed.result.employment.rows[180].employmentToday)<.01); }
        if (kind === "higher" || kind === "lower") { assert(text.includes("Alternative")); const delta=observed.result.register.employment.incomeChangeToday!; assert(kind === "higher" ? delta>0 : delta<0); assert.equal(await evaluate('!!Array.from(document.querySelectorAll("figure")).find(e=>e.getAttribute("aria-label")==="Baseline versus alternative employment path")'),true); }
        if (kind === "no-recovery") { assert(text.includes("No catch-up")); assert.equal(observed.result.recoveryEnd,null); }
        if (kind === "forced") assert(text.includes("0 full months") && text.includes("2026-01") && text.includes("$1,000"));
        if (kind === "goal") assert(text.includes("retirement ending-asset goal is missed"));
        if (kind === "shortfall") {
          assert(text.includes("Required expenses cannot all be paid"));
          assert(text.includes("Ending margins are withheld"));
          assert.equal(observed.result.combined.terminalMarginToday, null);
          assert(observed.result.combined.rows.at(-1)!.cashToday + observed.result.combined.rows.at(-1)!.investmentsToday > 0);
          assert(String(await evaluate('document.querySelector(".mitigation-conclusions").innerText')).includes("$6,000"));
          await capture(`mitigations-${width}`, "#risk-mitigations");
        }
        if (kind === "forced") {
          assert(observed.result.boundaries[1].brackets.length > 0);
          assert(String(await evaluate('document.body.innerText')).includes("Tested boundary:"));
          await capture(`boundaries-${width}`, "#risk-boundaries");
        }
        if (kind === "unavailable") assert(text.includes("overlaps a configured"));
        await capture(`${kind}-${width}`);
        if (["multi","higher","lower","no-recovery"].includes(kind)) await capture(`${kind}-comparison-${width}`, ".risk-chart");
        if (kind === "shortfall") {
          await evaluate('Array.from(document.querySelectorAll("summary")).find(s=>s.textContent==="All mitigation results and selection").click()');
          await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.startsWith("Hypothetical external cash") && b.textContent.includes("10,000")).click()');
          const mitigated = String(await evaluate('document.querySelector(".analysis-summary").innerText'));
          const serverMitigation=observed.result.mitigations.find(m=>m.label.startsWith("Hypothetical") && m.value===10000)!;
          assert.equal(serverMitigation.outcome.goalMet,true);assert(mitigated.includes(serverMitigation.outcome.reason));
          assert(!mitigated.includes("Ending margins are withheld"));
          await capture(`shortfall-mitigated-${width}`);
        }
        if (kind === "passing") await capture(`matrix-${width}`, ".risk-matrix");
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, "No page overflow");
        assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
        await evaluate('Array.from(document.querySelectorAll("button")).find(b => (b.getAttribute("aria-label") || "").startsWith("0 months unemployment, 0%")).click()');
        assert(String(await evaluate('document.querySelector(".analysis-summary").innerText')).includes("0 months unemployment and 0% investment loss"));
      }
      await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Advanced settings").click()');
      await until(() => evaluate('!!document.querySelector("[role=dialog]")'), Boolean);
      assert.equal(await evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)'), true);
      await evaluate('(() => {const e=document.querySelector("[role=dialog] input[type=number]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"10"); e.dispatchEvent(new Event("input",{bubbles:true}));})()');
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await until(() => evaluate('!document.querySelector("[role=dialog]")'), Boolean);
      assert.equal(await evaluate('document.activeElement.textContent'), "Advanced settings");
      assert.equal(await evaluate('document.querySelector(".analysis-summary").textContent.includes("Assumptions changed")'), true);
      await capture(`stale-${width}`);
      failNext = true;
      await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Calculate").click()');
      await until(() => evaluate('!!document.querySelector("[role=alert]")'), Boolean);
      await capture(`error-${width}`);
      console.log(`PASS: production risk API/summary parity, ten outcomes, chart values and career paths, matrix selection, stale/error, keyboard, overflow and privacy at ${width}px.`);
    }
    assert(calls >= 14); assert.deepEqual(exceptions, []);
    if (evidenceDir) await writeFile(join(evidenceDir, "evidence.json"), JSON.stringify({ synthetic: true, productionProjectionRoute: true, evidence }, null, 2));
  } finally {
    ws?.close(); app.kill("SIGTERM"); chrome.kill("SIGTERM");
    await Promise.all([appClosed, chromeClosed]); await rm(profile, { recursive: true, force: true });
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
