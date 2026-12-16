import { useState } from 'react';
import type { AnalyticsResponse } from '../types';

interface Props {
  analytics: AnalyticsResponse | null;
}

export function LearningCurveChart({ analytics }: Props) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!analytics || analytics.curve.length === 0) {
    return (
      <div className="surface-card text-mut rounded-lg p-10 text-center text-xs">
        No resolved incidents recorded yet. Seed sample incidents or resolve one in Console to
        populate the learning curve.
      </div>
    );
  }

  const { summary, curve } = analytics;
  const width = 760;
  const height = 250;
  const pad = { top: 20, right: 24, bottom: 32, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxMttr = Math.max(60, ...curve.map((c) => Math.max(c.mttrMinutes, c.baselineMttrMinutes)));
  const xAt = (idx: number) =>
    curve.length <= 1 ? pad.left + innerW / 2 : pad.left + (idx / (curve.length - 1)) * innerW;

  const yMttr = (val: number) => pad.top + innerH - (val / maxMttr) * innerH;
  const yAcc = (val: number) => pad.top + innerH - (val / 100) * innerH;

  const mttrLine = curve.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)} ${yMttr(p.mttrMinutes)}`).join(' ');
  const baselineLine = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)} ${yMttr(p.baselineMttrMinutes)}`)
    .join(' ');
  const accLine = curve.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)} ${yAcc(p.accuracyPercent)}`).join(' ');

  const hovered = hoveredIdx !== null ? curve[hoveredIdx] : null;

  return (
    <div className="space-y-6">
      <div className="surface-card grid grid-cols-2 divide-y divider-line rounded-lg lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="divider-line p-5">
          <div className="text-mut text-xs">MTTR Reduction</div>
          <div className="tabular-nums mt-1 text-2xl font-semibold text-emerald-500">
            -{summary.mttrReductionPercent}%
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            {summary.avgMttrEarly}m -&gt; {summary.avgMttrMature}m avg
          </div>
        </div>

        <div className="divider-line p-5">
          <div className="text-mut text-xs">Root-Cause Accuracy</div>
          <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
            {summary.avgAccuracyMature}%
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            From {summary.avgAccuracyEarly}% cold start
          </div>
        </div>

        <div className="divider-line p-5">
          <div className="text-mut text-xs">Engineering Time Saved</div>
          <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
            {summary.hoursSaved} hrs
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            Across {summary.totalIncidents} incidents
          </div>
        </div>

        <div className="divider-line p-5">
          <div className="text-mut text-xs">Memories Reused</div>
          <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
            {summary.totalTimesHelped}x
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            {summary.totalMemories} retained units
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="surface-card rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-pri text-sm font-medium">Time to Resolve (MTTR)</h3>
            <p className="text-mut mt-0.5 text-xs">
              Green: With Hindsight memory · Dashed: Estimated without memory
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
            <path d={baselineLine} fill="none" stroke="var(--chart-axis)" strokeDasharray="4 4" strokeWidth="1.75" />
            <path d={mttrLine} fill="none" stroke="#10b981" strokeWidth="2.5" />
            {curve.map((p, i) => (
              <circle
                key={p.id}
                cx={xAt(i)}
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
            <text x={width - pad.right - 24} y={height - 6} fill="var(--chart-axis)" fontSize="11">
              #{curve[curve.length - 1]?.incidentNumber}
            </text>
          </svg>
        </div>

        <div className="surface-card rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-pri text-sm font-medium">Diagnosis Accuracy (%)</h3>
            <p className="text-mut mt-0.5 text-xs">
              Improvement as Hindsight consolidates service patterns
            </p>
          </div>
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
            {[25, 50, 75, 100].map((tick) => (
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
            <path d={accLine} fill="none" stroke="var(--chart-acc-line)" strokeWidth="2.5" />
            {curve.map((p, i) => (
              <circle
                key={p.id}
                cx={xAt(i)}
                cy={yAcc(p.accuracyPercent)}
                r={hoveredIdx === i ? 5.5 : 3.5}
                fill="var(--chart-acc-line)"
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
            <text x={width - pad.right - 24} y={height - 6} fill="var(--chart-axis)" fontSize="11">
              #{curve[curve.length - 1]?.incidentNumber}
            </text>
          </svg>
        </div>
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
            (vs {hovered.baselineMttrMinutes}m baseline · {hovered.accuracyPercent}% accuracy)
          </span>
        </div>
      )}
    </div>
  );
}
