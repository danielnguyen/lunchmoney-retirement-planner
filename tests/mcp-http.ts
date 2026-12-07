import { decisionBrowser } from "./decision-browser";
import { verifyDecisions } from "./decision-evidence-http";
import { verifyRetirement } from "./retirement-evidence-http";
import { verifyAssets } from "./asset-evidence-http";
import { verifyOutflow } from "./outflow-evidence-http";
import { verifyFunding } from "./funding-evidence-http";
import { verifyHomeLiability } from "./home-liability-evidence-http";
import { verifyReservePolicies } from "./reserve-evidence-http";
import { verifyRrifBoundaryCases } from "./rrif-evidence-http";
import { verifyTaxableEvidence } from "./taxable-evidence-http";
import { verifyWithdrawalEvidence } from "./withdrawal-evidence-http";
import { verifySavedComparison } from "./scenario-comparison-http";
import { baselineReconciliationSections } from "../src/domain/explanations/baseline-reconciliation";
import { mkdir } from "node:fs/promises";
import type { CurrentBaseline } from "../src/domain/baseline/types";
import type { ProjectionResult } from "../src/domain/projection/types";
import type { calculateRetirementReadiness, FireMilestoneResult } from "../src/domain/projection/fire-milestones";
import { buildAnnualChartData } from "../src/domain/projection/presentation";
import { renewalTreatment } from "./fixtures/mortgage-renewals";
// After npm run build: node --import tsx tests/mcp-http.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

