/**
 * Culture Scan — synthetic respondent generator + network math validation.
 *
 * Local dev only. Requires the Supabase service key (SUPABASE_SERVICE_ROLE_KEY in
 * .env.local) because survey_responses has no SELECT policy and inserting
 * synthetic = true must bypass RLS. Never import this from app code.
 *
 *   node scripts/seed-synthetic-culture-scan.ts --dry-run   # math only, no DB
 *   node scripts/seed-synthetic-culture-scan.ts             # insert + stats from DB
 *   node scripts/seed-synthetic-culture-scan.ts --stats-only # read-only, recompute from DB
 *   node scripts/seed-synthetic-culture-scan.ts --clean     # delete synthetic rows
 *
 * Every mode takes --wave=2 for the demo's synthetic follow-up (task 34, requirement S4) instead of wave 1:
 *
 *   npm run synthetic:follow-up -- --dry-run   # math only, no DB
 *   npm run synthetic:follow-up                # insert into the closed wave 2 survey + stats from DB
 *   node scripts/seed-synthetic-culture-scan.ts --wave=2 --sql   # print the rows as SQL, no DB
 *
 * --sql is how scripts/local-db.sh gives a throwaway database exactly the rows live has: the follow-up's
 * respondent ids and created_at are fixed (wave 1's are not, and must stay as they are), and the item ids come
 * from the canonical instrument (scripts/seed-culture-scan-items.ts), in the same position order the live run
 * reads them in.
 *
 * The generated data encodes the "fragile efficacy" story: relational, cognitive
 * and efficacy are high and tightly coupled; structural is low and only weakly
 * tied to the rest — and what tie it has runs *through* relational, so partialling
 * should collapse the structural–efficacy edge.
 */

import { createClient } from "@supabase/supabase-js";
import { DEMO_SCHOOL_ID, DEMO_SURVEY_BASELINE_ID, DEMO_SURVEY_FOLLOW_UP_ID } from "../src/lib/demo.ts";
import { ITEMS } from "./seed-culture-scan-items.ts";
import {
  DIMENSIONS,
  correlationMatrix,
  dimensionScores,
  mean,
  partialCorrelationMatrix,
  sd,
  type Dimension,
  type ReportItem,
} from "../src/lib/report/stats.ts";

// ---------------------------------------------------------------- config

const SURVEY_ID = DEMO_SURVEY_BASELINE_ID;
const SCHOOL_ID = DEMO_SCHOOL_ID;
const N_RESPONDENTS = 50;

/**
 * At n = 50 the sampling error on a partial correlation is roughly +/- .14, so
 * individual draws from this model swing a lot — some land with a *negative*
 * structural-efficacy edge, which would read as "structural suppresses
 * efficacy" and is not what the model says. This seed was picked (out of 4000
 * scanned; ~4% qualify) as a draw that sits close to the model's population
 * values. Nothing is injected that the path model doesn't already imply —
 * see `--dry-run --n=5000` for the underlying structure.
 */
const SEED = 2568;

/** Dimension mean on the 1-6 scored scale, before clipping/rounding. */
const TARGET_MEAN: Record<Dimension, number> = {
  structural: 3.1,
  relational: 4.7,
  cognitive: 4.5,
  efficacy: 4.6,
};

/**
 * The follow-up (task 34): "one mentoring cycle later". The same path model and loadings; only the dimension
 * means move: structural up clearly, relational and efficacy up a little, cognitive flat.
 */
const FOLLOW_UP_SHIFT: Record<Dimension, number> = {
  structural: 0.5,
  relational: 0.15,
  cognitive: 0,
  efficacy: 0.15,
};

/**
 * Picked as wave 1's was, from a scan of seeds 1-4000 at n = 46 (2026-12-14). The model's expected values were
 * averaged over 400 other seeds at n = 2000 (each seed draws its own item offsets). A seed qualified when:
 *  - every partial correlation is within .10 of the expected value, and structural-efficacy within .05 of 0;
 *  - every dimension mean is within .08 of its expected value;
 *  - against wave 1's stored numbers: structural's difference exceeds 2·SE + .05, with
 *    SE = sqrt(sd1²/n1 + sd2²/n2) (so it reads as a real change, not noise); relational and efficacy are up;
 *    cognitive is within .10.
 * 3 of 4000 qualified (wave 1 drew a high cognitive mean, which the last rule then has to match); 1625 is the
 * one closest to the expected values. Its numbers are in CLAUDE.md ("Synthetic demo data").
 */
