/**
 * The released report as a CSV file (requirement S5). Pure: no DB, no DOM, so `npm test` covers it and the
 * browser builds the file from the stats the page already has. It can only contain what the released
 * aggregate (`culture_scan_aggregate()`, scripts 022 and 023) returned: dimension totals, never items or rows.
 *
 * Three sections, separated by a blank row: the survey and its counts; each dimension's mean and SD; each pair
 * of dimensions' correlation and partial correlation. Numbers to 3 decimals, fields quoted per RFC 4180, CRLF
 * line ends. A text field starting with `=`, `+`, `-` or `@` gets a leading `'`, so a spreadsheet never reads
 * it as a formula; number fields are left alone, so a negative correlation stays a number.
 *
 * With a comparison (S4, task 36) a fourth section follows: per dimension, both waves' means, the difference
 * (later minus earlier), its standard error and the label, in DIMENSIONS order like the other sections. Without
 * one, the file is exactly the three sections above.
 */

import { DIMENSIONS, type Dimension } from "./stats.ts";
import type { WaveComparison } from "./compare.ts";

/** What the CSV needs from the report's stats. `ReportStats` fits it as it is. */
export type ReportCsvStats = {
  n: number;
  droppedCount: number;
  dimensions: Record<Dimension, { itemCount: number; mean: number; sd: number }>;
  /** Null when the aggregate's covariance is null: both pair columns are then left empty. */
  correlation: number[][] | null;
  partial: number[][] | null;
};

export type ReportCsvMeta = { survey: string; wave: number | null; includesSynthetic: boolean };

const EOL = "\r\n";

/** Byte order mark for the downloaded file only, so Excel reads it as UTF-8. Not part of reportCsv's text. */
export const CSV_BOM = "\uFEFF";

/** A text field: formula guard, then RFC 4180 quoting. */
function text(value: string): string {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** The same text-field encoding, for other CSV files (the professional learning record, task 43). */
export const csvField = text;

/** A statistic to 3 decimals; empty when missing. Never "-0.000". */
function num(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const s = value.toFixed(3);
  return s === "-0.000" ? "0.000" : s;
}

/** A count; empty when missing. */
function count(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) ? String(Math.round(value)) : "";
}

const row = (fields: string[]) => fields.join(",") + EOL;

/** The file's text. */
export function reportCsv(stats: ReportCsvStats, meta: ReportCsvMeta, comparison?: WaveComparison | null): string {
  let out = "";

  out += row(["survey", "wave", "respondents", "dropped", "includes_demo_data"]);
  out += row([
    text(meta.survey),
    count(meta.wave),
    count(stats.n),
    count(stats.droppedCount),
    meta.includesSynthetic ? "true" : "false",
  ]);

  out += EOL;
  out += row(["dimension", "items", "mean", "sd"]);
  for (const d of DIMENSIONS) {
    const s = stats.dimensions[d];
    out += row([text(d), count(s.itemCount), num(s.mean), num(s.sd)]);
  }

  out += EOL;
  out += row(["dimension_a", "dimension_b", "correlation", "partial_correlation"]);
  for (let i = 0; i < DIMENSIONS.length; i++) {
    for (let j = i + 1; j < DIMENSIONS.length; j++) {
      out += row([
        text(DIMENSIONS[i]),
        text(DIMENSIONS[j]),
        num(stats.correlation?.[i]?.[j]),
        num(stats.partial?.[i]?.[j]),
      ]);
    }
  }

  if (comparison) {
    out += EOL;
    out += row([
      "dimension",
      "earlier_wave",
      "earlier_mean",
      "later_wave",
      "later_mean",
      "difference",
      "standard_error",
      "change",
    ]);
    for (const d of DIMENSIONS) {
      const c = comparison.changes.find((x) => x.dimension === d);
      if (!c) continue;
      out += row([
        text(d),
        count(comparison.earlier.survey.wave),
        num(c.earlier),
        count(comparison.later.survey.wave),
        num(c.later),
        num(c.difference),
        num(c.se),
        text(c.label),
      ]);
    }
  }

  return out;
}

/** What the download writes: the CSV with a byte order mark in front. */
export function csvFileText(csv: string): string {
  return CSV_BOM + csv;
}

/** `culture-scan-wave-1.csv`, or `culture-scan.csv` for a survey with no wave. */
export function reportCsvFilename(wave: number | null): string {
  return wave === null ? "culture-scan.csv" : `culture-scan-wave-${wave}.csv`;
}
