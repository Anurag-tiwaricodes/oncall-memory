import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { AnalysisResult, CompareResult } from '../types';

interface Props {
  compareResult: CompareResult | null;
  loading: boolean;
  onRunSampleCompare: () => void;
}

function ColumnCard({
  title,
  subtitle,
  result,
  highlighted,
}: {
  title: string;
  subtitle: string;
  result: AnalysisResult;
  highlighted: boolean;
}) {
  return (
    <div
      className={`surface-card flex flex-col gap-5 rounded-lg p-6 ${
        highlighted ? 'ring-1 ring-emerald-500/30' : ''
      }`}
    >
      <div className="divider-line flex items-start justify-between gap-4 border-b pb-4">
        <div>
          <h3 className="text-pri text-sm font-medium">{title}</h3>
          <p className="text-mut mt-0.5 text-xs">{subtitle}</p>
        </div>
        <div className="tabular-nums text-right text-xs">
          <div className={highlighted ? 'font-medium text-emerald-500' : 'text-sec'}>
            {result.confidenceScore}% conf
          </div>
          <div className="text-mut">{result.estimatedMttrMinutes}m est. MTTR</div>
        </div>
      </div>

      <div>
        <div className="text-mut text-[11px] font-medium uppercase tracking-wider">Diagnosis</div>
        <p className="text-pri mt-2 text-xs leading-relaxed">{result.likelyRootCause}</p>
      </div>

      <div>
        <div className="text-mut text-[11px] font-medium uppercase tracking-wider">
          Remediation Plan
        </div>
        <div className="divide-y divider-line mt-2.5">
          {result.recommendedSteps.map((s, idx) => (
            <div key={idx} className="divider-line py-3 first:pt-0 last:pb-0 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-pri">
                  <span className="text-mut tabular-nums mr-2">{idx + 1}.</span>
                  {s.step}
                </span>
                {typeof s.historicalSuccessRate === 'number' && (
                  <span className="tabular-nums shrink-0 text-[11px] text-emerald-500">
                    {s.historicalSuccessRate}% success
                  </span>
                )}
              </div>
              {s.command && (
                <pre className="surface-subtle text-sec mt-2 overflow-x-auto rounded px-3 py-2 text-[11px]">
                  {s.command}
                </pre>
              )}
              {s.warning && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-500">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {s.warning}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {highlighted && result.memoriesUsed.length > 0 && (
        <div className="divider-line border-t pt-4">
          <div className="text-mut text-[11px] font-medium uppercase tracking-wider">
            Memory Signals Applied ({result.memoriesUsed.length})
          </div>
          <ul className="text-sec mt-2 space-y-1.5 text-xs">
            {result.memoriesUsed.slice(0, 3).map((m) => (
              <li key={m.id}>
                <span className="text-pri font-mono">{m.service || 'org'}</span> — {m.whyMatched}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function CompareView({ compareResult, loading, onRunSampleCompare }: Props) {
  if (loading) {
    return (
      <div className="surface-card rounded-lg p-12 text-center">
        <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
        <p className="text-pri text-sm font-medium">Running side-by-side comparison...</p>
        <p className="text-mut mt-1 text-xs">
          Evaluating cold-start baseline against Hindsight-augmented diagnosis.
        </p>
      </div>
    );
  }

  if (!compareResult) {
    return (
      <div className="surface-card rounded-lg p-12 text-center">
        <h3 className="text-pri text-sm font-medium">Memory ON vs Memory OFF</h3>
        <p className="text-sec mx-auto mt-1.5 max-w-md text-xs leading-relaxed">
          Run the current alert twice in parallel — once without organizational history and once
          with Hindsight recall — to measure MTTR and confidence gains.
        </p>
        <button
          onClick={onRunSampleCompare}
          className="mt-5 inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
        >
          Run Comparison
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const { memoryOff, memoryOn, delta } = compareResult;

  return (
    <div className="space-y-6">
      <div className="surface-card grid grid-cols-1 divide-y divider-line rounded-lg sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="divider-line p-5">
          <div className="text-mut text-xs">Estimated MTTR Saved</div>
          <div className="tabular-nums mt-1 text-2xl font-semibold text-emerald-500">
            -{delta.mttrSavedMinutes} min
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            {memoryOff.estimatedMttrMinutes}m -&gt; {memoryOn.estimatedMttrMinutes}m
          </div>
        </div>

        <div className="divider-line p-5">
          <div className="text-mut text-xs">Confidence Gain</div>
          <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
            +{delta.confidenceGain}%
          </div>
          <div className="text-mut tabular-nums mt-0.5 text-xs">
            {memoryOff.confidenceScore}% -&gt; {memoryOn.confidenceScore}%
          </div>
        </div>

        <div className="divider-line p-5">
          <div className="text-mut text-xs">Hindsight Memories Used</div>
          <div className="text-pri tabular-nums mt-1 text-2xl font-semibold">
            {delta.memoriesMatchedCount}
          </div>
          <div className="text-mut mt-0.5 text-xs">Source: {memoryOn.memoryMode}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ColumnCard
          title="Memory OFF (Baseline)"
          subtitle="Cold-start inference with zero historical context"
          result={memoryOff}
          highlighted={false}
        />
        <ColumnCard
          title="Memory ON (Hindsight)"
          subtitle="Grounded in past outages and verified runbooks"
          result={memoryOn}
          highlighted={true}
        />
      </div>
    </div>
  );
}
