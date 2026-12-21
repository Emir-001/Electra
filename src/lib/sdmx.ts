/** Minimal reader for SDMX CSV responses (BIS and OECD public APIs, no key needed). */

export interface Observation {
  period: string; // e.g. "2026-10", "2026-Q3" or "2026-12-04"
  value: number;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  return cells;
}

/** Returns observations sorted newest first. */
export function parseSdmxCsv(csv: string): Observation[] {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const header = splitCsvLine(head);
  const periodIdx = header.indexOf("TIME_PERIOD");
  const valueIdx = header.indexOf("OBS_VALUE");
  if (periodIdx < 0 || valueIdx < 0) return [];

  return rows
    .map(splitCsvLine)
    .filter((c) => c[periodIdx] && c[valueIdx]?.trim())
    .map((c) => ({ period: c[periodIdx], value: Number(c[valueIdx]) }))
    .filter((o) => Number.isFinite(o.value))
    .sort((a, b) => b.period.localeCompare(a.period));
}

export async function fetchSdmxCsv(url: string, timeoutMs = 8000): Promise<Observation[]> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    return res.ok ? parseSdmxCsv(await res.text()) : [];
  } catch {
    return [];
  }
}
