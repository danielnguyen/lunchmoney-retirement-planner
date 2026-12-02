import { describe, expect, it, vi } from "vitest";
import { calculateRiskResilience, evaluateRisk, materializeRisk, parseRiskRequest, refineRiskBoundary, type RiskRequest } from "@/src/domain/projection/risk-resilience";
import { calculateProjection, evaluateMilestoneFunding } from "@/src/domain/projection/calculate";
import { buildInflationFactors, resolveMonthlyReturn } from "@/src/domain/projection/return-path";
import { fireInputs, annualTaxCareerInputs, multiPhaseRiskInputs, constrainedSavingInputs } from "./fixtures/fire-milestones";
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
    expect(result.boundaries[0].samples.map(s=>s.value)).toEqual(expect.arrayContaining([0,6,12]));expect(result.simulations).toBeLessThan(200);expect(p).toEqual(before);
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
    expect(result.boundaries[1].samples.map(({value,passes})=>({value,passes}))).toEqual([{value:1,passes:true},{value:2,passes:true},{value:3,passes:false}]);
    expect(result.matrix[2].outcome.forcedDraw?.date).toBe("2026-03");
    expect(result.matrix[2].outcome.fundingFailure).toBeNull();expect(result.matrix[2].outcome.goalMet).toBe(true);
  });

});


describe("review regressions",()=>{
  const net = {mode:"net_override" as const,annualNetCashToday:60000,annualTaxableEmploymentIncomeToday:60000,annualEligibleEarnedIncomeToday:60000};
  it("separates recovered historical reserve breaches from shock-start runway",()=>{
    const p=fireInputs();p.accounts[0].openingBalance=0;p.surplusAllocation.targetCashReserveToday=5000;p.surplusAllocation.reserveIndexingRate=0;
    const r={...request(),startMonth:"2027-01",shock:0,unemploymentMonths:1,postEmployment:net};
    const o=evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(o.reserveBreach?.date).toBe("2026-01");expect(o.reserveRecovered).toBe("2026-01");
    expect(o.shockObserved).toBe(true);expect(o.shockReserveBreach).toBeNull();expect(o.reserveRunwayMonths).toBeNull();
    expect(o.rows.filter(row=>row.date>=r.startMonth).every(row=>row.reserveGapToday===0)).toBe(true);
  });
  it("reports existing shock-start deficits and later breaches independently",()=>{
    const p=fireInputs();p.accounts[0].openingBalance=4000;p.surplusAllocation.targetCashReserveToday=5000;p.surplusAllocation.reserveIndexingRate=0;
    const r={...request(),shock:0,unemploymentMonths:6,postEmployment:net};
    expect(evaluateRisk(materializeRisk(p,r),r.startMonth).reserveRunwayMonths).toBe(0);
    p.accounts[0].openingBalance=7000;
    const o=evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(o.shockReserveBreach?.date).toBe("2026-03");expect(o.reserveRunwayMonths).toBe(2);
  });
  it("suppresses margins after unpaid bills even when later employment builds a positive balance",async()=>{
    const p=fireInputs();p.accounts.forEach(a=>a.openingBalance=0);
    const r={...request(),postEmployment:net};
    const res=await POST(new Request("http://localhost/api/v1/projections",{method:"POST",body:JSON.stringify({inputs:p,riskResilience:r})}));
    expect(res.status).toBe(200);const result=await res.json();
    expect(result.register.market.shockMonthInvestmentChangeToday).toBe(0);expect(result.register.market.cashBeforeShockToday).toBe(0);expect(result.register.market.incomeChangeToday).toBe(0);
    expect(result.combined.fundingFailure.amountToday).toBe(1000);expect(result.combined.rows.at(-1).cashToday+result.combined.rows.at(-1).investmentsToday).toBeGreaterThan(0);
    expect(result.combined.terminalMarginToday).toBeNull();expect(result.combined.retirementFundingMarginToday).toBeNull();
    const cash=result.mitigations.find((m:{label:string;value:number})=>m.label.startsWith("Hypothetical")&&m.value===10000);
    expect(cash.outcome.goalMet).toBe(true);expect(cash.effect.endingMarginChangeToday).toBeNull();expect(cash.effect.unfundedChangeToday).toBe(-6000);
  });
  it("refines observed transitions to adjacent months and reconciles register and combined controls",()=>{
    const p=fireInputs();p.accounts[0].openingBalance=2500;p.monthlyDiscretionarySpendingToday=500;
    const r={...request(),shock:0,recoveryMonths:0,durations:[0,6],postEmployment:net};
    const result=calculateRiskResilience(p,r);
    const boundary=result.boundaries[1];expect(boundary.brackets).toEqual(expect.arrayContaining([expect.objectContaining({passing:1,failing:2})]));
    expect(boundary.brackets[0].event?.date).toBe("2026-02");
    const effect=result.register.employment;
    const sums=(o:typeof result.combined)=>o.rows.reduce((n,row)=>n+row.employmentToday,0);
    expect(effect.incomeChangeToday).toBe(sums(result.employment)-sums(result.baseline));
    const combined=result.mitigations.find(m=>m.label.startsWith("Combined control")&&m.value===10000)!;
    const m=materializeRisk(p,{...r,spendingReduction:.2});m.accounts[0].openingBalance+=10000;
    expect(combined.outcome.rows).toEqual(evaluateRisk(m,r.startMonth).rows);
    expect(combined.effect?.investmentDrawChangeToday).toBeLessThan(0);
  });
  it("retains supported brackets on unavailable probes and flags observed reversals",()=>{
    const base=evaluateRisk(fireInputs(),"2026-01");
    const run=(value:number)=>({...base,goalMet:value!==2});
    const reversed=refineRiskBoundary("synthetic",[0,2,4],1,false,run,o=>!!o.goalMet,o=>o.fundingFailure);
    expect(reversed.nonmonotonic).toBe(true);expect(reversed.brackets).toHaveLength(2);
    expect(reversed.samples.map(s=>s.value)).toEqual([0,1,2,3,4]);
    const limited=refineRiskBoundary("synthetic",[0,4],1,false,n=>({...base,status:n===2?"unavailable":"calculated",goalMet:n===0}),o=>!!o.goalMet,o=>o.fundingFailure);
    expect(limited.brackets[0]).toMatchObject({passing:0,failing:4});expect(limited.samples.find(s=>s.value===2)?.passes).toBeNull();
    const unsupported=refineRiskBoundary("synthetic",[],1,true,run,o=>!!o.goalMet,o=>o.fundingFailure);
    expect(unsupported.brackets).toEqual([]);expect(unsupported.samples).toEqual([]);
  });
});

