// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AnalysisPages } from "@/components/analysis-pages";
import { POST } from "@/app/api/v1/projections/route";
import { fireInputs } from "./fixtures/fire-milestones";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("keeps inputs, edits and in-flight results across page switches without mounting other views or sending requests", async () => {
  const inputs = fireInputs();
  const onResult = vi.fn();
  let finish!: () => Promise<void>;
  const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>(resolve => {
    finish = async () => resolve(await POST(new Request("http://localhost/api/v1/projections", init)));
  }));
  vi.stubGlobal("fetch", fetcher);
  const props = { inputs, definitions: [], onResult };
  const { rerender, container } = render(<AnalysisPages {...props} page="overview" />);
  expect(container).toBeEmptyDOMElement();
  expect(fetcher).not.toHaveBeenCalled();
  rerender(<AnalysisPages {...props} page="fire-milestones" />);
  fireEvent.change(screen.getByLabelText("Retirement age"), { target: { value: "41" } });
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  rerender(<AnalysisPages {...props} page="career-independence" />);
  expect(screen.queryByRole("heading", { name: "FIRE milestones" })).not.toBeInTheDocument();
  await act(async () => { await finish(); });
  rerender(<AnalysisPages {...props} page="fire-milestones" />);
  expect(screen.getByLabelText("Retirement age")).toHaveValue(41);
  await screen.findByText("When can I stop working? — Current plan");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body as string).inputs).toEqual(inputs);
  rerender(<AnalysisPages {...props} page="overview" />);
  expect(container).toBeEmptyDOMElement();
  expect(onResult.mock.calls.at(-1)?.[1]).not.toBeNull();
  const changed = structuredClone(inputs);
  changed.monthlyEssentialSpendingToday += 100;
  rerender(<AnalysisPages {...props} inputs={changed} page="overview" />);
  await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(JSON.stringify(changed), null));
  rerender(<AnalysisPages {...props} inputs={changed} page="fire-milestones" />);
  expect(screen.queryByText("When can I stop working? — Current plan")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

it("retains capacity work across navigation and suppresses its late result after a phase edit", async () => {
  const inputs = fireInputs();
  inputs.monthlyDiscretionarySpendingToday = 100;
  inputs.spendingPhases = [
    { ...inputs.spendingPhases[0], endAge: 42 },
    { ...inputs.spendingPhases[0], id: "retirement", label: "Synthetic retirement", startAge: 42, source: "explicit_configuration" },
  ];
  let finish!: () => Promise<void>;
  const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>(resolve => {
    finish = async () => resolve(await POST(new Request("http://localhost/api/v1/projections", init)));
  }));
  vi.stubGlobal("fetch", fetcher);
  const props = { inputs, definitions: [], onResult: vi.fn() };
  const { rerender } = render(<AnalysisPages {...props} page="spending-capacity" />);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
  expect(screen.getByRole("button", { name: "Calculate" })).toBeDisabled();
  rerender(<AnalysisPages {...props} page="overview" />);
  rerender(<AnalysisPages {...props} page="spending-capacity" />);
  fireEvent.click(screen.getByText("Advanced settings"));
  fireEvent.click(screen.getByLabelText(/Synthetic retirement/));
  await act(async () => { await finish(); });
  expect(screen.queryByText("Monthly spending table")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Calculate" })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(["career-independence", "fire-milestones", "spending-capacity"] as const)("uses the shared settings drawer with focus return and keyboard help on %s", page => {
  const inputs = fireInputs();
  inputs.spendingPhases = [{ ...inputs.spendingPhases[0], endAge: 42 },
    { ...inputs.spendingPhases[0], id: "retirement", startAge: 42, source: "explicit_configuration" }];
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const { container } = render(<AnalysisPages page={page} inputs={inputs} definitions={[]} onResult={vi.fn()} />);
  if (page === "fire-milestones") fireEvent.click(screen.getByText("Existing goal-based FIRE analysis"));
  const opener = screen.getByRole("button", { name: "Advanced settings" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveClass("scenario-controls-drawer");
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  expect(dialog.querySelector(":scope details details")).toBeNull();
  const control = dialog.querySelector("input, select")!;
  if (page === "spending-capacity") fireEvent.click(control);
  else fireEvent.change(control, { target: { value: page === "fire-milestones" ? "3" : "" } });
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
  expect(document.body.style.overflow).not.toBe("hidden");
  const help = container.querySelector<HTMLButtonElement>(".info-tooltip-button")!;
  fireEvent.focus(help);
  expect(screen.getByRole("tooltip")).toHaveTextContent(/plan|spending/i);
  fireEvent.blur(help);
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});
