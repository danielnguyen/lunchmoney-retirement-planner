import { calculateCareerFire } from "@/src/domain/projection/career-fire";
import { calculateRiskResilience } from "@/src/domain/projection/risk-resilience";
import { calculateJobEvaluation, calculateEmploymentIncome } from "@/src/domain/projection/employment-income";
import { calculateFireMilestones, calculateRetirementReadiness } from "@/src/domain/projection/fire-milestones";
import { parseComparisonScenarios } from "@/src/config/scenario-comparison";
import { calculateComparison } from "@/src/domain/scenario/comparison";
import { calculateProjection, calculateSpendingCapacity } from "@/src/domain/projection/calculate";
import { validateProjectionInputs } from "@/src/domain/projection/types";

export async function POST(request: Request) {
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || !("inputs" in payload)) {
      throw new Error("Projection request must contain inputs");
    }
    const inputs = validateProjectionInputs((payload as { inputs: unknown }).inputs);
    if ("careerFire" in payload) return Response.json(calculateCareerFire(inputs, payload.careerFire));
    if ("riskResilience" in payload) return Response.json(calculateRiskResilience(inputs, payload.riskResilience));
    if ("retirementReadiness" in payload) return Response.json(calculateRetirementReadiness(inputs));
    if ("jobEvaluation" in payload) return Response.json(calculateJobEvaluation(inputs, payload.jobEvaluation));
    if ("employmentIncome" in payload) return Response.json(calculateEmploymentIncome(inputs, payload.employmentIncome));
    if ("fireMilestones" in payload) return Response.json(calculateFireMilestones(inputs, payload.fireMilestones));
    if ("spendingCapacity" in payload) {
      return Response.json(calculateSpendingCapacity(inputs, payload.spendingCapacity));
    }
    if ("scenarioComparison" in payload) {
      return Response.json(calculateComparison(inputs, parseComparisonScenarios(payload.scenarioComparison)));
    }
    return Response.json(calculateProjection(inputs));
  } catch (error) {
    return Response.json(
      {
        error: "invalid_projection_inputs",
        message: error instanceof Error ? error.message : "Projection failed",
      },
      { status: 400 },
    );
  }
}
