import { createHash, timingSafeEqual } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { comparisonInput, summaryInput, savedBaseline, savedPlanSummary, compareCareers, McpPlannerError } from "./planner";

const MAX_BODY = 8192, MAX_RESULT = 16384;
let active = false;
const headers = { "Cache-Control": "no-store" };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { ...headers, ...(status === 405 ? { Allow: "POST" } : {}) } });
const definitions = [
  { name: "saved_plan_summary", description: "Fresh concise saved-plan projection in today's CAD. No raw inputs or export.", schema: summaryInput },
  { name: "compare_career_scenarios", description: "Temporary comparison of 1–5 gross annual salaries from a job-change age. Preferred retirement defaults to the saved age; searches the first passing full-retirement date through age 65 or plan end using illustrative Ontario payroll and saved personal saving. Does not save changes.", schema: comparisonInput },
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
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions.map(d => ({
      name: d.name, description: d.description, inputSchema: z.toJSONSchema(d.schema) as { type: "object" },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    })) }));
    server.setRequestHandler(CallToolRequestSchema, async call => {
      try {
        const baseline = await savedBaseline();
        const result = call.params.name === "saved_plan_summary" ? savedPlanSummary(baseline) : compareCareers(baseline, call.params.arguments);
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
