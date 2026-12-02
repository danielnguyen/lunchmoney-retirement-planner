// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { PlannerDashboard } from "@/components/planner-dashboard";
import { FireMilestones } from "@/components/fire-milestones";
import { POST } from "@/app/api/v1/projections/route";
import { fireInputs, fireRequest, zeroWorkBoundaryInputs } from "./fixtures/fire-milestones";
import { calculateProjection } from "@/src/domain/projection/calculate";
import { createProjectionSnapshot } from "@/src/domain/projection/export";
import { currentBaselineFixture } from "./fixtures/projection";

vi.mock("recharts", () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  const Empty = () => null;
  return { ResponsiveContainer: Container, ComposedChart: Container, LineChart: Container, BarChart: Container,
    Area: Empty, Bar: Empty, CartesianGrid: Empty, Cell: Empty, Legend: Empty, Line: Empty, Pie: Empty,
    PieChart: Empty, Tooltip: Empty, XAxis: Empty, YAxis: Empty, ReferenceLine: ({ x }: { x: number }) => <span data-testid="chart-marker">{x}</span> };
});
afterEach(() => { window.location.hash = ""; cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("calculates fresh defaults through the real API, edits terms and clears stale chart results", async () => {
  const inputs = fireInputs();
  const request = fireRequest(inputs);
  const onResult = vi.fn();
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
  vi.stubGlobal("fetch", fetcher);
  const definitions = [{ id: "synthetic-coast", label: "Synthetic private employment", spending: [], personalContributions: [], contributionPolicy: "cash_constrained" as const, careerTransition: request.coast! }];
  const { rerender } = render(<FireMilestones inputs={inputs} definitions={definitions} onResult={onResult} />);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop saving for retirement? — Current plan");
  expect(screen.getByText(/Stress unavailable/)).toBeInTheDocument();
  expect(screen.getAllByText(/^Age 40$/)).toHaveLength(3);
  expect(JSON.parse(fetcher.mock.calls[0][1].body as string).fireMilestones.coast.phases[0].employment).toEqual({ mode: "gross_estimate", annualGrossToday: 100000 });
  fireEvent.change(screen.getByLabelText("Annual salary — work less (CAD)"), { target: { value: "6000" } });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await waitFor(() => expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body as string).fireMilestones.barista.phases[0].employment.annualGrossToday).toBe(6000));
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "41" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Calculate" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await waitFor(() => expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body as string).fireMilestones.retirementAge).toBe(41));
  const changed = structuredClone(inputs);
  changed.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
  rerender(<FireMilestones inputs={changed} definitions={definitions} onResult={onResult} />);
  expect(onResult).toHaveBeenLastCalledWith(JSON.stringify(changed), null);
  await waitFor(() => expect(screen.getByRole("button", { name: "Calculate" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await waitFor(() => expect(screen.getAllByText(/Not by age/)).toHaveLength(1));
  expect(screen.getAllByText("No earlier transition found")).toHaveLength(2);

  const baseline = structuredClone(currentBaselineFixture);
  baseline.scenarioComparison = definitions;
  const snapshot = createProjectionSnapshot(calculateProjection(inputs), baseline, {}, "2026-01-01T00:00:00Z");
  expect(JSON.stringify(snapshot)).not.toMatch(/fireMilestones|Synthetic private employment|synthetic-coast/);
});

it("rejects malformed requests and renders unavailable rather than inventing a date", async () => {
  const inputs = fireInputs();
  const bad = await POST(new Request("http://localhost/api/v1/projections", { method: "POST", body: JSON.stringify({ inputs, fireMilestones: { ...fireRequest(inputs), stepMonths: -1 } }) }));
  expect(bad.status).toBe(400);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "40" } });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/after the starting age/);
});


