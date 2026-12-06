import * as planner from "@/src/mcp/planner";
import * as projection from "@/src/domain/projection/calculate";
import { careerPreset } from "@/src/domain/scenario/career";
import { fireInputs } from "./fixtures/fire-milestones";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST, GET } from "@/app/mcp/route";
import { loadCurrentBaseline } from "@/src/domain/baseline/load";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { calculateJobEvaluation } from "@/src/domain/projection/employment-income";
import { compareCareers, savedPlanSummary } from "@/src/mcp/planner";
import { currentBaselineFixture } from "./fixtures/projection";
import { careerFireInputs, careerFireRequest } from "./fixtures/fire-milestones";

vi.mock("@/src/domain/baseline/load", () => ({ loadCurrentBaseline: vi.fn() }));
const load = vi.mocked(loadCurrentBaseline);
const token = "synthetic-mcp-token";
function baseline() { return { ...structuredClone(currentBaselineFixture), projectionInputs: careerFireInputs() }; }
const rpc = (method: string, params?: unknown) => ({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });
const call = (name = "saved_plan_summary", args: unknown = {}) => rpc("tools/call", { name, arguments: args });
function request(body: unknown, overrides: Record<string, string> = {}, method = "POST", query = "") {
  return new Request(`http://localhost/mcp${query}`, { method, headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json", ...overrides }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
}
async function result(body = call()) {
  const response = await POST(request(body));
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.status).toBe(200);
  return (await response.json()).result;
}
beforeEach(() => {
  vi.stubEnv("PLANNER_MCP_ENABLED", "true"); vi.stubEnv("PLANNER_MCP_TOKEN", token);
  vi.stubEnv("PLANNER_EXPORT_TOKEN", "synthetic-export-token"); vi.stubEnv("PLANNER_MCP_ORIGIN", "");
  vi.stubEnv("LUNCHMONEY_API_TOKEN", "synthetic-lunch-token");
  load.mockReset(); load.mockResolvedValue(baseline());
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("MCP boundary", () => {
  it.each([undefined, "false", "TRUE"])("is disabled unless explicitly enabled: %s", async enabled => {
    vi.stubEnv("PLANNER_MCP_ENABLED", enabled);
    expect((await POST(request(call()))).status).toBe(404); expect(load).not.toHaveBeenCalled();
  });
  it.each(["", "synthetic-export-token"])("requires a separate nonempty MCP credential: %s", async value => {
    vi.stubEnv("PLANNER_MCP_TOKEN", value);
    expect((await POST(request(call()))).status).toBe(404); expect(load).not.toHaveBeenCalled();
  });
  it.each(["", "Bearer wrong", "Bearer synthetic-export-token"])("rejects credentials before data access", async authorization => {
    const response = await POST(request(call(), { authorization }));
    expect(response.status).toBe(401); expect(response.headers.get("cache-control")).toBe("no-store"); expect(load).not.toHaveBeenCalled();
  });
  it("protects both retirement views and rejects temporary inputs before any source read", async () => {
    for (const view of ["outlook", "readiness"]) {
      expect((await POST(request(call("saved_retirement_evidence", { view }), { authorization: "" }))).status).toBe(401);
      expect((await POST(request(call("saved_retirement_evidence", { view, inputs: {} })))).status).toBe(400);
    }
    expect(load).not.toHaveBeenCalled();
  });
  it.each(["https://evil.example", "null"])("validates Origin on POST and GET: %s", async origin => {
    for (const method of ["POST", "GET"]) expect((await POST(request(call(), { origin }, method))).status).toBe(403);
    expect(load).not.toHaveBeenCalled();
  });
  it("accepts only the configured exact origin", async () => {
    vi.stubEnv("PLANNER_MCP_ORIGIN", "https://owner.example");
    expect((await POST(request(rpc("tools/list"), { origin: "https://owner.example" }))).status).toBe(200);
    expect((await POST(request(call(), { origin: "https://owner.example.evil" }))).status).toBe(403);
    expect(load).not.toHaveBeenCalled();
  });
  it.each(["GET", "DELETE", "PUT", "PATCH", "OPTIONS", "HEAD"])("authenticates unsupported HTTP %s", async method => {
    expect((await GET(request(null, { authorization: "" }, method))).status).toBe(401);
    const response = await GET(request(null, {}, method));
    expect(response.status).toBe(405); expect(response.headers.get("cache-control")).toBe("no-store"); expect(load).not.toHaveBeenCalled();
  });
  it.each([{ ...call(), inputs: {} }, rpc("tools/call", { name: "saved_plan_summary", arguments: {}, inputs: {} }), rpc("resources/read"), rpc("prompts/get"), rpc("logging/setLevel"), [call(), call()], call("export"), call("saved_plan_summary", { inputs: {} }), call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: [] }), call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: Array(6).fill(1) }), call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: [-1] }), call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: [1000001] }), call("compare_career_scenarios", { jobChangeAge: "40", annualGrossSalaries: [1000] }), call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: [1000], inputs: {} })])("refuses unsupported operation or input before reading", async body => {
    expect((await POST(request(body))).status).toBe(400); expect(load).not.toHaveBeenCalled();
  });
  it("bounds declared and streamed bodies, rejects query and encoding", async () => {
    for (const r of [request(call(), { "content-length": "9000" }), request("x".repeat(9000))]) expect((await POST(r)).status).toBe(413);
    for (const r of [request(call(), {}, "POST", "?inputs=secret"), request(call(), { "content-encoding": "gzip" }), request("invalid")]) expect((await POST(r)).status).toBe(400);
    expect(load).not.toHaveBeenCalled();
  });
  it.each([
    ["accept", "text/plain"], ["content-type", "text/plain"], ["mcp-protocol-version", "unsupported"],
  ])("rejects invalid transport headers before reading", async (name, value) => {
    const response = await POST(request(call(), { [name]: value }));
    expect(response.status).toBeGreaterThanOrEqual(400); expect(load).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("cancels a stalled body and releases admission without a baseline read", async () => {
    vi.useFakeTimers();
    try {
      const cancel = vi.fn();
      const stream = new ReadableStream({ cancel });
      const pending = POST(new Request("http://localhost/mcp", {
        method: "POST", headers: { authorization: `Bearer ${token}` }, body: stream, duplex: "half",
      } as RequestInit));
      await vi.advanceTimersByTimeAsync(10001);
      expect((await pending).status).toBe(400); expect(cancel).toHaveBeenCalled(); expect(load).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
    expect((await POST(request(rpc("tools/list")))).status).toBe(200);
  });
  it("initializes and discovers twenty typed read-only tools without reading data", async () => {
    const init = await result(rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "synthetic", version: "1" } }));
    expect(init.serverInfo.name).toBe("saved-retirement-planner");
    const list = await result(rpc("tools/list"));
    while (list.nextCursor) { const page = await result(rpc("tools/list", { cursor: list.nextCursor })); list.tools.push(...page.tools); list.nextCursor = page.nextCursor; }
    expect(list.tools.map((t: { name: string }) => t.name)).toEqual(["saved_retirement_evidence", "saved_asset_evidence", "saved_outflow_evidence", "saved_funding_evidence", "saved_home_liability_evidence", "saved_reserve_evidence", "saved_rrif_evidence", "saved_annual_tax_evidence", "saved_taxable_evidence", "saved_withdrawal_evidence", "saved_scenario_comparison", "saved_baseline_reconciliation", "saved_plan_summary", "compare_career_scenarios", "saved_plan_assumptions", "saved_projection_series", "fire_milestones", "career_independence", "spending_capacity", "risk_resilience"]);
    for (const tool of list.tools) { expect(tool.annotations.readOnlyHint).toBe(true); expect(tool.inputSchema.additionalProperties).toBe(false); }
    expect(load).not.toHaveBeenCalled();
  });
  it.each([
    ["career_independence", { view: "job", jobChangeAge: 40, retirementAge: 44, annualSalary: 60000 }],
    ["fire_milestones", { mode: "goal" }],
    ["risk_resilience", { view: "detail", startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12 }],
  ])("discards partial %s evidence when the shared request budget expires", async (name, args) => {
    vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { throw new Error("synthetic-private-budget"); });
    const failed = await result(call(name as string, args));
    expect(failed.isError).toBe(true);
    expect(failed.structuredContent).toBeUndefined();
    expect(JSON.stringify(failed)).not.toContain("synthetic-private-budget");
  });
  it("rejects invalid catalog cursors without loading the saved plan", async () => {
    for (const cursor of ["private-marker", "-1", "99", "01"]) {
      const response = await POST(request(rpc("tools/list", { cursor })));
      expect(JSON.stringify(await response.json())).not.toContain("private-marker");
      expect(load).not.toHaveBeenCalled();
    }
  });

  it("sanitizes withdrawal exhaustion at each simulation and after completion", async () => {
    const { drawdownFixture } = await import("./fixtures/withdrawal");
    const b = baseline(); b.projectionInputs = drawdownFixture();
    b.projectionInputs.endAge = 61; b.projectionInputs.spendingPhases[0].endAge = 61;
    load.mockResolvedValue(b);
    let calls = 0;
    vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { calls++; });
    expect((await result(call("saved_withdrawal_evidence", { view: "annual" }))).isError).not.toBe(true);
    const total = calls; expect(total).toBeGreaterThanOrEqual(5);
    for (const stop of [1, total - 2, total - 1, total]) {
      calls = 0;
      vi.mocked(planner.calculationBudget).mockReturnValue(() => { if (++calls === stop) throw new Error("synthetic-private-budget"); });
      const failed = await result(call("saved_withdrawal_evidence", { view: "comparison" }));
      expect(failed.isError).toBe(true); expect(failed.structuredContent).toBeUndefined();
      expect(failed.content).toEqual([{ type: "text", text: "Calculation unavailable. Review the saved plan in the planner and retry with supported assumptions." }]);
    }
  });

  it("sanitizes taxable evidence budget exhaustion without partial rows", async () => {
    const { taxableBaseline } = await import("./fixtures/taxable");
    load.mockResolvedValue(taxableBaseline());
    let calls = 0;
    vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { calls++; });
    expect((await result(call("saved_taxable_evidence", { view: "accounts" }))).isError).not.toBe(true);
    const total = calls;
    for (const stop of [1, total]) {
      calls = 0;
      vi.mocked(planner.calculationBudget).mockReturnValue(() => { if (++calls === stop) throw new Error("synthetic-private-budget"); });
      const failed = await result(call("saved_taxable_evidence", { view: "accounts" }));
      expect(failed.isError).toBe(true);
      expect(failed.structuredContent).toBeUndefined();
      expect(JSON.stringify(failed)).not.toContain("synthetic-private");
    }
  });

  it("sanitizes annual tax evidence budget exhaustion without partial rows", async () => {
    const { taxableBaseline } = await import("./fixtures/taxable");
    load.mockResolvedValue(taxableBaseline());
    let calls = 0;
    vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { calls++; });
    expect((await result(call("saved_annual_tax_evidence", { view: "annual" }))).isError).not.toBe(true);
    const total = calls;
    for (const stop of [1, total]) {
      calls = 0;
      vi.mocked(planner.calculationBudget).mockReturnValue(() => { if (++calls === stop) throw new Error("synthetic-private-budget"); });
      const failed = await result(call("saved_annual_tax_evidence", { view: "annual" }));
      expect(failed.isError).toBe(true);
      expect(failed.structuredContent).toBeUndefined();
      expect(JSON.stringify(failed)).not.toContain("synthetic-private");
    }
  });

  it.each(["saved_retirement_evidence", "saved_asset_evidence", "saved_outflow_evidence", "saved_funding_evidence", "saved_rrif_evidence", "saved_reserve_evidence", "saved_home_liability_evidence"])("sanitizes %s budget exhaustion without partial rows", async tool => {
    const { taxableBaseline } = await import("./fixtures/taxable");
    load.mockResolvedValue(taxableBaseline());
    let calls = 0;
    vi.spyOn(planner, "calculationBudget").mockReturnValue(() => { calls++; });
    expect((await result(call(tool, { view: tool === "saved_retirement_evidence" ? "readiness" : tool === "saved_asset_evidence" ? "accounts" : "annual" }))).isError).not.toBe(true);
    const total = calls;
    for (const stop of [1, total]) {
      calls = 0;
      vi.mocked(planner.calculationBudget).mockReturnValue(() => { if (++calls === stop) throw new Error("synthetic-private-budget"); });
      const failed = await result(call(tool, { view: tool === "saved_retirement_evidence" ? "readiness" : tool === "saved_asset_evidence" ? "accounts" : "annual" }));
      expect(failed.isError).toBe(true);
      expect(failed.structuredContent).toBeUndefined();
      expect(JSON.stringify(failed)).not.toContain("synthetic-private");
    }
  });

  it("rejects an expired comparison continuation without a successful page", async () => {
    const b = structuredClone(currentBaselineFixture);
    b.scenarioComparison = [{ id: "synthetic-private-id", label: "synthetic-private-label", spending: [], personalContributions: [], contributionPolicy: "cash_constrained" }];
    load.mockResolvedValue(b);
    const first = await result(call("saved_scenario_comparison", { view: "trajectory", scenario: 1 }));
    expect(first.isError).not.toBe(true);
    const page = first.structuredContent;
    expect(page.totalRows).toBeGreaterThan(12);
    expect(page.nextOffset).toBe(12);
    const args = { view: "trajectory", scenario: 1, offset: page.nextOffset, evidenceFingerprint: page.evidenceFingerprint };
    const normal = await result(call("saved_scenario_comparison", args));
    expect(normal.structuredContent.rows.length).toBeGreaterThan(0);
    const originalBudget = planner.calculationBudget;
    vi.spyOn(planner, "calculationBudget").mockImplementation(baseline => {
      const budget = originalBudget(baseline);
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 30001);
      return budget;
    });
    const expired = await result(call("saved_scenario_comparison", args));
    expect(expired.isError).toBe(true);
    expect(expired.structuredContent).toBeUndefined();
    expect(expired.content).toEqual([{ type: "text", text: "Calculation unavailable. Review the saved plan in the planner and retry with supported assumptions." }]);
    expect(JSON.stringify(expired)).not.toContain("synthetic-private");
  });

  it("rejects budget expiry during Coast verification instead of reporting infeasibility", async () => {
    const b = { ...structuredClone(currentBaselineFixture), projectionInputs: fireInputs() };
    b.scenarioComparison = [careerPreset(b.projectionInputs, "coast")];
    load.mockResolvedValue(b);
    const args = { view: "scorecard" };
    const normal = await result(call("saved_scenario_comparison", args));
    expect(normal.structuredContent.rows[0]).toMatchObject({ status: "calculated", coastVerified: true });
    const originalProjection = projection.calculateProjection;
    let reachedVerification = false;
    vi.spyOn(projection, "calculateProjection").mockImplementation((...args) => {
      if (args[1]?.consumeUncommittedSurplusAtAge) {
        reachedVerification = true;
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 30001);
      }
      return originalProjection(...args);
    });
    const expired = await result(call("saved_scenario_comparison", args));
    expect(reachedVerification).toBe(true);
    expect(expired.isError).toBe(true);
    expect(expired.structuredContent).toBeUndefined();
    expect(expired.content).toEqual([{ type: "text", text: "Calculation unavailable. Review the saved plan in the planner and retry with supported assumptions." }]);
  });

  it("sanitizes baseline and protocol errors", async () => {
    load.mockRejectedValue(new Error("synthetic-private-yaml-and-token"));
    const error = await result();
    expect(error.isError).toBe(true); expect(JSON.stringify(error)).toContain("Lunch Money connection"); expect(JSON.stringify(error)).not.toContain("synthetic-private");
    const response = await POST(request(rpc("initialize", { protocolVersion: "secret", capabilities: "synthetic-private" })));
    expect(await response.text()).not.toContain("synthetic-private");
  });
  it("admits only one active request per process", async () => {
    let release!: (b: ReturnType<typeof baseline>) => void;
    load.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const pending = POST(request(call()));
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect((await POST(request(call()))).status).toBe(429);
    release(baseline()); expect((await pending).status).toBe(200);
  });
});
describe("saved plan and comparison", () => {
  it("uses fresh changing baselines with exact projection parity and a small allowlist", async () => {
    const a = baseline(), b = baseline(); b.projectionInputs.accounts[1].openingBalance += 1234;
    for (const item of [a, b]) {
      item.warnings.push({ code: "no_transactions", severity: "warning", message: "synthetic-secret-free-text", identifier: "synthetic-source-id" });
      item.projectionInputs.accounts[0].label = "synthetic-private-label";
    }
    load.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    const first = await result(), second = await result();
    expect(load).toHaveBeenCalledTimes(2);
    expect(first.structuredContent.financialAssetsAtRetirementToday).toBe(calculateProjection(a.projectionInputs).summary.financialAssetsAtRetirementToday);
    expect(second.structuredContent.financialAssetsAtRetirementToday).toBe(calculateProjection(b.projectionInputs).summary.financialAssetsAtRetirementToday);
    expect(first.structuredContent).not.toEqual(second.structuredContent);
    expect(second.structuredContent.dataThrough).toBe(b.dataThrough);
    expect(second.structuredContent.retirementDate).toBe(calculateProjection(b.projectionInputs).summary.retirementDate);
    const serialized = JSON.stringify(second);
    expect(Buffer.byteLength(serialized)).toBeLessThan(32768);
    for (const marker of ["synthetic-secret", "synthetic-source-id", "synthetic-private-label", "manual:", "projectionInputs", "provenance", "lunchMoneyMappings"]) expect(serialized).not.toContain(marker);
  });
  it("matches fixed-salary Career at earlier, later and no-result dates without mutation", async () => {
    const b = baseline(), before = structuredClone(b), salaries = [17000, 53700, 113900];
    load.mockResolvedValue(b);
    const summary = await result();
    const comparison = await result(call("compare_career_scenarios", { jobChangeAge: 40, annualGrossSalaries: salaries }));
    expect(load).toHaveBeenCalledTimes(2); // One baseline for all salaries.
    expect(comparison.structuredContent.rows.map((r: { earliest: { result: { retirementAge: number } | null } }) => r.earliest.result?.retirementAge ?? null)).toEqual([null, 45, 43]);
    for (const row of comparison.structuredContent.rows) {
      const expected = calculateJobEvaluation(structuredClone(b.projectionInputs), { ...careerFireRequest(b.projectionInputs).job, annualSalary: row.annualGrossSalaryToday }).job!.currentPlan;
      expect(row.preferred.status).toBe(expected.target.status);
      expect(row.preferred.terminalFinancialAssetsToday).toBe(expected.target.terminalFinancialAssetsToday);
      expect(row.preferred.monthlyInvestedToday).toBe(expected.target.monthlyInvested);
      expect(row.earliest.result?.retirementAge ?? null).toBe(expected.earliestRetirementAge);
    }
    expect(b).toEqual(before); expect((await result()).structuredContent).toEqual(summary.structuredContent);
  });
  it("rejects saved-plan-relative invalid ages and preserves unavailable searches", () => {
    const b = baseline();
    expect(() => compareCareers(b, { jobChangeAge: 39, annualGrossSalaries: [60000] })).toThrow("within the saved working plan");
    expect(() => compareCareers(b, { jobChangeAge: 40, annualGrossSalaries: [60000], preferredRetirementAge: 40.5 })).toThrow("at least one year");
    vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(31000);
    const compared = compareCareers(b, { jobChangeAge: 40, annualGrossSalaries: [113900] });
    expect(compared.rows[0].earliest.status).toBe("unavailable"); expect(compared.rows[0].earliest.result).toBeNull();
    expect(() => savedPlanSummary(b)).not.toThrow();
  });
});


