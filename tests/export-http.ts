import { balancedSavingsFixture, simpleSavingsFixture } from "./fixtures/surplus";
import { historicalSpendingFixture } from "./fixtures/historical-spending";
import { validatePlannerConfig } from "../src/config/loader";
import { deriveCurrentBaseline } from "../src/domain/baseline/derive";
import { mortgageRenewalInputs } from "./fixtures/mortgage-renewals";
import { currentBaselineFixture } from "./fixtures/projection";
import { buildExplanation } from "../src/domain/explanations/build";
import type { ProjectionResult } from "../src/domain/projection/types";
// Run after npm run build: node --import tsx tests/export-http.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { createServer } from "node:net";
import { resolve } from "node:path";

const token = "synthetic-http-export-token";
const route = "/api/v1/exports/projection";

async function withServer(credential: string, test: (port: number) => Promise<void>) {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  await new Promise<void>((done) => listener.close(() => done()));
  const child = spawn(process.execPath, [resolve(".next/standalone/server.js")], {
    env: {
      ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port),
      PLANNER_EXPORT_TOKEN: credential, LUNCHMONEY_API_TOKEN: "",
      PLANNER_CONFIG_PATH: "/nonexistent/synthetic-config.yaml",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  child.stderr.resume();
  try {
    await new Promise<void>((ready, reject) => {
      const timer = setTimeout(() => reject(new Error("Synthetic HTTP server startup timed out")), 15_000);
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Synthetic HTTP server exited")); });
      child.stdout.on("data", (data: Buffer) => {
        if (data.toString().includes("Ready")) { clearTimeout(timer); ready(); }
      });
    });
    await test(port);
  } finally {
    child.kill("SIGTERM");
    await closed;
  }
}

async function check(port: number, headers: Record<string, string>, expected: number, body?: string, query = "") {
  const result = await new Promise<{ status: number; cache: string | undefined; body: string }>((done, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path: route + query, method: "GET", headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => { text += chunk; });
      res.on("end", () => done({ status: res.statusCode!, cache: res.headers["cache-control"], body: text }));
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Synthetic HTTP request timed out")));
    req.on("error", reject);
    req.end(body);
  });
  assert.equal(result.status, expected);
  assert.equal(result.cache, "no-store");
  if (expected === 400) assert.deepEqual(JSON.parse(result.body), { error: "saved_export_inputs_not_allowed" });
  if (expected === 502) assert.deepEqual(JSON.parse(result.body), { error: "saved_export_failed" });
}

async function main() {
  const auth = { authorization: `Bearer ${token}` };
  await withServer("", async (port) => check(port, auth, 404));
  await withServer(token, async (port) => {
    await check(port, {}, 401);
    await check(port, { authorization: "Bearer incorrect-synthetic-token" }, 401);
    await check(port, auth, 400, undefined, "?overrides={}");
    await check(port, { ...auth, "content-length": "2" }, 400, "{}");
    await check(port, { ...auth, "transfer-encoding": "chunked" }, 400, "{}");
    // With no upstream credential, an allowed request reaches the sanitized
    // missing-token failure. Body refusals above must never reach that path.
    await check(port, auth, 502);
    await check(port, { ...auth, "content-length": "0" }, 502);
    for (const months of [7, 12, 17]) {
      const inputs = balancedSavingsFixture(months);
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/projections`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs }),
      });
      const projection = await response.json() as ProjectionResult;
      assert.equal(response.status, 200, JSON.stringify(projection));
      for (const basis of ["nominal", "real"] as const) {
        assert.ok(projection.annual[0][basis].savingsPolicy.personalRetainedAsCash > 0);
        assert.ok(projection.annual[0][basis].savingsPolicy.workplaceAllowed > 0);
        assert.ok(projection.annual[0][basis].savingsPolicy.unplannedCashSwept > 0);
      }
      assert.equal(projection.scheduledExpensePayments!.at(-1)!.amountNominal, 179.87);
    }
    for (const room of [2000, 400.25, 0]) {
      const inputs = simpleSavingsFixture();
      inputs.accounts[2].contributionPhases[0].contributionRule = "tfsa_only";
      inputs.accounts[4].contributionPhases[0].monthlyAmountToday = 0;
      inputs.person.employmentIncomePhases[0].annualNetCashToday = 12000;
      inputs.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = room;
      inputs.surplusAllocation.targetCashReserveToday = 0;
      assert.equal(inputs.savingsPolicy.mode, "simple");
      if (inputs.savingsPolicy.mode !== "simple") throw new Error("fixture");
      inputs.savingsPolicy.reserveBuildingPhases = [];
      inputs.savingsPolicy.unplannedCash = "sweep_above_targets";
      inputs.savingsPolicy.operatingCashTarget = { targetToday: 0, indexingRate: 0 };
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/projections`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs }),
      });
      assert.equal(response.status, 200);
      const projection = await response.json() as ProjectionResult;
      const deposited = Math.min(1000, room), retained = 1000 - deposited;
      assert.equal(projection.retirementSnapshot.nominal.savingsPolicy.personalAllowed, deposited);
      assert.equal(projection.retirementSnapshot.nominal.savingsPolicy.personalRetainedAsCash, retained);
      assert.equal(projection.retirementSnapshot.nominal.savingsPolicy.unplannedCashSwept, 0);
      assert.equal(projection.retirementSnapshot.nominal.accountBalances["manual:operating"], retained);
      const explanation = buildExplanation("surplus-allocation", { baseline: currentBaselineFixture,
        inputs, projection, overrides: {}, displayMode: "nominal", selectedAllocationYear: 2026 });
      assert.ok(explanation.dataSections.flatMap(s => s.rows).some(row =>
        row.personalAllowed === deposited && row.personalRetainedAsCash === retained));
    }
    const historical = await historicalSpendingFixture();
    const window = { startDate: "2025-07-01", endDate: "2026-07-01", trailingMonths: 12 };
    historical.data.transactions = historical.data.transactions.filter(t => t.date >= window.startDate && t.date <= window.endDate);
    let openingAccounts: unknown;
    for (const enabled of [false, true]) {
      historical.config.accountMappings["manual:96"].includeHistoricalSpending = enabled;
      const baseline = deriveCurrentBaseline(validatePlannerConfig(historical.config), historical.data, window, window.endDate);
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/projections`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs: baseline.projectionInputs }),
      });
      assert.equal(response.status, 200);
      const projection = await response.json() as ProjectionResult;
      assert.equal(baseline.projectionInputs.monthlyEssentialSpendingToday, enabled ? 100 : 20);
      assert.equal(baseline.projectionInputs.monthlyDiscretionarySpendingToday, enabled ? 40 : 0);
      if (!enabled) openingAccounts = baseline.projectionInputs.accounts;
      else assert.deepEqual(baseline.projectionInputs.accounts, openingAccounts);
      assert.ok(!baseline.projectionInputs.liabilities.some(a => a.id === "manual:96"));
      for (const target of ["baseline-essential", "baseline-discretionary"] as const) {
        const explanation = buildExplanation(target, { baseline, inputs: baseline.projectionInputs,
          projection, overrides: {}, displayMode: "nominal", selectedAllocationYear: 2026 });
        const rows = explanation.dataSections!.find(s => s.title === "Category and account audit")!.rows;
        assert.equal(rows.reduce((sum, row) => sum + Number(row.trailingTotal), 0),
          target === "baseline-essential" ? (enabled ? 1200 : 240) : (enabled ? 480 : 0));
      }
    }
    const inputs = mortgageRenewalInputs();
    inputs.events = [{ id: "synthetic-bill", label: "Synthetic bill", direction: "outflow", amountNominal: 100,
      schedule: { cadence: "biweekly", firstDate: "2026-01-02", endDate: "2026-03-13" } }];
    for (const [startDate, expected] of [["2026-01-01", 600], ["2026-01-15", 500], ["2026-02-15", 200]] as const) {
      inputs.startDate = startDate;
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/projections`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs }),
      });
      assert.equal(response.status, 200);
      const result = await response.json() as ProjectionResult;
      assert.equal(result.annual[0].nominal.outflows.oneTime, expected);
      assert.equal(result.scheduledExpensePayments!.reduce((sum, payment) => sum + payment.amountNominal, 0), expected);
      const explanation = buildExplanation("annual-outflows", { baseline: currentBaselineFixture,
        inputs, projection: result, overrides: {}, displayMode: "nominal", selectedAllocationYear: 2026 });
      const rows = explanation.dataSections!.find(section => section.title === "Scheduled expense payments")!.rows;
      assert.equal(rows.reduce((sum, row) => sum + Number(row.amountNominal), 0), expected);
    }

  });
  console.log("PASS: three balanced fixed-bill/TFSA-only projection cases, three TFSA-only API-to-Explain cases, eight production HTTP export checks and three fixed-expense plus two historical-spending projection/API-to-Explain cases.");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
