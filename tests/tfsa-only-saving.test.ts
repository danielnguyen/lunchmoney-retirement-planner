import { describe, expect, it } from "vitest";
import { POST } from "../app/api/v1/projections/route";
import { validatePlannerConfig, loadPlannerConfig } from "../src/config/loader";
import { deriveCurrentBaseline } from "../src/domain/baseline/derive";
import { buildExplanation } from "../src/domain/explanations/build";
import { createProjectionSnapshot, projectionSnapshotToCsv } from "../src/domain/projection/export";
import { buildBalanceSheetReconciliation, buildContributionReconciliation } from "../src/domain/projection/presentation";
import type { ProjectionInputs, ProjectionResult } from "../src/domain/projection/types";
import { currentBaselineFixture } from "./fixtures/projection";
import { historicalSpendingFixture } from "./fixtures/historical-spending";
import { simpleSavingsFixture } from "./fixtures/surplus";

function fixture(room: number, cash = 1000, months = 1) {
  const input = simpleSavingsFixture(months);
  input.accounts[2].contributionPhases[0].contributionRule = "tfsa_only";
  input.accounts[4].contributionPhases[0].monthlyAmountToday = 0;
  input.person.employmentIncomePhases[0].annualNetCashToday = cash * 12;
  input.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = room;
  input.surplusAllocation.targetCashReserveToday = 0;
  if (input.savingsPolicy.mode !== "simple") throw new Error("fixture");
  input.savingsPolicy.reserveBuildingPhases = [];
  input.savingsPolicy.operatingCashTarget = { targetToday: 0, indexingRate: 0 };
  input.savingsPolicy.unplannedCash = "sweep_above_targets";
  return input;
}

async function project(inputs: ProjectionInputs): Promise<ProjectionResult> {
  const response = await POST(new Request("http://localhost/api/v1/projections", {
    method: "POST", body: JSON.stringify({ inputs }),
  }));
  const result = await response.json();
  expect(response.status, JSON.stringify(result.error)).toBe(200);
  return result;
}

