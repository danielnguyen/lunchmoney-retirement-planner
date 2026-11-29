// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpendingCapacity } from "@/components/spending-capacity";
import { POST } from "@/app/api/v1/projections/route";
import { projectionFixture } from "./fixtures/projection";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function fixture() {
  const input = structuredClone(projectionFixture);
  input.accounts.forEach((account) => { account.openingBalance += 1000000; });
  input.spendingPhases = [
    { ...input.spendingPhases[0], id: "working", endAge: 65, source: "explicit_configuration" },
    { ...input.spendingPhases[0], id: "retired", label: "Synthetic retirement", startAge: 65, source: "explicit_configuration" },
  ];
  return input;
}

describe("optional spending capacity dashboard", () => {
  it("uses the real API only on Calculate, exposes accessible amounts and recomputes active inputs", async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
    vi.stubGlobal("fetch", fetcher);
    const input = fixture();
    const { rerender } = render(<SpendingCapacity inputs={input} />);
    expect(fetcher).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
    await screen.findByText("Monthly spending table");
    fireEvent.click(screen.getByText("Calculation details"));
    fireEvent.click(screen.getByText("Monthly spending table"));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Difference from configured" })).toBeInTheDocument();
    expect(screen.getByText(/Source: active resolved plan/)).toBeInTheDocument();
    expect(screen.getByText(/not a probability of success/)).toBeInTheDocument();
    expect(screen.getByText(/Tax modelling is provisional/)).toBeInTheDocument();
    const changed = structuredClone(input);
    changed.retirementRequirement.minimumEndingFinancialAssetsToday = 10000;
    rerender(<SpendingCapacity inputs={changed} />);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/minimum ending assets \$10,000.00/)).toBeInTheDocument();
  });
  it("explains unsupported and zero-base selections without showing a computed amount", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
    const { rerender } = render(<SpendingCapacity inputs={projectionFixture} />);
    expect(screen.getByText(/Your plan has no spending periods/)).toBeInTheDocument();
    const input = fixture();
    input.monthlyDiscretionarySpendingToday = 0;
    rerender(<SpendingCapacity inputs={input} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
    expect(await screen.findByText(/positive configured discretionary spending base/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

it("selects all retirement periods by default, displays exact API amounts and honors advanced deselection", async () => {
  const input = fixture();
  input.spendingPhases[1].endAge = 75;
  input.spendingPhases.push({ ...input.spendingPhases[1], id: "later", label: "Later retirement", startAge: 75, endAge: input.endAge, discretionaryMultiplier: 0.5 });
  const results: import("@/src/domain/projection/spending-capacity").SpendingCapacityResult[] = [];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    results.push(await response.clone().json());
    return response;
  });
  vi.stubGlobal("fetch", fetcher);
  render(<SpendingCapacity inputs={input} />);
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
  await screen.findByText("Monthly spending table");
  expect(JSON.parse(fetcher.mock.calls[0][1].body as string).spendingCapacity.phaseIds).toEqual(["retired", "later"]);
  const summary = screen.getByLabelText("Spending capacity summary");
  for (const phase of results[0].phases) {
    for (const n of [phase.monthlyLifestyleCapacityToday!, phase.monthlyDifferenceToday!]) expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(n));
  }
  fireEvent.click(screen.getByText("Advanced settings"));
  fireEvent.click(screen.getByLabelText(/Later retirement/));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Monthly spending table")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
  await screen.findByText("Monthly spending table");
  expect(JSON.parse(fetcher.mock.calls[1][1].body as string).spendingCapacity.phaseIds).toEqual(["retired"]);
});

it("shows request failure and permits retry without making requests on selection", async () => {
  const fetcher = vi.fn(async () => Response.json({}, { status: 500 }));
  vi.stubGlobal("fetch", fetcher);
  render(<SpendingCapacity inputs={fixture()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
  await screen.findByText("Capacity analysis unavailable for these inputs.");
  expect(screen.getByRole("button", { name: "Calculate spending capacity" })).toBeEnabled();
  expect(screen.queryByText("Monthly spending table")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("groups historical categories across accounts without allocating active overrides or future phase budgets", async () => {
  const { currentBaselineFixture } = await import("./fixtures/projection");
  const audit = structuredClone(currentBaselineFixture.cashFlowAudit);
  const row = (categoryId: string, categoryName: string, accountId: string, monthlyAverage: number) => ({
    categoryId, categoryName, accountId, accountName: "Hidden synthetic account", monthlyAverage, trailingTotal: monthlyAverage * 12, transactionCount: 12,
  });
  audit.essentialSpending.breakdown = [row("private-food-id", "Groceries", "private-a", 300), row("private-food-id", "Groceries", "private-b", 200), row("private-housing-id", "Housing", "private-a", 1200)];
  audit.discretionarySpending.breakdown = [row("private-travel-id", "Travel", "private-a", 400), row("private-dining-id", "Dining", "private-b", 100)];
  const input = fixture();
  input.monthlyEssentialSpendingToday = 2000;
  input.spendingPhases[1].endAge = 75;
  input.spendingPhases.push({ ...input.spendingPhases[1], id: "later", label: "Later retirement", startAge: 75, endAge: input.endAge, essentialMultiplier: 1.4, discretionaryMultiplier: .5 });
  const responses: import("@/src/domain/projection/spending-capacity").SpendingCapacityResult[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const res = await POST(new Request("http://localhost/api/v1/projections", init));
    responses.push(await res.clone().json()); return res;
  }));
  const { rerender } = render(<SpendingCapacity inputs={input} cashFlowAudit={audit} />);
  const categories = screen.getByLabelText("Historical spending categories");
  expect(categories).toHaveTextContent("Groceries: $500.00 / month");
  expect(categories).toHaveTextContent("Housing: $1,200.00 / month");
  expect(categories).toHaveTextContent("Historical category total: $1,700.00");
  expect(categories).toHaveTextContent("Active plan before phase multipliers: $2,000.00");
  expect(categories).toHaveTextContent("not predicted category budgets");
  expect(categories).toHaveTextContent("Overrides or other baseline adjustments are not allocated");
  expect(categories.innerHTML).not.toMatch(/private-|Hidden synthetic account/);
  fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
  await screen.findByText("Monthly spending table");
  const summary = screen.getByLabelText("Spending capacity summary");
  expect(summary).toHaveTextContent("essentials ×1.4, discretionary ×0.5");
  for (const phase of responses[0].phases) {
    expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(phase.monthlyLifestyleCapacityToday!));
  }
  expect(screen.getAllByText(/Groceries:/)).toHaveLength(1);
  const higherEssentials = structuredClone(input);
  higherEssentials.spendingPhases[2].essentialMultiplier = 1.8;
  rerender(<SpendingCapacity inputs={higherEssentials} cashFlowAudit={audit} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate spending capacity" }));
  await screen.findByText("Monthly spending table");
  expect(responses[1].status).toBe("available");
  for (let i = 0; i < responses[0].phases.length; i++) {
    expect(responses[1].phases[i].monthlyDiscretionaryCapacityToday!).toBeLessThan(responses[0].phases[i].monthlyDiscretionaryCapacityToday!);
  }
  expect(categories).toHaveTextContent("Groceries: $500.00");
});