it("keeps milestone state alongside scenario comparison and removes stale chart markers after edits", async () => {
  const baseline = structuredClone(currentBaselineFixture);
  baseline.projectionInputs = fireInputs();
  const request = fireRequest();
  baseline.scenarioComparison = [{ id: "configured-coast", label: "Configured synthetic Coast", spending: [], personalContributions: [], contributionPolicy: "cash_constrained", careerTransition: request.coast! }];
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url === "/api/v1/baseline/current") return Response.json(baseline);
    if (url === "/api/v1/config/sync") return Response.json({ available: false });
    return POST(new Request("http://localhost/api/v1/projections", init));
  }));
  render(<PlannerDashboard />);
  await screen.findByRole("region", { name: "Side-by-side scenario scorecard" });
  await act(async () => { window.location.hash = "/fire-milestones"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText(/2026-01: conditional full FIRE/);
  expect(screen.getByText("When can I stop working? — Current plan")).toBeInTheDocument();
  expect(screen.getAllByTestId("chart-marker").some(x => x.textContent === "2026")).toBe(true);
  expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key|Maximum update/);
  await act(async () => { window.location.hash = "overview"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  expect(screen.getAllByTestId("chart-marker").find(x => x.textContent === "2026")).toBeVisible();
  await act(async () => { window.location.hash = "/fire-milestones"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.change(within(screen.getByRole("region", { name: "FIRE milestones" })).getByLabelText("Retirement age"), { target: { value: "41" } });
  await waitFor(() => expect(screen.queryByText(/conditional full FIRE/)).not.toBeInTheDocument());
  await act(async () => { window.location.hash = "overview"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  expect(screen.getByRole("region", { name: "Side-by-side scenario scorecard" })).toBeInTheDocument();
});


it("waits for explicit calculation and never submits another request during edits or an active calculation", async () => {
  let finish!: () => Promise<void>;
  const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>(resolve => {
    finish = async () => { resolve(await POST(new Request("http://localhost/api/v1/projections", init))); };
  }));
  vi.stubGlobal("fetch", fetcher);
  render(<FireMilestones inputs={fireInputs()} definitions={[]} onResult={vi.fn()} />);
  for (const value of ["41", "42", "41"]) fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value } });
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Calculate" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "42" } });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => { await finish(); });
  expect(screen.getByRole("button", { name: "Calculate" })).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent(/Assumptions changed/);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("applies visible hypothetical gross salaries to every dated phase and preserves explicit templates", async () => {
  const inputs = fireInputs();
  inputs.spendingPhases = [
    { ...inputs.spendingPhases[0], endAge: 41 },
    { ...inputs.spendingPhases[0], id: "later", startAge: 41, discretionaryMultiplier: 0.5 },
  ];
  const configured = fireRequest(inputs).coast!;
  configured.phases[0].employment = { mode: "gross_estimate", annualGrossToday: 75000 };
  const definitions = [{ id: "explicit", label: "Synthetic selected terms", spending: [], personalContributions: [], contributionPolicy: "cash_constrained" as const, careerTransition: configured }];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
  vi.stubGlobal("fetch", fetcher);
  render(<FireMilestones inputs={inputs} definitions={definitions} onResult={vi.fn()} />);
  expect(screen.getByLabelText("Calculate the Coast salary needed to cover living costs")).toBeChecked();
  fireEvent.click(screen.getByLabelText("Calculate the Coast salary needed to cover living costs"));
  expect(screen.getByLabelText("Annual salary — stop saving (CAD)")).toHaveValue(100000);
  fireEvent.change(screen.getByLabelText("Annual salary — stop saving (CAD)"), { target: { value: "90000" } });
  fireEvent.change(screen.getByLabelText("Annual salary — work less (CAD)"), { target: { value: "45000" } });
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop working? — Current plan");
  const submitted = JSON.parse(fetcher.mock.calls[0][1].body as string).fireMilestones;
  for (const [kind, salary] of [["coast", 90000], ["barista", 45000]] as const) {
    expect(submitted[kind].phases).toHaveLength(2);
    expect(submitted[kind].phases.map((p: { employment: unknown }) => p.employment)).toEqual(Array(2).fill({ mode: "gross_estimate", annualGrossToday: salary }));
    expect(submitted[kind].phases.map((p: { discretionaryMultiplier: number }) => p.discretionaryMultiplier)).toEqual([1, 0.5]);
  }
  fireEvent.click(screen.getByText("Advanced settings"));
  fireEvent.click(screen.getByText("Coast employment assumptions and sources"));
  fireEvent.change(screen.getByLabelText("coast configured template"), { target: { value: "explicit" } });
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "41" } });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("When can I stop working? — Current plan")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop working? — Current plan");
  expect(JSON.parse(fetcher.mock.calls[1][1].body as string).fireMilestones.coast).toEqual(configured);
});

it("reports missing employment inputs without inventing results", async () => {
  const inputs = fireInputs();
  inputs.person.employmentIncomePhases = [];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
  vi.stubGlobal("fetch", fetcher);
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("At least one resolved employment income phase is required");
  expect(screen.queryByText("When can I stop working? — Current plan")).not.toBeInTheDocument();
  expect(JSON.parse(fetcher.mock.calls[0][1].body as string).fireMilestones.coast).toBeNull();
});

