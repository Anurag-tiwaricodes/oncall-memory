import { AlertOctagon, RefreshCw } from 'lucide-react';
import type { TeamKnowledge } from '../types';

interface Props {
  knowledge: TeamKnowledge | null;
  loading: boolean;
  onRefresh: () => void;
}

export function KnowledgeView({ knowledge, loading, onRefresh }: Props) {
  return (
    <div className="space-y-6">
      <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-lg px-5 py-4">
        <div>
          <h2 className="text-pri text-sm font-medium">Team Knowledge & Living Runbooks</h2>
          <p className="text-mut mt-0.5 text-xs">
            {knowledge
              ? `Synthesized via ${knowledge.source} from ${knowledge.basedOnFactsCount} memory units`
              : 'Synthesizes recurring patterns, high-risk services, and runbooks via Hindsight reflect.'}
          </p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="surface-subtle text-pri hover:opacity-85 inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Reflecting...' : 'Re-Reflect'}
        </button>
      </div>

      {!knowledge && !loading && (
        <div className="surface-card text-mut rounded-lg p-10 text-center text-xs">
          No Team Knowledge generated yet. Click Re-Reflect to synthesize from Hindsight.
        </div>
      )}

      {knowledge && (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="surface-card rounded-lg p-5">
              <h3 className="text-mut text-xs font-medium uppercase tracking-wider">
                Recurring Patterns
              </h3>
              <div className="divide-y divider-line mt-4">
                {knowledge.recurringPatterns.map((p, idx) => (
                  <div key={idx} className="divider-line py-3 first:pt-0 last:pb-0 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-pri font-medium">{p.pattern}</span>
                      <span className="text-mut tabular-nums shrink-0 text-[11px]">
                        {p.frequency}
                      </span>
                    </div>
                    <p className="text-sec mt-1 text-[11px] leading-relaxed">{p.signal}</p>
                    <p className="text-mut mt-1 font-mono text-[11px]">
                      {p.affectedServices.join(', ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-card rounded-lg p-5">
              <h3 className="text-mut text-xs font-medium uppercase tracking-wider">
                High-Risk Services
              </h3>
              <div className="divide-y divider-line mt-4">
                {knowledge.riskiestServices.map((s, idx) => (
                  <div key={idx} className="divider-line py-3 first:pt-0 last:pb-0 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-pri font-mono font-medium">{s.service}</span>
                      <span className="tabular-nums shrink-0 text-[11px] text-rose-500">
                        {s.incidentCount} inc · {s.avgMttrMinutes}m avg
                      </span>
                    </div>
                    <p className="text-sec mt-1 text-[11px]">{s.primaryRisk}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-card rounded-lg p-5">
              <h3 className="text-mut text-xs font-medium uppercase tracking-wider">
                Proven Fixes
              </h3>
              <div className="divide-y divider-line mt-4">
                {knowledge.topFixes.map((f, idx) => (
                  <div key={idx} className="divider-line py-3 first:pt-0 last:pb-0 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-pri font-medium">{f.applicableCategory}</span>
                      <span className="tabular-nums shrink-0 text-[11px] text-emerald-500">
                        {f.successRate}% · {f.avgMttrMinutes}m
                      </span>
                    </div>
                    <p className="text-sec mt-1 text-[11px] leading-relaxed">{f.fix}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-mut text-xs font-medium uppercase tracking-wider">
              Auto-Generated Runbooks
            </h3>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {knowledge.runbooks.map((rb, idx) => (
                <div key={idx} className="surface-card rounded-lg p-5 text-xs">
                  <div className="divider-line flex items-start justify-between gap-3 border-b pb-3">
                    <div>
                      <h4 className="text-pri font-medium">{rb.failureType}</h4>
                      <span className="text-mut font-mono text-[11px]">{rb.service}</span>
                    </div>
                    <div className="tabular-nums text-right text-[11px]">
                      <div className="text-emerald-500">~{rb.estimatedMttrMinutes}m MTTR</div>
                      <div className="text-mut">{rb.version}</div>
                    </div>
                  </div>
                  <ol className="text-sec mt-3 list-decimal space-y-1.5 pl-4 leading-relaxed">
                    {rb.steps.map((s, sIdx) => (
                      <li key={sIdx}>{s}</li>
                    ))}
                  </ol>
                  {rb.avoidSteps.length > 0 && (
                    <div className="mt-4 rounded-md border border-rose-500/25 bg-rose-500/5 p-3 text-[11px]">
                      <div className="mb-1 flex items-center gap-1.5 font-medium text-rose-500">
                        <AlertOctagon className="h-3.5 w-3.5" />
                        Avoid
                      </div>
                      <ul className="text-sec list-disc space-y-0.5 pl-4">
                        {rb.avoidSteps.map((a, aIdx) => (
                          <li key={aIdx}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
