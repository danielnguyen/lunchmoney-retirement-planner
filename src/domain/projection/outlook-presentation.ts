import type { ProjectionResult } from "./types";
const currency = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });

const AGE_INTEGER_EPSILON = 0.000001;
const overviewDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const overviewMonth = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "long",
  timeZone: "UTC",
});

function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null;
}

export function formatOverviewDate(value: string): string {
  const date = parseCalendarDate(value);
  return date ? overviewDate.format(date) : value;
}

export function formatOverviewMonth(value: string): string {
  const date = parseCalendarDate(`${value}-01`);
  return date ? overviewMonth.format(date) : value;
}

export function wholeDollarComparison(differenceToday: number): {
  direction: "above" | "below" | "equal";
  amount: string;
} {
  const displayedMagnitude = Math.round(Math.abs(differenceToday));
  if (displayedMagnitude === 0) {
    return { direction: "equal", amount: currency.format(0) };
  }
  return {
    direction: differenceToday > 0 ? "above" : "below",
    amount: currency.format(displayedMagnitude),
  };
}

export function formatPersonalTargetComparison(
  differenceToday: number,
  targetToday: number,
): string {
  const comparison = wholeDollarComparison(differenceToday);
  if (comparison.direction === "equal") {
    return `On target for ${currency.format(targetToday)}`;
  }
  return `${comparison.amount} ${comparison.direction} your ${currency.format(targetToday)} target`;
}

export function formatCalculatedMinimumComparison(
  differenceToday: number,
): string {
  const comparison = wholeDollarComparison(differenceToday);
  return comparison.direction === "equal"
    ? "Equal to the minimum needed for this plan"
    : `${comparison.amount} ${comparison.direction} the minimum needed for this plan`;
}

export function retirementSavingsDurationLabel(
  depletionAge: number | null,
  completion: ProjectionResult["projectionCompletion"],
): string {
  if (completion.status !== "complete") {
    const stoppedMessage = `The planner stopped after ${formatOverviewDate(completion.completedThroughDate)}, at age ${formatProjectedAge(completion.completedThroughAge)}`;
    return depletionAge === null
      ? `How long savings last is not established because the projection stopped after ${formatOverviewDate(completion.completedThroughDate)}, at age ${formatProjectedAge(completion.completedThroughAge)}.`
      : `Savings reached zero around age ${formatProjectedAge(depletionAge)}. ${stoppedMessage}, so the full plan was not calculated.`;
  }
  if (depletionAge === null) {
    return `Savings remain at age ${completion.plannedTerminalAge}.`;
  }
  return depletionAge < completion.plannedTerminalAge
    ? `Savings are projected to run out at age ${formatProjectedAge(depletionAge)}, before your planned final age of ${completion.plannedTerminalAge}.`
    : `Savings are projected to run out at age ${formatProjectedAge(depletionAge)}.`;
}

export function formatProjectedAge(age: number): string {
  const nearestInteger = Math.round(age);
  if (Math.abs(age - nearestInteger) <= AGE_INTEGER_EPSILON) {
    return String(nearestInteger);
  }
  return age.toFixed(1);
}