it("shows unsupported illustrative payroll ages without requiring a salary for Full FIRE", async () => {
  const inputs = fireInputs();
  inputs.person.currentAge = 65;
  inputs.person.retirementAge = 67;
  inputs.endAge = 69;
  inputs.person.employmentIncomePhases[0].startAge = 65;
  inputs.person.employmentIncomePhases[0].endAge = 67;
  inputs.spendingPhases[0].startAge = 65;
  inputs.spendingPhases[0].endAge = 69;
  inputs.accounts[1].contributionPhases[0].startAge = 65;
  inputs.accounts[1].contributionPhases[0].endAge = 67;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init))));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop working? — Current plan");
  const summary = screen.getByLabelText("FIRE milestones summary");
  expect(summary).toHaveTextContent(/18–64/);
  expect(within(summary).getByText("When can I stop working? — Current plan").closest("article")).toHaveTextContent("Age 65");
});

it("explains the actual ending-balance constraint without opening a ledger", async () => {
  const inputs = fireInputs();
  inputs.retirementRequirement.minimumEndingFinancialAssetsToday = 10000000;
  const responses: import("@/src/domain/projection/fire-milestones").FireMilestoneResult[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    responses.push(await response.clone().json());
    return response;
  }));
  const { container } = render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop working? — Current plan");
  const summary = screen.getByLabelText("FIRE milestones summary");
  const adjustment = responses[0].fundingAdjustments![0];
  expect(summary).toHaveTextContent("ways to fund retirement at age 42");
  expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(adjustment.extraAssetsAtRetirementToday!));
  expect(within(summary).getAllByText(/to retirement assets at/)).toHaveLength(1);
  expect(summary).toHaveTextContent("higher salary does not add retirement investments");
  expect(within(summary).getByRole("link", { name: "review retirement spending" })).toHaveAttribute("href", "#/spending-capacity");
  expect(summary).not.toHaveTextContent(/Closest|disallowed|No passing candidate/);
  expect(screen.queryByText("Tested transition dates")).not.toBeInTheDocument();
  expect(container.querySelectorAll(".milestone-failure")).toHaveLength(3);
  expect(container.querySelector("details details")).toBeNull();
  expect(container.querySelector(".analysis-audit")).not.toHaveAttribute("open");
});

it("keeps mixed failures separate and labels the first monthly problem without claiming lifetime depletion", async () => {
  const { calculateFireMilestones } = await import("@/src/domain/projection/fire-milestones");
  const inputs = fireInputs();
  inputs.accounts.forEach(a => { a.openingBalance = 0; });
  inputs.person.employmentIncomePhases[0].annualNetCashToday = 12000;
  const result = calculateFireMilestones(inputs, { ...fireRequest(inputs), coast: null, barista: null });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(result)));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("When can I stop working? — Current plan");
  const summary = screen.getByLabelText("FIRE milestones summary");
  expect(summary).not.toHaveTextContent("All three share");
  expect(within(summary).getAllByText("Could not be checked")).toHaveLength(2);
  const full = result.results.find(r => r.kind === "full")!;
  const failure = full.tested.at(-1)!.failure!;
  expect(summary).toHaveTextContent(failure.date);
  expect(summary).toHaveTextContent(new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(failure.shortfallToday!));
  expect(summary).toHaveTextContent("not the total savings needed");
  expect(summary).not.toHaveTextContent(/deplet|disallowed|closest/i);
});

it("keeps a concrete target remedy visible after a large Coast salary edit", async () => {
  const inputs = fireInputs();
  inputs.monthlyDiscretionarySpendingToday = 1000;
  inputs.spendingPhases = [{ ...inputs.spendingPhases[0], source: "explicit_configuration" }];
  inputs.retirementRequirement.minimumEndingFinancialAssetsToday = calculateProjection(inputs).summary.endingFinancialAssetsToday! + 500;
  const responses: import("@/src/domain/projection/fire-milestones").FireMilestoneResult[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    responses.push(await response.clone().json()); return response;
  }));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText(/Or use these verified monthly retirement budgets/);
  const first = responses[0].fundingAdjustments![0];
  expect(first.extraAssetsAtRetirementToday).toBeGreaterThan(0);
  const summary = screen.getByLabelText("FIRE milestones summary");
  expect(summary).toHaveTextContent("$500.00");
  expect(summary).toHaveTextContent("less than planned");
  fireEvent.click(screen.getByLabelText("Calculate the Coast salary needed to cover living costs"));
  fireEvent.change(screen.getByLabelText("Annual salary — stop saving (CAD)"), { target: { value: "900000" } });
  expect(summary).not.toHaveTextContent("$500.00");
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText(/Or use these verified monthly retirement budgets/);
  expect(responses[1].fundingAdjustments![0]).toEqual(first);
  expect(summary).toHaveTextContent("higher salary does not add retirement investments");
  expect(summary).toHaveTextContent("no paid-work interval remains");
  expect(within(summary).getAllByText(/ways to fund retirement/)).toHaveLength(1);
});

