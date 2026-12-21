import { NextResponse } from "next/server";
import { scenarioSimulationAgent } from "@/lib/agents";
import { enforceRateLimit, errorResponse, parseFinancialData, parseText, readJson } from "@/lib/api-guard";

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const baseData = parseFinancialData(body.baseData);
    const scenarioType = parseText(body.scenarioType, "Senaryo türü", 100);
    const details = parseText(body.details, "Senaryo açıklaması", 1000);
    enforceRateLimit(req);

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({
        type: scenarioType,
        impact: "API anahtarı bulunamadı. Bu bir test yanıtıdır. Araç kredisi aylık bütçenizi zorlayabilir.",
        projection: [],
        risks: ["Nakit akışı sıkışıklığı"],
        mitigation: ["Daha ucuz bir araç bakmak"],
      });
    }

    const analysis = await scenarioSimulationAgent(baseData, scenarioType, details);
    return NextResponse.json(analysis);
  } catch (error) {
    return errorResponse(error, "Scenario");
  }
}
