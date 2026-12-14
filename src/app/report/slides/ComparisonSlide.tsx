import SlideShell from "./SlideShell";
import { INSTRUMENT_HASH, PANEL_COPY } from "@/lib/report/deck";
import { DIMENSION_LABEL, SCALE_MAX, SCALE_MIN } from "@/lib/report/stats";
import { fmtDifference, type ChangeLabel, type WaveComparison } from "@/lib/report/compare";
import { T, makeScale } from "@/lib/report/svg";

const LABEL_FILL: Record<ChangeLabel, string> = { up: T.seriesDark, down: T.negative, "within noise": T.muted };

/**
 * Since wave a (S4, task 36): after the dimension means, when the school has an earlier released wave. One row
 * per dimension, efficacy first (S3): a dumbbell on the 1-6 scale from the earlier mean (grey) to the later one
 * (blue), both means, the difference and a plain label. The subtitle says in plain words why a small change is
 * "within noise"; the footnote names the instrument hash as the reason the two waves compare.
 */
export default function ComparisonSlide({
  comparison,
  items,
  synthetic,
  footerLeft,
  slideNumber,
  slideCount,
}: {
  comparison: WaveComparison;
  /** Questions per wave (both waves ask the same ones). */
  items: number;
  synthetic: boolean;
  footerLeft: string;
  slideNumber: number;
  slideCount: number;
}) {
  const a = comparison.earlier.survey.wave;
  const b = comparison.later.survey.wave;
  const waveA = a === null ? "Before" : `Wave ${a}`;
  const waveB = b === null ? "Now" : `Wave ${b}`;
  const footnote =
    `Both waves asked the same ${items} questions (instrument ${INSTRUMENT_HASH.slice(0, 8)}), so a change ` +
    `here is the school's, not the questions'.`;

  return (
    <SlideShell
      title={PANEL_COPY.comparison.title(a)}
      subtitle={PANEL_COPY.comparison.subtitle}
      finding={footnote}
      synthetic={synthetic}
      slideNumber={slideNumber}
      slideCount={slideCount}
      footerLeft={footerLeft}
    >
      {(area) => {
        const labelRight = area.x + 220;
        const x = makeScale(SCALE_MIN, SCALE_MAX, area.x + 260, area.x + 800);
        const colA = area.x + 940;
        const colB = area.x + 1070;
        const colDiff = area.x + 1200;
        const colLabel = area.x + 1240;
        const headH = 34;
        const axisH = 34;
        const top = area.y + headH;
        const rowH = (area.h - headH - axisH) / comparison.changes.length;
        const ticks = Array.from({ length: SCALE_MAX - SCALE_MIN + 1 }, (_, i) => SCALE_MIN + i);
        const head = { fontSize: 16, fontWeight: 600, letterSpacing: 1.2, fill: T.muted } as const;

        return (
          <g>
            {/* Column heads, with the dots' legend over the plot. */}
            <g>
              <circle cx={x(SCALE_MIN) + 8} cy={area.y + 10} r={7} fill={T.deEmphasis} />
              <text x={x(SCALE_MIN) + 22} y={area.y + 16} {...head}>
                {waveA.toUpperCase()}
              </text>
              <circle cx={x(SCALE_MIN) + 140} cy={area.y + 10} r={8} fill={T.series} />
              <text x={x(SCALE_MIN) + 154} y={area.y + 16} {...head}>
                {waveB.toUpperCase()}
              </text>
              <text x={colA} y={area.y + 16} textAnchor="end" {...head}>
                {waveA.toUpperCase()}
              </text>
              <text x={colB} y={area.y + 16} textAnchor="end" {...head}>
                {waveB.toUpperCase()}
              </text>
              <text x={colDiff} y={area.y + 16} textAnchor="end" {...head}>
                CHANGE
              </text>
            </g>

            {ticks.map((t) => (
              <line
                key={`g-${t}`}
                x1={x(t)}
                x2={x(t)}
                y1={top}
                y2={top + rowH * comparison.changes.length}
                stroke={t === SCALE_MIN ? T.baseline : T.gridline}
                strokeWidth={1}
              />
            ))}

            {comparison.changes.map((c, i) => {
              const cy = top + i * rowH + rowH / 2;
              const lead = c.dimension === "efficacy";
              const num = { fontSize: 25, fill: T.inkPrimary, style: { fontVariantNumeric: "tabular-nums" } } as const;
              return (
                <g key={c.dimension}>
                  {i > 0 && (
                    <line
                      x1={area.x}
                      x2={area.x + area.w}
                      y1={top + i * rowH}
                      y2={top + i * rowH}
                      stroke={T.gridline}
                      strokeWidth={1}
                    />
                  )}
                  <text
                    x={labelRight}
                    y={cy + 8}
                    fontSize={23}
                    fontWeight={lead ? 700 : 400}
                    fill={lead ? T.inkPrimary : T.inkSecondary}
                    textAnchor="end"
                  >
                    {DIMENSION_LABEL[c.dimension]}
                  </text>
                  <line
                    x1={x(c.earlier)}
                    x2={x(c.later)}
                    y1={cy}
                    y2={cy}
                    stroke={T.baseline}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                  <circle cx={x(c.earlier)} cy={cy} r={10} fill={T.deEmphasis} />
                  <circle cx={x(c.later)} cy={cy} r={12} fill={T.series} />
                  <text x={colA} y={cy + 9} textAnchor="end" {...num} fill={T.inkSecondary}>
                    {c.earlier.toFixed(2)}
                  </text>
                  <text x={colB} y={cy + 9} textAnchor="end" {...num} fontWeight={lead ? 700 : 400}>
                    {c.later.toFixed(2)}
                  </text>
                  <text x={colDiff} y={cy + 9} textAnchor="end" {...num}>
                    {fmtDifference(c.difference)}
                  </text>
                  <text
                    x={colLabel}
                    y={cy + 8}
                    fontSize={22}
                    fontWeight={c.label === "within noise" ? 400 : 700}
                    fill={LABEL_FILL[c.label]}
                  >
                    {c.label}
                  </text>
                </g>
              );
            })}

            {ticks.map((t) => (
              <text
                key={`t-${t}`}
                x={x(t)}
                y={top + rowH * comparison.changes.length + 28}
                fontSize={18}
                fill={T.muted}
                textAnchor="middle"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {t}
              </text>
            ))}
          </g>
        );
      }}
    </SlideShell>
  );
}