it("rechecks the same Overview budget and invalidates amounts after inputs change", async () => {
  const { RetirementReadiness } = await import("@/components/fire-milestones");
  const inputs = fireInputs();
  inputs.monthlyDiscretionarySpendingToday = 100;
  inputs.spendingPhases = [{ ...inputs.spendingPhases[0], endAge: 42 }, { ...inputs.spendingPhases[0], id: "retired", startAge: 42, source: "explicit_configuration" }];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
  vi.stubGlobal("fetch", fetcher);
  const { rerender } = render(<RetirementReadiness inputs={inputs} />);
  const button = screen.getByRole("button", { name: "Check retirement budget" });
  fireEvent.click(button);
  await screen.findByRole("table");
  fireEvent.click(button);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await screen.findByRole("table");
  const changed = structuredClone(inputs); changed.monthlyEssentialSpendingToday += 10;
  rerender(<RetirementReadiness inputs={changed} />);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.getByText("Assumptions changed. Check the budget again.")).toBeInTheDocument();
});

it("shows the later Coast date with its salary-cap qualification through the real API", async () => {
  const inputs = fireInputs();
  inputs.person.employmentIncomePhases[0].annualNetCashToday = 396000;
  inputs.events.push({ id: "synthetic-expense", label: "Synthetic expense", calendarYear: 2026, month: 1, amountToday: 30000, direction: "outflow" });
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => POST(new Request("http://localhost/api/v1/projections", init)));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  const heading = await screen.findByText("When can I stop saving for retirement? — Current plan");
  const card = within(heading.closest("article")!);
  expect(card.getByText("Age 41")).toBeInTheDocument();
  expect(card.getByText(/does not establish the earliest feasible transition/)).toBeVisible();
});

it.each([12000, 15000, 16000])("preserves fixed-target readiness and assets through the API and Overview (%s)", async annualTarget => {
  const { RetirementReadiness } = await import("@/components/fire-milestones");
  const { evaluateMilestoneFunding } = await import("@/src/domain/projection/calculate");
  const inputs = fireInputs();
  inputs.retirementDrawdown = { strategy: "static_priority", annualSpendableCashTargetToday: annualTarget };
  if (annualTarget === 16000) inputs.retirementRequirement.minimumEndingFinancialAssetsToday = 300000;
  const original = structuredClone(inputs);
  const ordinary = evaluateMilestoneFunding(structuredClone(inputs), {});
  const projection = calculateProjection(structuredClone(inputs));
  const funded = ordinary.complete && ordinary.terminalFloorMet;
  expect(funded).toBe(annualTarget < 16000);
  let answer: Awaited<ReturnType<typeof import("@/src/domain/projection/fire-milestones").calculateRetirementReadiness>> | undefined;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    expect(response.status).toBe(200);
    answer = await response.clone().json();
    return response;
  });
  render(<RetirementReadiness inputs={inputs} />);
  fireEvent.click(screen.getByRole("button", { name: "Check retirement budget" }));
  await screen.findByText("The fixed spendable-cash target prevents a verified phase-budget adjustment.");
  expect(answer!.active.requirement).toEqual(projection.retirementRequirement);
  expect(answer!.active.requirement!.status).toBe("available");
  expect(answer!.active.status).toBe(funded ? "funded" : "adjustment");
  expect(answer!.active.spending).toBeNull();
  expect(screen.getByText(/expected versus/)).toBeVisible();
  expect(Boolean(screen.queryByText("Your planned retirement spending is funded under these assumptions."))).toBe(funded);
  expect(screen.queryByText(/or reduce spending to the verified budget below/)).not.toBeInTheDocument();
  if (!funded) expect(answer!.active.extraAssetsAtRetirementToday).toBeGreaterThan(0);
  expect(inputs).toEqual(original);
});

