import type { LiabilityTreatmentInput } from "./types";

export const liabilityInterestRateConventions = [
  "canadian_mortgage",
  "effective_annual",
] as const;

export type LiabilityInterestRateConvention =
  (typeof liabilityInterestRateConventions)[number];

export function monthlyLiabilityInterestRate(
  annualRate: number,
  convention: LiabilityInterestRateConvention,
): number {
  if (convention === "canadian_mortgage") {
    return Math.pow(1 + annualRate / 2, 1 / 6) - 1;
  }
  if (convention === "effective_annual") {
    return Math.pow(1 + annualRate, 1 / 12) - 1;
  }
  throw new Error(`Unsupported liability interest-rate convention: ${convention}`);
}

export function liabilityInterestRateConventionLabel(
  convention: LiabilityInterestRateConvention,
): string {
  return convention === "canadian_mortgage"
    ? "Canadian mortgage rate (nominal annual, compounded semi-annually)"
    : "Effective annual rate";
}

/** Terms apply for the whole calendar month, before interest and regular payment. */
export function resolveLiabilityTerm(
  treatment: Extract<LiabilityTreatmentInput, { mode: "amortizing" }>,
  month: string,
) {
  const renewal = treatment.renewalTerms?.slice().reverse().find(
    (term) => term.effectiveDate.slice(0, 7) <= month,
  );
  const term = renewal ?? {
    effectiveDate: treatment.scheduleStartDate,
    endDate: treatment.termEndDate,
    kind: treatment.termEndDate ? "contractual" as const : "legacy" as const,
    annualInterestRate: treatment.annualInterestRate,
    interestRateConvention: treatment.interestRateConvention,
    regularPayment: treatment.regularPayment,
  };
  if (term.effectiveDate.slice(0, 7) > month ||
      (term.endDate && term.endDate.slice(0, 7) <= month)) return undefined;
  return term;
}

export function validateLiabilityTerms(treatment: {
  scheduleStartDate: string;
  termEndDate?: string;
  renewalTerms?: Array<{
    effectiveDate: string; endDate?: string; kind: string;
    annualInterestRate: number; interestRateConvention: LiabilityInterestRateConvention;
    regularPayment: { amount: number; frequency: string; monthlyEquivalent?: number };
  }>;
}) {
  const boundary = (date: string) => {
    if (typeof date !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(date)) {
      throw new Error("Term boundaries must be ISO dates on the first day of a month");
    }
  };
  if (treatment.termEndDate !== undefined) {
    boundary(treatment.termEndDate);
    if (treatment.termEndDate.slice(0, 7) <= treatment.scheduleStartDate.slice(0, 7)) {
      throw new Error("Initial term end must follow its start month");
    }
  }
  if (treatment.renewalTerms === undefined) return;
  if (!Array.isArray(treatment.renewalTerms)) throw new Error("renewalTerms must be an array");
  let previousEnd = treatment.termEndDate;
  let previousStart = treatment.scheduleStartDate.slice(0, 7);
  for (const term of treatment.renewalTerms) {
    if (!term || typeof term !== "object") throw new Error("Invalid renewal term");
    boundary(term.effectiveDate);
    if (term.effectiveDate.slice(0, 7) <= previousStart) throw new Error("Renewal dates must be unique and increasing by month");
    if (!previousEnd || term.effectiveDate < previousEnd) throw new Error("Renewal terms overlap or lack an explicit preceding term end");
    if (term.kind !== "contractual" && term.kind !== "assumed") throw new Error("Term kind must be contractual or assumed");
    if (term.kind === "contractual" && !term.endDate) throw new Error("Contractual renewal terms require an endDate");
    if (term.endDate !== undefined) {
      boundary(term.endDate);
      if (term.endDate <= term.effectiveDate) throw new Error("Term end must follow its effective date");
    }
    if (!Number.isFinite(term.annualInterestRate) || term.annualInterestRate < 0 || term.annualInterestRate > 1) throw new Error("Renewal annualInterestRate must be between zero and one");
    if (!liabilityInterestRateConventions.includes(term.interestRateConvention)) throw new Error("Invalid renewal interestRateConvention");
    const frequency = { monthly: 12, semimonthly: 24, biweekly: 26, weekly: 52 }[term.regularPayment?.frequency];
    if (typeof frequency !== "number" || !Number.isFinite(term.regularPayment.amount) || term.regularPayment.amount <= 0) throw new Error("Invalid renewal regular payment");
    if (term.regularPayment.monthlyEquivalent !== undefined &&
        (!Number.isFinite(term.regularPayment.monthlyEquivalent) || Math.abs(term.regularPayment.monthlyEquivalent - term.regularPayment.amount * frequency / 12) > 0.005)) throw new Error("Renewal monthly equivalent is inconsistent");
    previousStart = term.effectiveDate.slice(0, 7);
    previousEnd = term.endDate;
  }
}
