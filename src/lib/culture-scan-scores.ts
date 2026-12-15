/**
 * What `CultureScanScores` (src/components/CultureScanScores.tsx) draws, worked out from the four means: pure, no
 * React, so `npm test` covers it. Used only by the teacher dashboard's "Your school" card (T2), as a compact 2×2
 * grid of numbers (2026-12-15; the bars were dropped to keep the sidebar short).
 *
 * No composite score (D2): the instrument defines four dimension means and no total, so these are the four means,
 * efficacy first and marked as the lead (S3), each on the 1-6 scale with one decimal, as `/report` shows them.
 */

import { DIMENSION_LABEL, EFFICACY_FIRST, SCALE_MAX, type Dimension } from "./report/stats.ts";
import { fmtScale } from "./report/findings.ts";

/** The component's props; `schoolScanProps` maps `school_culture_scan()` onto exactly this. The wave is in the card's heading. */
export type CultureScanScoresProps = {
  /** The four dimension means, 1-6. */
  means: Record<Dimension, number>;
  /** Respondents. */
  n: number;
  /** True shows the one-line "includes synthetic demo answers" note. */
  demoData?: boolean;
};

export type ScoreRow = {
  dimension: Dimension;
  label: string;
  mean: number;
  /** One decimal, as `/report` shows it. */
  text: string;
  /** Efficacy, the headline. */
  lead: boolean;
};

/** One row per dimension, efficacy first. */
export function scoreRows(means: Record<Dimension, number>): ScoreRow[] {
  return EFFICACY_FIRST.map((d) => ({
    dimension: d,
    label: d === "efficacy" ? "Collective efficacy" : DIMENSION_LABEL[d],
    mean: means[d],
    text: fmtScale(means[d]),
    lead: d === "efficacy",
  }));
}

/** The line under the grid: "Out of 6 · 46 respondents". */
export function scoresMeta(n: number): string {
  return `Out of ${SCALE_MAX} · ${n} ${n === 1 ? "respondent" : "respondents"}`;
}