it.each([0, 6000])("relates Coast balances and Barista cash flows to independent choices (salary %s)", async salary => {
  const inputs = fireInputs();
  const original = structuredClone(inputs);
  let result: import("@/src/domain/projection/fire-milestones").FireMilestoneResult;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    result = await response.clone().json(); return response;
  }));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Annual salary — work less (CAD)"), { target: { value: String(salary) } });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("Your choices along the way");
  const summary = screen.getByLabelText("FIRE milestones summary");
  const money = (n: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(n);
  expect(summary).toHaveTextContent("independent alternatives, not steps to combine");
  expect(summary).not.toHaveTextContent(/lower minimum|Retirement funding is checked separately|Work-less salary/);
  const coast = result!.results.find(r => r.kind === "coast")!.candidate!;
  expect(coast.passes).toBe(true);
  expect(coast.assetProgress!.requiredInvestmentsToday).toBeNull();
  expect(summary).toHaveTextContent(`${money(coast.assetProgress!.projectedInvestmentsToday!)} invested is enough`);
  const barista = result!.results.find(r => r.kind === "barista")!.candidate!;
  const funding = barista.monthlyFunding!;
  const card = document.querySelector('[data-milestone="baseline-barista"]')!;
  for (const amount of [funding.employment, funding.otherIncome, funding.withdrawals, funding.livingCosts, funding.tax, funding.livingCosts + funding.tax]) expect(card).toHaveTextContent(money(amount));
  expect(card).toHaveTextContent(`tested ${funding.months} months`);
  expect(card).toHaveTextContent(funding.withdrawals > 0 ? "used alongside income" : "investments are not used for spending");
  expect(inputs).toEqual(original);
});

it("orders independent dates and keeps missing reserve amounts unknown", async () => {
  const { calculateFireMilestones } = await import("@/src/domain/projection/fire-milestones");
  const inputs = fireInputs();
  const request = fireRequest(inputs);
  request.coast!.phases[0].employment = { mode: "net_override", annualNetCashToday: 0, annualTaxableEmploymentIncomeToday: 0, annualEligibleEarnedIncomeToday: 0 };
  const result = calculateFireMilestones(inputs, request);
  expect(result.results.find(r => r.kind === "coast")!).toMatchObject({ status: "not_found", candidate: null });
  expect(result.results.find(r => r.kind === "full")!.candidate!.age).toBe(40);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(result)));
  const { unmount } = render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("Your choices along the way");
  expect([...document.querySelectorAll('[data-milestone]')].map(e => e.getAttribute('data-milestone'))).toEqual(['baseline-barista', 'baseline-full', 'baseline-coast']);
  unmount();
  const { FundingExplanation } = await import("@/components/fire-milestones");
  render(<FundingExplanation inputs={inputs} failure={{ category: "reserve", date: "2027-03", shortfallToday: null, message: "Reserve unavailable", action: "Review" }} />);
  expect(screen.getByText(/shortfall amount could not be determined/)).toHaveTextContent("2027-03");
  expect(document.body).not.toHaveTextContent("$0.00");
});


it("shows the real API's failed $60k job separately from earlier retirement and retains a valid job", async () => {
  const inputs = zeroWorkBoundaryInputs();
  const before = structuredClone(inputs);
  let result: import("@/src/domain/projection/fire-milestones").FireMilestoneResult | undefined;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const response = await POST(new Request("http://localhost/api/v1/projections", init));
    result = await response.clone().json();
    return response;
  }));
  render(<FireMilestones inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await screen.findByText("Your choices along the way");
  const card = document.querySelector('[data-milestone="baseline-barista"]')!;
  expect(result!.results.find(r => r.kind === "barista")).toMatchObject({ status: "not_found", candidate: null });
  expect(result!.results.find(r => r.kind === "full")!.candidate!.age).toBe(40);
  expect(card).toHaveClass("milestone-failure");
  expect(card).toHaveTextContent("No earlier transition found");
  expect(card).toHaveTextContent("No tested date to change jobs before retirement at age 42 works with $60,000.00 / year gross");
  expect(card).toHaveTextContent("Separately, full retirement is funded at age 40");
  expect(card).not.toHaveTextContent(/Age 42|tested 0 months|from age 42 to 42/);
  fireEvent.change(screen.getByLabelText("Annual salary — work less (CAD)"), { target: { value: "150000" } });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  await waitFor(() => expect(document.querySelector('[data-milestone="baseline-barista"]')).toHaveClass("milestone-success"));
  expect(result!.results.find(r => r.kind === "barista")!.candidate!.monthlyFunding!.months).toBe(24);
  expect(document.querySelector('[data-milestone="baseline-barista"]')).toHaveTextContent("Age 40");
  expect(inputs).toEqual(before);
});
