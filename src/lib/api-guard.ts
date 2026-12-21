import { NextResponse } from "next/server";
import type { ExpenseCategories, FinancialData } from "./finance";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ── Rate limiting ─────────────────────────────────────────────────────────────
// Counters live in memory, so they are per server instance. That stops casual
// abuse; a hard limit across serverless instances needs a shared store (Redis/KV).

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 40; // in Gemini calls
const MAX_TOTAL = 400;

const usage = new Map<string, number>();
let total = 0;
let windowEndsAt = 0;

/** `cost` is the number of Gemini calls the request triggers. */
export function enforceRateLimit(req: Request, cost = 1) {
  const now = Date.now();
  if (now >= windowEndsAt) {
    usage.clear();
    total = 0;
    windowEndsAt = now + WINDOW_MS;
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const used = usage.get(ip) ?? 0;
  if (used + cost > MAX_PER_IP || total + cost > MAX_TOTAL) {
    throw new ApiError(429, "Çok fazla istek gönderildi. Lütfen birkaç dakika sonra tekrar deneyin.");
  }
  usage.set(ip, used + cost);
  total += cost;
}

// ── Input validation ──────────────────────────────────────────────────────────

const MAX_BODY_CHARS = 20_000;
const MAX_MONEY = 1e12;

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_CHARS) {
    throw new ApiError(413, "İstek çok büyük.");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) throw new ApiError(413, "İstek çok büyük.");
  try {
    return asObject(JSON.parse(text), "İstek gövdesi");
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, "Geçersiz JSON.");
  }
}

function asObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiError(400, `${name} geçersiz.`);
  }
  return value as Record<string, unknown>;
}

export function parseNumber(value: unknown, name: string, min = 0, max = MAX_MONEY): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new ApiError(400, `${name} ${min} ile ${max} arasında bir sayı olmalı.`);
  }
  return value;
}

export function parseText(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new ApiError(400, `${name} boş olamaz ve en fazla ${maxLength} karakter olabilir.`);
  }
  return value.trim();
}

export function parseFinancialData(value: unknown): FinancialData {
  const d = asObject(value, "Finansal veri");
  const optional = (key: string, max: number) =>
    d[key] == null ? undefined : parseNumber(d[key], key, 0, max);

  let expenseCategories: ExpenseCategories | undefined;
  if (d.expenseCategories != null) {
    const c = asObject(d.expenseCategories, "Gider kategorileri");
    expenseCategories = {
      housing: parseNumber(c.housing, "housing"),
      food: parseNumber(c.food, "food"),
      transport: parseNumber(c.transport, "transport"),
      entertainment: parseNumber(c.entertainment, "entertainment"),
      other: parseNumber(c.other, "other"),
    };
  }

  return {
    monthlyIncome: parseNumber(d.monthlyIncome, "monthlyIncome"),
    monthlyExpenses: parseNumber(d.monthlyExpenses, "monthlyExpenses"),
    expenseCategories,
    totalSavings: parseNumber(d.totalSavings, "totalSavings"),
    totalDebt: parseNumber(d.totalDebt, "totalDebt"),
    monthlyDebtPayment: parseNumber(d.monthlyDebtPayment, "monthlyDebtPayment"),
    annualDebtInterestRate: optional("annualDebtInterestRate", 1000),
    inflationRate: optional("inflationRate", 1000),
    marketVolatility: optional("marketVolatility", 100),
    riskTolerance: optional("riskTolerance", 100),
  };
}

export function parseAllocations(value: unknown) {
  const a = asObject(value, "Portföy dağılımı");
  return {
    stock: parseNumber(a.stock, "stock", 0, 100),
    gold: parseNumber(a.gold, "gold", 0, 100),
    fx: parseNumber(a.fx, "fx", 0, 100),
    deposit: parseNumber(a.deposit, "deposit", 0, 100),
  };
}

export function errorResponse(error: unknown, label: string) {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`${label} API Error:`, error);
  return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
}
