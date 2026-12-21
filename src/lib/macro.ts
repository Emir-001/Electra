/**
 * Macro data provider. Exchange rates come from the TCMB bulletin; inflation and
 * the policy rate come from the BIS API. Each value falls back on its own to the
 * dated static value below when its source is unreachable.
 */
import { fetchSdmxCsv } from "./sdmx";

export interface MacroData {
  inflationRate: number;
  inflationPeriod: string;
  policyInterestRate: number;
  policyRateDate: string;
  usdTryExchangeRate: number;
  eurTryExchangeRate: number;
  /** True only when inflation and the policy rate were both fetched live. */
  isLive: boolean;
  description: string;
}

const BIS = "https://stats.bis.org/api/v1/data";
const CPI_URL = `${BIS}/WS_LONG_CPI/M.TR.771/all?lastNObservations=1&format=csv`; // CPI, year-on-year %
const POLICY_RATE_URL = `${BIS}/WS_CBPOL/D.TR/all?lastNObservations=1&format=csv`; // 1-week repo rate

const LIVE_TTL_MS = 30 * 60 * 1000;
const FALLBACK_TTL_MS = 60 * 1000; // retry soon after a failed fetch

let _cache: { data: MacroData; expiresAt: number } | null = null;

const FALLBACK = {
  inflationRate: 29.8,
  inflationPeriod: "2026-10",
  policyInterestRate: 36,
  policyRateDate: "2026-12-04",
  usdTryExchangeRate: 51.25,
  eurTryExchangeRate: 54.9,
};

async function fetchTcmbRates(): Promise<{ usd: number; eur: number } | null> {
  try {
    const res = await fetch("https://www.tcmb.gov.tr/kurlar/today.xml", {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const xml = await res.text();

    const extract = (code: string): number | null => {
      const m = xml.match(
        new RegExp(`CurrencyCode="${code}"[\\s\\S]*?<ForexBuying>([\\d.]+)</ForexBuying>`)
      );
      return m ? parseFloat(m[1]) : null;
    };

    const usd = extract("USD");
    const eur = extract("EUR");
    return usd && eur ? { usd, eur } : null;
  } catch {
    return null;
  }
}

export async function fetchMacroData(): Promise<MacroData> {
  if (_cache && Date.now() < _cache.expiresAt) return _cache.data;

  const [fx, [cpi], [policy]] = await Promise.all([
    fetchTcmbRates(),
    fetchSdmxCsv(CPI_URL),
    fetchSdmxCsv(POLICY_RATE_URL),
  ]);

  const values = {
    inflationRate: cpi ? Math.round(cpi.value * 10) / 10 : FALLBACK.inflationRate,
    inflationPeriod: cpi?.period ?? FALLBACK.inflationPeriod,
    policyInterestRate: policy?.value ?? FALLBACK.policyInterestRate,
    policyRateDate: policy?.period ?? FALLBACK.policyRateDate,
    usdTryExchangeRate: fx?.usd ?? FALLBACK.usdTryExchangeRate,
    eurTryExchangeRate: fx?.eur ?? FALLBACK.eurTryExchangeRate,
  };

  const data: MacroData = {
    ...values,
    isLive: Boolean(cpi && policy),
    description:
      `Yıllık TÜFE %${values.inflationRate} (${values.inflationPeriod}), ` +
      `TCMB politika faizi %${values.policyInterestRate} (${values.policyRateDate}), ` +
      `1 USD = ${values.usdTryExchangeRate.toFixed(2)} TL.`,
  };

  const allLive = Boolean(cpi && policy && fx);
  _cache = { data, expiresAt: Date.now() + (allLive ? LIVE_TTL_MS : FALLBACK_TTL_MS) };
  return data;
}