describe("analysis transport privacy and limits", () => {
  it.each([
    ["saved_baseline_reconciliation", { topic: "raw" }],
    ["saved_baseline_reconciliation", { topic: "accounts", offset: -1 }],
    ["saved_baseline_reconciliation", { topic: "funding", config: "private" }],
    ["saved_plan_assumptions", { topics: ["raw"] }],
    ["saved_projection_series", { measures: ["financialAssets"], fromYear: 2030, throughYear: 2020 }],
    ["career_independence", { jobChangeAge: 40, retirementAge: 42, maxAnnualGrossToday: 123 }],
    ["fire_milestones", { mode: "career", jobChangeAge: 40, annualGrossSalaries: [1], risks: ["market"] }],
    ["spending_capacity", { periods: [1, 1] }],
    ["risk_resilience", { startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12, postEmployment: { mode: "configured_path", private: "secret" } }],
  ])("refuses invalid %s before loading the baseline", async (name, args) => {
    expect((await POST(request(call(name, args)))).status).toBe(400); expect(load).not.toHaveBeenCalled();
  });
  it("sanitizes unavailable and oversized results without leaking partial data", async () => {
    const b = baseline();
    b.projectionInputs.accounts = Array.from({ length: 1000 }, (_, i) => ({ ...b.projectionInputs.accounts[0], id: `synthetic-private-${i}` }));
    load.mockResolvedValue(b);
    const oversized = await result(call("saved_plan_assumptions", { topics: ["returns"] }));
    expect(oversized.isError).toBe(true); expect(oversized.structuredContent).toBeUndefined(); expect(JSON.stringify(oversized)).not.toContain("synthetic-private");
    load.mockResolvedValue(baseline());
    const badAge = await result(call("career_independence", { jobChangeAge: 18, retirementAge: 42 }));
    expect(badAge.isError).toBe(true); expect(JSON.stringify(badAge)).not.toContain("employmentIncomePhases");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
