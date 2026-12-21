import { NextResponse } from "next/server";
import { portfolioSimulationAgent } from "@/lib/agents";
import { enforceRateLimit, errorResponse, parseAllocations, parseNumber, readJson } from "@/lib/api-guard";

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const totalAmount = parseNumber(body.totalAmount, "Toplam tutar");
    const allocations = parseAllocations(body.allocations);
    enforceRateLimit(req);

    return NextResponse.json(await portfolioSimulationAgent(totalAmount, allocations));
  } catch (error) {
    return errorResponse(error, "Portfolio");
  }
}