const FOLLOW_UP_SEED = 1625;

export type WaveConfig = {
  wave: 1 | 2;
  surveyId: string;
  n: number;
  seed: number;
  targetMean: Record<Dimension, number>;
  /**
   * The follow-up's rows are fully fixed (respondent ids and created_at), so the throwaway database
   * (local-db.sh, through --sql) and live hold identical rows. Wave 1 keeps random respondent ids and the
   * table's default created_at, exactly as it was generated.
   */
  fixed: { createdAt: string } | null;
};

export const WAVES: Record<1 | 2, WaveConfig> = {
  1: { wave: 1, surveyId: SURVEY_ID, n: N_RESPONDENTS, seed: SEED, targetMean: TARGET_MEAN, fixed: null },
  2: {
    wave: 2,
    surveyId: DEMO_SURVEY_FOLLOW_UP_ID,
    n: 46,
    seed: FOLLOW_UP_SEED,
    targetMean: {
      structural: TARGET_MEAN.structural + FOLLOW_UP_SHIFT.structural,
      relational: TARGET_MEAN.relational + FOLLOW_UP_SHIFT.relational,
      cognitive: TARGET_MEAN.cognitive + FOLLOW_UP_SHIFT.cognitive,
      efficacy: TARGET_MEAN.efficacy + FOLLOW_UP_SHIFT.efficacy,
    },
    fixed: { createdAt: "2026-11-19T12:00:00Z" },
  },
};

/** The follow-up's respondent ids: fixed, and plainly synthetic. */
export function followUpRespondent(i: number): string {
  return `d3300000-0302-4000-8000-${String(i + 1).padStart(12, "0")}`;
}

/** Item loading on its dimension latent. With this item noise, within-dimension
 *  item correlations land near .55 — about what real scan items look like, and
 *  high enough that the dimension composites aren't badly attenuated. */
const LOADING = 1.1;
const ITEM_NOISE_SD = 0.95;

type Item = ReportItem;

/**
 * Only used by --dry-run, so the math can be checked without DB access.
 * Mirrors the real v2 layout as of 2026-07-21 (6/9/6/5, one reverse item per
 * dimension at positions 5/11/21/25). The real run always reads survey_items,
 * so this drifting is cosmetic — but keep it in sync if the instrument changes.
 */
export function fallbackItems(): Item[] {
  const counts: Array<[Dimension, number]> = [
    ["structural", 6],
    ["relational", 9],
    ["cognitive", 6],
    ["efficacy", 5],
  ];
  const reversePositions = new Set([5, 11, 21, 25]);
  const items: Item[] = [];
  let position = 1;
  for (const [dimension, n] of counts) {
    for (let i = 0; i < n; i++) {
      items.push({
        id: `fallback-${position}`,
        position,
        dimension,
        reverse: reversePositions.has(position),
      });
      position++;
    }
  }
  return items;
}

// ---------------------------------------------------------------- rng

/** Seeded PRNG so the demo data is reproducible run to run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = mulberry32(SEED);

export function setSeed(seed: number): void {
  rand = mulberry32(seed);
}

function randn(): number {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------------------------------------------------------------- generation

/**
 * Latent structure, written as a path model so the partial-correlation result is
 * a consequence of the generating process rather than something we hand-tune.
 * The only edges are:
 *
 *   structural -> relational -> cognitive
 *                 relational -> efficacy <- cognitive
 *
 * Structural has NO direct path to cognitive or efficacy. So raw
 * corr(structural, efficacy) should be moderately positive (~.3, inherited
 * through relational) while the partial collapses to ~0 — that gap is the
 * whole point of showing a network instead of a correlation table.
 *
 * Implied population values (before measurement attenuation):
 *   corr:    s-r .45   s-c .29   s-e .31   r-c .65   r-e .69   c-e .69
 *   partial: s-r .45   s-c  0    s-e  0    r-c strong  r-e strong  c-e strong
 */
