// Run with COMPATIBILITY_OUTPUT against base and head checkouts on identical fixtures.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { POST } from "../app/api/v1/projections/route";
import { careerPreset } from "../src/domain/scenario/career";
import { careerFireInputs, careerFireRequest } from "./fixtures/fire-milestones";
async function main() {
const results: unknown[] = [];
for (const variant of ["funded", "shortfall", "dated_path"]) {
  const inputs = careerFireInputs();
  if (variant === "shortfall") inputs.accounts.forEach(a => { a.openingBalance = 0; });
  if (variant === "dated_path") inputs.returnScenario = { label: "Synthetic dated path", source: "explicit_configuration" };
  if (variant === "dated_path") inputs.accounts[1].returnPath = { mode: "annual", source: "explicit_configuration", entries: [{ calendarYear: 2027, annualReturn: -.1 }] };
  inputs.spendingPhases = [{ ...inputs.spendingPhases[0], endAge: inputs.person.retirementAge }, { ...inputs.spendingPhases[0], id: "synthetic-retirement", startAge: inputs.person.retirementAge, endAge: inputs.endAge, source: "explicit_configuration" }];
  const career = careerPreset(inputs, "reduced_income").careerTransition!;
  career.phases.forEach(p => { p.employment = { mode: "gross_estimate", annualGrossToday: 0 }; });
  const job = { career, retirementAge: inputs.person.retirementAge, stepMonths: 12, maxAnnualGrossToday: 500000, resolutionAnnualGrossToday: 100 };
  const fire = careerFireRequest(inputs);
  for (const selection of [{}, { employmentIncome: job }, { jobEvaluation: { ...job, jobAge: 40, annualSalary: 60000, extraMonthlySaving: 0, solveEarlySaving: true } }, { fireMilestones: { ...fire.alternatives, solveCoastIncome: true } }, { careerFire: fire }, { riskResilience: fire.risk }, { spendingCapacity: { phaseIds: ["synthetic-retirement"] } }]) {
    const response = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs, ...selection }) }));
    assert.equal(response.status, 200, await response.clone().text());
    results.push({ variant, selection: Object.keys(selection)[0] ?? "projection", response: await response.json() });
  }
}
assert.ok(process.env.COMPATIBILITY_OUTPUT);
await writeFile(process.env.COMPATIBILITY_OUTPUT, JSON.stringify(results));
console.log(`PASS: ${results.length} ordinary API responses captured.`);

}
main().catch(error => { console.error(error); process.exitCode = 1; });
