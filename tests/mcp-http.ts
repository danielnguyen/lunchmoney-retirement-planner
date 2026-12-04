import { renewalTreatment } from "./fixtures/mortgage-renewals";
// After npm run build: node --import tsx tests/mcp-http.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

async function main() {
const token = "synthetic-mcp-http-credential", exportToken = "synthetic-export-http-credential";
const directory = await mkdtemp(join(tmpdir(), "planner-mcp-"));
const active = join(directory, "active.yaml"), fixturePath = join(directory, "baseline.json"), readsPath = join(directory, "reads");
const original = await readFile("config/planner.example.yaml", "utf8"), config = parse(original);
const accounts = Object.keys(config.accountMappings).map(key => ({ source: key.split(":")[0], id: key.split(":")[1], name: "synthetic-private-account-marker", display_name: null, to_base: 1000, status: "active", balance_as_of: "2026-07-01T00:00:00Z", balance_last_update: "2026-07-01T00:00:00Z" }));
await writeFile(active, original); await writeFile(readsPath, "");
const fixture = (fail = false) => writeFile(fixturePath, JSON.stringify({ accounts, fail }));
await fixture();
const rpc = (method: string, params?: unknown) => ({ jsonrpc: "2.0", id: 1, method, params });
const call = rpc("tools/call", { name: "saved_plan_summary", arguments: {} });
async function withServer(enabled: boolean, run: (origin: string) => Promise<void>) {
  const listener = createServer(); listener.listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["--import", resolve("tests/fixtures/mcp-upstream.mjs"), resolve(".next/standalone/server.js")], {
    env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1", LUNCHMONEY_API_TOKEN: "synthetic-lunch-token", PLANNER_CONFIG_PATH: active, PLANNER_CONFIG_WRITE_ENABLED: "false", PLANNER_MCP_ENABLED: String(enabled), PLANNER_MCP_TOKEN: token, PLANNER_MCP_ORIGIN: "", PLANNER_EXPORT_TOKEN: exportToken, SYNTHETIC_MCP_FIXTURE: fixturePath, SYNTHETIC_MCP_READS: readsPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = ""; child.stdout.on("data", d => { logs += String(d); }); child.stderr.on("data", d => { logs += String(d); });
  try {
    let ready = false;
    for (let i = 0; i < 150; i++) { try { if ((await fetch(`${origin}/api/v1/health`)).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }
    assert.ok(ready, "Synthetic service startup");
    await run(origin);
  } finally {
    if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    for (const marker of [token, exportToken, "synthetic-private", "annualGrossSalaries", "financialAssetsAtRetirementToday"]) assert.ok(!logs.includes(marker), "No private data or request logging");
  }
}
async function raw(origin: string, body: unknown = call, auth = token, extra: Record<string, string> = {}, method = "POST") {
  const response = await fetch(`${origin}/mcp`, { method, headers: { authorization: auth ? `Bearer ${auth}` : "", accept: "application/json, text/event-stream", "content-type": "application/json", ...extra }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
  assert.equal(response.headers.get("cache-control"), "no-store"); return response;
}
try {
  await withServer(false, async origin => {
    assert.equal((await raw(origin)).status, 404); assert.equal(await readFile(readsPath, "utf8"), "");
  });
  await withServer(true, async origin => {
    for (const credential of ["", "wrong", exportToken]) assert.equal((await raw(origin, call, credential)).status, 401);
    assert.equal((await raw(origin, call, token, { origin: "https://evil.example" })).status, 403);
    assert.equal((await raw(origin, "x".repeat(9000))).status, 413);
    assert.equal((await raw(origin, rpc("resources/read", { uri: "private" }))).status, 400);
    assert.equal((await raw(origin, rpc("tools/call", { name: "saved_plan_summary", arguments: { inputs: {} } }))).status, 400);
    for (const method of ["GET", "DELETE", "PUT", "OPTIONS", "HEAD"]) assert.equal((await raw(origin, null, token, {}, method)).status, 405);
    assert.equal(await readFile(readsPath, "utf8"), "", "No upstream reads on rejected requests");
    const client = new Client({ name: "synthetic-acceptance", version: "1.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    try {
      const list = await client.listTools(); assert.equal(list.tools.length, 8);
      assert.equal(await readFile(readsPath, "utf8"), "", "Initialize and discovery do not read data");
      const summarize = async () => {
        const response = await client.callTool({ name: "saved_plan_summary", arguments: {} });
        assert.ok(!response.isError, "Summary succeeds");
        const text = JSON.stringify(response); assert.ok(Buffer.byteLength(text) < 32768);
        for (const marker of ["synthetic-private", "manual:", "projectionInputs", "lunchMoneyMappings", token]) assert.ok(!text.includes(marker));
        return response.structuredContent as Record<string, unknown>;
      };
      const a = await summarize();
      const exported = await (await fetch(`${origin}/api/v1/exports/projection`, { headers: { authorization: `Bearer ${exportToken}` } })).json();
      assert.equal(a.financialAssetsAtRetirementToday, exported.projection.summary.financialAssetsAtRetirementToday, "Saved export/summary parity");
      accounts.forEach(account => { account.to_base += 10000; }); await fixture();
      const b = await summarize(); assert.notEqual(a.financialAssetsAtRetirementToday, b.financialAssetsAtRetirementToday, "Fresh upstream baseline");
      const readCount = (await readFile(readsPath, "utf8")).split("\n").length;
      const comparison = await client.callTool({ name: "compare_career_scenarios", arguments: { jobChangeAge: b.currentAge, annualGrossSalaries: [31700, 76800, 129300] } });
      assert.ok(!comparison.isError, "Comparison succeeds");
      assert.equal(((comparison.structuredContent as Record<string, unknown>).rows as unknown[]).length, 3);
      assert.equal((await readFile(readsPath, "utf8")).split("\n").length - readCount, 5, "One baseline for all salaries");
      const freshReadCount = async () => (await readFile(readsPath, "utf8")).split("\n").length;
      const invoke = async (name: string, args: Record<string, unknown>) => {
        const before = await freshReadCount();
        const response = await client.callTool({ name, arguments: args });
        assert.ok(!response.isError, `${name} succeeds`);
        assert.equal(await freshReadCount() - before, 5, `${name} resolves exactly one baseline`);
        const text = JSON.stringify(response);
        assert.ok(Buffer.byteLength(text) < 32768);
        for (const marker of ["synthetic-private", "manual:", "projectionInputs", "lunchMoneyMappings", token, "sourceDescription"]) assert.ok(!text.includes(marker), `${name} privacy`);
        return response.structuredContent as Record<string, unknown>;
      };
      const assumptions = await invoke("saved_plan_assumptions", { topics: ["mortgages", "spending", "returns", "benefits", "inflation", "targets"] });
      const series = await invoke("saved_projection_series", { measures: ["financialAssets", "totalNetWorth", "grossCashInflow", "actualContributions", "totalOutflows"] });
      assert.ok((series.points as unknown[]).length <= 20);
      await invoke("career_independence", { jobChangeAge: b.currentAge, retirementAge: b.retirementAge });
      await invoke("fire_milestones", { mode: "goal" });
      await invoke("fire_milestones", { mode: "career", jobChangeAge: b.currentAge, annualGrossSalaries: [76800], coast: { mode: "gross_estimate", annualGrossToday: 18000 }, barista: { mode: "gross_estimate", annualGrossToday: 10000 } });
      const spending = (assumptions.topics as { spending: { periods: Array<{ period: number; startAge: number }> } }).spending;
      const period = spending.periods.find(p => p.startAge >= Number(b.retirementAge));
      assert.ok(period, "Synthetic saved plan has a discoverable retirement period");
      await invoke("spending_capacity", { periods: [period.period] });
      await invoke("risk_resilience", { startMonth: String(b.projectionStartDate).slice(0, 7), shock: .2, unemploymentMonths: 6, recoveryMonths: 12, includeMatrix: true, includeMitigations: true, detail: { scenario: "combined", months: 12 } });
      const beforeInvalid = await freshReadCount();
      for (const [name, args] of [["saved_plan_assumptions", { topics: ["raw"] }], ["career_independence", { jobChangeAge: 40, retirementAge: 50, maxAnnualGrossToday: 123 }], ["risk_resilience", { startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12, detail: { scenario: "combined", months: 25 } }]] as const) {
        assert.equal((await raw(origin, rpc("tools/call", { name, arguments: args }))).status, 400);
      }
      assert.equal(await freshReadCount(), beforeInvalid, "New invalid tools fail before data access");
      assert.deepEqual(await summarize(), b, "Comparison leaves following summary unchanged");
      assert.equal(await readFile(active, "utf8"), original, "Saved configuration unchanged");
      const renewed = structuredClone(config);
      const mortgage = renewed.accountMappings["manual:synthetic-primary-mortgage"];
      mortgage.liability = { ...mortgage.liability, ...renewalTreatment() };
      await writeFile(active, stringify(renewed));
      for (const [asOfMonth, rate, payment, kind] of [["2026-12", .036, 1150, "contractual"], ["2027-01", .051, 1350, "contractual"], ["2028-01", .044, 1300, "assumed"]] as const) {
        const response = await invoke("saved_plan_assumptions", { topics: ["mortgages"], asOfMonth });
        const terms = (response.topics as { mortgages: Array<{ rate: { value: number }; payment: { value: number }; termKind: string; selectedMonth: string }> }).mortgages[0];
        assert.equal(terms.rate.value, rate); assert.equal(terms.payment.value, payment);
        assert.equal(terms.termKind, kind); assert.equal(terms.selectedMonth, asOfMonth);
      }
      const renewedExport = await (await fetch(`${origin}/api/v1/exports/projection`, { headers: { authorization: `Bearer ${exportToken}` } })).json();
      assert.equal(renewedExport.schemaVersion, "13.0");
      const exportText = JSON.stringify(renewedExport);
      assert(exportText.includes('"renewalTerms"'));
      for (const marker of ["synthetic-private", "manual:", token, "synthetic-lunch-token"]) assert(!exportText.includes(marker));
      await writeFile(active, original);
      assert.deepEqual(await summarize(), b, "Restored legacy terms retain summary parity");
      await fixture(true);
      const failed = await client.callTool({ name: "saved_plan_summary", arguments: {} });
      assert.equal(failed.isError, true); assert.ok(JSON.stringify(failed).includes("Lunch Money connection")); assert.ok(!JSON.stringify(failed).includes("synthetic-private"));
    } finally { await client.close(); }
  });
  console.log("PASS: built MCP client initialize/list/call, authorization and protocol refusals before reads, fresh summary/export parity, all eight tools and both FIRE modes, dated mortgage/config/export parity, three-salary comparison, one baseline, unchanged config/summary, sanitized failures, no-store and log privacy.");
} finally { await rm(directory, { recursive: true, force: true }); }

}
main().catch(error => { console.error("Synthetic MCP HTTP acceptance failed", error); process.exitCode = 1; });
