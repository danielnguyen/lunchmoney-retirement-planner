// Disposable synthetic acceptance only. Never loaded by the application itself.
import { readFileSync, appendFileSync } from "node:fs";
const fixturePath = process.env.SYNTHETIC_MCP_FIXTURE;
if (!fixturePath) throw new Error("Synthetic fixture required");
globalThis.fetch = async input => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname !== "api.lunchmoney.dev") throw new Error("External network disabled in synthetic acceptance");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  appendFileSync(process.env.SYNTHETIC_MCP_READS, "read\n");
  if (fixture.fail) throw new Error("synthetic-private-upstream-failure");
  const resource = url.pathname.split("/").at(-1);
  return Response.json({ [resource]: resource === "manual_accounts" || resource === "plaid_accounts" ? fixture.accounts.filter(a => a.source === (resource === "manual_accounts" ? "manual" : "plaid")) : [], has_more: false });
};
