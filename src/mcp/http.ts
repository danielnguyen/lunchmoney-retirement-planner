import { retirementEvidenceInput, savedRetirementEvidence } from "./retirement-evidence";
import { assetEvidenceInput, savedAssetEvidence } from "./asset-evidence";
import { outflowEvidenceInput, savedOutflowEvidence } from "./outflow-evidence";
import { fundingEvidenceInput, savedFundingEvidence } from "./funding-evidence";
import { homeLiabilityEvidenceInput, savedHomeLiabilityEvidence } from "./home-liability-evidence";
import { reserveEvidenceInput, savedReserveEvidence } from "./reserve-evidence";
import { rrifEvidenceInput, savedRrifEvidence } from "./rrif-evidence";
import { annualTaxEvidenceInput, savedAnnualTaxEvidence } from "./annual-tax-evidence";
import { taxableEvidenceInput, savedTaxableEvidence } from "./taxable-evidence";
import { withdrawalEvidenceInput, savedWithdrawalEvidence } from "./withdrawal-evidence";
import { savedComparisonInput, savedScenarioComparison } from "./scenario-comparison";
import { createHash, timingSafeEqual } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { comparisonInput, summaryInput, savedBaseline, savedPlanSummary, compareCareers, McpPlannerError } from "./planner";

import { reconciliationInput, savedBaselineReconciliation, assumptionsInput, seriesInput, incomeInput, spendingInput, fireInput, riskInput, savedAssumptions, savedSeries, careerIndependence, spendingCapacity, fireMilestones, riskResilience } from "./analysis";