function generateLatents(n: number): Record<Dimension, number[]> {
  const raw: Record<Dimension, number[]> = {
    structural: [],
    relational: [],
    cognitive: [],
    efficacy: [],
  };

  for (let i = 0; i < n; i++) {
    const s = randn();
    const r = 0.45 * s + 0.9 * randn();
    const c = 0.65 * r + 0.76 * randn();
    const e = 0.45 * r + 0.45 * c + 0.7 * randn();
    raw.structural.push(s);
    raw.relational.push(r);
    raw.cognitive.push(c);
    raw.efficacy.push(e);
  }

  // z-score each latent so TARGET_MEAN / LOADING mean the same thing on every
  // dimension; standardising is monotone-linear so it leaves correlations alone.
  const out = {} as Record<Dimension, number[]>;
  for (const d of DIMENSIONS) {
    const col = raw[d];
    const m = mean(col);
    const sd = Math.sqrt(mean(col.map((x) => (x - m) ** 2)));
    out[d] = col.map((x) => (x - m) / sd);
  }
  return out;
}

type Row = {
  survey_id: string;
  school_id: string;
  respondent: string;
  item_id: string;
  raw_value: number;
  scored_value: number;
  synthetic: true;
  created_at?: string;
};

export function generateRows(
  items: Item[],
  n: number,
  cfg: WaveConfig = WAVES[1]
): { rows: Row[]; respondents: string[] } {
  const latents = generateLatents(n);

  // Fixed per-item offset so items within a dimension aren't interchangeable.
  const itemOffset = new Map(items.map((i) => [i.id, (rand() - 0.5) * 0.7]));

  const rows: Row[] = [];
  const respondents: string[] = [];

  for (let i = 0; i < n; i++) {
    const respondent = cfg.fixed ? followUpRespondent(i) : crypto.randomUUID();
    respondents.push(respondent);

    for (const item of items) {
      const latent = latents[item.dimension][i];
      const continuous =
        cfg.targetMean[item.dimension] +
        LOADING * latent +
        itemOffset.get(item.id)! +
        ITEM_NOISE_SD * randn();

      // We generate the construct-aligned value, i.e. scored_value, then invert
      // it to get what the respondent would have clicked. Matches the live flow:
      // scored = reverse ? 7 - raw : raw.
      const scored = clampRound(continuous);
      const raw = item.reverse ? 7 - scored : scored;

      const row: Row = {
        survey_id: cfg.surveyId,
        school_id: SCHOOL_ID,
        respondent,
        item_id: item.id,
        raw_value: raw,
        scored_value: scored,
        synthetic: true,
      };
      if (cfg.fixed) row.created_at = cfg.fixed.createdAt;
      rows.push(row);
    }
  }

  return { rows, respondents };
}

/** One wave's rows from its own seed: the same rows every time for the same items. */
export function generateWave(items: Item[], cfg: WaveConfig, n: number = cfg.n): { rows: Row[]; respondents: string[] } {
  setSeed(cfg.seed);
  return generateRows(items, n, cfg);
}

/** The canonical instrument's items (real ids), in position order: what the live run reads from survey_items. */
export function canonicalItems(): Item[] {
  return ITEMS.map((i) => ({ id: i.id, position: i.position, dimension: i.dimension, reverse: i.reverse })).sort(
    (a, b) => a.position - b.position
  );
}

/**
 * The follow-up's rows as one SQL transaction (no DB access): delete the survey's synthetic rows, insert these,
 * check the count. scripts/local-db.sh pipes it into the throwaway database. school_id is given explicitly,
 * since local-db.sh runs it before 026 (which would set it from the survey) is applied.
 */
