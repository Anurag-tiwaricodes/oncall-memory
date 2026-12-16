import { useState } from 'react';
import type { AnalyticsResponse } from '../types';

interface Props {
  analytics: AnalyticsResponse | null;
}

export function LearningCurveChart({ analytics }: Props) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!analytics || (analytics.curve.length === 0 && !analytics.evalReport)) {
    return (
      <div className="surface-card text-mut rounded-lg p-10 text-center text-xs">
        No evaluation or incident data available yet. Run <code>npm run eval</code> or resolve an
        incident in Console.
      </div>
    );
  }

  const { summary, curve, evalReport } = analytics;
  const width = 760;
  const height = 240;
  const pad = { top: 20, right: 24, bottom: 32, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxMttr = Math.max(
    60,
    ...curve.map((c) => Math.max(c.mttrMinutes, c.baselineMttrMinutes))
  );
  const xAt = (idx: number, total: number) =>
    total <= 1 ? pad.left + innerW / 2 : pad.left + (idx / (total - 1)) * innerW;

  const yMttr = (val: number) => pad.top + innerH - (val / maxMttr) * innerH;
  const yAcc = (val: number) => pad.top + innerH - (val / 100) * innerH;

  const mttrLine = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i, curve.length)} ${yMttr(p.mttrMinutes)}`)
    .join(' ');
  const baselineLine = curve
    .map(
      (p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i, curve.length)} ${yMttr(p.baselineMttrMinutes)}`
    )
    .join(' ');

  const hovered = hoveredIdx !== null ? curve[hoveredIdx] : null;

  return (
    <div className="space-y-8">
      {/* SECTION 1: REAL MEASURED EVAL RESULTS */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-pri text-sm font-semibold">Measured results</h2>
            <p className="text-mut mt-0.5 text-xs">
              Chronological LLM-judge evaluation on isolated bank{' '}
              <code>{evalReport?.bankId || 'oncall-memory-eval'}</code> (only earlier incidents in
              memory)
            </p>
          </div>
          {evalReport && (
            <span className="text-mut text-[11px]">
              Evaluated {new Date(evalReport.generatedAt).toLocaleString()}
            </span>
          )}
        </div>

        {!evalReport ? (
          <div className="surface-card text-sec rounded-lg p-6 text-xs">
            No measured evaluation file found yet. Run <code>npm run eval</code> to evaluate Memory
            OFF vs Memory ON across all 25 incidents and generate <code>server/data/eval.json</code>.
          </div>
        ) : (
          <>
            <div className="surface-card grid grid-cols-2 divide-y divider-line rounded-lg lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="divider-line p-5">
                <div className="text-mut text-xs">Memory ON Accuracy</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold text-emerald-500">
                  {evalReport.memoryOnAccuracy}%
                </div>
                <div className="text-mut tabular-nums mt-0.5 text-xs">
                  {evalReport.results.filter((r) => r.memoryOnCorrect === 1).length} /{' '}
                  {evalReport.totalEvaluated} correct
                </div>
              </div>

              <div className="divider-line p-5">
                <div className="text-mut text-xs">Memory OFF Accuracy</div>
                <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
                  {evalReport.memoryOffAccuracy}%
                </div>
                <div className="text-mut tabular-nums mt-0.5 text-xs">
                  {evalReport.results.filter((r) => r.memoryOffCorrect === 1).length} /{' '}
                  {evalReport.totalEvaluated} correct
                </div>
              </div>

              <div className="divider-line p-5">
                <div className="text-mut text-xs">Measured Accuracy Lift</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold text-emerald-500">
                  {evalReport.accuracyLiftPoints >= 0 ? '+' : ''}
                  {evalReport.accuracyLiftPoints} pts
                </div>
                <div className="text-mut mt-0.5 text-xs">Strict-JSON LLM judge</div>
              </div>

              <div className="divider-line p-5">
                <div className="text-mut text-xs">Live User Feedback</div>
                <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
                  {summary.measuredFeedbackAccuracy !== null
                    ? `${summary.measuredFeedbackAccuracy}%`
                    : '—'}
                </div>
                <div className="text-mut tabular-nums mt-0.5 text-xs">
                  {summary.measuredFeedbackCount} resolved in console
                </div>
              </div>
            </div>

            {evalReport.results.length > 0 && (
              <div className="surface-card rounded-lg p-5">
                <div className="mb-3">
                  <h3 className="text-pri text-sm font-medium">
                    Rolling Accuracy: Memory ON vs Memory OFF
                  </h3>
                  <p className="text-mut mt-0.5 text-xs">
                    Green solid: Memory ON rolling % · Dashed: Memory OFF rolling %
                  </p>
                </div>
                <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
                  {[0, 25, 50, 75, 100].map((tick) => (
                    <g key={tick}>
                      <line
                        x1={pad.left}
                        y1={yAcc(tick)}
                        x2={width - pad.right}
                        y2={yAcc(tick)}
                        stroke="var(--chart-grid)"
                        strokeWidth="1"
                      />
                      <text x={8} y={yAcc(tick) + 4} fill="var(--chart-axis)" fontSize="11">
                        {tick}%
                      </text>
                    </g>
                  ))}
                  <path
                    d={evalReport.results
                      .map(
                        (r, i) =>
                          `${i === 0 ? 'M' : 'L'} ${xAt(i, evalReport.results.length)} ${yAcc(
                            r.memoryOffRollingAccuracy
                          )}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke="var(--chart-axis)"
                    strokeDasharray="4 4"
                    strokeWidth="1.75"
                  />
                  <path
                    d={evalReport.results
                      .map(
                        (r, i) =>
                          `${i === 0 ? 'M' : 'L'} ${xAt(i, evalReport.results.length)} ${yAcc(
                            r.memoryOnRollingAccuracy
                          )}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.5"
                  />
                  {evalReport.results.map((r, i) => (
                    <circle
                      key={r.id}
                      cx={xAt(i, evalReport.results.length)}
                      cy={yAcc(r.memoryOnRollingAccuracy)}
                      r={3.5}
                      fill="#10b981"
                      stroke="var(--bg-surface)"
                      strokeWidth="1.5"
                    />
                  ))}
                  <text x={pad.left} y={height - 6} fill="var(--chart-axis)" fontSize="11">
                    #1
                  </text>
                  <text
                    x={width - pad.right - 24}
                    y={height - 6}
                    fill="var(--chart-axis)"
                    fontSize="11"
                  >
                    #{evalReport.results[evalReport.results.length - 1]?.incidentNumber}
                  </text>
                </svg>

                <div className="divider-line mt-4 overflow-x-auto border-t pt-4">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-mut border-b divider-line">
                        <th className="py-2 pr-3 font-medium">#</th>
                        <th className="py-2 pr-3 font-medium">Service</th>
                        <th className="py-2 pr-3 font-medium">Recalled</th>
                        <th className="py-2 pr-3 font-medium">Mem OFF</th>
                        <th className="py-2 pr-3 font-medium">Mem ON</th>
                        <th className="py-2 pr-3 font-medium">Rolling OFF</th>
                        <th className="py-2 font-medium">Rolling ON</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divider-line tabular-nums">
                      {evalReport.results.map((r) => (
                        <tr key={r.id} className="divider-line">
                          <td className="text-mut py-2 pr-3 font-mono">#{r.incidentNumber}</td>
                          <td className="text-pri py-2 pr-3 font-mono">{r.service}</td>
                          <td className="text-sec py-2 pr-3">{r.memoriesRecalledCount}</td>
                          <td className="py-2 pr-3">
                            <span
                              className={
                                r.memoryOffCorrect === 1 ? 'text-emerald-500' : 'text-rose-500'
                              }
                            >
                              {r.memoryOffCorrect}
                            </span>
                          </td>
                          <td className="py-2 pr-3">
                            <span
                              className={
                                r.memoryOnCorrect === 1 ? 'text-emerald-500' : 'text-rose-500'
                              }
                            >
                              {r.memoryOnCorrect}
                            </span>
                          </td>
                          <td className="text-sec py-2 pr-3">{r.memoryOffRollingAccuracy}%</td>
                          <td className="py-2 font-medium text-emerald-500">
                            {r.memoryOnRollingAccuracy}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* SECTION 2: ILLUSTRATIVE SYNTHETIC HISTORY */}
      {curve.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-pri text-sm font-semibold">
                {summary.hasSyntheticHistory
                  ? 'Illustrative synthetic history'
                  : 'Resolved incident history'}
              </h2>
              <p className="text-mut mt-0.5 text-xs">
                {summary.hasSyntheticHistory
                  ? 'Includes seeded baseline incidents used to populate the Hindsight memory bank for demos.'
                  : 'MTTR progression from resolved production incidents.'}
              </p>
            </div>
          </div>

          <div className="surface-card grid grid-cols-2 divide-y divider-line rounded-lg lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="divider-line p-5">
              <div className="text-mut text-xs">Synthetic MTTR Drop</div>
              <div className="tabular-nums mt-1 text-2xl font-semibold text-emerald-500">
                -{summary.mttrReductionPercent}%
              </div>
              <div className="text-mut tabular-nums mt-0.5 text-xs">
                {summary.avgMttrEarly}m -&gt; {summary.avgMttrMature}m avg
              </div>
            </div>

            <div className="divider-line p-5">
              <div className="text-mut text-xs">Incidents in Timeline</div>
              <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
                {summary.totalIncidents}
              </div>
              <div className="text-mut tabular-nums mt-0.5 text-xs">
                {summary.totalMemories} memory entries
              </div>
            </div>

            <div className="divider-line p-5">
              <div className="text-mut text-xs">Illustrative Time Saved</div>
              <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
                {summary.hoursSaved} hrs
              </div>
              <div className="text-mut mt-0.5 text-xs">Vs baseline MTTR</div>
            </div>

            <div className="divider-line p-5">
              <div className="text-mut text-xs">Memory Citations</div>
              <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
                {summary.totalTimesHelped}x
              </div>
              <div className="text-mut mt-0.5 text-xs">From recalledMemoryIds</div>
            </div>
          </div>

          <div className="surface-card rounded-lg p-5">
            <div className="mb-4">
              <h3 className="text-pri text-sm font-medium">
                Illustrative synthetic history — MTTR across Incidents #1 to #
                {curve[curve.length - 1]?.incidentNumber}
              </h3>
              <p className="text-mut mt-0.5 text-xs">
                Green: Recorded MTTR · Dashed: Baseline MTTR without memory
              </p>
            </div>
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
              {[0, 15, 30, 45, 60].map((tick) => (
                <g key={tick}>
                  <line
                    x1={pad.left}
                    y1={yMttr(tick)}
                    x2={width - pad.right}
                    y2={yMttr(tick)}
                    stroke="var(--chart-grid)"
                    strokeWidth="1"
                  />
                  <text x={8} y={yMttr(tick) + 4} fill="var(--chart-axis)" fontSize="11">
                    {tick}m
                  </text>
                </g>
              ))}
              <path
                d={baselineLine}
                fill="none"
                stroke="var(--chart-axis)"
                strokeDasharray="4 4"
                strokeWidth="1.75"
              />
              <path d={mttrLine} fill="none" stroke="#10b981" strokeWidth="2.5" />
              {curve.map((p, i) => (
                <circle
                  key={p.id}
                  cx={xAt(i, curve.length)}
                  cy={yMttr(p.mttrMinutes)}
                  r={hoveredIdx === i ? 5.5 : 3.5}
                  fill="#10b981"
                  stroke="var(--bg-surface)"
                  strokeWidth="1.5"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              ))}
              <text x={pad.left} y={height - 6} fill="var(--chart-axis)" fontSize="11">
                #1
              </text>
              <text
                x={width - pad.right - 24}
                y={height - 6}
                fill="var(--chart-axis)"
                fontSize="11"
              >
                #{curve[curve.length - 1]?.incidentNumber}
              </text>
            </svg>
          </div>

          {hovered && (
            <div className="surface-card text-sec rounded-lg px-4 py-3 text-xs">
              <span className="text-pri font-mono font-medium">
                #{hovered.incidentNumber} · {hovered.service} ({hovered.severity})
              </span>
              <span className="text-mut mx-2">—</span>
              <span>{hovered.title}</span>
              <span className="tabular-nums ml-3 text-emerald-500">{hovered.mttrMinutes}m MTTR</span>
              <span className="text-mut tabular-nums ml-2">
                (vs {hovered.baselineMttrMinutes}m baseline)
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
