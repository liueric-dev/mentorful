/**
 * Baseline against follow-up (requirement S4, task 36): pure, no DB, so `npm test` covers it.
 *
 * Each wave is answered by different, anonymous people, so this is not a paired comparison. For each dimension
 * it gives the two means, the difference (later minus earlier) and the difference's standard error for two
 * independent samples, sqrt(sd₁²/n₁ + sd₂²/n₂), from the sample SDs `culture_scan_aggregate()` returns and n
 * after its listwise drop. The label is "within noise" when the difference is smaller than twice its standard
 * error, otherwise "up" or "down". A difference of exactly twice the standard error is not smaller, so it is
 * labelled up or down. No p-values, no effect sizes (decided 2026-12-14).
 *
 * Both waves score the same active questions (`005` allows one active instrument version), so nothing here
 * checks comparability; the slide names the instrument hash instead.
 */

import { EFFICACY_FIRST, type Dimension } from "./stats.ts";
import type { ReportSurvey } from "./load.ts";

/** What the comparison needs from one wave's stats. `ReportStats` fits it as it is. */
export type WaveStats = { n: number; dimensions: Record<Dimension, { mean: number; sd: number }> };

export type WaveSide = { survey: ReportSurvey; stats: WaveStats };

export type ChangeLabel = "up" | "down" | "within noise";

export type DimensionChange = {
  dimension: Dimension;
  earlier: number;
  later: number;
  /** later − earlier */
  difference: number;
  /** sqrt(sd₁²/n₁ + sd₂²/n₂) */
  se: number;
  label: ChangeLabel;
};

export type WaveComparison = {
  earlier: { survey: ReportSurvey; n: number };
  later: { survey: ReportSurvey; n: number };
  /** Efficacy first (S3), then structural, relational, cognitive. */
  changes: DimensionChange[];
};

/** "up", "down" or "within noise": within noise when |difference| < 2·se, and always for a difference of 0. */
export function changeLabel(difference: number, se: number): ChangeLabel {
  if (difference === 0 || Math.abs(difference) < 2 * se) return "within noise";
  return difference > 0 ? "up" : "down";
}

/** The standard error of the difference between two independent means. */
export function differenceSe(sd1: number, n1: number, sd2: number, n2: number): number {
  return Math.sqrt((sd1 * sd1) / n1 + (sd2 * sd2) / n2);
}

export function compareWaves(earlier: WaveSide, later: WaveSide): WaveComparison {
  const changes = EFFICACY_FIRST.map((d): DimensionChange => {
    const a = earlier.stats.dimensions[d];
    const b = later.stats.dimensions[d];
    const difference = b.mean - a.mean;
    const se = differenceSe(a.sd, earlier.stats.n, b.sd, later.stats.n);
    return { dimension: d, earlier: a.mean, later: b.mean, difference, se, label: changeLabel(difference, se) };
  });
  return {
    earlier: { survey: earlier.survey, n: earlier.stats.n },
    later: { survey: later.survey, n: later.stats.n },
    changes,
  };
}

/** Two decimals with a true minus sign, and a plus sign for a rise: "+0.51", "−0.04", "0.00". */
export function fmtDifference(x: number): string {
  const s = Math.abs(x).toFixed(2);
  if (s === "0.00") return s;
  return x > 0 ? `+${s}` : `−${s}`;
}
