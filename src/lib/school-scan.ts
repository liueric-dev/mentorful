/**
 * The teacher's Culture Scan scores (requirement T2, task 33): what `school_culture_scan()` (script 039) returns,
 * checked and mapped onto `CultureScanScores`'s props. Pure, so `npm test` covers it.
 *
 * The function returns the four dimension means of the school's latest released survey (closed and at the floor),
 * with n and the wave, or jsonb null when none is released. Anything else (an error, a missing or unknown
 * dimension, a mean that isn't a number) shows nothing rather than a wrong number.
 */

import { DIMENSIONS, type Dimension } from "./report/stats.ts";
import type { CultureScanScoresProps } from "./culture-scan-scores.ts";

export type SchoolScan = {
  surveyId: string;
  wave: number | null;
  n: number;
  syntheticN: number;
  means: Record<Dimension, number>;
};

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** The function's answer as a SchoolScan, or null for null and for anything malformed. */
export function parseSchoolScan(data: unknown): SchoolScan | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (typeof d.survey_id !== "string" || !d.survey_id) return null;
  if (!(d.wave === null || isCount(d.wave))) return null;
  if (!isCount(d.n) || !isCount(d.synthetic_n)) return null;
  if (!Array.isArray(d.dimensions)) return null;

  const means: Partial<Record<Dimension, number>> = {};
  for (const entry of d.dimensions) {
    if (!entry || typeof entry !== "object") return null;
    const { dimension, mean } = entry as { dimension?: unknown; mean?: unknown };
    if (!(DIMENSIONS as readonly unknown[]).includes(dimension)) return null;
    if (typeof mean !== "number" || !Number.isFinite(mean)) return null;
    means[dimension as Dimension] = mean;
  }
  if (DIMENSIONS.some((dim) => means[dim] === undefined)) return null;

  return {
    surveyId: d.survey_id,
    wave: d.wave as number | null,
    n: d.n,
    syntheticN: d.synthetic_n,
    means: means as Record<Dimension, number>,
  };
}

/** The component's props: the demo-data note whenever any respondent is synthetic. */
export function schoolScanProps(scan: SchoolScan): CultureScanScoresProps {
  return { means: scan.means, n: scan.n, wave: scan.wave, demoData: scan.syntheticN > 0 };
}

/** The card's heading, with the wave when the survey has one. */
export function schoolScanTitle(scan: SchoolScan): string {
  return scan.wave === null ? "Your school's Culture Scan" : `Your school's Culture Scan, wave ${scan.wave}`;
}
