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
import type { CareerFireResult } from "../src/domain/projection/career-fire";
import { careerFireInputs } from "./fixtures/fire-milestones";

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
  const profile = await mkdtemp(join(tmpdir(), "career-fire-browser-"));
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
    const observed: { result: CareerFireResult | null; inputs: unknown } = { result: null, inputs: null };
    ws.onmessage = event => {
      const message = JSON.parse(String(event.data));
      if (message.id) { const task = pending.get(message.id); pending.delete(message.id); if (message.error) task?.reject(new Error(message.error.message)); else task?.resolve(message.result); }
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      if (message.method === "Fetch.requestPaused") {
        const req = message.params.request;
        if (req.url.endsWith("/projections")) {
          const body = JSON.parse(req.postData);
          if (body.careerFire) {
            calls++; observed.inputs = body.inputs;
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
    const evidenceDir = process.env.CAREER_FIRE_EVIDENCE_DIR;
    if (evidenceDir) await mkdir(evidenceDir, { recursive: true });
    const evidence: Array<Record<string, unknown>> = [];
    const edit = async (label: string, value: string) => evaluate(`(() => {const label=Array.from(document.querySelectorAll('.career-fire label')).find(e=>e.textContent===${JSON.stringify(label)}); const e=label.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const click = (text: string) => evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`);
    const calculate = async () => { await click('Compare careers'); await until(() => evaluate('!!document.querySelector(".career-fire table") && !document.querySelector(".career-fire button").disabled'), Boolean); };
    const capture = async (name: string) => {
      if (!evidenceDir) return;
      await evaluate('document.documentElement.style.scrollBehavior="auto"; document.querySelector(".career-fire table").scrollIntoView({block:"start",behavior:"instant"}); window.scrollBy(0,-100)');
      await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      await writeFile(join(evidenceDir,`${name}.png`),Buffer.from(String(shot.data),'base64'));
    };
    for (const width of [1440,390]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<500});
      baseline.projectionInputs=careerFireInputs();
      await send('Page.navigate',{url:`http://127.0.0.1:${appPort}/?synthetic=${width}#/fire-milestones`});
      await until(()=>evaluate('!!document.querySelector(".career-fire")'),Boolean);
      for (const [i,salary] of [17000,53700,113900].entries()) await edit(`Salary ${i+1} · annual gross CAD`,String(salary));
      await edit('Coast annual gross CAD','18000'); await edit('Barista annual gross CAD','10000');
      await calculate();
      assert(observed.result);
      assert.deepEqual(observed.result.rows.map(r=>r.expected.candidate?.retirementAge??null),[null,45,43]);
      assert.deepEqual(observed.inputs, baseline.projectionInputs);
      const table=String(await evaluate('document.querySelector(".career-fire table").innerText'));
      for (const word of ['$17,000/year','$53,700/year','$113,900/year','Age 45','Age 43','Select risks','Switch at 43 → retire at 50']) assert(table.includes(word),word);
      assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
      assert.equal(await evaluate('localStorage.length+sessionStorage.length'),0);
      await capture(`expected-${width}`);
      await evaluate('Array.from(document.querySelectorAll(".career-fire label")).find(e=>e.textContent==="Combined market and employment").querySelector("input").click()');
      // Retain the default explicit 20% / 12-month recovery scenario here.
      await calculate(); assert(observed.result.rows[2].resilient.candidate);
      await capture(`resilient-${width}`);
      evidence.push({width,case:'three salaries and selected combined risk',rows:observed.result.rows.map(r=>({salary:r.salary,expected:r.expected.candidate?.retirementAge,resilient:r.resilient.candidate?.retirementAge,coast:r.coast.preferred.candidate?.age,laterCoast:r.coast.later?.candidate?.age})),work:observed.result.work});
      await edit('New-job age','41'); await edit('Salary 2 · annual gross CAD','91357');
      assert.equal(await evaluate('!!document.querySelector(".career-fire table")'),false);
      assert(String(await evaluate('document.querySelector(".career-fire").innerText')).includes('Inputs changed'));
      await calculate(); assert.equal(observed.result.request.job.jobAge,41); assert.equal(observed.result.rows[1].salary,91357);
      await capture(`edited-${width}`);
      // Existing goal analysis remains available and performs an ordinary API request.
      await evaluate('Array.from(document.querySelectorAll("summary")).find(e=>e.textContent==="Existing goal-based FIRE analysis").click()');
      await evaluate('Array.from(document.querySelectorAll(".fire-panel button")).find(b=>b.textContent==="Calculate").click()');
      await until(()=>evaluate('document.querySelector(".fire-panel").innerText.includes("Your choices along the way")'),Boolean);
      for(const [hash,selector] of [['career-independence','#income-heading'],['overview','.retirement-readiness'],['spending-capacity','#capacity-heading'],['risk-resilience','#risk-heading']]) {
        await evaluate(`location.hash=${JSON.stringify(hash==='overview'?'overview':'/'+hash)}`);
        if(hash!=='overview') await until(()=>evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),Boolean);
      }
      await evaluate('location.hash="/fire-milestones"'); await until(()=>evaluate('!!document.querySelector(".career-fire table")'),Boolean);
      assert.equal(await evaluate('document.querySelector("#fire-heading")===document.activeElement'),true);
      await edit('Salary 1 · annual gross CAD','18001'); failNext=true; await click('Compare careers');
      await until(()=>evaluate('!!document.querySelector(".career-fire [role=alert]")'),Boolean);
      assert.equal(await evaluate('!!document.querySelector(".career-fire table")'),false);
      console.log(`PASS: production career FIRE API parity, salary edit, job ages, goal analysis, navigation, stale/error, focus and privacy at ${width}px.`);
    }
    assert(calls>=8); assert.deepEqual(exceptions,[]);
    if(evidenceDir) await writeFile(join(evidenceDir,'evidence.json'),JSON.stringify({synthetic:true,productionProjectionRoute:true,evidence},null,2));
  } finally {
    ws?.close(); app.kill("SIGTERM"); chrome.kill("SIGTERM");
    await Promise.all([appClosed,chromeClosed]); await rm(profile,{recursive:true,force:true});
  }
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