it("refines cash, shock and salary brackets to the declared resolution with standalone engine parity",()=>{
  const p=fireInputs();p.accounts[0].openingBalance=0;p.retirementRequirement.minimumEndingFinancialAssetsToday=100000;
  const r={...request(),recoveryMonths:0,shocks:[0,.4,.8]};const result=calculateRiskResilience(p,r);
  for(const index of [3,4,5]) {
    const boundary=result.boundaries[index];expect(boundary.brackets.length).toBeGreaterThan(0);
    for(const bracket of boundary.brackets) expect(Math.abs(bracket.passing-bracket.failing)).toBeLessThanOrEqual(boundary.resolution+1e-8);
    for(const sample of boundary.samples) {
      const modified=index===3?{...r,shock:sample.value}:index===5?{...r,postEmployment:{mode:"gross_estimate" as const,annualGrossToday:sample.value}}:r;
      const materialized=materializeRisk(p,modified);if(index===4) materialized.accounts[0].openingBalance+=sample.value;
      const outcome=evaluateRisk(materialized,r.startMonth);
      expect(sample.passes).toBe(index===4?!outcome.forcedDraw&&!outcome.fundingFailure:outcome.goalMet);
    }
  }
});

describe("configured career path default", () => {
  const configured = (): RiskRequest => ({ ...request(), shock: 0, recoveryMonths: 0, postEmployment: { mode: "configured_path" } });
  it.each([
    ["2026-01", 6], ["2035-10", 6], ["2036-01", 6], ["2035-07", 6], ["2050-07", 6],
  ])("preserves monthly employment and planned saving outside %s + %i months", (startMonth, unemploymentMonths) => {
    const p = multiPhaseRiskInputs(), original = structuredClone(p);
    const r = { ...configured(), startMonth, unemploymentMonths };
    const m = materializeRisk(p,r);
    const baseline: Array<{ date: string; employment: number; planned: number }> = [];
    const changed: typeof baseline = [];
    evaluateMilestoneFunding(structuredClone(p), { onMonth: ({date,flow}) => baseline.push({date,employment:flow.income.employment,planned:flow.contributions.planned}) });
    evaluateMilestoneFunding(m, { onMonth: ({date,flow}) => changed.push({date,employment:flow.income.employment,planned:flow.contributions.planned}) });
    expect(changed).toHaveLength(660);
    const start = (Number(startMonth.slice(0,4))-2026)*12+Number(startMonth.slice(5,7))-1;
    for (let i=0;i<changed.length;i++) {
      const gap = i>=start && i<start+unemploymentMonths;
      expect(changed[i].employment, changed[i].date).toBeCloseTo(gap ? 0 : baseline[i].employment, 6);
      expect(changed[i].planned, changed[i].date).toBeCloseTo(gap ? 0 : baseline[i].planned, 6);
    }
    expect(m.spendingPhases).toEqual(p.spendingPhases);
    expect(m.person.cpp).toEqual(p.person.cpp);
    expect(p).toEqual(original);
  });
  it("preserves taxable earnings and room anchors with independent growth across the gap", () => {
    const p=multiPhaseRiskInputs(), r={...configured(),startMonth:"2036-04"};
    const m=materializeRisk(p,r), original=p.person.employmentIncomePhases[1], resumed=m.person.employmentIncomePhases.at(-1)!;
    const inflation=buildInflationFactors({fallbackAnnualInflation:p.annualInflation,path:p.returnScenario?.inflationPath,startYear:2026,startMonth:1,totalMonths:660});
    const factor=(phase:typeof original,rate:number,month:number)=>inflation[Math.round((phase.startAge-40)*12)]*Math.pow(1+rate,(month-Math.round((phase.startAge-40)*12))/12);
    for(let month=130;month<=300;month++) {
      expect(resumed.annualTaxableEmploymentIncomeToday!*factor(resumed,resumed.annualGrowth,month)).toBeCloseTo(original.annualTaxableEmploymentIncomeToday!*factor(original,original.annualGrowth,month),6);
      for(const key of ["annualEligibleEarnedIncomeToday","annualPensionAdjustmentToday","annualOtherRoomReductionToday"] as const) expect(resumed.rrspRoomGeneration![key]*factor(resumed,resumed.rrspRoomGeneration!.annualGrowth,month)).toBeCloseTo(original.rrspRoomGeneration![key]*factor(original,original.rrspRoomGeneration!.annualGrowth,month),6);
    }
    const projection=calculateProjection(m);
    const baseline=calculateProjection(p);
    const nextYear=projection.registeredAccountRoom.annual.find(x=>x.calendarYear===2037)!.nominal.rrsp;
    const baselineYear=baseline.registeredAccountRoom.annual.find(x=>x.calendarYear===2037)!.nominal.rrsp;
    expect(nextYear.previousYearEligibleEarnedIncome).toBeLessThan(baselineYear.previousYearEligibleEarnedIncome);
    expect(nextYear.previousYearEligibleEarnedIncome).toBeGreaterThan(0);
  });
  it("reproduces the old uplift only with an intentional first-salary override; default has API/matrix parity", async () => {
    const p=multiPhaseRiskInputs();
    const r={...configured(),durations:[0,6],shocks:[0]};
    const initial=p.person.employmentIncomePhases[0];
    const override={...r,postEmployment:{mode:"net_override" as const,annualNetCashToday:initial.annualNetCashToday,annualTaxableEmploymentIncomeToday:initial.annualTaxableEmploymentIncomeToday!,annualEligibleEarnedIncomeToday:initial.rrspRoomGeneration!.annualEligibleEarnedIncomeToday}};
    const baseline=evaluateRisk(p,r.startMonth), standard=evaluateRisk(materializeRisk(p,r),r.startMonth), alternative=evaluateRisk(materializeRisk(p,override),r.startMonth);
    expect(standard.rows[180].employmentToday).toBeCloseTo(baseline.rows[180].employmentToday,8);
    expect(alternative.rows[180].employmentToday).toBeGreaterThan(standard.rows[180].employmentToday*2);
    expect(alternative.terminalBalanceToday!).toBeGreaterThan(standard.terminalBalanceToday!+100000);
    expect(materializeRisk(p,{...r,unemploymentMonths:0})).toEqual(validateProjectionInputs(structuredClone(p)));
    const res=await POST(new Request("http://localhost/api/v1/projections",{method:"POST",body:JSON.stringify({inputs:p,riskResilience:r})}));
    expect(res.status).toBe(200);
    const result=await res.json();
    expect(result.combined.rows).toEqual(standard.rows);
    expect(result.matrix.find((c:{months:number})=>c.months===6).outcome.rows).toEqual(standard.rows);
    expect(result.mitigations.filter((m:{label:string})=>m.label.startsWith("Years")).every((m:{outcome:{status:string;reason:string}})=>m.outcome.status==="unavailable"&&m.outcome.reason.includes("explicit future employment"))).toBe(true);
    expect(p.person.employmentIncomePhases).toHaveLength(2);
  }, 30000);
  it("keeps reserve shortfall separate from observed survival and handles zero targets",()=>{
    const p=fireInputs();p.surplusAllocation.targetCashReserveToday=40000;
    const r=configured(),o=evaluateRisk(materializeRisk(p,r),r.startMonth);
    expect(o.openingReserve).toEqual({availableToday:20000,targetToday:40000,gapToday:20000,shortfallPercent:50});
    expect(o.reserveRunwayMonths).toBe(0);expect(o.monthsBeforeLiquidityEvent).toBeNull();expect(o.observedShockMonths).toBe(48);
    p.surplusAllocation.targetCashReserveToday=0;
    expect(evaluateRisk(p,r.startMonth).openingReserve?.shortfallPercent).toBeNull();
    p.accounts[0].openingBalance=2000;
    expect(evaluateRisk(materializeRisk(p,r),r.startMonth).monthsBeforeLiquidityEvent).toBe(2);
  });
});


