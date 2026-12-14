/**
 * `/admin`'s Culture Scan card (task 32, D2): what it says for each state of the report's loader. Pure, so
 * `npm test` covers every state.
 *
 * The card shows the survey `/report` shows (`chooseReportSurvey`, through `loadReportStats`), so the lead never
 * reads two different answers on the two pages. Released: the four means (CultureScanScores). Otherwise one line,
 * worded as `/report` words it. The card links to `/report` in every state; that is where the full reason is.
 */

import { surveyLabel, type ReportLoad } from "./load.ts";
import { DIMENSIONS, type Dimension } from "./stats.ts";
import type { CultureScanScoresProps } from "../culture-scan-scores.ts";

export type ScanCard =
  | { kind: "scores"; label: string; scores: CultureScanScoresProps }
  | { kind: "message"; label: string | null; text: string };

const responses = (n: number) => `${n} ${n === 1 ? "response" : "responses"}`;

export function scanCardFromLoad(load: ReportLoad): ScanCard {
  switch (load.status) {
    case "ok":
      return {
        kind: "scores",
        label: surveyLabel(load.survey),
        scores: {
          means: Object.fromEntries(
            DIMENSIONS.map((d) => [d, load.stats.dimensions[d].mean])
          ) as Record<Dimension, number>,
          n: load.stats.n,
          wave: load.survey.wave,
          demoData: load.includesSynthetic,
        },
      };
    case "open":
      return { kind: "message", label: surveyLabel(load.survey), text: `Open, ${responses(load.n)} so far` };
    case "below-floor":
      return {
        kind: "message",
        label: surveyLabel(load.survey),
        text: `Closed below the floor: ${load.n} of ${load.floor} needed`,
      };
    case "no-survey":
      return { kind: "message", label: null, text: "No Culture Scan yet" };
    case "misconfigured":
      // The database's own message is on /report; the dashboard keeps to one neutral line.
      return { kind: "message", label: null, text: "Culture Scan results aren’t available right now." };
  }
}