async function main() {
const outflowOnly = process.argv.includes("--outflow-only");
const exceptionsOnly = process.argv.includes("--exceptions-only");
const spendingOnly = process.argv.includes("--spending-only");
const decisionOnly = process.argv.includes("--decision-only");
const retirementOnly = process.argv.includes("--retirement-only");
// Next discovers standalone static files at startup, before any browser visit.
await cp(resolve(".next/static"), resolve(".next/standalone/.next/static"), { recursive: true });
const token = "synthetic-mcp-http-credential", exportToken = "synthetic-export-http-credential";
const directory = await mkdtemp(join(tmpdir(), "planner-mcp-"));
const active = join(directory, "active.yaml"), fixturePath = join(directory, "baseline.json"), readsPath = join(directory, "reads");
let original = await readFile("config/planner.example.yaml", "utf8");
const config = parse(original);
if (process.env.BENCHMARK_EVIDENCE_DIR) {
  const now = new Date("2026-12-04T00:00:00.000Z");
  config.tax = { mode: "canadian_annual", province: "ON", referenceYear: 2026,
    futureIndexingRate: .02, pensionIncomeCreditEligible: false,
    openingTaxYearBeforeProjectionMonth: { calendarYear: now.getUTCFullYear(),
      throughMonth: now.getUTCMonth(), income: { employment: 100000 * now.getUTCMonth() / 12,
        cpp: 0, oas: 0, pension: 0, rrspWithdrawals: 0, rrifWithdrawals: 0, otherTaxableIncome: 0 } } };
  config.employmentIncomePhases[0].annualNetCashToday = 48000;
  original = stringify(config);
}
config.accountMappings["manual:synthetic-excluded-account"].includeHistoricalSpending = true;
config.categoryMappings["synthetic-excluded-category"] = "exclude";
original = stringify(config);
const accounts = Object.keys(config.accountMappings).map(key => ({ source: key.split(":")[0], id: key.split(":")[1], name: "synthetic-private-account-marker", display_name: null, to_base: 1000, status: "active", balance_as_of: "2026-07-01T00:00:00Z", balance_last_update: "2026-07-01T00:00:00Z" }));
await writeFile(active, original); await writeFile(readsPath, "");
const transactions = process.env.RECONCILIATION_EVIDENCE ? [
  { id: 1, date: "2026-11-10", to_base: -4000 },
  { id: 2, date: "2026-11-20", to_base: -1200 },
  { id: 3, date: "2026-11-21", to_base: 200 },
  { id: 4, date: "2026-11-22", to_base: -5000, category_id: "synthetic-transfer-category" },
].map(t => ({ category_id: "synthetic-income-category", manual_account_id: "synthetic-operating-cash", plaid_account_id: null,
  is_group_parent: false, is_pending: false, status: "reviewed", payee: "synthetic-private-payee", ...t })) : [];
transactions.push(...[
  { id: 101, category_id: "synthetic-essential-category", to_base: 100.01 },
  { id: 102, category_id: "synthetic-essential-category", to_base: 50.02, manual_account_id: "synthetic-excluded-account" },
  { id: 103, category_id: "synthetic-essential-category", to_base: -10.01, manual_account_id: "synthetic-excluded-account" },
  { id: 104, category_id: "synthetic-discretionary-category", to_base: 30.02 },
  { id: 105, category_id: "synthetic-discretionary-category", to_base: -5.01, manual_account_id: "synthetic-excluded-account" },
  { id: 106, category_id: "synthetic-excluded-category", to_base: 999 },
  { id: 107, category_id: "synthetic-essential-category", to_base: 888, payee: "Synthetic mortgage payment" },
  { id: 108, category_id: "synthetic-transfer-category", to_base: 777, manual_account_id: "synthetic-excluded-account" },
].map(t => ({ date: "2026-11-15", manual_account_id: "synthetic-operating-cash", plaid_account_id: null,
  is_group_parent: false, is_pending: false, status: "reviewed", payee: "synthetic-private-payee", ...t })));
if (spendingOnly) {
  // Converted fractional cents in distinct months, including signed refunds.
  transactions.push(...Array.from({ length: 7 }, (_, index) => [
    { category_id: "synthetic-essential-category", to_base: index < 6 ? 1.004 : -0.005 },
    { category_id: "synthetic-discretionary-category", to_base: index < 6 ? 2.004 : -1.005 },
  ].map((amount, kind) => ({ ...transactions[0], ...amount, id: 200 + index * 2 + kind,
    date: `2026-0${index + 1}-15`, manual_account_id: "synthetic-excluded-account" }))).flat());
}
const categories = ["synthetic-essential-category", "synthetic-discretionary-category", "synthetic-excluded-category", "synthetic-income-category", "synthetic-transfer-category"].map(id => ({ id, name: "synthetic-private-category", is_group: false, exclude_from_totals: false }));
if (exceptionsOnly) {
  config.assumptions.inflation = 0;
  config.spendingPhases = [
    { id: "before", label: "Synthetic before", startAge: 38, endAge: 38 + 1 / 12, essentialMultiplier: 2, discretionaryMultiplier: 1 },
    { id: "after", label: "Synthetic after", startAge: 38 + 1 / 12, endAge: 95, essentialMultiplier: 0.5, discretionaryMultiplier: 1 },
  ];
  config.historicalSpendingExceptions = [{ transactionId: 139001, spendingPhaseIds: ["after"] }];
  const source = { ...transactions[0], date: "2026-12-04" };
  transactions.splice(0, transactions.length,
    { ...source, id: 139001, to_base: 1200 }, { ...source, id: 139002, to_base: 600 });
  original = stringify(config);
  await writeFile(active, original);
}
const fixture = (fail = false) => writeFile(fixturePath, JSON.stringify({ accounts, fail, transactions, categories }));
await fixture();
const rpc = (method: string, params?: unknown) => ({ jsonrpc: "2.0", id: 1, method, params });
const call = rpc("tools/call", { name: "saved_plan_summary", arguments: {} });
async function withServer(enabled: boolean, run: (origin: string) => Promise<void>, expireCalculationClock = false) {
  const listener = createServer(); listener.listen(0, "127.0.0.1"); await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(done => listener.close(() => done()));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["--import", resolve("tests/fixtures/mcp-upstream.mjs"), resolve(".next/standalone/server.js")], {
    env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1", LUNCHMONEY_API_TOKEN: "synthetic-lunch-token", PLANNER_CONFIG_PATH: active, PLANNER_CONFIG_WRITE_ENABLED: "false", PLANNER_MCP_ENABLED: String(enabled), PLANNER_MCP_TOKEN: token, PLANNER_MCP_ORIGIN: "", PLANNER_EXPORT_TOKEN: exportToken, SYNTHETIC_SPENDING_ACCEPTANCE: String(spendingOnly || exceptionsOnly), SYNTHETIC_MCP_FIXTURE: fixturePath, SYNTHETIC_MCP_READS: readsPath, SYNTHETIC_EXPIRE_MCP_CLOCK: String(expireCalculationClock) },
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
      const list = await client.listTools();
      while (list.nextCursor) { const page = await client.listTools({ cursor: list.nextCursor }); list.tools.push(...page.tools); list.nextCursor = page.nextCursor; }
      assert.equal(list.tools.length, 20);
      assert.equal(await readFile(readsPath, "utf8"), "", "Initialize and discovery do not read data");
      if (outflowOnly) { await verifyOutflow(origin, active, fixturePath, client); return; }
      if (exceptionsOnly) {
        await decisionBrowser(origin, async () => {}, "exceptions");
        const response = await fetch(`${origin}/api/v1/exports/projection`, { headers: { authorization: `Bearer ${exportToken}` } });
        assert.equal(response.status, 200);
        const text = await response.text();
        for (const marker of ["139001", "transactionId", "historicalSpendingExceptions", "synthetic-private"]) assert.ok(!text.includes(marker));
        assert.ok(JSON.stringify(JSON.parse(text)).includes('"monthlyEssentialExceptionToday":100'));
        return;
      }
      if (spendingOnly) { await decisionBrowser(origin, async () => {}, "spending"); return; }
      if (decisionOnly) { await verifyDecisions(origin, active, fixturePath, client); return; }
      if (retirementOnly) { await verifyRetirement(origin, active, fixturePath, client); return; }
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
      // Use the actual saved baseline for both HTTP boundaries. No separately
      // reconstructed defaults, clock, salary estimate or dollar basis.
      const baselineResponse = await fetch(`${origin}/api/v1/baseline/current`);
      assert.equal(baselineResponse.status, 200);
      const baseline = await baselineResponse.json() as CurrentBaseline;
      const project = async (extra: Record<string, unknown> = {}) => {
        const response = await fetch(`${origin}/api/v1/projections`, { method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ inputs: baseline.projectionInputs, ...extra }) });
        assert.equal(response.status, 200);
        return response.json();
      };
      const projection = await project() as ProjectionResult;
      assert.equal(baseline.cashFlowAudit.essentialSpending.trailingTotal, 140.02);
      assert.equal(baseline.cashFlowAudit.discretionarySpending.trailingTotal, 25.01);
      if (process.env.SPENDING_BROWSER) {
        const baselinePath = join(directory, "spending-baseline.json");
        await writeFile(baselinePath, JSON.stringify(baseline));
        const browser = spawn(process.execPath, ["--import", "tsx", "tests/employment-income-browser.ts"], {
          env: { ...process.env, SPENDING_BASELINE_PATH: baselinePath }, stdio: "inherit" });
        assert.equal((await once(browser, "exit"))[0], 0, "Spending browser/HTTP/MCP parity");
      }
      if (process.env.RECONCILIATION_EVIDENCE) {
        const history = await invoke("saved_baseline_reconciliation", { topic: "income_history", fromYear: 2026, throughYear: 2026 });
        assert.equal((history.rows as Array<Record<string, unknown>>)[0].signedNetCash, 5000);
        assert.equal((history.rows as Array<Record<string, unknown>>)[0].recurrence, "unknown");
      }
      assert.equal(b.financialAssetsAtRetirementToday, projection.summary.financialAssetsAtRetirementToday);
      assert.equal(b.endingFinancialAssetsToday, projection.summary.endingFinancialAssetsToday);
      assert.equal(b.retirementDate, projection.summary.retirementDate);
      const parity: unknown[] = [];
      const measures = ["financialAssets", "totalNetWorth", "grossCashInflow", "netCashAvailable",
        "essential", "discretionary", "tax", "liabilityCashPayment", "actualContributions", "surplusFundedContributions", "totalOutflows"] as const;
      for (const mode of ["real", "nominal"] as const) {
        const chart = buildAnnualChartData(baseline.projectionInputs, projection, mode);
        let fromYear: number | undefined;
        do {
          const args = { mode, measures, ...(fromYear === undefined ? {} : { fromYear }) };
          const page = await invoke("saved_projection_series", args);
          for (const point of page.points as Array<{ year: number; status: string; values: Record<string, number> }>) {
            const index = projection.annual.findIndex(a => a.calendarYear === point.year);
            assert.equal(point.status, projection.annual[index].period.status);
            for (const measure of measures) assert.equal(point.values[measure],
              measure === "totalOutflows" ? projection.annual[index][mode].outflows.total : chart[index][measure]);
          }
          parity.push({ tool: "saved_projection_series", request: args, response: page });
          fromYear = page.nextYear === null ? undefined : Number(page.nextYear);
        } while (fromYear !== undefined);
      }
      for (const mode of ["real", "nominal"] as const) for (const topic of ["income_history", "spending_history", "income_path", "funding", "accounts", "registered_room"] as const) {
        const fromYear = projection.annual[0].calendarYear, throughYear = fromYear + 1;
        const expected = baselineReconciliationSections(baseline, baseline.projectionInputs, projection, mode, topic)
          .flatMap(s => s.rows.map((row): Record<string, string | number> => ({ section: s.title, ...row })))
          .filter(row => { const year = typeof row.year === "number" ? row.year : typeof row.calendarYear === "number" ? row.calendarYear : typeof row.month === "string" ? Number(row.month.slice(0, 4)) : undefined;
            return year === undefined || (year >= fromYear && year <= throughYear); });
        const actual: unknown[] = []; let offset = 0;
        do {
          const page = await invoke("saved_baseline_reconciliation", { topic, mode, fromYear, throughYear, offset });
          actual.push(...page.rows as unknown[]);
          if (page.nextOffset === null) break;
          offset = Number(page.nextOffset);
        } while (offset < 100000);
        assert.deepEqual(actual, expected, `Explain/API/MCP ${topic} ${mode}`);
      }
      const roomFirst = await invoke("saved_baseline_reconciliation", { topic: "registered_room" });
      assert.equal(roomFirst.identity, "saved_plan_with_fresh_source_reads_no_temporary_overrides");
      const roomNext = await invoke("saved_baseline_reconciliation", { topic: "registered_room", offset: roomFirst.nextOffset ?? 0 });
      assert.equal(roomFirst.evidenceFingerprint, roomNext.evidenceFingerprint);
      const emptyRoom = await invoke("saved_baseline_reconciliation", { topic: "registered_room", offset: 100000 });
      assert.deepEqual(emptyRoom.rows, []);
      const outsideRoom = await invoke("saved_baseline_reconciliation", { topic: "registered_room", fromYear: 2300, throughYear: 2300 });
      assert.ok((outsideRoom.rows as Array<Record<string, unknown>>).every(row => row.year === undefined));
      await assert.rejects(client.callTool({ name: "saved_baseline_reconciliation", arguments: { topic: "registered_room", fromYear: 2028, throughYear: 2027 } }), /invalid_tool_arguments/);
      accounts[0].to_base += 1; await fixture();
      const changedRoom = await invoke("saved_baseline_reconciliation", { topic: "registered_room" });
      assert.notEqual(roomFirst.evidenceFingerprint, changedRoom.evidenceFingerprint);
      accounts[0].to_base -= 1; await fixture();
      const fireRequest = { retirementAge: baseline.projectionInputs.person.retirementAge,
        stepMonths: 12, fullCppBenefitMultiplier: 1, solveCoastIncome: false, coast: null, barista: null };
      const fire = await project({ fireMilestones: fireRequest }) as FireMilestoneResult;
      const mcpFire = await invoke("fire_milestones", { mode: "goal", retirementAge: fireRequest.retirementAge,
        stepMonths: 12, fullCppBenefitMultiplier: 1 });
      const results = mcpFire.results as Array<{ kind: string; path: string; status: string;
        candidate: { age: number; date: string; passes: boolean; terminalFinancialAssetsToday: number } | null }>;
      for (const actual of results) {
        const expected = fire.results.find(x => x.kind === actual.kind && x.path === actual.path)!;
        assert.equal(actual.status, expected.status);
        assert.equal(actual.candidate?.age, expected.candidate?.age);
        assert.equal(actual.candidate?.date, expected.candidate?.date);
        assert.equal(actual.candidate?.passes, expected.candidate?.passes);
        assert.equal(actual.candidate?.terminalFinancialAssetsToday, expected.candidate?.terminalFinancialAssetsToday);
      }
      const readiness = await project({ retirementReadiness: true }) as ReturnType<typeof calculateRetirementReadiness>;
      const fixed = (mcpFire.fundingAdjustments as Array<{ retirementAge: number; status: string }>)[0];
      assert.equal(fixed.retirementAge, fire.fundingAdjustments![0].retirementAge);
      assert.equal(fixed.status, fire.fundingAdjustments![0].status);
      const assumptions = await invoke("saved_plan_assumptions", { topics: ["mortgages", "spending", "returns", "benefits", "inflation", "targets"] });
      assert.deepEqual(await project(), projection, "Repeated projection is deterministic");
      if (process.env.BENCHMARK_EVIDENCE_DIR) {
        const full = fire.results.find(x => x.kind === "full" && x.path === "baseline")!;
        assert(full.candidate?.passes, "Synthetic earliest tested Full FIRE candidate passes");
        assert(full.tested.some(c => c.age < full.candidate!.age && !c.passes), "Earlier tested date fails");
        assert.notEqual(full.candidate.age, baseline.projectionInputs.person.retirementAge);
        const evidenceDir = resolve(process.env.BENCHMARK_EVIDENCE_DIR);
        await mkdir(evidenceDir, { recursive: true });
        const safeExport = await (await fetch(`${origin}/api/v1/exports/projection`,
          { headers: { authorization: `Bearer ${exportToken}` } })).json();
        const evidence = { synthetic: true, scenario: "same saved synthetic plan",
          projectionRequest: { inputs: safeExport.projection.inputs }, summary: b, assumptions, parity,
          fixedTarget: { retirementAge: readiness.active.retirementAge, date: readiness.active.date,
            status: readiness.active.status, extraAssetsAtRetirementToday: readiness.active.extraAssetsAtRetirementToday,
            failure: readiness.active.failure ? { date: readiness.active.failure.date,
              category: readiness.active.failure.category, shortfallToday: readiness.active.failure.shortfallToday } : null },
          fire: { request: fireRequest, response: mcpFire,
            tested: fire.results.map(x => ({ kind: x.kind, path: x.path,
              candidates: x.tested.map(c => ({ age: c.age, date: c.date, passes: c.passes,
                terminalFinancialAssetsToday: c.terminalFinancialAssetsToday,
                failure: c.failure ? { date: c.failure.date, category: c.failure.category,
                  shortfallToday: c.failure.shortfallToday } : null })) })) } };
        const text = JSON.stringify(evidence, null, 2);
        for (const marker of ["synthetic-private", "manual:", token, "synthetic-lunch-token"]) assert(!text.includes(marker));
        await writeFile(join(evidenceDir, "mcp-parity.json"), text + "\n");
        const baselinePath = join(directory, "browser-baseline.json");
        await writeFile(baselinePath, JSON.stringify(baseline));
        const browser = spawn(process.execPath, ["--import", "tsx", "tests/employment-income-browser.ts"], {
          env: { ...process.env, BENCHMARK_BASELINE_PATH: baselinePath }, stdio: "inherit" });
        assert.equal((await once(browser, "exit"))[0], 0, "Same saved plan in production browser");
      }

      const series = await invoke("saved_projection_series", { measures: ["financialAssets", "totalNetWorth", "grossCashInflow", "actualContributions", "surplusFundedContributions", "totalOutflows"] });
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
      const eventConfig = structuredClone(config);
      eventConfig.futureEvents = [2027, 2028].map(calendarYear => ({ id: `synthetic-event-${calendarYear}`, label: "synthetic-private-event", calendarYear, month: 2, amountToday: 123, direction: "inflow" }));
      await writeFile(active, stringify(eventConfig));
      const eventPage = await invoke("saved_baseline_reconciliation", { topic: "income_path", fromYear: 2027, throughYear: 2027 });
      const eventRows = eventPage.rows as Array<Record<string, unknown>>;
      assert.deepEqual(eventRows.filter(row => row.section === "Projected inflow events").map(row => row.calendarYear), [2027], "Explicit event-range oracle");
      assert.equal(eventRows.filter(row => row.section === "Resolved employment phases").length, baseline.projectionInputs.person.employmentIncomePhases.length);
      const configuredIncome = structuredClone(eventConfig);
      configuredIncome.employmentIncomePhases[0].annualNetCashToday = baseline.projectionInputs.person.employmentIncomePhases[0].annualNetCashToday;
      await writeFile(active, stringify(configuredIncome));
      const explicitPage = await invoke("saved_baseline_reconciliation", { topic: "income_path", fromYear: 2027, throughYear: 2027 });
      if (eventConfig.employmentIncomePhases[0].annualNetCashToday === "live_baseline") {
        assert.notEqual(explicitPage.evidenceFingerprint, eventPage.evidenceFingerprint, "Source-only configuration change invalidates continuation");
        assert.equal((explicitPage.rows as Array<Record<string, unknown>>)[0].source, "local_configuration");
      }
      await writeFile(active, original);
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
      await verifyDecisions(origin, active, fixturePath, client);
      await verifyRetirement(origin, active, fixturePath, client);
      await verifyOutflow(origin, active, fixturePath, client);
      await verifyAssets(origin, active, fixturePath, client);
      await verifyFunding(origin, active, fixturePath, client);
      await verifyHomeLiability(origin, active, fixturePath, client);
      await verifyTaxableEvidence(origin, active, fixturePath, client);
      await verifyRrifBoundaryCases(origin, active, fixturePath, client);
      await verifyReservePolicies(origin, active, fixturePath, client);
      await verifyWithdrawalEvidence(origin, active, fixturePath, client);
      await verifySavedComparison(origin, active, client);
      await fixture(true);
      const failed = await client.callTool({ name: "saved_plan_summary", arguments: {} });
      assert.equal(failed.isError, true); assert.ok(JSON.stringify(failed).includes("Lunch Money connection")); assert.ok(!JSON.stringify(failed).includes("synthetic-private"));
    } finally { await client.close(); }
  });
  if (outflowOnly) { console.log("PASS: focused production cash sources/uses, browser, CSV and MCP regression."); return; }
  if (exceptionsOnly) { console.log("PASS: saved exceptions through production dashboard/API, career boundary and export privacy."); return; }
  if (spendingOnly) { console.log("PASS: production monthly spending comparison, both bases, temporary edit and CSV."); return; }
  if (decisionOnly) { console.log("PASS: focused production decision evidence capture."); return; }
  if (retirementOnly) { console.log("PASS: focused production retirement evidence capture."); return; }
  await fixture();
  for (const tool of ["saved_retirement_evidence", "saved_asset_evidence", "saved_outflow_evidence", "saved_funding_evidence", "saved_rrif_evidence", "saved_reserve_evidence", "saved_home_liability_evidence"]) await withServer(true, async origin => {
    const response = await raw(origin, rpc("tools/call", { name: tool, arguments: { view: tool === "saved_retirement_evidence" ? "readiness" : tool === "saved_asset_evidence" ? "accounts" : "annual" } }));
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.result.isError, true);
    assert.equal(payload.result.structuredContent, undefined);
    assert.deepEqual(payload.result.content, [{ type: "text", text: "Calculation unavailable. Review the saved plan in the planner and retry with supported assumptions." }]);
  }, true);
  console.log("PASS: production outflow/funding/RRIF/reserve/home-liability MCP deadline exhaustion returns a sanitized whole-request error without partial evidence.");
  console.log("PASS: built MCP client initialize/list/call, authorization and protocol refusals before reads, fresh summary/export parity, all twenty tools including paginated spending/income/funding/account/registered-room evidence in both bases and both FIRE modes, dated mortgage/config/export parity, three-salary comparison, one baseline, unchanged config/summary, sanitized failures, no-store and log privacy.");
} finally { await rm(directory, { recursive: true, force: true }); }

}
main().catch(error => { console.error("Synthetic MCP HTTP acceptance failed", error); process.exitCode = 1; });
