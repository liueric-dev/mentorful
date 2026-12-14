/**
 * What `CultureScanScores` (src/components/CultureScanScores.tsx) draws, worked out from the four means: pure, no
 * React, so `npm test` covers it. Used on `/admin` (task 32, D2) and on the teacher's dashboard (task 33, T2).
 *
 * No composite score (D2): the instrument defines four dimension means and no total, so these are the four means,
 * efficacy first and marked as the lead (S3), each on the 1-6 scale with one decimal, as `/report` shows them.
 */

import { DIMENSION_LABEL, EFFICACY_FIRST, SCALE_MAX, SCALE_MIN, type Dimension } from "./report/stats.ts";
import { fmtScale } from "./report/findings.ts";

/** The component's props. Session 4 (task 33) maps `school_culture_scan()` onto exactly this. */
export type CultureScanScoresProps = {
  /** The four dimension means, 1-6. */
  means: Record<Dimension, number>;
  /** Respondents. */
  n: number;
  /** The survey's wave; null leaves it out. */
  wave: number | null;
  /** True shows the amber "includes demo data" note. */
  demoData?: boolean;
};

export type ScoreRow = {
  dimension: Dimension;
  label: string;
  mean: number;
  /** One decimal, as `/report` shows it. */
  text: string;
  /** The bar's length: the mean's place on the 1-6 scale, 0 to 100. */
  barPercent: number;
  /** Efficacy, the headline. */
  lead: boolean;
};

/** The mean's place on the scale as a percent, clamped to 0-100 (a bar starts at the scale's minimum). */
export function barPercent(mean: number): number {
  if (!Number.isFinite(mean)) return 0;
  const pct = ((mean - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100;
  return Math.min(100, Math.max(0, pct));
}

/** One row per dimension, efficacy first. */
export function scoreRows(means: Record<Dimension, number>): ScoreRow[] {
  return EFFICACY_FIRST.map((d) => ({
    dimension: d,
    label: d === "efficacy" ? "Collective efficacy" : DIMENSION_LABEL[d],
    mean: means[d],
    text: fmtScale(means[d]),
    barPercent: barPercent(means[d]),
    lead: d === "efficacy",
  }));
}

/** "50 respondents · wave 1", or without the wave when it has none. */
export function scoresMeta(n: number, wave: number | null): string {
  const people = `${n} ${n === 1 ? "respondent" : "respondents"}`;
  return wave === null ? people : `${people} · wave ${wave}`;
}
