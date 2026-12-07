import type { FixedExpenseEventInput, ProjectionInputs, SpendingPhase } from "./types";

/** Keep observed spending intact; exceptions reduce only future ordinary consumption. */
export function spendingBeforeMultipliers(inputs: ProjectionInputs, phase: SpendingPhase) {
  return {
    essential: Math.max(0, inputs.monthlyEssentialSpendingToday - (phase.monthlyEssentialExceptionToday ?? 0)),
    discretionary: Math.max(0, inputs.monthlyDiscretionarySpendingToday - (phase.monthlyDiscretionaryExceptionToday ?? 0)),
  };
}

export function projectedPhaseSpending(inputs: ProjectionInputs, phase: SpendingPhase) {
  const base = spendingBeforeMultipliers(inputs, phase);
  return { essential: base.essential * phase.essentialMultiplier,
    discretionary: base.discretionary * phase.discretionaryMultiplier };
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(19|20|21|22|23)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateFixedExpenseEvent(value: unknown): asserts value is FixedExpenseEventInput {
  const event = value as Record<string, unknown>;
  const schedule = event.schedule as FixedExpenseEventInput["schedule"] | undefined;
  if (typeof event.id !== "string" || !event.id || typeof event.label !== "string" || !event.label ||
      event.direction !== "outflow" || typeof event.amountNominal !== "number" ||
      !Number.isFinite(event.amountNominal) || event.amountNominal < 0 ||
      !schedule || !["biweekly", "monthly"].includes(schedule.cadence) ||
      !validDate(schedule.firstDate) || !validDate(schedule.endDate) ||
      schedule.endDate < schedule.firstDate ||
      ["calendarYear", "month", "amountToday", "targetAccountId"].some(key => event[key] !== undefined)) {
    throw new Error("Fixed expense events require a non-negative nominal amount, monthly or biweekly cadence, valid inclusive first/end dates, outflow direction, and no legacy amount/date or account target fields");
  }
}

/** Calendar dates stay anchored to the rule, independently of forecast start and inflation. */
export function expenseDueDates(event: FixedExpenseEventInput, year: number, month: number, forecastStart: string): string[] {
  const { firstDate, endDate, cadence } = event.schedule;
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const lower = [monthStart, firstDate, forecastStart].sort().at(-1)!;
  const upper = [monthEnd, endDate].sort()[0];
  if (lower > upper) return [];
  if (cadence === "monthly") {
    const day = Math.min(Number(firstDate.slice(8)), Number(monthEnd.slice(8)));
    const due = `${monthStart.slice(0, 8)}${String(day).padStart(2, "0")}`;
    return due >= lower && due <= upper ? [due] : [];
  }
  const interval = 14 * 24 * 60 * 60 * 1000;
  const anchor = Date.parse(`${firstDate}T00:00:00Z`);
  const start = Date.parse(`${lower}T00:00:00Z`);
  const end = Date.parse(`${upper}T00:00:00Z`);
  const dates: string[] = [];
  for (let time = anchor + Math.ceil((start - anchor) / interval) * interval; time <= end; time += interval) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}
