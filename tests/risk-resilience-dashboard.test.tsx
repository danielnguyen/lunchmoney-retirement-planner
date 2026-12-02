// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AnalysisPages } from "@/components/analysis-pages";
import { POST } from "@/app/api/v1/projections/route";
import { fireInputs } from "./fixtures/fire-milestones";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("uses real server evidence, selects matrix and mitigation results, and retains analysis across navigation", async () => {
  const inputs=fireInputs();inputs.surplusAllocation.targetCashReserveToday=20000;inputs.surplusAllocation.reserveIndexingRate=0;
  const fetcher=vi.fn(async (_url:string,init:RequestInit)=>POST(new Request("http://localhost/api/v1/projections",init)));
  vi.stubGlobal("fetch",fetcher);
  const props={inputs,definitions:[],onResult:vi.fn()};
  const {rerender}=render(<AnalysisPages {...props} page="risk-resilience"/>);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Advanced settings"}));
  expect(screen.getByLabelText("Reemployment terms")).toHaveValue("configured_path");
  expect(screen.queryByLabelText("Annual deposited pay (today CAD)")).not.toBeInTheDocument();
  fireEvent.keyDown(document,{key:"Escape"});
  fireEvent.click(screen.getByRole("button",{name:"Calculate"}));
  await screen.findByRole("heading",{name:"Risk register"});
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).riskResilience.postEmployment).toEqual({mode:"configured_path"});
  expect(screen.getByRole("figure",{name:"End margin (today CAD)"})).toHaveTextContent("No added risk");
  expect(screen.getByText(/First reserve breach/).parentElement).toHaveTextContent("2026-01");
  fireEvent.click(screen.getByRole("button",{name:/0 months unemployment, 0% investment loss:/}));
  expect(screen.getByText(/Showing:/)).toHaveTextContent("0 months unemployment and 0% investment loss");
  fireEvent.click(screen.getByRole("button",{name:/Hypothetical external cash.*10,000/}));
  expect(screen.getByText(/Showing:/)).toHaveTextContent("10,000");
  rerender(<AnalysisPages {...props} page="overview"/>);
  rerender(<AnalysisPages {...props} page="risk-resilience"/>);
  expect(screen.getByRole("heading",{name:"Risk register"})).toBeInTheDocument();expect(fetcher).toHaveBeenCalledTimes(1);
  const changed=structuredClone(inputs);changed.monthlyEssentialSpendingToday+=100;
  rerender(<AnalysisPages {...props} inputs={changed} page="risk-resilience"/>);
  expect(screen.queryByRole("heading",{name:"Risk register"})).not.toBeInTheDocument();expect(screen.getByRole("status")).toHaveTextContent("Assumptions changed");
  expect(localStorage.length+sessionStorage.length).toBe(0);
});
it("hides late stale responses, prevents duplicate requests and keeps settings keyboard accessible",async()=>{
  let finish!:()=>Promise<void>;
  const fetcher=vi.fn((_url:string,init:RequestInit)=>new Promise<Response>(resolve=>{finish=async()=>resolve(await POST(new Request("http://localhost/api/v1/projections",init)));}));vi.stubGlobal("fetch",fetcher);
  render(<AnalysisPages inputs={fireInputs()} definitions={[]} onResult={vi.fn()} page="risk-resilience"/>);
  fireEvent.click(screen.getByRole("button",{name:"Calculate"}));expect(screen.getByRole("button",{name:"Calculate"})).toBeDisabled();
  const opener=screen.getByRole("button",{name:"Advanced settings"});fireEvent.click(opener);
  const dialog=screen.getByRole("dialog");expect(dialog).toContainElement(document.activeElement as HTMLElement);
  fireEvent.change(within(dialog).getByLabelText("Unemployment duration (months)"),{target:{value:"12"}});
  fireEvent.keyDown(document,{key:"Escape"});expect(opener).toHaveFocus();
  await act(async()=>{await finish();});
  expect(screen.queryByRole("heading",{name:"Risk register"})).not.toBeInTheDocument();expect(screen.getByRole("status")).toHaveTextContent("Assumptions changed");expect(fetcher).toHaveBeenCalledTimes(1);
});
it("shows calculation failures without fictional outcomes",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("",{status:400})));
  render(<AnalysisPages inputs={fireInputs()} definitions={[]} onResult={vi.fn()} page="risk-resilience"/>);
  fireEvent.click(screen.getByRole("button",{name:"Calculate"}));expect(await screen.findByRole("alert")).toHaveTextContent("Risk calculation failed");expect(screen.queryByRole("heading",{name:"Risk register"})).not.toBeInTheDocument();
});

it("explains failed funding without a positive margin and quantifies a passing mitigation",async()=>{
  const inputs=fireInputs();inputs.accounts.forEach(a=>a.openingBalance=0);
  vi.stubGlobal("fetch",vi.fn(async(_url:string,init:RequestInit)=>POST(new Request("http://localhost/api/v1/projections",init))));
  render(<AnalysisPages inputs={inputs} definitions={[]} onResult={vi.fn()} page="risk-resilience"/>);
  fireEvent.click(screen.getByRole("button",{name:"Calculate"}));await screen.findByRole("heading",{name:"Risk register"});
  const summary=document.querySelector(".analysis-summary")!;
  expect(summary).toHaveTextContent("Ending margins are withheld");expect(summary).toHaveTextContent("End margin Unavailable");
  expect(screen.getByText(/tested controls restore the retirement goal/)).toBeInTheDocument();
  expect(document.querySelector(".mitigation-conclusions")).toHaveTextContent("$6,000");
  expect(screen.getAllByText(/Tested boundary:/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button",{name:/Hypothetical external cash.*10,000/}));
  expect(summary).not.toHaveTextContent("Ending margins are withheld");expect(summary).toHaveTextContent("retirement goal");
});

it("shows the selected mitigation's salary and retirement date rather than the original controls",async()=>{
  vi.stubGlobal("fetch",vi.fn(async(_url:string,init:RequestInit)=>POST(new Request("http://localhost/api/v1/projections",init))));
  render(<AnalysisPages inputs={fireInputs()} definitions={[]} onResult={vi.fn()} page="risk-resilience"/>);
  fireEvent.click(screen.getByRole("button",{name:"Advanced settings"}));
  fireEvent.change(screen.getByLabelText("Reemployment terms"),{target:{value:"gross_estimate"}});
  fireEvent.change(screen.getByLabelText("Annual gross pay (today CAD)"),{target:{value:"60000"}});
  fireEvent.keyDown(document,{key:"Escape"});
  fireEvent.click(screen.getByRole("button",{name:"Calculate"}));await screen.findByRole("heading",{name:"Risk register"});
  fireEvent.click(screen.getByText("All mitigation results and selection"));
  fireEvent.click(screen.getByRole("button",{name:/Post-unemployment annual gross.*100,000/}));
  const summary=document.querySelector(".analysis-summary")!;
  expect(summary).toHaveTextContent("Alternative $100,000/year gross");
  expect(summary).not.toHaveTextContent("Alternative $60,000/year gross");
  fireEvent.click(screen.getByRole("button",{name:/Years of retirement delay.*1 years/}));
  expect(summary).toHaveTextContent("age 43 (2029-01)");
  fireEvent.click(screen.getByRole("button",{name:/0 months unemployment, 0% investment loss:/}));
  expect(summary).toHaveTextContent("No employment interruption; configured career path");
  expect(summary).toHaveTextContent("No catch-up");
});
