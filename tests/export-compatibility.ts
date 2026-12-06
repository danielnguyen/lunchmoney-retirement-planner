// Capture on base and head: COMPATIBILITY_OUTPUT=/tmp/exports.json node --import tsx tests/export-compatibility.ts
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { POST as jsonExport } from "../app/api/v1/exports/projection/route";
import { POST as csvExport } from "../app/api/v1/exports/projection-csv/route";
import { currentBaselineFixture } from "./fixtures/projection";

async function main() {
  const OriginalDate = Date;
  globalThis.Date = class extends OriginalDate {
    constructor(value?: string | number | Date) { super(value ?? "2026-12-06T12:00:00Z"); }
    static now() { return new OriginalDate("2026-12-06T12:00:00Z").getTime(); }
  } as DateConstructor;
  try {
    const responses = [];
    for (const variant of ["baseline", "changed-scenario"]) {
      const baseline = structuredClone(currentBaselineFixture), inputs = structuredClone(baseline.projectionInputs);
      if (variant === "changed-scenario") inputs.monthlyDiscretionarySpendingToday += 123;
      for (const format of ["json", "real", "nominal"]) {
        const request = new Request(`http://localhost/api/v1/exports/${format === "json" ? "projection" : `projection-csv?mode=${format}`}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseline, inputs, overrides: {} }) });
        const response = await (format === "json" ? jsonExport : csvExport)(request);
        assert.equal(response.status, 200, await response.clone().text());
        responses.push({ variant, format, headers: Object.fromEntries(response.headers), body: await response.text() });
      }
    }
    assert.ok(process.env.COMPATIBILITY_OUTPUT);
    await writeFile(process.env.COMPATIBILITY_OUTPUT, JSON.stringify(responses));
    console.log(`PASS: ${responses.length} synthetic JSON/CSV responses captured.`);
  } finally { globalThis.Date = OriginalDate; }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
