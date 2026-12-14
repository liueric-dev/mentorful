/**
 * Culture Scan report math — pure functions, no DB and no rendering.
 *
 * Two entry points share one computation: computeReportStats works from raw
 * answer rows (scripts and tests), reportStatsFromAggregate from the totals
 * the database returns (`culture_scan_aggregate`, script 022), which is what
 * /report uses. Both reduce to the same per-dimension summary and then run the
 * same code, and stats.test.ts holds them to 1e-9 of each other.
 *
 * The partial-correlation route (invert the correlation matrix, convert the
 * precision matrix) was validated against an independent OLS-residual method;
 * they agree to ~2e-16. A wrong inversion produces plausible-looking numbers
 * rather than an obvious failure, so re-run that check if you touch `invert`.
 */

export const DIMENSIONS = ["structural", "relational", "cognitive", "efficacy"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/**
 * The order the school reads the four means in (S3): efficacy, the headline, first, then the rest in instrument
 * order. Display only: the database, the math and the CSV keep DIMENSIONS order.
 */
export const EFFICACY_FIRST: readonly Dimension[] = ["efficacy", "structural", "relational", "cognitive"];

/** Display label for a dimension. Keep separate from the DB value. */
export const DIMENSION_LABEL: Record<Dimension, string> = {
  structural: "Structural",
  relational: "Relational",
  cognitive: "Cognitive",
  efficacy: "Efficacy",
};

export const SCALE_MIN = 1;
export const SCALE_MAX = 6;

/** 95% normal approximation. n = 50 here, so this is close enough to a t-interval. */
const Z_95 = 1.96;

export type ReportItem = {
  id: string;
  position: number;
  dimension: Dimension;
  reverse: boolean;
};

export type ResponseRow = {
  respondent: string;
  item_id: string;
  scored_value: number;
};

export type DimensionStat = {
  dimension: Dimension;
  itemCount: number;
  mean: number;
  sd: number;
  /** 1.96 * sd / sqrt(n) — half-width of the 95% CI on the mean. */
  ciHalfWidth: number;
  ciLow: number;
  ciHigh: number;
  /** Sum of |partial correlation| to the other three dimensions. */
  strength: number;
};

export type ReportStats = {
  n: number;
  droppedCount: number;
  itemTotal: number;
  dimensions: Record<Dimension, DimensionStat>;
  /** Pearson correlation between dimension scores across respondents. */
  correlation: number[][];
  /** Partial correlations — the network edges. */
  partial: number[][];
};

// ---------------------------------------------------------------- primitives

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function sd(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

export function pearson(xs: number[], ys: number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return num / Math.sqrt(dx * dy);
}

/**
 * Per-respondent dimension scores: mean of scored_value over that dimension's
 * items. Returns one column per dimension, respondent-aligned.
 *
 * Dimensions have uneven item counts (6/9/6/5), so this must stay a mean.
 */
export function dimensionScores(
  rows: ResponseRow[],
  items: ReportItem[]
): { scores: Record<Dimension, number[]>; respondents: string[]; dropped: string[] } {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const perRespondent = new Map<string, Record<Dimension, number[]>>();

  for (const row of rows) {
    const item = itemById.get(row.item_id);
    if (!item) continue;
    let bucket = perRespondent.get(row.respondent);
    if (!bucket) {
      bucket = { structural: [], relational: [], cognitive: [], efficacy: [] };
      perRespondent.set(row.respondent, bucket);
    }
    bucket[item.dimension].push(row.scored_value);
  }

  const scores: Record<Dimension, number[]> = {
    structural: [],
    relational: [],
    cognitive: [],
    efficacy: [],
  };
  const respondents: string[] = [];
  const dropped: string[] = [];

  for (const [respondent, bucket] of perRespondent) {
    // Partial responses would bias the covariance; listwise-drop them.
    if (DIMENSIONS.some((d) => bucket[d].length === 0)) {
      dropped.push(respondent);
      continue;
    }
    respondents.push(respondent);
    for (const d of DIMENSIONS) scores[d].push(mean(bucket[d]));
  }

  return { scores, respondents, dropped };
}

export function correlationMatrix(scores: Record<Dimension, number[]>): number[][] {
  return DIMENSIONS.map((a) => DIMENSIONS.map((b) => pearson(scores[a], scores[b])));
}

/** Gauss-Jordan inverse with partial pivoting. */
export function invert(m: number[][]): number[][] {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) {
      throw new Error(
        `Correlation matrix is singular at column ${col} — cannot compute partial correlations.`
      );
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];

    const d = a[col][col];
    for (let j = 0; j < 2 * n; j++) a[col][j] /= d;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= factor * a[col][j];
    }
  }

  return a.map((row) => row.slice(n));
}

/** partial(i,j) = -P(i,j) / sqrt(P(i,i) * P(j,j)), where P is the precision matrix. */
export function partialCorrelationMatrix(corr: number[][]): number[][] {
  const p = invert(corr);
  const n = corr.length;
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : -p[i][j] / Math.sqrt(p[i][i] * p[j][j])))
  );
}

// ---------------------------------------------------------------- aggregate

export function dimensionIndex(d: Dimension): number {
  return DIMENSIONS.indexOf(d);
}

/** What `stats.ts` needs from the respondents, however it was summarised. */
type Summary = {
  n: number;
  droppedCount: number;
  itemCounts: Record<Dimension, number>;
  means: Record<Dimension, number>;
  sds: Record<Dimension, number>;
  correlation: number[][];
};

