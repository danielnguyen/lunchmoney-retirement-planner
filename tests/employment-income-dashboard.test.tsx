// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { EmploymentIncome } from "@/components/employment-income";
import { POST } from "@/app/api/v1/projections/route";
import { fireInputs } from "./fixtures/fire-milestones";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { createProjectionSnapshot } from "@/src/domain/projection/export";
import { currentBaselineFixture } from "./fixtures/projection";
import { careerPreset } from "@/src/domain/scenario/career";
import type { EmploymentIncomeResult } from "@/src/domain/projection/employment-income";
vi.mock("recharts", () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  const Empty = () => null;
  return { ResponsiveContainer: Container, LineChart: Container, CartesianGrid: Empty, Legend: Empty, Line: Empty, Tooltip: Empty, XAxis: Empty, YAxis: Empty };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const calculate = () => fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
it("evaluates the entered salary with one action and reconciles answers to the actual API", async () => {
  const inputs = fireInputs(), results: EmploymentIncomeResult[] = [];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    results.push(await response.clone().json()); return response;
  });
  vi.stubGlobal("fetch", fetcher);
  const { rerender } = render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Retirement age")).toHaveValue(42);
  fireEvent.change(screen.getByLabelText("Annual salary (CAD)"), { target: { value: "30000" } });
  calculate();
  await screen.findByText("With your current saving plan");
  expect(JSON.parse(fetcher.mock.calls[0][1].body as string).jobEvaluation.annualSalary).toBe(30000);
  const summary = screen.getByLabelText("Career independence summary");
  const plan = results[0].job!.currentPlan;
  expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(plan.target.annualTakeHome!));
  expect(summary).toHaveTextContent(`Earliest retirement age that works: ${plan.earliestRetirementAge}`);
  expect(summary).not.toHaveTextContent(/candidate|terminal balance|funding predicate|baseline|posted/i);
  const changed = structuredClone(inputs); changed.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
  rerender(<EmploymentIncome inputs={changed} definitions={[]} />);
  expect(summary).not.toHaveTextContent("With your current saving plan");
  expect(fetcher).toHaveBeenCalledTimes(1);
  calculate();
  await screen.findByText(/This salary does not fund the chosen job change and retirement together/);
  expect(summary).toHaveTextContent("No tested retirement age passed through age 44");
});
it("compares temporary extra saving and leaves exports unchanged", async () => {
  const inputs = fireInputs(); inputs.surplusAllocation.excess = { mode: "retain_as_cash" };
  const original = structuredClone(inputs);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  fireEvent.change(screen.getByLabelText("Age when you change jobs"), { target: { value: "41" } });
  fireEvent.click(screen.getByText("Save more before changing jobs"));
  fireEvent.click(screen.getByLabelText("Find the saving needed for this job and retirement goal"));
  fireEvent.change(screen.getByLabelText("Extra saving per month (CAD)"), { target: { value: "100" } });
  calculate();
  await screen.findByText(/Extra deposits are covered/);
  expect(screen.getByLabelText("Career independence summary")).toHaveTextContent("Additional investment deposits: $100.00 / month");
  expect(inputs).toEqual(original);
  const snapshot = createProjectionSnapshot(calculateProjection(inputs), currentBaselineFixture, {}, "2026-01-01T00:00:00Z");
  expect(JSON.stringify(snapshot)).not.toMatch(/jobEvaluation|extraMonthlySaving|early-saving/);
});
it("keeps unsupported job terms and opening reserve failures distinct from a funded date", async () => {
  const inputs = fireInputs(); inputs.accounts[0].openingBalance = 0; inputs.surplusAllocation.targetCashReserveToday = 1000;
  const definition = careerPreset(inputs, "reduced_income");
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<EmploymentIncome inputs={inputs} definitions={[definition]} />);
  calculate();
  await screen.findByText(/Your cash reserve runs short by \$1,000.00/);
  expect(screen.getByLabelText("Career independence summary")).toHaveTextContent("2026-01");
  fireEvent.click(screen.getByText("Advanced settings"));
  fireEvent.change(screen.getByLabelText("Income curve employment template"), { target: { value: definition.id } });
  fireEvent.click(screen.getByLabelText("Close advanced settings")); calculate();
  await screen.findByText("The selected job and retirement goal could not be evaluated.");
  expect(screen.getByLabelText("Career independence summary")).not.toHaveTextContent("Earliest retirement age that works");
  expect(screen.getByLabelText("Career independence summary")).toHaveTextContent("reliable salary relation");
  expect(document.querySelector(".analysis-audit")).not.toHaveAttribute("open");
});
it("retains inverse chart bounds and short-period evidence in the optional analysis", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<EmploymentIncome inputs={fireInputs()} definitions={[]} />);
  fireEvent.click(screen.getByText("Advanced settings"));
  expect(screen.getByLabelText("Maximum salary to test")).toHaveValue(500000);
  fireEvent.click(screen.getByLabelText("Show required-salary chart instead of job evaluation"));
  fireEvent.click(screen.getByLabelText("Close advanced settings")); calculate();
  await screen.findByText("Required salary by job-change age");
  expect(screen.getAllByText("Tested boundary").length).toBeGreaterThan(0);
  const audit = screen.getByText("Calculation details").closest("details")!;
  expect(audit.open).toBe(false);
  expect(audit.querySelector("details")).toBeNull();
  expect(audit).toHaveTextContent("1 working months remaining");
  expect(audit).toHaveTextContent("Salary figures are annualized rates");
});
it("does not construct job terms when employment inputs are missing", () => {
  const inputs = fireInputs(); inputs.person.employmentIncomePhases = [];
  render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  fireEvent.click(screen.getByText("Advanced settings"));
  expect(screen.getByRole("button", { name: "Use illustrative Ontario terms (no match)" })).toBeDisabled();
});
it("suppresses stale replies and duplicate requests while inputs change", async () => {
  let finish!: () => Promise<void>;
  const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>(resolve => {
    finish = async () => { resolve(await POST(new Request("http://localhost/api/v1/projections", init))); };
  }));
  vi.stubGlobal("fetch", fetcher);
  render(<EmploymentIncome inputs={fireInputs()} definitions={[]} />);
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "41" } });
  expect(fetcher).not.toHaveBeenCalled(); calculate();
  fireEvent.change(screen.getByLabelText("Annual salary (CAD)"), { target: { value: "50000" } }); calculate();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Calculate" })).toBeDisabled();
  await act(async () => { await finish(); });
  expect(screen.getByRole("button", { name: "Calculate" })).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent(/Assumptions changed/);
  expect(screen.queryByText("With your current saving plan")).not.toBeInTheDocument();
});
it("reports HTTP failure separately and permits retry", async () => {
  const fetcher = vi.fn(async () => Response.json({ message: "Synthetic calculation failure" }, { status: 500 }));
  vi.stubGlobal("fetch", fetcher);
  render(<EmploymentIncome inputs={fireInputs()} definitions={[]} />); calculate();
  expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic calculation failure");
  await waitFor(() => expect(screen.getByRole("button", { name: "Calculate" })).toBeEnabled());
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("shows the funded final age for a fractional job-change age", async () => {
  const inputs = fireInputs();
  inputs.accounts.forEach(a => { a.openingBalance = 0; });
  inputs.person.employmentIncomePhases.forEach(phase => { phase.annualNetCashToday = 12000; });
  inputs.surplusAllocation.excess = { mode: "retain_as_cash" };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  fireEvent.change(screen.getByLabelText("Annual salary (CAD)"), { target: { value: "14000" } });
  fireEvent.change(screen.getByLabelText("Age when you change jobs"), { target: { value: "40.5" } });
  calculate();
  await screen.findByText(/Earliest retirement age that works: 44/);
  expect(screen.getByLabelText("Career independence summary")).not.toHaveTextContent("No tested retirement age passed through age 44");
});

it("separates a penny of opening cash from conditional retirement and verified waiting", async () => {
  const inputs = fireInputs();
  inputs.surplusAllocation.reserveIndexingRate = 0;
  inputs.surplusAllocation.targetCashReserveToday = inputs.accounts[0].openingBalance + .01;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  calculate();
  await screen.findByText("If you fund the opening reserve separately");
  const summary = screen.getByLabelText("Career independence summary");
  expect(summary).toHaveTextContent("$0.01");
  expect(summary).toHaveTextContent("once before changing jobs");
  expect(summary).toHaveTextContent("hypothetical adds external cash");
  expect(summary).toHaveTextContent("Retirement at age 42 works with this salary");
  expect(summary).toHaveTextContent("change jobs at 41 instead of 40");
  expect(summary).not.toHaveTextContent("This is a monthly gap");
  expect(summary).not.toHaveTextContent("No tested retirement age passed");
});

it("shows the known failure after an immediate external reserve top-up without inventing a recurring cut", async () => {
  const inputs = fireInputs();
  inputs.accounts[0].openingBalance = 0;
  inputs.surplusAllocation.targetCashReserveToday = 1000;
  inputs.surplusAllocation.reserveIndexingRate = 0;
  let result: EmploymentIncomeResult;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    result = await response.clone().json(); return response;
  }));
  render(<EmploymentIncome inputs={inputs} definitions={[]} />);
  fireEvent.change(screen.getByLabelText("Annual salary (CAD)"), { target: { value: "0" } });
  calculate();
  await screen.findByText("If you fund the opening reserve separately");
  const summary = screen.getByLabelText("Career independence summary");
  const conditional = result!.job!.reserveFunding!;
  expect(conditional.comparison.target.status).toBe("shortfall");
  expect(summary).toHaveTextContent("top-up alone is not enough");
  expect(summary).toHaveTextContent(conditional.comparison.target.failure!.date);
  expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(conditional.comparison.target.failure!.shortfallToday!));
  expect(summary).not.toHaveTextContent("What must I save before changing jobs?");
  expect(summary).not.toHaveTextContent(/reduce.*per month|recurring expense reduction/i);
});