export function followUpSql(): string {
  const cfg = WAVES[2];
  const items = canonicalItems();
  const { rows } = generateWave(items, cfg);
  verifyReverseScoring(rows, items);
  const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
  const values = rows.map(
    (r) =>
      `  (${q(r.survey_id)}, ${q(r.school_id)}, ${q(r.respondent)}, ${q(r.item_id)}, ${r.raw_value}, ` +
      `${r.scored_value}, true, ${q(r.created_at!)})`
  );
  return [
    `-- Generated by scripts/seed-synthetic-culture-scan.ts --wave=2 --sql: the demo's synthetic follow-up`,
    `-- (wave 2, ${cfg.n} respondents x ${items.length} answers, seed ${cfg.seed}). Do not edit; regenerate.`,
    `begin;`,
    `delete from public.survey_responses where survey_id = ${q(cfg.surveyId)} and synthetic;`,
    `insert into public.survey_responses`,
    `  (survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic, created_at) values`,
    values.join(",\n") + ";",
    `do $$`,
    `begin`,
    `  if (select count(*) from public.survey_responses where survey_id = ${q(cfg.surveyId)} and synthetic) <> ${rows.length} then`,
    `    raise exception 'follow-up: expected ${rows.length} synthetic answers';`,
    `  end if;`,
    `end $$;`,
    `commit;`,
    ``,
  ].join("\n");
}

function clampRound(x: number): number {
  return Math.max(1, Math.min(6, Math.round(x)));
}

// Stats live in src/lib/report/stats.ts so this script and the /report page
// share one computation path — the console numbers and the rendered panels
// cannot drift apart.

// ---------------------------------------------------------------- printing

const LABEL_WIDTH = 12;
const CELL_WIDTH = 9;

function printMatrix(title: string, m: number[][]): void {
  console.log(`\n${title}`);
  const header = " ".repeat(LABEL_WIDTH) + DIMENSIONS.map((d) => pad(d)).join("");
  console.log(header);
  DIMENSIONS.forEach((d, i) => {
    const cells = m[i].map((v) => pad(v.toFixed(3))).join("");
    console.log(d.padEnd(LABEL_WIDTH) + cells);
  });
}

function pad(s: string): string {
  return s.padStart(CELL_WIDTH);
}

function printReport(
  scores: Record<Dimension, number[]>,
  items: Item[],
  n: number,
  source: string
): void {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Culture Scan — dimension stats (${source})`);
  console.log(`respondents: ${n}   items: ${items.length}`);
  console.log("=".repeat(60));

  console.log("\nDimension means (scored_value, 1-6)");
  console.log("dimension".padEnd(LABEL_WIDTH) + pad("items") + pad("mean") + pad("sd"));
  for (const d of DIMENSIONS) {
    const count = items.filter((i) => i.dimension === d).length;
    console.log(
      d.padEnd(LABEL_WIDTH) +
        pad(String(count)) +
        pad(mean(scores[d]).toFixed(3)) +
        pad(sd(scores[d]).toFixed(3))
    );
  }

  const corr = correlationMatrix(scores);
  printMatrix("Pearson correlation (raw)", corr);

  const partial = partialCorrelationMatrix(corr);
  printMatrix("Partial correlation (network edges)", partial);

  console.log("\nRaw vs partial, unique pairs");
  console.log(
    "pair".padEnd(26) + pad("raw") + pad("partial") + pad("delta")
  );
  for (let i = 0; i < DIMENSIONS.length; i++) {
    for (let j = i + 1; j < DIMENSIONS.length; j++) {
      const label = `${DIMENSIONS[i]} – ${DIMENSIONS[j]}`;
      console.log(
        label.padEnd(26) +
          pad(corr[i][j].toFixed(3)) +
          pad(partial[i][j].toFixed(3)) +
          pad((partial[i][j] - corr[i][j]).toFixed(3))
      );
    }
  }
  console.log("");
}

// ---------------------------------------------------------------- db

function loadEnv(): void {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // fine — env may already be exported
  }
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n" +
        "Add SUPABASE_SERVICE_ROLE_KEY to .env.local (Supabase → Project Settings → API).\n" +
        "It is server-only: never prefix it with NEXT_PUBLIC_.\n" +
        "Or run with --dry-run to validate the math without touching the DB."
    );
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

type Db = ReturnType<typeof serviceClient>;

async function fetchItems(db: Db): Promise<Item[]> {
  const { data, error } = await db
    .from("survey_items")
    .select("id, position, dimension, reverse")
    .eq("active", true)
    .order("position");
  if (error) throw new Error(`survey_items read failed: ${error.message}`);
  const items = (data ?? []) as Item[];
  if (items.length === 0) throw new Error("No active survey_items found.");

  const unknown = items.filter((i) => !DIMENSIONS.includes(i.dimension));
  if (unknown.length > 0) {
    throw new Error(
      `Unexpected dimension(s): ${[...new Set(unknown.map((i) => i.dimension))].join(", ")}`
    );
  }
  return items;
}

async function checkWave(db: Db, cfg: WaveConfig): Promise<void> {
  const { data, error } = await db
    .from("surveys")
    .select("id, wave, school_id, status, closes_at")
    .eq("id", cfg.surveyId)
    .maybeSingle();
  if (error) throw new Error(`surveys read failed: ${error.message}`);
  if (!data) {
    throw new Error(
      `Survey ${cfg.surveyId} not found.` + (cfg.wave === 2 ? " Run `npm run demo:setup` first: it writes the follow-up survey." : "")
    );
  }
  if (data.wave !== cfg.wave) {
    throw new Error(
      `Survey ${cfg.surveyId} is wave ${data.wave}, expected wave ${cfg.wave}. ` +
        `wave lives on surveys, not survey_responses — point at the wave-${cfg.wave} survey row.`
    );
  }
  if (cfg.wave === 2) {
    if (data.school_id !== SCHOOL_ID) throw new Error(`Survey ${cfg.surveyId} is not in the demo school.`);
    const closed = data.status === "closed" || (data.closes_at !== null && new Date(data.closes_at) <= new Date());
    if (!closed) throw new Error(`Survey ${cfg.surveyId} is not closed. Run \`npm run demo:setup\` first.`);
  }
}

