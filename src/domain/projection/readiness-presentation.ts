import type { FireFundingAdjustment } from "./fire-milestones";

export function displayReadinessAge(age: number) {
  const totalMonths = Math.round(age * 12);
  const years = Math.floor(totalMonths / 12), months = totalMonths % 12;
  return months ? `${years} years, ${months} ${months === 1 ? "month" : "months"}` : String(years);
}

export function readinessStatusLabel(a: FireFundingAdjustment) {
  return a.status === "funded" ? "Your planned retirement spending is funded under these assumptions."
    : a.status === "adjustment" ? `Retirement at age ${displayReadinessAge(a.retirementAge)} needs a change to assets or spending.`
    : a.status === "blocked" ? "An earlier funding gap must be resolved before relying on this retirement plan."
    : "Retirement funding could not be determined for this plan.";
}

// Only displayed scalars: phase identifiers, labels and solver reasons stay internal.
export function readinessSpendingRows(a: FireFundingAdjustment) {
  return a.spending?.phases.map((p, i) => ({
    period: i + 1, startAge: p.startAge, endAge: p.endAge,
    ages: `${displayReadinessAge(p.startAge)}–${displayReadinessAge(p.endAge)}`,
    plannedMonthlyToday: p.monthlyEssentialToday + p.configuredMonthlyDiscretionaryToday,
    fundedMonthlyToday: p.monthlyLifestyleCapacityToday,
    essentialMonthlyToday: p.monthlyEssentialToday,
    changeMonthlyToday: p.monthlyDifferenceToday,
  })) ?? [];
}
