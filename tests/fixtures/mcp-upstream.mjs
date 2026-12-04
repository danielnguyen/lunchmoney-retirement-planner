// Disposable synthetic acceptance only. Never loaded by the application itself.
import { readFileSync, appendFileSync } from "node:fs";
// Pin the benchmark's calendar inputs without freezing Date.now(), which is
// used by the real calculation deadlines. Ordinary MCP acceptance keeps its clock.
if (process.env.BENCHMARK_EVIDENCE_DIR) {
  const NativeDate = Date;
  globalThis.Date = class extends NativeDate {
    constructor(...args) { super(...(args.length ? args : ["2026-12-04T00:00:00.000Z"])); }
  };
}
const fixturePath = process.env.SYNTHETIC_MCP_FIXTURE;
if (!fixturePath) throw new Error("Synthetic fixture required");
globalThis.fetch = async input => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname !== "api.lunchmoney.dev") throw new Error("External network disabled in synthetic acceptance");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  appendFileSync(process.env.SYNTHETIC_MCP_READS, "read\n");
  if (fixture.fail) throw new Error("synthetic-private-upstream-failure");
  const resource = url.pathname.split("/").at(-1);
  return Response.json({ [resource]: resource === "manual_accounts" || resource === "plaid_accounts" ? fixture.accounts.filter(a => a.source === (resource === "manual_accounts" ? "manual" : "plaid")) : (fixture[resource] ?? []), has_more: false });
};