async function countSynthetic(db: Db, surveyId: string): Promise<number> {
  const { count, error } = await db
    .from("survey_responses")
    .select("*", { count: "exact", head: true })
    .eq("survey_id", surveyId)
    .eq("synthetic", true);
  if (error) throw new Error(`survey_responses count failed: ${error.message}`);
  return count ?? 0;
}

async function deleteSynthetic(db: Db, surveyId: string): Promise<void> {
  const { error } = await db
    .from("survey_responses")
    .delete()
    .eq("survey_id", surveyId)
    .eq("synthetic", true);
  if (error) throw new Error(`synthetic delete failed: ${error.message}`);
}

async function insertRows(db: Db, rows: Row[]): Promise<void> {
  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { error } = await db.from("survey_responses").insert(chunk);
    if (error) throw new Error(`insert failed at row ${i}: ${error.message}`);
    console.log(`  inserted ${Math.min(i + CHUNK, rows.length)}/${rows.length}`);
  }
}

/** Read the synthetic rows back so the stats describe what's actually in the DB. */
async function fetchSynthetic(
  db: Db,
  surveyId: string
): Promise<Array<{ respondent: string; item_id: string; scored_value: number }>> {
  const PAGE = 1000;
  const all: Array<{ respondent: string; item_id: string; scored_value: number }> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("survey_responses")
      .select("respondent, item_id, scored_value")
      .eq("survey_id", surveyId)
      .eq("synthetic", true)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`survey_responses read failed: ${error.message}`);
    const page = data ?? [];
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const clean = argv.includes("--clean");
  const force = argv.includes("--force");
  const statsOnly = argv.includes("--stats-only");
  const sql = argv.includes("--sql");

  const waveArg = argv.find((a) => a.startsWith("--wave="));
  const waveNumber = waveArg ? Number(waveArg.slice(7)) : 1;
  if (waveNumber !== 1 && waveNumber !== 2) throw new Error(`--wave must be 1 or 2, got ${waveArg}`);
  const cfg = WAVES[waveNumber];

  if (sql) {
    if (cfg.wave !== 2) throw new Error("--sql is for the follow-up only (--wave=2): wave 1's rows come from the seed.");
    process.stdout.write(followUpSql());
    return;
  }

  loadEnv();

  if (dryRun) {
    const nArg = argv.find((a) => a.startsWith("--n="));
    const n = nArg ? Number(nArg.slice(4)) : cfg.n;
    if (!Number.isFinite(n) || n < 5) throw new Error(`--n must be a number >= 5, got ${nArg}`);

    const items = fallbackItems();
    console.log(
      "DRY RUN — no DB access. Item layout is assumed " +
        "(6/9/6/5, reverse at positions 5/11/21/25); the real run reads survey_items."
    );
    if (cfg.wave !== 1) console.log(`Wave ${cfg.wave}: the demo's synthetic follow-up (seed ${cfg.seed}).`);
    if (n !== cfg.n) {
      console.log(`n = ${n} (override) — use a large n to see the generator's true structure.`);
    }
    const { rows } = generateWave(items, cfg, n);
    const { scores, respondents } = dimensionScores(rows, items);
    verifyReverseScoring(rows, items);
    printReport(scores, items, respondents.length, "in-memory, not inserted");
    return;
  }

  const db = serviceClient();

  if (clean) {
    const before = await countSynthetic(db, cfg.surveyId);
    await deleteSynthetic(db, cfg.surveyId);
    console.log(`Deleted ${before} synthetic rows for survey ${cfg.surveyId}.`);
    return;
  }

  if (statsOnly) {
    // Read-only: recompute the report math from whatever is already stored.
    const items = await fetchItems(db);
    const stored = await fetchSynthetic(db, cfg.surveyId);
    if (stored.length === 0) throw new Error("No synthetic rows stored for this survey.");
    const { scores, respondents, dropped } = dimensionScores(stored, items);
    if (dropped.length > 0) {
      console.log(`Dropped ${dropped.length} respondent(s) missing a whole dimension.`);
    }
    printReport(scores, items, respondents.length, "read back from Supabase, no writes");
    return;
  }

  await checkWave(db, cfg);
  const items = await fetchItems(db);
  console.log(`Loaded ${items.length} active items.`);
  for (const d of DIMENSIONS) {
    const n = items.filter((i) => i.dimension === d).length;
    const rev = items.filter((i) => i.dimension === d && i.reverse).map((i) => i.position);
    console.log(`  ${d.padEnd(11)} ${n} items, reverse at position(s): ${rev.join(", ") || "none"}`);
  }

  const existing = await countSynthetic(db, cfg.surveyId);
  if (existing > 0 && cfg.fixed) {
    // Its respondent ids are fixed, so a second batch would repeat them.
    throw new Error(`${existing} synthetic rows already exist for this survey. Re-run with --clean first.`);
  }
  if (existing > 0 && !force) {
    throw new Error(
      `${existing} synthetic rows already exist for this survey. ` +
        `Re-run with --clean first, or --force to add another batch.`
    );
  }

  const { rows } = generateWave(items, cfg);
  verifyReverseScoring(rows, items);
  console.log(`\nInserting ${rows.length} rows (${cfg.n} respondents × ${items.length} items)…`);
  await insertRows(db, rows);

  const stored = await fetchSynthetic(db, cfg.surveyId);
  const { scores, respondents, dropped } = dimensionScores(stored, items);
  if (dropped.length > 0) {
    console.log(`Dropped ${dropped.length} respondent(s) missing a whole dimension.`);
  }
  printReport(scores, items, respondents.length, "read back from Supabase");
}

/** Cheap invariant: every stored pair must satisfy the live flow's scoring rule. */
function verifyReverseScoring(rows: Row[], items: Item[]): void {
  const itemById = new Map(items.map((i) => [i.id, i]));
  for (const row of rows) {
    const item = itemById.get(row.item_id)!;
    const expected = item.reverse ? 7 - row.raw_value : row.raw_value;
    if (expected !== row.scored_value) {
      throw new Error(
        `Reverse-scoring broken on item ${item.position}: raw ${row.raw_value}, scored ${row.scored_value}`
      );
    }
    if (row.raw_value < 1 || row.raw_value > 6 || row.scored_value < 1 || row.scored_value > 6) {
      throw new Error(`Value out of 1-6 range on item ${item.position}`);
    }
  }
}

// Only run when executed directly, so the generator/stat helpers can be imported.
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  main().catch((err) => {
    console.error(`\n${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
