import { NextResponse } from "next/server";
import { goalPlanningAgent } from "@/lib/agents";
import { enforceRateLimit, errorResponse, parseFinancialData, parseNumber, parseText, readJson } from "@/lib/api-guard";

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const baseData = parseFinancialData(body.baseData);
    const goalName = parseText(body.goalName, "Hedef adı", 200);
    const goalAmount = parseNumber(body.goalAmount, "Hedef tutarı", 1);
    const targetMonths = parseNumber(body.targetMonths, "Hedef süresi", 1, 600);
    enforceRateLimit(req);

    return NextResponse.json(await goalPlanningAgent(baseData, goalName, goalAmount, targetMonths));
  } catch (error) {
    return errorResponse(error, "Goal");
  }
}
