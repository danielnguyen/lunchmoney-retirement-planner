// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlannerDashboard } from "../components/planner-dashboard";
import { POST } from "../app/api/v1/projections/route";
import { currentBaselineFixture } from "./fixtures/projection";
import { simpleSavingsFixture } from "./fixtures/surplus";

vi.mock("recharts", () => {
  const Empty = () => null;
  return Object.fromEntries(["Area", "Bar", "BarChart", "CartesianGrid", "Cell", "ComposedChart", "Legend", "Line", "Pie", "PieChart", "ReferenceLine", "ResponsiveContainer", "Tooltip", "XAxis", "YAxis"].map(key => [key, Empty]));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  [1000, 400.25, "$400.25", "$599.75"],
  [200, 100.25, "$100.25", "$99.75"],
  [200, 400.25, "$200.00", "$0.00"],
  [0, 0, "$0.00", "$0.00"],
])("renders actual personal saving with cash %s and room %s", async (cash, room, invested, retained) => {
  await dashboard(cash, room, true);
  const table = ledger();
  const headers = within(table).getAllByRole("columnheader").map(cell => cell.textContent);
  const cells = within(within(table).getAllByRole("row")[1]).getAllByRole("cell");
  for (const [name, value] of [["Personal planned", "$1,000.00"], ["Personal invested", invested], ["Personal retained cash", retained]]) {
    expect(cells[headers.indexOf(name)]).toHaveTextContent(value);
  }
  expect(screen.getByText(/any unfunded part of the plan is not retained cash/)).toBeInTheDocument();
});

it("preserves the ordinary ledger columns without TFSA-only saving", async () => {
  await dashboard(1000, 400.25, false);
  expect(within(ledger()).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual([
    "Year", "Age", "Income", "Withdrawals", "Tax", "Spending", "Liability payments", "Actual contributions",
    "Surplus funded", "Financial assets", "Total net worth", "Milestones",
  ]);
});

function ledger() {
  return screen.getByRole("heading", { name: "Inspectable projection ledger" }).closest("article")!.querySelector("table")!;
}

async function dashboard(cash: number, room: number, enabled: boolean) {
  const baseline = structuredClone(currentBaselineFixture);
  const input = simpleSavingsFixture();
  if (enabled) input.accounts[2].contributionPhases[0].contributionRule = "tfsa_only";
  input.accounts[4].contributionPhases[0].monthlyAmountToday = 0;
  input.person.employmentIncomePhases[0].annualNetCashToday = cash * 12;
  input.registeredAccountRoom!.tfsa.startingAvailableRoom.amount = room;
  input.surplusAllocation.targetCashReserveToday = 0;
  if (input.savingsPolicy.mode !== "simple") throw new Error("fixture");
  input.savingsPolicy.reserveBuildingPhases = [];
  input.savingsPolicy.operatingCashTarget = { targetToday: 0, indexingRate: 0 };
  input.savingsPolicy.unplannedCash = "sweep_above_targets";
  baseline.projectionInputs = input;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/baseline/current") return Response.json(baseline);
    if (url === "/api/v1/config/sync") return Response.json({ available: false });
    if (url === "/api/v1/projections") return POST(new Request("http://localhost/api/v1/projections", init));
    throw new Error("Unexpected synthetic request");
  }));
  render(<PlannerDashboard />);
  await screen.findByRole("heading", { name: "Inspectable projection ledger" });
}
