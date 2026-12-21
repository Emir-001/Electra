/**
 * Automatic RAG (Retrieval-Augmented Generation) data fetcher.
 * Pulls real-time economic data from public official sources:
 *   - TCMB (Türkiye Cumhuriyet Merkez Bankası) — live exchange rates XML
 *   - World Bank Open Data — Turkey CPI & GDP indicators
 *   - BIS — latest annual CPI inflation and the CBRT policy rate
 *   - OECD — quarterly GDP growth
 *
 * Results are cached in-memory for 1 hour to avoid hammering APIs.
 */

import { fetchMacroData } from "./macro";
import { fetchSdmxCsv } from "./sdmx";

export interface RagData {
  content: string;        // Full context string injected into AI agents
  sources: string[];      // Human-readable source labels shown in UI
  fetchedAt: string;      // ISO timestamp
}

// ── In-memory cache ────────────────────────────────────────────────────────────
let _cache: { data: RagData; expiresAt: number } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Extract a single XML tag value (first match) */
function xmlVal(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<${tag}>([^<]+)</${tag}>`));
  return m ? m[1].trim() : null;
}

/** Safe fetch with timeout */
async function safeFetch(url: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    clearTimeout(id);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

// ── Source 1: TCMB Live Exchange Rates (XML) ──────────────────────────────────
async function fetchTcmbRates(): Promise<{ section: string; label: string } | null> {
  // Official TCMB today's bulletin XML — publicly available, no auth
  const xml = await safeFetch("https://www.tcmb.gov.tr/kurlar/today.xml");
  if (!xml) return null;

  try {
    const dateMatch = xml.match(/Date="([^"]+)"/);
    const dateStr = dateMatch?.[1] ?? new Date().toLocaleDateString("tr-TR");

    // Extract rates using regex — the XML structure is stable
    const extract = (code: string, field: string) => {
      const block = xml.match(
        new RegExp(`CurrencyCode="${code}"[\\s\\S]*?<${field}>([\\d.]+)<\/${field}>`)
      );
      return block?.[1] ?? "—";
    };

    const usdBuy  = extract("USD", "ForexBuying");
    const usdSell = extract("USD", "ForexSelling");
    const eurBuy  = extract("EUR", "ForexBuying");
    const eurSell = extract("EUR", "ForexSelling");
    const gbpBuy  = extract("GBP", "ForexBuying");
    const jpyBuy  = extract("JPY", "ForexBuying");

    return {
      label: "TCMB Döviz Kurları",
      section: `=== TCMB Resmi Döviz Kurları (${dateStr}) ===
USD/TRY → Alış: ${usdBuy} TL | Satış: ${usdSell} TL
EUR/TRY → Alış: ${eurBuy} TL | Satış: ${eurSell} TL
GBP/TRY → Alış: ${gbpBuy} TL
JPY/TRY (100) → Alış: ${jpyBuy} TL
Kaynak: TCMB Döviz Bülteni (tcmb.gov.tr)`,
    };
  } catch {
    return null;
  }
}

// ── Source 2: World Bank — Turkey Inflation & Growth ─────────────────────────
async function fetchWorldBankIndicators(): Promise<{ section: string; label: string } | null> {
  // CPI Inflation (FP.CPI.TOTL.ZG) — last 3 years
  const cpiRaw = await safeFetch(
    "https://api.worldbank.org/v2/country/TR/indicator/FP.CPI.TOTL.ZG?format=json&mrv=3"
  );
  // GDP Growth (NY.GDP.MKTP.KD.ZG) — last 2 years
  const gdpRaw = await safeFetch(
    "https://api.worldbank.org/v2/country/TR/indicator/NY.GDP.MKTP.KD.ZG?format=json&mrv=2"
  );

  if (!cpiRaw) return null;

  try {
    const cpiData: { date: string; value: number | null }[] =
      JSON.parse(cpiRaw)[1]?.filter((d: any) => d.value !== null) ?? [];

    const gdpData: { date: string; value: number | null }[] = gdpRaw
      ? JSON.parse(gdpRaw)[1]?.filter((d: any) => d.value !== null) ?? []
      : [];

    const cpiRows = cpiData
      .slice(0, 3)
      .map((d) => `  ${d.date}: %${d.value?.toFixed(1)}`)
      .join("\n");

    const gdpRows = gdpData
      .slice(0, 2)
      .map((d) => `  ${d.date}: %${d.value?.toFixed(1)}`)
      .join("\n");

    return {
      label: "Dünya Bankası Göstergeleri",
      section: `=== Türkiye Ekonomik Göstergeleri (World Bank) ===
Yıl ortalaması TÜFE Enflasyonu (son 3 yıl, güncel oran değildir):
${cpiRows}
GSYİH Büyümesi (son 2 yıl):
${gdpRows}
Kaynak: World Bank Open Data (worldbank.org)`,
    };
  } catch {
    return null;
  }
}

// ── Source 3: BIS — latest inflation and policy rate ──────────────────────────
async function fetchBisIndicators(): Promise<{ section: string; label: string } | null> {
  const macro = await fetchMacroData();
  if (!macro.isLive) return null;

  return {
    label: "BIS Enflasyon ve Politika Faizi",
    section: `=== Güncel Enflasyon ve Para Politikası (BIS) ===
Yıllık TÜFE (${macro.inflationPeriod}): %${macro.inflationRate}
TCMB politika faizi, 1 hafta repo (${macro.policyRateDate}): %${macro.policyInterestRate}
Kaynak: Bank for International Settlements (stats.bis.org)`,
  };
}

// ── Source 4: OECD — quarterly GDP growth ─────────────────────────────────────
async function fetchOecdGrowth(): Promise<{ section: string; label: string } | null> {
  const growth = await fetchSdmxCsv(
    "https://sdmx.oecd.org/public/rest/data/OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD/Q..TUR.S1..B1GQ......GY.?lastNObservations=4&format=csvfile"
  );
  if (growth.length === 0) return null;

  return {
    label: "OECD Türkiye Verileri",
    section: `=== Türkiye Çeyreklik GSYİH Büyümesi (OECD, yıllık % değişim) ===
${growth.map((o) => `  ${o.period}: %${o.value.toFixed(1)}`).join("\n")}
Kaynak: OECD (sdmx.oecd.org)`,
  };
}

// ── Main Orchestrator ──────────────────────────────────────────────────────────

export async function fetchRagContext(): Promise<RagData> {
  // Return cached data if still fresh
  if (_cache && Date.now() < _cache.expiresAt) {
    return _cache.data;
  }

  console.log("[RAG] Fetching fresh economic data from official sources...");

  // Run all fetchers in parallel — each has its own timeout
  const results = await Promise.allSettled([
    fetchTcmbRates(),
    fetchWorldBankIndicators(),
    fetchBisIndicators(),
    fetchOecdGrowth(),
  ]);

  const sections: string[] = [];
  const sources: string[] = [];

  for (const result of results) {
    if (result.status === "fulfilled" && result.value) {
      sections.push(result.value.section);
      sources.push(result.value.label);
    }
  }

  if (sections.length === 0) {
    // Fallback — should rarely happen
    sections.push("Anlık veri çekilemedi. Genel Türkiye makroekonomik bağlamı kullanılıyor.");
    sources.push("Varsayılan Bağlam");
  }

  const data: RagData = {
    content: sections.join("\n\n"),
    sources,
    fetchedAt: new Date().toISOString(),
  };

  _cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
  console.log(`[RAG] Loaded ${sources.length} sources: ${sources.join(", ")}`);
  return data;
}

/** Force-refresh the cache (call from a cron or admin endpoint) */
export function invalidateRagCache() {
  _cache = null;
}
