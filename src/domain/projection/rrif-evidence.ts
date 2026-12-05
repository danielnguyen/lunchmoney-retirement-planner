import type { ProjectionResult, RrifAnnualAggregate } from "./types";

// Preserve the engine's distinct snapshot and flow conversions.
export function rrifAmounts(p: RrifAnnualAggregate, mode: "real" | "nominal") {
  const fields = ["openingFairMarketValue", "minimumRequired", "ordinaryWithdrawals", "forcedDecemberWithdrawal", "actualWithdrawals", "remainingMinimum"] as const;
  return Object.fromEntries(fields.map(k => [k, p[mode === "nominal" ? k : `${k}Today` as const]])) as Record<typeof fields[number], number>;
}

export function rrifClosingValue(result: ProjectionResult, year: number, mode: "real" | "nominal") {
  const p = result.annual.find(r => r.calendarYear === year);
  return p ? result.inputs.accounts.filter(a => a.type === "rrsp_rrif")
    .reduce((total, a) => total + (p[mode].accountBalances[a.id] ?? 0), 0) : null;
}

export function rrifExplainRows(result: ProjectionResult) {
  return result.rrif.annual.map(p => ({ year: p.calendarYear,
    status: p.periodStatus.replaceAll("_", " "), opening: p.openingFairMarketValue,
    factor: p.prescribedFactor ?? "Not applicable", minimum: p.minimumRequired,
    ordinary: p.ordinaryWithdrawals, forced: p.forcedDecemberWithdrawal, remaining: p.remainingMinimum }));
}