/**
 * The shared tail of both entry points: partial correlations, confidence intervals and strengths from the
 * per-dimension summary. Keeping one copy is what keeps the two paths from drifting apart.
 */
function assembleStats(s: Summary): ReportStats {
  const { n } = s;
  if (n < 3) {
    throw new Error(`Need at least 3 complete respondents to compute stats, got ${n}.`);
  }

  const partial = partialCorrelationMatrix(s.correlation);

  const dimensions = {} as Record<Dimension, DimensionStat>;
  DIMENSIONS.forEach((d, i) => {
    const m = s.means[d];
    const sdv = s.sds[d];
    const half = (Z_95 * sdv) / Math.sqrt(n);
    const strength = DIMENSIONS.reduce(
      (acc, _, j) => (i === j ? acc : acc + Math.abs(partial[i][j])),
      0
    );
    dimensions[d] = {
      dimension: d,
      itemCount: s.itemCounts[d],
      mean: m,
      sd: sdv,
      ciHalfWidth: half,
      ciLow: m - half,
      ciHigh: m + half,
      strength,
    };
  });

  return {
    n,
    droppedCount: s.droppedCount,
    itemTotal: DIMENSIONS.reduce((acc, d) => acc + s.itemCounts[d], 0),
    dimensions,
    correlation: s.correlation,
    partial,
  };
}

function byDimension<T>(f: (d: Dimension) => T): Record<Dimension, T> {
  return Object.fromEntries(DIMENSIONS.map((d) => [d, f(d)])) as Record<Dimension, T>;
}

/**
 * From raw answer rows (`npm run synthetic` and the tests). The report itself reads the database's
 * aggregate instead; see reportStatsFromAggregate.
 */
export function computeReportStats(rows: ResponseRow[], items: ReportItem[]): ReportStats {
  const { scores, respondents, dropped } = dimensionScores(rows, items);
  return assembleStats({
    n: respondents.length,
    droppedCount: dropped.length,
    itemCounts: byDimension((d) => items.filter((it) => it.dimension === d).length),
    means: byDimension((d) => mean(scores[d])),
    sds: byDimension((d) => sd(scores[d])),
    correlation: correlationMatrix(scores),
  });
}

/** The aggregate's release state (script 023). Only `released` carries dimension results. */
export type AggregateStatus = "open" | "below-floor" | "released";

/**
 * What `public.culture_scan_aggregate(survey)` returns (scripts 022, 023): totals only, never rows.
 *
 * `status` is `open` while the survey is not closed and `below-floor` when it closed with fewer than `floor`
 * complete respondents (floor = max(30, ceil(0.6 x headcount)), headcount = every profile in the school). Both
 * carry the counts only: no `dimensions`, no `covariance`. `released` carries everything. `dimensions` and both
 * axes of `covariance` are in DIMENSIONS order; SD and covariance are sample statistics (n - 1), as `sd` is.
 * `covariance` is null on a released result under 25 respondents (P2; unreachable while the floor is >= 30).
 */
export type CultureScanAggregate = {
  status: AggregateStatus;
  n: number;
  dropped: number;
  synthetic_n: number;
  headcount: number;
  floor: number;
  dimensions?: Array<{ dimension: string; items: number; mean: number | null; sd: number | null }>;
  covariance?: Array<Array<number | null>> | null;
};

/** Pearson correlations from a covariance matrix: cov(i,j) / sqrt(var(i) * var(j)), diagonal exactly 1. */
export function correlationFromCovariance(cov: number[][]): number[][] {
  return cov.map((row, i) =>
    row.map((c, j) => (i === j ? 1 : c / Math.sqrt(cov[i][i] * cov[j][j])))
  );
}

/**
 * From the database's aggregate (the report). Same math as computeReportStats from here on. Only a `released`
 * aggregate has results; anything else is refused, so an open or below-floor survey never reaches the math.
 */
export function reportStatsFromAggregate(agg: CultureScanAggregate): ReportStats {
  if (agg.status !== "released") {
    throw new Error(`Only a released aggregate has results; this one is ${agg.status ?? "missing a status"}.`);
  }
  if (!agg.dimensions) throw new Error("The aggregate has no dimensions.");
  const dims = agg.dimensions;
  const got = dims.map((d) => d.dimension);
  if (got.length !== DIMENSIONS.length || got.some((d, i) => d !== DIMENSIONS[i])) {
    throw new Error(`Unexpected dimensions in the aggregate: ${got.join(", ")}`);
  }
  if (agg.n < 3) {
    throw new Error(`Need at least 3 complete respondents to compute stats, got ${agg.n}.`);
  }
  const num = (x: number | null, what: string): number => {
    if (typeof x !== "number" || !Number.isFinite(x)) {
      throw new Error(`The aggregate's ${what} is not a number.`);
    }
    return x;
  };
  const cov = DIMENSIONS.map((_, i) =>
    DIMENSIONS.map((_, j) => num(agg.covariance?.[i]?.[j] ?? null, `covariance[${i}][${j}]`))
  );
  const entry = (d: Dimension) => dims[dimensionIndex(d)];

  return assembleStats({
    n: agg.n,
    droppedCount: agg.dropped,
    itemCounts: byDimension((d) => entry(d).items),
    means: byDimension((d) => num(entry(d).mean, `${d} mean`)),
    sds: byDimension((d) => num(entry(d).sd, `${d} sd`)),
    correlation: correlationFromCovariance(cov),
  });
}