it.each([false,true])("preserves simple saving and employment indexing (local %s), suspending withholding only in the gap",local=>{
  const p=constrainedSavingInputs("cash");
  p.annualInflation=.02;
  p.person.employmentIncomePhases[0].phaseLocalIndexing=local;
  p.person.employmentIncomePhases[0].annualGrowth=.04;
  p.person.employmentIncomePhases[0].rrspRoomGeneration!.annualGrowth=.01;
  p.accounts[1].contributionPhases[0].phaseLocalIndexing=local;
  p.accounts[1].contributionPhases[0].monthlyAmountToday=200;
  p.accounts[1].contributionPhases[0].indexingRate=.03;
  p.accounts[1].contributionPhases[0].funding="income_withheld";
  if(p.savingsPolicy.mode!=="simple") throw new Error("Expected simple fixture");
  p.savingsPolicy.reserveBuildingPhases=[{id:"synthetic-reserve",label:"Synthetic reserve saving",startAge:40,endAge:42,monthlyAmountToday:100,indexingRate:.025}];
  const r:RiskRequest={...request(),startMonth:"2026-04",unemploymentMonths:6,shock:0,postEmployment:{mode:"configured_path"}};
  const before=structuredClone(p),m=materializeRisk(p,r);
  expect(p).toEqual(before);
  const rows:(readonly number[])[]=[];
  evaluateMilestoneFunding(structuredClone(p),{onMonth:({flow})=>rows.push([flow.income.employment,flow.contributions.planned,flow.savingsPolicy.reservePlanned])});
  let i=0;
  evaluateMilestoneFunding(m,{onMonth:({flow})=>{
    const gap=i>=3&&i<9;
    [flow.income.employment,flow.contributions.planned,flow.savingsPolicy.reservePlanned].forEach((v,j)=>expect(v).toBeCloseTo(gap?0:rows[i][j],6));
    if(gap) {expect(flow.contributions.incomeWithheld).toBe(0);expect(flow.contributions.cashFunded).toBe(0);}
    i++;
  }});
  expect(i).toBe(48);
});