const MAX_BODY = 8192, MAX_RESULT = 16384;
let active = false;
const headers = { "Cache-Control": "no-store" };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { ...headers, ...(status === 405 ? { Allow: "POST" } : {}) } });
const definitions = [
  { name: "saved_retirement_evidence", description: "Read fresh saved retirement outlook or readiness at the saved retirement age. Outlook includes savings, target, duration, supporting snapshot and minimum comparison; real/nominal affects only snapshot balances. Readiness is today CAD, active or constant_returns path, four spending rows/page. Repeat selectors and evidenceFingerprint for continuation. No temporary browser scenario or control values.", schema: retirementEvidenceInput, run: savedRetirementEvidence },
  { name: "saved_asset_evidence", description: "Read saved account-burndown balances/goal/milestones, selected-year allocation, visible annual ledger or ledger_explain cells. Four rows/page, real or nominal CAD. Allocation requires selectedYear and resolves closest available year; other views accept inclusive fromYear/throughYear. Repeat selectors and evidenceFingerprint for continuation. Ordered safe account aliases; FIRE markers explicitly unavailable because they require unsaved analysis. No temporary inputs.", schema: assetEvidenceInput, run: savedAssetEvidence },
  { name: "saved_outflow_evidence", description: "Read saved cash-outflow chart/Explain and supporting expense rules/payments, all or cash-only contribution amounts, active funding and resolved contribution phases. Four rows per page; annual/explain/expense_payments/contributions/cash_contributions accept inclusive years. Rules and phase views have their own explicit units and no year filter. Repeat view, basis, years and evidenceFingerprint for continuation. Safe aliases, no temporary inputs.", schema: outflowEvidenceInput, run: savedOutflowEvidence },
  { name: "saved_funding_evidence", description: "Read saved annual funding chart and shared Explain: net employment, benefits, other external inflows, account-type withdrawals, gross inflow, modeled tax and net available. Real or nominal CAD, four rows per page, inclusive years, neutral employment phase aliases. Repeat selectors and evidenceFingerprint for continuation. Chart tax differs from full annual tax. No temporary inputs.", schema: fundingEvidenceInput, run: savedFundingEvidence },
  { name: "saved_home_liability_evidence", description: "Read saved home equity and debt annual chart values, retirement snapshot, loan schedules/Explain and payoff, or dated nominal terms. Four rows per page; annual/loans/retirement accept inclusive years and real or nominal CAD. Terms are nominal only with no year filter. Loans/terms accept a numeric loan alias. Repeat selectors and evidenceFingerprint for continuation. No temporary inputs.", schema: homeLiabilityEvidenceInput, run: savedHomeLiabilityEvidence },
  { name: "saved_reserve_evidence", description: "Read saved reserve targets, balances, recorded shortfalls and surplus allocation: annual snapshots/flows, shared annual Explain, or safe account roles and allocations. Real or nominal CAD; four rows per page, inclusive years. Continuation requires unchanged selectors and evidenceFingerprint. Overlap is explicit; advanced simple-only evidence is unavailable. No temporary inputs.", schema: reserveEvidenceInput, run: savedReserveEvidence },
  { name: "saved_rrif_evidence", description: "Read saved RRSP/RRIF Plan details (summary), annual totals, nominal account lifecycle/minimum evidence or nominal Explain rows. Four rows per page with inclusive years and numeric account selection for accounts. Summary/annual honor real or nominal basis; accounts/Explain require nominal. Repeat selectors and evidenceFingerprint for continuation. Compatibility is explicitly unavailable. No temporary inputs.", schema: rrifEvidenceInput, run: savedRrifEvidence },
  { name: "saved_annual_tax_evidence", description: "Read annual tax Explain or latest Plan details (summary), or annual calculation and funded-tax bridge. Always nominal tax-year CAD; four rows per page with inclusive year selectors. Repeat selection with nextOffset and evidenceFingerprint. Preserves partial/stopped periods, opening context and coverage. Flat estimates remain available with progressive fields null. Fresh saved plan only, no temporary inputs.", schema: annualTaxEvidenceInput, run: savedAnnualTaxEvidence },
  { name: "saved_taxable_evidence", description: "Read taxable Plan details: latest summary, annual totals, accounts, native nominal Explain or assumptions. Eight rows per page; year range and numeric account selector for account rows. Explain and assumptions require nominal basis; assumptions contain fractional annual yields. Repeat selection and fingerprint for continuation; compatibility and missing evidence remain explicit. Saved plan only.", schema: taxableEvidenceInput, run: savedTaxableEvidence },
  { name: "saved_withdrawal_evidence", description: "Read saved retirement withdrawal comparison (always today CAD) or annual spendable cash dashboard rows (real or nominal). Twelve rows per page, inclusive annual year range. Repeat selectors with nextOffset and evidenceFingerprint to detect changed saved inputs. No temporary browser inputs. Missing tables/rows are explicit, never fabricated zeros.", schema: withdrawalEvidenceInput, run: savedWithdrawalEvidence },
  { name: "saved_scenario_comparison", description: "Read the configured saved YAML scenario comparison in today CAD using the normal planner comparison engine and a fresh baseline. Views: scorecard (four scenarios/page), cash_flow or trajectory (one numbered scenario, twelve rows/page). Read scorecard first for aliases and fingerprint; supply evidenceFingerprint on subsequent pages to reject changed inputs. Up to twenty saved definitions; no temporary inputs. Empty means no saved comparison. Cash-flow rows preserve months and working-life/full-horizon scope.", schema: savedComparisonInput, run: savedScenarioComparison },
  { name: "saved_baseline_reconciliation", description: "Read-only saved spending_history (signed observed nominal CAD category/account audit), income history/path, annual funding, account bridge or registered_room shared with Explain. Join routing via accounts and funding on identical evidenceFingerprint, year and mode; account selectors are ordered within that saved plan. Registered room and its drivers are always nominal CAD; contribution flows honor mode. Generic response-local groups; recurrence/taxability unknown. Twelve rows per page using offset/nextOffset and optional year range. History is observed nominal CAD; income path is projected today CAD; funding/accounts honor mode (default real).", schema: reconciliationInput, run: savedBaselineReconciliation },
  { name: "saved_plan_summary", description: "Fresh concise saved-plan projection in today's CAD. No raw inputs or export.", schema: summaryInput, run: savedPlanSummary },
  { name: "compare_career_scenarios", description: "Temporary comparison of 1–5 gross annual salaries from a job-change age. Preferred retirement defaults to the saved age; searches the first passing full-retirement date through age 65 or plan end using illustrative Ontario payroll and saved personal saving. Does not save changes.", schema: comparisonInput, run: compareCareers },
  { name: "saved_plan_assumptions", description: "Selected resolved saved assumptions with units and safe source/date provenance. Spending returns neutral period numbers; decisions lists configured careers and contribution-phase selectors for temporary comparisons. Empty item lists mean no configured items.", schema: assumptionsInput, run: savedAssumptions },
  { name: "saved_projection_series", description: "Annual saved chart aggregates, at most 20 periods per call with nextYear continuation. Defaults to real today's CAD. Flows cover reported partial periods; balances are period-end.", schema: seriesInput, run: savedSeries },
  { name: "fire_milestones", description: "Existing goal or career FIRE: separate Coast, Barista, Full and explicitly selected resilience alternatives. Views summary/tested/progress/funding expose dates, asset progress and spending alternatives. In progress/funding, offset pages retirement rows; spendingOffset independently pages their spending rows. Select saved, configured_comparison or temporary_job scenario; supply matching Coast/Barista pay or neutral career terms explicitly. Offset pages require evidenceFingerprint. Does not save changes.", schema: fireInput, run: fireMilestones },
  { name: "career_independence", description: "Views boundary, curve and job use the browser inverse/fixed-salary solvers. Whole-plan and living-cost boundaries, saving/reserve alternatives and tested dates. Select identical scenario, career terms and monthly grid. Offset pages require evidenceFingerprint. Defaults: accumulation, 500000 cap, 100 CAD/year resolution. Saved personal saving; no new match/withholding.", schema: incomeInput, run: careerIndependence },
  { name: "spending_capacity", description: "Existing inverse discretionary-spending solver for selected neutral retirement period numbers from saved_plan_assumptions. Essentials and unselected periods remain fixed. Reports configured comparison and effective constraints in today CAD only, as in the browser. Select identical saved/configured/temporary_job scenario; four-row offset pages require evidenceFingerprint.", schema: spendingInput, run: spendingCapacity },
  { name: "risk_resilience", description: "Existing bounded market, employment and combined stress calculation. Explicit timing/shock/recovery; default configured reemployment, zero spending reduction, one selected matrix cell. Views summary/matrix/mitigations/boundaries/detail expose comparisons, full selected outcomes and bounded rows. Discover numbered matrix/mitigation selections; continue identical controls with offset and evidenceFingerprint. Saved/configured/temporary_job/temporary_comparison scenarios are explicit. Legacy include flags and monthly detail remain supported.", schema: riskInput, run: riskResilience },
];
async function readBody(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw new Error("large");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("invalid");
  const chunks: Uint8Array[] = []; let size = 0, expired = false;
  const timer = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}); }, 10000);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw new Error("large"); }
      chunks.push(value);
    }
    if (expired) throw new Error("timeout");
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { clearTimeout(timer); reader.releaseLock(); }
}
export async function handleMcp(request: Request): Promise<Response> {
  const token = process.env.PLANNER_MCP_TOKEN;
  if (process.env.PLANNER_MCP_ENABLED !== "true" || !token || token === process.env.PLANNER_EXPORT_TOKEN) return refuse(404, "mcp_disabled");
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${token}`))) return refuse(401, "unauthorized");
  const origin = request.headers.get("origin");
  // No browser access by default. Never infer an allowed origin from Host.
  if (origin !== null && (!process.env.PLANNER_MCP_ORIGIN || origin === "null" || origin !== process.env.PLANNER_MCP_ORIGIN)) return refuse(403, "origin_denied");
  if (request.method !== "POST") return refuse(405, "method_not_allowed");
  if (new URL(request.url).search || request.headers.has("content-encoding")) return refuse(400, "invalid_request");
  if (active) return refuse(429, "mcp_busy");
  active = true;
  let server: Server | undefined;
  try {
    let body;
    try { body = await readBody(request); }
    catch (error) { return refuse(error instanceof Error && error.message === "large" ? 413 : 400, "invalid_request"); }
    if (!body || Array.isArray(body) || Object.keys(body).some(k => !["jsonrpc", "id", "method", "params"].includes(k)) || body.jsonrpc !== "2.0" || !["initialize", "notifications/initialized", "ping", "tools/list", "tools/call"].includes(body.method)) return refuse(400, "unsupported_operation");
    if (body.method === "tools/call") {
      if (!body.params || Object.keys(body.params).some(k => !["name", "arguments", "_meta"].includes(k))) return refuse(400, "invalid_tool_arguments");
      const def = definitions.find(d => d.name === body.params?.name);
      if (!def || !def.schema.safeParse(body.params?.arguments ?? {}).success) return refuse(400, "invalid_tool_arguments");
    }
    server = new Server({ name: "saved-retirement-planner", version: "1.0.0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async request => {
      const cursor = request.params?.cursor;
      if (cursor !== undefined && !/^(0|[1-9][0-9]?)$/.test(cursor)) throw new Error("Invalid discovery cursor");
      const start = cursor === undefined ? 0 : Number(cursor);
      if (start >= definitions.length && start !== 0) throw new Error("Invalid discovery cursor");
      const tools = [];
      let index = start, bytes = 0;
      for (; index < definitions.length; index++) {
        const d = definitions[index];
        const tool = {
          name: d.name, description: d.description,
          inputSchema: z.toJSONSchema(d.schema, { reused: "ref" }) as { type: "object" },
          annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        };
        const size = Buffer.byteLength(JSON.stringify(tool));
        if (tools.length && bytes + size > 28000) break;
        tools.push(tool); bytes += size;
      }
      return { tools, ...(index < definitions.length ? { nextCursor: String(index) } : {}) };
    });
    server.setRequestHandler(CallToolRequestSchema, async call => {
      try {
        const baseline = await savedBaseline();
        const definition = definitions.find(d => d.name === call.params.name)!;
        const result = definition.run(baseline, call.params.arguments ?? {});
        const text = JSON.stringify(result);
        if (Buffer.byteLength(text) > MAX_RESULT) throw new Error("Result limit");
        return { content: [{ type: "text", text }], structuredContent: result };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error instanceof McpPlannerError ? error.message : "Calculation unavailable. Review the saved plan in the planner and retry with supported assumptions." }] };
      }
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true, sessionIdGenerator: undefined });
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody: body });
    // SDK protocol errors can contain caller text; return only fixed refusals.
    if (response.status >= 400) return refuse(response.status, "invalid_protocol_request");
    if (response.status === 202) return new Response(null, { status: 202, headers });
    const payload = await response.json();
    if (payload.error) payload.error = { code: -32600, message: "Invalid protocol request" };
    if (Buffer.byteLength(JSON.stringify(payload)) > 32768) return refuse(500, "result_limit");
    return Response.json(payload, { status: response.status, headers });
  } catch { return refuse(500, "mcp_failed"); }
  finally { try { await server?.close(); } finally { active = false; } }
}