describe("TFSA-only personal saving", () => {
  it.each([
    [2000, 1000, 1000, 0],
    [400.25, 1000, 400.25, 599.75],
    [0, 1000, 0, 1000],
    [400.25, 200, 200, 0],
    [0, 200, 0, 200],
    [0, 0, 0, 0],
  ])("reconciles room %s and cash %s through API and Explain", async (room, cash, deposited, retained) => {
    const inputs = fixture(room, cash);
    const result = await project(inputs);
    const view = result.retirementSnapshot.nominal;
    expect(view.savingsPolicy).toMatchObject({ personalPlanned: 1000, personalAllowed: deposited,
      personalUnallocated: 1000 - deposited, personalRetainedAsCash: retained, unplannedCashSwept: 0 });
    expect(view.accountBalances["plaid:personal-tfsa"]).toBe(deposited);
    expect(view.accountBalances["plaid:personal-rrsp"]).toBe(0);
    expect(view.accountBalances["projection:future-taxable"]).toBe(0);
    expect(view.accountBalances["manual:operating"]).toBe(retained);
    expect(view.registeredAccountRoom.tfsa.closingRoom).toBeCloseTo(room - deposited, 2);
    expect(view.balances.financialAssets).toBe(cash);
    expect(view.outflows.contributions).toBe(deposited);
    const baseline = structuredClone(currentBaselineFixture);
    baseline.projectionInputs = inputs;
    const explanation = buildExplanation("surplus-allocation", { baseline, inputs, projection: result,
      displayMode: "nominal", overrides: {}, selectedAllocationYear: 2026 });
    const rows = explanation.dataSections.flatMap(section => section.rows);
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ personalPlanned: 1000,
      personalAllowed: deposited, personalRetainedAsCash: retained })]));
    expect(buildBalanceSheetReconciliation(result, "nominal").matched).toBe(true);
    const snapshot = createProjectionSnapshot(result, baseline, {}, "2026-12-05T00:00:00.000Z");
    expect(snapshot.activeInputs.accounts.flatMap(account => account.contributionPhases)).toEqual(
      expect.arrayContaining([expect.objectContaining({ contributionRule: "tfsa_only" })]));
    expect(JSON.stringify(snapshot)).not.toContain("plaid:personal-tfsa");
    expect(snapshot.projection.retirementSnapshot.nominal.savingsPolicy.personalRetainedAsCash).toBe(retained);
    expect(projectionSnapshotToCsv(snapshot, "nominal")).not.toContain("plaid:personal-tfsa");
  });

  it("leaves independent reserve, workplace and sweep allocations active", async () => {
    const inputs = fixture(400.25, 5000);
    inputs.accounts[4].contributionPhases[0].monthlyAmountToday = 1800;
    if (inputs.savingsPolicy.mode !== "simple") throw new Error("fixture");
    inputs.savingsPolicy.reserveBuildingPhases = [{ id: "reserve", label: "Reserve", startAge: 40,
      endAge: inputs.endAge, monthlyAmountToday: 1500, indexingRate: 0 }];
    const view = (await project(inputs)).retirementSnapshot.nominal;
    expect(view.savingsPolicy).toMatchObject({ personalAllowed: 400.25, personalRetainedAsCash: 599.75,
      workplaceAllowed: 1800, reserveRedirected: 1500, unplannedCashSwept: 2500 });
    expect(view.accountBalances["manual:operating"]).toBe(599.75);
    expect(view.accountBalances["plaid:personal-rrsp"]).toBe(200);
    expect(view.accountBalances["projection:future-taxable"]).toBe(3800);
    expect(view.balances.financialAssets).toBe(6800);
  });

  it("resumes with January room and prior-year withdrawal restoration", async () => {
    const inputs = fixture(0, 1000, 13);
    inputs.accounts[2].openingBalance = 250;
    inputs.events = [{ id: "expense", label: "Synthetic expense", calendarYear: 2026, month: 1,
      amountToday: 1250, direction: "outflow" }];
    const result = await project(inputs);
    const first = result.annual[0].nominal;
    const next = result.annual[1].nominal;
    expect(first.withdrawals.tfsa).toBe(250);
    expect(first.savingsPolicy.personalAllowed).toBe(0);
    expect(first.savingsPolicy.personalRetainedAsCash).toBe(11000);
    expect(next.registeredAccountRoom.tfsa.withdrawalRoomRestored).toBe(250);
    expect(next.savingsPolicy.personalAllowed).toBe(1000);
    expect(next.savingsPolicy.personalRetainedAsCash).toBe(0);
    const baseline = structuredClone(currentBaselineFixture);
    baseline.projectionInputs = inputs;
    const explanation = buildExplanation("registered-account-room", { baseline, inputs, projection: result,
      displayMode: "nominal", overrides: {}, selectedAllocationYear: 2027 });
    expect(explanation.dataSections.flatMap(section => section.rows)).toEqual(expect.arrayContaining([
      expect.objectContaining({ year: 2027, tfsaRestored: 250, personalAllowed: 1000, personalRetainedAsCash: 0 }),
    ]));
    expect(next.registeredAccountRoom.tfsa.closingRoom).toBeCloseTo(
      next.registeredAccountRoom.tfsa.annualNewRoom + 250 - 1000, 2);
  });

  it("preserves omitted and explicit waterfall rules with sweep enabled", async () => {
    const omitted = fixture(0);
    delete omitted.accounts[2].contributionPhases[0].contributionRule;
    const explicit = structuredClone(omitted);
    explicit.accounts[2].contributionPhases[0].contributionRule = "waterfall";
    const before = (await project(omitted)).retirementSnapshot;
    expect((await project(explicit)).retirementSnapshot).toEqual(before);
    expect(before.nominal.savingsPolicy.personalAllowed).toBe(1000);
    expect(before.nominal.savingsPolicy.personalRetainedAsCash).toBe(0);
  });

  it("retains cash under retain policy and applies the rule only to its selected phase", async () => {
    const inputs = fixture(0, 1000, 2);
    if (inputs.savingsPolicy.mode !== "simple") throw new Error("fixture");
    inputs.savingsPolicy.unplannedCash = "retain_in_operating_cash";
    const first = inputs.accounts[2].contributionPhases[0];
    first.endAge = 40 + 1 / 12;
    inputs.accounts[2].contributionPhases.push({ ...first, id: "next", startAge: first.endAge,
      endAge: inputs.endAge, contributionRule: "waterfall" });
    const result = await project(inputs);
    expect(result.annual[0].nominal.savingsPolicy).toMatchObject({
      personalPlanned: 2000, personalAllowed: 1000, personalRetainedAsCash: 1000,
      unplannedCashRetained: 0, unplannedCashSwept: 0,
    });
    expect(result.retirementSnapshot.nominal.accountBalances["manual:operating"]).toBe(1000);
  });

  it("validates saved rules and compiles their dated provenance", async () => {
    const { config, data } = await historicalSpendingFixture();
    config.savingsPolicy.personalInvesting.phases[0].contributionRule = "tfsa_only";
    const validated = validatePlannerConfig(config);
    const baseline = deriveCurrentBaseline(validated, data,
      { startDate: "2025-07-01", endDate: "2026-07-01", trailingMonths: 12 }, "2026-07-01T00:00:00Z");
    const account = baseline.projectionInputs.accounts.find(a => a.contributionPhases.some(p => p.contributionRule === "tfsa_only"))!;
    expect(account).toBeDefined();
    const phase = account.contributionPhases[0];
    expect(baseline.provenance[`accounts.${account.id}.contributionPhases.${phase.id}.contributionRule`]).toMatchObject({ value: "tfsa_only" });
    const old = await loadPlannerConfig("config/planner.example.yaml");
    expect(old.savingsPolicy!.personalInvesting.phases[0].contributionRule).toBeUndefined();
    for (const invalid of ["invalid", ["tfsa_only"], true, null]) {
      config.savingsPolicy.personalInvesting.phases[0].contributionRule = invalid;
      expect(() => validatePlannerConfig(config)).toThrow("contributionRule");
    }
    delete config.savingsPolicy.personalInvesting.phases[0].contributionRule;
    config.savingsPolicy.reserveBuilding.phases[0].contributionRule = "tfsa_only";
    expect(() => validatePlannerConfig(config)).toThrow("only supported for personal investing");
  });

  it("reconciles indexed plans and retained cash in both dollar bases", async () => {
    const inputs = fixture(250.25, 1200, 6);
    inputs.annualInflation = 0.03;
    inputs.accounts[2].contributionPhases[0].indexingRate = 0.03;
    const result = await project(inputs);
    for (const mode of ["nominal", "real"] as const) {
      expect(buildContributionReconciliation(result, mode).matched).toBe(true);
      expect(buildBalanceSheetReconciliation(result, mode).matched).toBe(true);
      const s = result.annual[0][mode].savingsPolicy;
      expect(s.positiveCashAvailable).toBeCloseTo(s.personalAllowed + s.personalRetainedAsCash +
        s.reserveFunded + s.unplannedCashRetained + s.unplannedCashSwept, 2);
      const baseline = structuredClone(currentBaselineFixture);
      baseline.projectionInputs = inputs;
      const explanation = buildExplanation("surplus-allocation", { baseline, inputs, projection: result,
        displayMode: mode, overrides: {}, selectedAllocationYear: 2026 });
      expect(explanation.dataSections.flatMap(section => section.rows)).toEqual(expect.arrayContaining([
        expect.objectContaining({ personalRetainedAsCash: s.personalRetainedAsCash }),
      ]));
    }
  });

  it("rejects an API rule on workplace funding", async () => {
    const inputs = fixture(0);
    inputs.accounts[4].contributionPhases[0].contributionRule = "tfsa_only";
    const response = await POST(new Request("http://localhost/api/v1/projections", {
      method: "POST", body: JSON.stringify({ inputs }),
    }));
    expect(response.status).toBe(400);
  });
});
