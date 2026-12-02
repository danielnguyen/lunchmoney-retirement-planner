import { describe, expect, it, vi } from "vitest";
import { calculateRiskResilience, evaluateRisk, materializeRisk, parseRiskRequest, type RiskRequest } from "@/src/domain/projection/risk-resilience";
import { calculateProjection, evaluateMilestoneFunding } from "@/src/domain/projection/calculate";
import { resolveMonthlyReturn } from "@/src/domain/projection/return-path";
import { fireInputs, annualTaxCareerInputs } from "./fixtures/fire-milestones";
import { validateProjectionInputs } from "@/src/domain/projection/types";
import { POST } from "@/app/api/v1/projections/route";
const request = (): RiskRequest => ({ startMonth: "2026-01", shock: .2, unemploymentMonths: 6, recoveryMonths: 12, spendingReduction: 0, postEmployment: { mode: "gross_estimate", annualGrossToday: 60000 }, durations: [0,6,12], shocks: [0,.2,.4] });

describe("combined risk through the monthly engine", () => {
  it("leaves zero risk inputs and ordinary engine results unchanged, including local indexing", () => {
    const p = fireInputs(); const r = { ...request(), shock: 0, unemploymentMonths: 0 };
    const copy = structuredClone(p), m = materializeRisk(p,r);
    expect(m).toEqual(validateProjectionInputs(structuredClone(p))); expect(p).toEqual(copy);
    expect(evaluateRisk(m,r.startMonth).terminalMarginToday).toBeCloseTo(calculateProjection(p).summary.endingFinancialAssetsToday!,2);
  });
  it("compounds shock/recovery exactly, leaves cash and property unchanged, and resumes normal rates", () => {
    const p = fireInputs(); p.accounts[1].annualReturn = .05;
    const r = { ...request(), unemploymentMonths: 0 };
    const m = materializeRisk(p,r);
    expect(m.accounts[0]).toEqual(p.accounts[0]); expect(m.nonFinancialAssets).toEqual(p.nonFinancialAssets);
    let compounded = 1;
    for (let n=0;n<=12;n++) {
      const year = 2026 + Math.floor(n/12), month = n%12+1;
      compounded *= 1 + resolveMonthlyReturn({ fallbackAnnualReturn: .05, path:m.accounts[1].returnPath,calendarYear:year,calendarMonth:month }).monthlyReturn;
    }
    expect(compounded).toBeCloseTo(Math.pow(1.05,13/12),10);
    expect(resolveMonthlyReturn({ fallbackAnnualReturn:.05,path:m.accounts[1].returnPath,calendarYear:2027,calendarMonth:2 }).source).toBe("constant_annual_fallback");
    const permanent = materializeRisk(p,{...r,recoveryMonths:0});
    expect(permanent.accounts[1].returnPath!.entries).toHaveLength(1);
  });
  it("rejects overlapping configured investment paths but composes disjoint paths and preserves cash paths", () => {
    const p = fireInputs(); p.returnScenario = { label:"Synthetic", source:"explicit_configuration" };
    p.accounts[1].returnPath = { mode:"monthly", source:"explicit_configuration", entries:[{calendarMonth:"2028-01",monthlyReturn:-.1}] };
    const m = materializeRisk(p,request()); expect(m.accounts[1].returnPath!.entries).toContainEqual({calendarMonth:"2028-01",monthlyReturn:-.1});
    p.accounts[1].returnPath.entries = [{calendarMonth:"2026-01",monthlyReturn:-.1}];
    expect(()=>materializeRisk(p,request())).toThrow(/overlaps/);
  });
  it.each(["cash", "income_withheld"] as const)("interrupts salary, %s saving and eligible earnings without changing CPP", funding => {
    const p = annualTaxCareerInputs(); p.accounts[1].contributionPhases[0].funding = funding; const original = structuredClone(p);
    const m = materializeRisk(p,{...request(),shock:0});
    const unemployed = m.person.employmentIncomePhases.find(x=>x.id==="risk-unemployment")!;
    expect(unemployed.annualNetCashToday).toBe(0); expect(unemployed.annualTaxableEmploymentIncomeToday).toBe(0);
    expect(unemployed.rrspRoomGeneration!.annualEligibleEarnedIncomeToday).toBe(0);
    const rows: number[] = [];
    evaluateMilestoneFunding(m,{onMonth: ({date,flow})=> {if(date<"2026-07") {rows.push(flow.income.employment);expect(flow.contributions.cashFunded).toBe(0);expect(flow.contributions.incomeWithheld).toBe(0);}}});
    expect(rows).toHaveLength(6); expect(rows.every(n=>n===0)).toBe(true);expect(m.person.cpp).toEqual(p.person.cpp);expect(p).toEqual(original);
  });
  it("distinguishes reserve use/recovery, forced draw, missed ending goal and actual unpaid spending", () => {
    const p = fireInputs(); p.surplusAllocation.targetCashReserveToday = 20000; p.surplusAllocation.reserveIndexingRate = 0;
    const r = { ...request(), shock:0, unemploymentMonths:6 };
    const reserve = evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(reserve.reserveBreach?.date).toBe("2026-01"); expect(reserve.reserveBreach?.amountToday).toBe(1000); expect(reserve.reserveRecovered).not.toBeNull();expect(reserve.fundingFailure).toBeNull(); expect(reserve.goalMet).toBe(true);
    p.accounts[0].openingBalance=0;
    const forced = evaluateRisk(materializeRisk(p,r),r.startMonth); expect(forced.forcedDraw?.amountToday).toBe(1000);expect(forced.forcedDraw?.accounts.tfsa).toBe(1000);
    p.retirementRequirement.minimumEndingFinancialAssetsToday = 1000000;
    const goal = evaluateRisk(materializeRisk(p,r),r.startMonth);expect(goal.goalMet).toBe(false);expect(goal.fundingFailure).toBeNull();
    p.accounts[1].openingBalance=0;
    const failure=evaluateRisk(materializeRisk(p,r),r.startMonth);expect(failure.fundingFailure?.date).toBe("2026-01");expect(failure.fundingFailure?.amountToday).toBe(1000);
  });
  it("cross-checks every matrix cell, bounded samples and external cash against standalone engine runs", () => {
    const p=fireInputs(), r=request(), before=structuredClone(p);const result=calculateRiskResilience(p,r);
    for(const cell of result.matrix) {
      const outcome=evaluateRisk(materializeRisk(p,{...r,unemploymentMonths:cell.months,shock:cell.shock}),r.startMonth);
      expect(cell.outcome.terminalMarginToday).toBe(outcome.terminalMarginToday);expect(cell.outcome.goalMet).toBe(outcome.goalMet);expect(cell.outcome.rows).toEqual(outcome.rows);
    }
    const external=result.mitigations.find(x=>x.label.startsWith("Hypothetical")&&x.value===10000)!;
    const m=materializeRisk(p,r);m.accounts[0].openingBalance+=10000;
    expect(external.outcome.terminalMarginToday).toBe(evaluateRisk(m,r.startMonth).terminalMarginToday);
    expect(result.boundaries[0].samples.map(s=>s.value)).toEqual([0,6,12]);expect(result.simulations).toBeLessThan(200);expect(p).toEqual(before);
  });
  it("reports mixed unavailable cells without calling them financial failures", () => {
    const p=fireInputs(),r={...request(),durations:[0,60]};const result=calculateRiskResilience(p,r);
    expect(result.matrix.filter(c=>c.months===60).every(c=>c.outcome.status==="unavailable"&&c.outcome.goalMet===null)).toBe(true);
    expect(result.matrix.filter(c=>c.months===0).every(c=>c.outcome.status==="calculated")).toBe(true);
  });
  it("validates dates, nonfinite rates, unknown fields and capped matrix work at the API",async()=> {
    for(const raw of [{...request(),shock:NaN},{...request(),recoveryMonths:-1},{...request(),startMonth:"2026-13"},{...request(),durations:[0,1,2,3,4,5]},{...request(),unexpected:true}]) expect(()=>parseRiskRequest(raw)).toThrow();
    const res=await POST(new Request("http://localhost/api/v1/projections",{method:"POST",body:JSON.stringify({inputs:fireInputs(),riskResilience:{...request(),shock:2}})}));expect(res.status).toBe(400);
    const ok=await POST(new Request("http://localhost/api/v1/projections",{method:"POST",body:JSON.stringify({inputs:fireInputs(),riskResilience:request()})}));expect(ok.status).toBe(200);expect((await ok.json()).matrix).toHaveLength(9);
  });
  it("preserves pre-shock cash flows and phase-local indexed contributions", () => {
    const p=fireInputs();p.person.employmentIncomePhases[0].phaseLocalIndexing=true;p.person.employmentIncomePhases[0].annualGrowth=.03;
    p.accounts[1].contributionPhases[0].monthlyAmountToday=100;p.accounts[1].contributionPhases[0].phaseLocalIndexing=true;
    const r={...request(),startMonth:"2026-07",shock:0};
    const baseline=evaluateRisk(p,r.startMonth),stressed=evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(stressed.rows.slice(0,6)).toEqual(baseline.rows.slice(0,6));
    expect(stressed.rows.slice(6,12).every(row=>row.employmentToday===0)).toBe(true);
    expect(stressed.rows[12].employmentToday).toBeGreaterThan(0);
  });
  it("records the first debt funding failure instead of returning a solvent result",()=>{
    const p=fireInputs();p.accounts.forEach(a=>{a.openingBalance=0;});
    p.liabilities=[{id:"synthetic-debt",label:"Synthetic debt",origin:"lunchmoney",openingBalance:10000,balanceAsOf:p.startDate,role:null,historicalPaymentHandling:"already_excluded_or_transfer",historicalMonthlyAverage:0,treatment:{mode:"payoff_at_projection_start"}}];
    const r={...request(),shock:0};const o=evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(o.goalMet).toBe(false);expect(o.fundingFailure?.date).toBe("2026-01");expect(o.fundingFailure?.amountToday).toBe(10000);expect(o.terminalMarginToday).toBeNull();
  });
  it("keeps required withholding failures distinct from unfunded living costs",()=>{
    const p=fireInputs();p.accounts[1].contributionPhases[0].funding="income_withheld";p.accounts[1].contributionPhases[0].monthlyAmountToday=1000;
    p.registeredAccountRoom!.tfsa.startingAvailableRoom.amount=0;
    const o=evaluateRisk(p,"2026-01");expect(o.policyFailure).not.toBeNull();expect(o.fundingFailure).toBeNull();expect(o.goalMet).toBe(false);
  });
  it("counts only employed eligible earnings toward next-year RRSP room",()=>{
    const p=fireInputs();p.annualInflation=0;
    const r={...request(),shock:0,postEmployment:{mode:"net_override" as const,annualNetCashToday:60000,annualTaxableEmploymentIncomeToday:60000,annualEligibleEarnedIncomeToday:60000}};
    const m=materializeRisk(p,r),projection=calculateProjection(m);
    const room=projection.registeredAccountRoom.annual.find(x=>x.calendarYear===2027)!;
    expect(room.nominal.rrsp.previousYearEligibleEarnedIncome).toBe(30000);
    expect(room.nominal.rrsp.grossGeneratedRoom).toBe(5400);
  });
  it("qualifies bounded salary/cash/delay comparisons and budget exhaustion",()=>{
    const p=fireInputs();const result=calculateRiskResilience(p,request());
    const delay=result.mitigations.filter(m=>m.label.startsWith("Years"));
    expect(delay[0].outcome.status).toBe("calculated");expect(delay[1].outcome.status).toBe("unavailable");
    const zero=calculateRiskResilience(p,{...request(),unemploymentMonths:0});expect(zero.mitigations.filter(m=>m.label.startsWith("Years")).every(m=>m.outcome.status==="unavailable")).toBe(true);
    let time=0;const clock=vi.spyOn(Date,"now").mockImplementation(()=>time+=31000);
    try {const limited=calculateRiskResilience(p,request());expect(limited.baseline.status).toBe("unavailable");expect(limited.matrix.every(c=>c.outcome.goalMet===null)).toBe(true);} finally {clock.mockRestore();}
  });

  it("finds a tested adjacent unemployment boundary without treating reserve use as insolvency",()=>{
    const p=fireInputs();p.accounts[0].openingBalance=2000;
    const result=calculateRiskResilience(p,{...request(),shock:0,recoveryMonths:0,unemploymentMonths:2,durations:[1,2,3],shocks:[0]});
    expect(result.boundaries[1].samples).toEqual([{value:1,passes:true},{value:2,passes:true},{value:3,passes:false}]);
    expect(result.matrix[2].outcome.forcedDraw?.date).toBe("2026-03");
    expect(result.matrix[2].outcome.fundingFailure).toBeNull();expect(result.matrix[2].outcome.goalMet).toBe(true);
  });

});
